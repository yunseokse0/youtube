"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AdminPopupShell from "@/components/admin/popup/AdminPopupShell";
import DonorBulkToolbar from "@/components/admin/DonorBulkToolbar";
import DonorCheckboxCell from "@/components/admin/DonorCheckboxCell";
import { useAdminPopupBroadcastState } from "@/hooks/useAdminPopupBroadcastState";
import { showAppToast } from "@/lib/app-toast";
import { notifyBroadcastStateLocalUpdated } from "@/lib/broadcast-state-local-sync";
import {
  isDonorExcludedFromDonationTotals,
  reassignDonorMemberInAppState,
  revertDonationFromAppState,
  syncMemberTotalsFromDonors,
  updateDonorMessageInAppState,
  updateDonorNameInAppState,
  updateDonorTargetInAppState,
} from "@/lib/donation/apply-donation-state";
import {
  persistDonationStateViaApi,
  removedDonorIdsBetween,
} from "@/lib/donation/persist-donation-client";
import { repairDonorTimestamps } from "@/lib/donation/repair-donor-timestamps";
import {
  isGroupSplitPartDonor,
  isGroupSplitSourceDonor,
  previewGroupSplitDonation,
  splitExistingDonorInAppState,
} from "@/lib/donation/group-split-donation";
import { writeSessionBroadcastState } from "@/lib/server-authoritative-broadcast-state";
import { normalizeDonorsArray, resolveEffectiveDonorTarget } from "@/lib/state";
import {
  DONOR_PAGE_SIZES,
  type DonorPageSize,
  buildDonorListPageItems,
  donorMemberSelectOptions,
  sliceDonorListPage,
} from "@/lib/donor-list-pagination";
import type { AppState, Donor } from "@/types";
type TimeFilterKey = "all" | "today" | "1h" | "30m" | "10m" | "5m";

function formatWon(n: number): string {
  return `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
}

function formatTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const d = new Date(ts);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

export default function AdminDonorListPopupPanel() {
  const {
    user,
    scopedUserId,
    urlUserId,
    authReady,
    state,
    setState,
    stateRef,
    accountMismatch,
    runExclusivePersist,
    sseConnected,
    reload,
  } = useAdminPopupBroadcastState();

  const [query, setQuery] = useState("");
  const [timeFilter, setTimeFilter] = useState<TimeFilterKey>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<DonorPageSize>(50);
  const [dense, setDense] = useState(false);
  useEffect(() => {
    try {
      if (window.matchMedia("(max-width: 768px)").matches) setDense(true);
    } catch {
      /* noop */
    }
  }, []);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [draftMessages, setDraftMessages] = useState<Record<string, string>>({});
  const persistChainRef = useRef(Promise.resolve(true));

  const persistReplace = useCallback(
    async (next: AppState, base: AppState): Promise<boolean> => {
      const removedDonorIds = removedDonorIdsBetween(base.donors, next.donors);
      const stamped = syncMemberTotalsFromDonors({
        ...next,
        updatedAt: Date.now(),
        donorRankingsUpdatedAt: Date.now(),
      });
      setState(stamped);
      stateRef.current = stamped;
      writeSessionBroadcastState(stamped, scopedUserId);
      notifyBroadcastStateLocalUpdated(scopedUserId, stamped.updatedAt);
      const run = async (): Promise<boolean> => {
        const result = await runExclusivePersist(() =>
          persistDonationStateViaApi(scopedUserId, stamped, "replace", {
            returnState: false,
            removedDonorIds,
          })
        );
        if (!result.ok) {
          showAppToast("후원 저장 실패", { variant: "error" });
          return false;
        }
        return true;
      };
      const queued = persistChainRef.current.then(run, run);
      persistChainRef.current = queued.then(
        () => true,
        () => true
      );
      return queued;
    },
    [runExclusivePersist, scopedUserId, setState, stateRef]
  );

  const rowsSorted = useMemo(() => {
    const rows = repairDonorTimestamps(normalizeDonorsArray(state?.donors));
    return rows.slice().sort((a, b) => Number(b.at || 0) - Number(a.at || 0));
  }, [state?.donors]);

  const rowsFiltered = useMemo(() => {
    let out = rowsSorted;
    if (timeFilter !== "all") {
      const now = Date.now();
      let fromTs = 0;
      if (timeFilter === "today") {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        fromTs = d.getTime();
      } else if (timeFilter === "1h") fromTs = now - 60 * 60 * 1000;
      else if (timeFilter === "30m") fromTs = now - 30 * 60 * 1000;
      else if (timeFilter === "10m") fromTs = now - 10 * 60 * 1000;
      else if (timeFilter === "5m") fromTs = now - 5 * 60 * 1000;
      out = out.filter((d) => Number(d.at || 0) >= fromTs);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      const members = state?.members || [];
      out = out.filter((d) => {
        const name = String(d.name || "").toLowerCase();
        const msg = String(d.message || "").toLowerCase();
        const memName = members.find((m) => m.id === d.memberId)?.name || "";
        return name.includes(q) || msg.includes(q) || memName.toLowerCase().includes(q);
      });
    }
    return out;
  }, [rowsSorted, timeFilter, query, state?.members]);

  const {
    totalPages,
    pageIdx,
    visible: rowsVisible,
  } = sliceDonorListPage(rowsFiltered, page, pageSize);

  const pageItems = useMemo(
    () => buildDonorListPageItems(pageIdx, totalPages),
    [pageIdx, totalPages]
  );

  const filteredAgg = useMemo(() => {
    let sum = 0;
    let count = 0;
    for (const d of rowsFiltered) {
      if (isDonorExcludedFromDonationTotals(d)) continue;
      sum += Number(d.amount || 0);
      count += 1;
    }
    return { sum, count };
  }, [rowsFiltered]);

  const pageAgg = useMemo(() => {
    let sum = 0;
    let count = 0;
    for (const d of rowsVisible) {
      if (isDonorExcludedFromDonationTotals(d)) continue;
      sum += Number(d.amount || 0);
      count += 1;
    }
    return { sum, count };
  }, [rowsVisible]);

  const toggleSelect = useCallback((donorId?: string, isAll?: boolean) => {
    if (isAll) {
      setSelectedIds((prev) => {
        const ids = rowsVisible.map((d) => String(d.id)).filter(Boolean);
        const allOn = ids.length > 0 && ids.every((id) => prev.has(id));
        const next = new Set(prev);
        if (allOn) ids.forEach((id) => next.delete(id));
        else ids.forEach((id) => next.add(id));
        return next;
      });
      return;
    }
    if (!donorId) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(donorId)) next.delete(donorId);
      else next.add(donorId);
      return next;
    });
  }, [rowsVisible]);

  const bulkDelete = useCallback(async () => {
    const live = stateRef.current;
    if (!live) return;
    let next: AppState = live;
    for (const id of selectedIds) {
      const row = (next.donors || []).find((d) => String(d.id) === id);
      if (!row || isGroupSplitSourceDonor(next, row)) continue;
      const updated = revertDonationFromAppState(next, row.id, { hardDeleteRow: true });
      if (updated) next = updated;
    }
    setSelectedIds(new Set());
    await persistReplace(next, live);
  }, [persistReplace, selectedIds, stateRef]);

  const saveName = async (d: Donor, nextName: string) => {
    const live = stateRef.current;
    if (!live) return;
    const next = updateDonorNameInAppState(live, d.id, nextName);
    if (!next) return;
    await persistReplace(next, live);
  };

  const saveMessage = async (d: Donor, nextMessage: string) => {
    const live = stateRef.current;
    if (!live) return;
    const next = updateDonorMessageInAppState(live, d.id, nextMessage);
    if (!next) return;
    await persistReplace(next, live);
  };

  const saveMember = async (d: Donor, memberId: string) => {
    const live = stateRef.current;
    if (!live) return;
    const next = reassignDonorMemberInAppState(live, d.id, memberId);
    if (!next) return;
    await persistReplace(next, live);
  };

  const saveTarget = async (d: Donor, nextTarget: "toon" | "account") => {
    const live = stateRef.current;
    if (!live) return;
    const next = updateDonorTargetInAppState(live, d.id, nextTarget);
    if (!next) return;
    await persistReplace(next, live);
  };

  const deleteRow = async (d: Donor) => {
    const live = stateRef.current;
    if (!live) return;
    if (isGroupSplitSourceDonor(live, d)) return;
    if (!window.confirm(`${d.name || "후원"} ${formatWon(d.amount)}을 삭제할까요?`)) return;
    const next = revertDonationFromAppState(live, d.id, { hardDeleteRow: true });
    if (!next) return;
    await persistReplace(next, live);
  };

  const splitRow = async (d: Donor) => {
    const live = stateRef.current;
    if (!live) return;
    const applied = splitExistingDonorInAppState(live, d.id, live.groupSplitDonationSettings);
    if (!applied.ok) {
      showAppToast(`나누기 실패: ${applied.reason}`, { variant: "error" });
      return;
    }
    const count = applied.preview?.eligibleMembers?.length || 0;
    showAppToast(`${count}명에게 균등 분배 완료`, { variant: "success" });
    await persistReplace(applied.state, live);
  };

  const members = state?.members || [];
  const loading = !authReady || !state;

  return (
    <AdminPopupShell
      title="후원자 리스트"
      subtitle="이 창에서만 리스트를 봅니다 · 페이지네이션 50 / 100 / 300건 (최소 50)"
      userId={scopedUserId}
      accountMismatch={accountMismatch}
      sessionUserId={user?.id}
      urlUserId={urlUserId}
      loading={loading}
    >
      {!state ? null : (
        <div className="flex flex-col gap-2 sm:gap-3 md:h-full md:min-h-0">
          <div className="flex shrink-0 flex-wrap items-center gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 rounded border border-slate-700/50 bg-slate-900/60 px-2.5 py-1">
              <span className="text-slate-400">전체 합계</span>
              <span className="font-semibold text-slate-100">{filteredAgg.count}건</span>
              <span className="text-slate-500">·</span>
              <span className="font-bold text-emerald-300">{formatWon(filteredAgg.sum)}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded border border-slate-700/40 bg-slate-900/40 px-2.5 py-1">
              <span className="text-slate-400">이 페이지</span>
              <span className="font-semibold text-slate-100">{pageAgg.count}건</span>
              <span className="text-slate-500">·</span>
              <span className="font-bold text-emerald-200">{formatWon(pageAgg.sum)}</span>
            </div>
            <span className="text-slate-500">최신순</span>
            <button
              type="button"
              onClick={() => void reload()}
              className={`ml-auto rounded border px-2 py-0.5 text-[10px] font-semibold ${
                sseConnected
                  ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-200"
                  : "border-amber-500/40 bg-amber-950/40 text-amber-100"
              }`}
              title={
                sseConnected
                  ? "실시간 접속 중 — 클릭하면 지금 서버에서 다시 가져옵니다"
                  : "실시간 접속 끊김 — 폴링으로 갱신 중. 클릭하면 지금 다시 가져옵니다"
              }
            >
              {sseConnected ? "접속 ON" : "접속 OFF"} · 새로고침
            </button>
            <label className="flex items-center gap-1.5 rounded border border-slate-700/50 bg-slate-900/60 px-2.5 py-1">
              <span className="text-slate-400">자동부여 멤버</span>
              <select
                className="rounded border border-white/10 bg-neutral-900 px-1.5 py-0.5 text-slate-100"
                value={String(state.donationAutoAssignMemberId || "")}
                title="메시지에서 멤버를 못 찾으면 이 멤버에게 넣습니다. 메시지에 이름이 있으면 그 멤버가 우선입니다."
                onChange={(e) => {
                  const memberId = String(e.target.value || "").trim();
                  const next: AppState = { ...state };
                  if (memberId && members.some((m) => m.id === memberId)) {
                    next.donationAutoAssignMemberId = memberId;
                  } else {
                    delete next.donationAutoAssignMemberId;
                  }
                  void persistReplace(next, state);
                }}
              >
                <option value="">선택 안 함</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name || m.id}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex shrink-0 flex-col gap-2 landscape:lg:flex-row landscape:lg:flex-wrap landscape:lg:items-center">
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="검색: 후원자명 / 메시지 / 멤버"
              className="w-full rounded-lg border border-slate-700/60 bg-[#0D111D] px-3 py-1.5 text-xs text-slate-200 landscape:lg:min-w-[180px] landscape:lg:flex-1"
            />
            <div className="flex flex-wrap gap-1">
            {(["all", "today", "1h", "30m", "10m", "5m"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setTimeFilter(k);
                  setPage(1);
                }}
                className={`rounded border px-2 py-1 text-[11px] ${
                  timeFilter === k
                    ? "border-blue-500/60 bg-blue-600/30 text-blue-100 font-semibold"
                    : "border-slate-700/60 bg-slate-800/70 text-slate-300"
                }`}
              >
                {k === "all" ? "전체" : k === "today" ? "오늘" : k === "1h" ? "1시간" : k === "30m" ? "30분" : k === "10m" ? "10분" : "5분"}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDense((v) => !v)}
              className={`rounded border px-2.5 py-1 text-[11px] font-semibold ${
                dense
                  ? "border-emerald-500/60 bg-emerald-700/40 text-emerald-100"
                  : "border-slate-700/60 bg-slate-800/70 text-slate-300"
              }`}
            >
              {dense ? "압축 ON" : "압축 OFF"}
            </button>
            </div>
          </div>

          <div className="shrink-0">
            <DonorBulkToolbar
              visibleCount={rowsVisible.length}
              selectedCount={selectedIds.size}
              hasAnySelection={selectedIds.size > 0}
              onSelectAllVisible={() => toggleSelect(undefined, true)}
              onClearAll={() => setSelectedIds(new Set())}
              onBulkDelete={bulkDelete}
            />
          </div>

          {/* 모바일(<md): 가로 잘림 없이 전체 내용(후원자·금액·멤버·대상·메시지·시간·나누기·삭제) 모두 표시 */}
          <div className="space-y-2 md:hidden">
            {rowsVisible.length > 0 && (
              <div className="flex items-center justify-between rounded border border-white/10 bg-neutral-900/70 px-2.5 py-1.5 text-xs text-neutral-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <DonorCheckboxCell
                    isAll
                    selected={rowsVisible.length > 0 && rowsVisible.every((d) => selectedIds.has(String(d.id)))}
                    onToggle={toggleSelect}
                    label="전체 선택"
                  />
                  <span>현재 페이지 전체 선택 ({rowsVisible.length}건)</span>
                </label>
              </div>
            )}
            {rowsVisible.map((d, idx) => {
              const idStr = String(d.id);
              const isSplitPart = isGroupSplitPartDonor(d);
              const isSplitSource = isGroupSplitSourceDonor(state, d);
              const isExcluded = isDonorExcludedFromDonationTotals(d);
              const splitPreview =
                !isSplitPart && !isSplitSource && !isExcluded
                  ? previewGroupSplitDonation(state, d.amount, state.groupSplitDonationSettings)
                  : null;
              return (
                <div
                  key={`m-${idStr || idx}`}
                  className="rounded-lg border border-white/10 bg-neutral-900/75 p-2.5 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <DonorCheckboxCell
                        donorId={idStr}
                        selected={selectedIds.has(idStr)}
                        onToggle={toggleSelect}
                      />
                      <input
                        className="min-w-0 flex-1 rounded border border-white/10 bg-neutral-950/80 px-2 py-1 text-xs font-semibold text-neutral-100"
                        value={typeof draftNames[idStr] === "string" ? draftNames[idStr] : d.name || ""}
                        onFocus={() => {
                          setDraftNames((prev) => (idStr in prev ? prev : { ...prev, [idStr]: d.name || "" }));
                        }}
                        onChange={(e) => setDraftNames((prev) => ({ ...prev, [idStr]: e.target.value }))}
                        onBlur={(e) => {
                          const nextName = String(e.target.value || "").trim() || "무명";
                          setDraftNames((prev) => {
                            const next = { ...prev };
                            delete next[idStr];
                            return next;
                          });
                          if (nextName !== (String(d.name || "").trim() || "무명")) void saveName(d, nextName);
                        }}
                      />
                    </div>
                    <span className="shrink-0 font-bold text-emerald-300 tabular-nums">
                      {formatWon(d.amount)}
                    </span>
                  </div>

                  <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <select
                        className="w-full min-w-0 rounded border border-white/10 bg-neutral-950/90 px-2 py-1 text-xs text-neutral-100"
                        value={String(d.memberId || "").trim()}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v && v !== d.memberId) void saveMember(d, v);
                        }}
                      >
                        {donorMemberSelectOptions(d.memberId, members).map((opt) => (
                          <option key={opt.value || "pick"} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      {d.memberAutoAssigned && d.memberId ? (
                        <span className="shrink-0 text-[10px] text-emerald-400/90">자동</span>
                      ) : null}
                    </div>
                    <select
                      className={`rounded border border-white/10 bg-neutral-950/90 px-2 py-1 text-xs font-medium ${
                        resolveEffectiveDonorTarget(d) === "toon" ? "text-amber-300" : "text-emerald-300"
                      }`}
                      value={resolveEffectiveDonorTarget(d)}
                      onChange={(e) => {
                        const nextTarget = e.target.value === "account" ? "account" : "toon";
                        if (nextTarget !== resolveEffectiveDonorTarget(d)) {
                          void saveTarget(d, nextTarget);
                        }
                      }}
                    >
                      <option value="toon" className="text-amber-300 bg-neutral-900">투네</option>
                      <option value="account" className="text-emerald-300 bg-neutral-900">계좌</option>
                    </select>
                  </div>

                  <input
                    className="w-full rounded border border-white/10 bg-neutral-950/80 px-2 py-1 text-xs text-neutral-200 placeholder-neutral-500"
                    placeholder="메시지"
                    value={typeof draftMessages[idStr] === "string" ? draftMessages[idStr] : d.message || ""}
                    onFocus={() => {
                      setDraftMessages((prev) => (idStr in prev ? prev : { ...prev, [idStr]: d.message || "" }));
                    }}
                    onChange={(e) => setDraftMessages((prev) => ({ ...prev, [idStr]: e.target.value }))}
                    onBlur={(e) => {
                      const nextMessage = e.target.value;
                      setDraftMessages((prev) => {
                        const next = { ...prev };
                        delete next[idStr];
                        return next;
                      });
                      if (String(nextMessage || "").trim() !== String(d.message || "").trim()) {
                        void saveMessage(d, nextMessage);
                      }
                    }}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                    <span className="text-neutral-400 tabular-nums">
                      {formatTime(Number(d.at || 0))}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isSplitPart ? (
                        <span className="text-[10px] text-violet-300">↳ 스플릿</span>
                      ) : isSplitSource ? (
                        <span className="text-[10px] text-violet-300">스플릿됨</span>
                      ) : splitPreview && splitPreview.eligibleMembers.length > 0 && splitPreview.sharePerMember > 0 ? (
                        <button
                          type="button"
                          className="rounded bg-violet-800 px-2 py-0.5 text-[10px] text-white hover:bg-violet-700"
                          onClick={() => {
                            if (
                              window.confirm(
                                `${d.name} ${formatWon(d.amount)}을 ${splitPreview.eligibleMembers.length}명에게 나눌까요?`
                              )
                            ) {
                              void splitRow(d);
                            }
                          }}
                        >
                          나누기
                        </button>
                      ) : null}
                      {isSplitSource ? (
                        <span className="text-[10px] text-neutral-500">삭제 불가</span>
                      ) : (
                        <button
                          type="button"
                          className="rounded bg-rose-900 px-2 py-0.5 text-[10px] text-rose-100 hover:bg-rose-800"
                          onClick={() => void deleteRow(d)}
                        >
                          삭제
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {rowsVisible.length === 0 && (
              <div className="rounded border border-white/10 p-6 text-center text-neutral-500">
                표시할 후원이 없습니다.
              </div>
            )}
          </div>

          <div className="hidden md:block md:min-h-0 md:flex-1 md:overflow-auto overflow-x-auto rounded border border-white/10 [-webkit-overflow-scrolling:touch]">
            <table
              className={`w-full min-w-[600px] sm:min-w-[720px] whitespace-nowrap ${dense ? "text-[12px]" : "text-sm"} md:table-fixed`}
            >
              <thead className="sticky top-0 z-10 bg-neutral-950/95">
                <tr className="text-neutral-400">
                  <th className="w-8 sm:w-10 p-1 text-left">
                    <DonorCheckboxCell
                      isAll
                      selected={rowsVisible.length > 0 && rowsVisible.every((d) => selectedIds.has(String(d.id)))}
                      onToggle={toggleSelect}
                      label="전체 선택"
                    />
                  </th>
                  <th className="w-[6.75rem] sm:w-[9.25rem] p-1 text-left">시간</th>
                  <th className="min-w-[84px] sm:w-[18%] p-1 text-left">후원자</th>
                  <th className="min-w-[88px] sm:w-[16%] p-1 text-left">멤버</th>
                  <th className="w-12 p-1 text-left">대상</th>
                  <th className="p-1 text-left">메시지</th>
                  <th className="w-[5.5rem] p-1 text-right">금액</th>
                  {!dense && <th className="w-16 p-1 text-right">나누기</th>}
                  <th className="w-12 p-1 text-right">삭제</th>
                </tr>
              </thead>
              <tbody>
                {rowsVisible.map((d, idx) => {
                  const idStr = String(d.id);
                  const isSplitPart = isGroupSplitPartDonor(d);
                  const isSplitSource = isGroupSplitSourceDonor(state, d);
                  const isExcluded = isDonorExcludedFromDonationTotals(d);
                  const splitPreview =
                    !dense && !isSplitPart && !isSplitSource && !isExcluded
                      ? previewGroupSplitDonation(state, d.amount, state.groupSplitDonationSettings)
                      : null;
                  return (
                    <tr key={idStr || `row-${idx}`} className="border-t border-white/10">
                      <td className="p-1">
                        <DonorCheckboxCell
                          donorId={idStr}
                          selected={selectedIds.has(idStr)}
                          onToggle={toggleSelect}
                        />
                      </td>
                      <td className="p-1 whitespace-nowrap text-neutral-300 tabular-nums" title={formatTime(Number(d.at || 0))}>
                        {formatTime(Number(d.at || 0))}
                      </td>
                      <td className="p-1">
                        <input
                          className="w-full rounded border border-white/10 bg-neutral-950/80 px-1.5 py-0.5 text-neutral-100"
                          value={typeof draftNames[idStr] === "string" ? draftNames[idStr] : d.name || ""}
                          onFocus={() => {
                            setDraftNames((prev) => (idStr in prev ? prev : { ...prev, [idStr]: d.name || "" }));
                          }}
                          onChange={(e) => setDraftNames((prev) => ({ ...prev, [idStr]: e.target.value }))}
                          onBlur={(e) => {
                            const nextName = String(e.target.value || "").trim() || "무명";
                            setDraftNames((prev) => {
                              const next = { ...prev };
                              delete next[idStr];
                              return next;
                            });
                            if (nextName !== (String(d.name || "").trim() || "무명")) void saveName(d, nextName);
                          }}
                        />
                      </td>
                      <td className="p-1">
                        <div className="flex items-center gap-1">
                          <select
                            className="w-full min-w-[80px] rounded border border-white/10 bg-neutral-900/80 px-1 py-0.5 text-neutral-100"
                            value={String(d.memberId || "").trim()}
                            title={
                              d.memberAutoAssigned
                                ? "규칙으로 자동 배치된 멤버입니다. 후원자명은 그대로 두고 배치만 바꿀 수 있습니다."
                                : "후원자명은 그대로 두고 배치 멤버만 바꿉니다"
                            }
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v && v !== d.memberId) void saveMember(d, v);
                            }}
                          >
                            {donorMemberSelectOptions(d.memberId, members).map((opt) => (
                              <option key={opt.value || "pick"} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {d.memberAutoAssigned && d.memberId ? (
                            <span
                              className="shrink-0 text-[10px] text-emerald-400/90"
                              title="메시지·별명 일치 실패 시 규칙으로 자동 배치됨"
                            >
                              자동
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="p-1 whitespace-nowrap">
                        <select
                          className={`rounded border border-white/10 bg-neutral-900/80 px-1.5 py-0.5 text-xs font-medium cursor-pointer ${
                            resolveEffectiveDonorTarget(d) === "toon" ? "text-amber-300" : "text-emerald-300"
                          }`}
                          value={resolveEffectiveDonorTarget(d)}
                          title="후원 타입(투네/계좌) 변경"
                          onChange={(e) => {
                            const nextTarget = e.target.value === "account" ? "account" : "toon";
                            if (nextTarget !== resolveEffectiveDonorTarget(d)) {
                              void saveTarget(d, nextTarget);
                            }
                          }}
                        >
                          <option value="toon" className="text-amber-300 bg-neutral-900">
                            투네
                          </option>
                          <option value="account" className="text-emerald-300 bg-neutral-900">
                            계좌
                          </option>
                        </select>
                      </td>
                      <td className="p-1">
                        <input
                          className="w-full rounded border border-white/10 bg-neutral-950/80 px-1.5 py-0.5 text-neutral-200"
                          value={typeof draftMessages[idStr] === "string" ? draftMessages[idStr] : d.message || ""}
                          onFocus={() => {
                            setDraftMessages((prev) => (idStr in prev ? prev : { ...prev, [idStr]: d.message || "" }));
                          }}
                          onChange={(e) => setDraftMessages((prev) => ({ ...prev, [idStr]: e.target.value }))}
                          onBlur={(e) => {
                            const nextMessage = e.target.value;
                            setDraftMessages((prev) => {
                              const next = { ...prev };
                              delete next[idStr];
                              return next;
                            });
                            if (String(nextMessage || "").trim() !== String(d.message || "").trim()) {
                              void saveMessage(d, nextMessage);
                            }
                          }}
                        />
                      </td>
                      <td className="p-1 text-right whitespace-nowrap">
                        <div>{formatWon(d.amount)}</div>
                        {typeof d.rouletteContributionMultiplier === "number" &&
                          d.rouletteContributionMultiplier !== 1 && (
                            <div className="text-[10px] font-semibold text-amber-300">
                              🎰 기여도 {d.rouletteContributionMultiplier}배
                              {typeof d.contributionPoints === "number"
                                ? ` (${d.contributionPoints.toLocaleString("ko-KR")})`
                                : ""}
                            </div>
                          )}
                      </td>
                      {!dense && (
                        <td className="p-1 text-right">
                          {isSplitPart ? (
                            <span className="text-[10px] text-violet-300">↳ 스플릿</span>
                          ) : isSplitSource ? (
                            <span className="text-[10px] text-violet-300">스플릿됨</span>
                          ) : splitPreview && splitPreview.eligibleMembers.length > 0 && splitPreview.sharePerMember > 0 ? (
                            <button
                              type="button"
                              className="rounded bg-violet-800 px-2 py-0.5 text-[10px] hover:bg-violet-700"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `${d.name} ${formatWon(d.amount)}을 ${splitPreview.eligibleMembers.length}명에게 나눌까요?`
                                  )
                                ) {
                                  void splitRow(d);
                                }
                              }}
                            >
                              나누기
                            </button>
                          ) : (
                            <span className="text-neutral-600">—</span>
                          )}
                        </td>
                      )}
                      <td className="p-1 text-right">
                        {isSplitSource ? (
                          <span className="text-[10px] text-neutral-500">불가</span>
                        ) : (
                          <button
                            type="button"
                            className="rounded bg-rose-900 px-2 py-0.5 text-[10px] text-rose-100 hover:bg-rose-800"
                            onClick={() => void deleteRow(d)}
                          >
                            삭제
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {rowsVisible.length === 0 && (
                  <tr>
                    <td colSpan={dense ? 8 : 9} className="p-6 text-center text-neutral-500">
                      표시할 후원이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {rowsFiltered.length > 0 ? (
            <div className="flex flex-col gap-2 text-xs text-neutral-400 landscape:lg:grid landscape:lg:grid-cols-[1fr_auto_1fr] landscape:lg:items-center">
              <div className="flex items-center gap-1 justify-self-start">
                <span className="text-neutral-500">페이지당</span>
                {DONOR_PAGE_SIZES.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      setPageSize(sz);
                      setPage(1);
                    }}
                    className={`rounded border px-1.5 py-0.5 ${
                      pageSize === sz
                        ? "border-amber-500/60 bg-amber-700/40 text-amber-200"
                        : "border-neutral-700 bg-neutral-800 text-neutral-300"
                    }`}
                  >
                    {sz}건
                  </button>
                ))}
              </div>
              <nav className="flex flex-wrap items-center justify-center gap-1" aria-label="후원자 리스트 페이지">
                <button
                  type="button"
                  disabled={pageIdx <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded bg-neutral-800 px-2 py-1 disabled:opacity-40"
                >
                  ‹
                </button>
                {pageItems.map((item, i) =>
                  item === "ellipsis" ? (
                    <span key={`e-${i}`} className="px-1 text-neutral-600">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPage(item)}
                      className={`min-w-[1.75rem] rounded px-1.5 py-1 ${
                        item === pageIdx
                          ? "bg-amber-700/70 font-bold text-amber-100"
                          : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={pageIdx >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded bg-neutral-800 px-2 py-1 disabled:opacity-40"
                >
                  ›
                </button>
              </nav>
              <div />
            </div>
          ) : null}
        </div>
      )}
    </AdminPopupShell>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { Member, RestroomLog } from "@/types";
import {
  formatRestroomDisplay,
  isRestroomUnlimited,
  isRestroomUnlimitedLog,
  normalizeRestroomCount,
  RESTROOM_UNLIMITED,
  RESTROOM_UNLIMITED_SYMBOL,
} from "@/lib/restroom-utils";
import { DraftNumberInput } from "@/components/admin/DraftNumberInput";

export type RestroomPopupModalProps = {
  open: boolean;
  onClose: () => void;
  members: Member[];
  restroomLogs: RestroomLog[];
  onApplyDelta: (memberId: string, delta: 1 | -1, amount: number, note?: string) => void;
  onSetAbsolute: (memberId: string, nextValue: number, note?: string) => void;
  onUndoLog: (log: RestroomLog) => void;
  onDeleteLog: (logId: string) => void;
  onClearLogs: () => void;
};

export function RestroomPopupModal({
  open,
  onClose,
  members,
  restroomLogs,
  onApplyDelta,
  onSetAbsolute,
  onUndoLog,
  onDeleteLog,
  onClearLogs,
}: RestroomPopupModalProps) {
  const [quickNote, setQuickNote] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");
  const [customMode, setCustomMode] = useState<"plus" | "minus" | "unlimited">("plus");
  const [customAmount, setCustomAmount] = useState<number>(1);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmClearAll(false);
    if (!selectedMemberId || !members.some((m) => m.id === selectedMemberId)) {
      setSelectedMemberId(members[0]?.id || "");
    }
  }, [open, members, selectedMemberId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const sortedLogs = [...(restroomLogs || [])].sort((a, b) => b.at - a.at);

  const handleCustomApply = () => {
    const targetId = selectedMemberId || members[0]?.id;
    if (!targetId) return;
    const note = quickNote.trim();
    if (customMode === "unlimited") {
      onSetAbsolute(targetId, RESTROOM_UNLIMITED, note ? `무제한 · ${note}` : "무제한");
      setQuickNote("");
      return;
    }
    if (customMode === "minus" && customAmount <= 0) {
      onSetAbsolute(targetId, 0, note || "0으로 초기화");
      setQuickNote("");
      return;
    }
    if (customAmount <= 0) return;
    onApplyDelta(targetId, customMode === "plus" ? 1 : -1, customAmount, note);
    setQuickNote("");
  };

  return (
    <div
      className="fixed inset-0 z-[450] flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-cyan-500/40 bg-[#101624] text-neutral-100 shadow-2xl">
        {/* 헤더 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/30 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/20 border border-cyan-400/35 text-lg">
              🚻
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                화장실 기록부 빠른 관리
              </h3>
              <p className="text-[11px] text-neutral-400">
                버튼 클릭 즉시 서버와 엑셀표「화장실」열에 반영됩니다. (ESC로 닫기)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
              placeholder="메모(선택, 클릭 시 기록)"
              className="w-40 sm:w-48 rounded-lg border border-white/15 bg-neutral-900/90 px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500"
            />
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 bg-neutral-800 px-3 py-1.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-700"
            >
              ✕ 닫기
            </button>
          </div>
        </div>

        {/* 본문 스크롤 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 멤버별 1클릭 카드 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-cyan-200">
                ⚡ 멤버별 1클릭 추가 · 차감 · 초기화 · 무제한 ({members.length}명)
              </span>
              <span className="text-[11px] text-neutral-400">
                무제한({RESTROOM_UNLIMITED_SYMBOL}) 해제는 <strong>0</strong> 버튼 클릭
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {members.map((m) => {
                const count = normalizeRestroomCount(m.restroom);
                const unlimited = isRestroomUnlimited(count);
                const note = quickNote.trim();
                return (
                  <div
                    key={`restroom-popup-card-${m.id}`}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                      unlimited
                        ? "border-violet-400/50 bg-violet-950/35"
                        : count > 0
                          ? "border-cyan-500/35 bg-cyan-950/20"
                          : "border-white/10 bg-black/30"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex min-w-[30px] items-center justify-center rounded-lg border px-1.5 py-0.5 text-xs font-extrabold tabular-nums ${
                          unlimited
                            ? "border-violet-400/50 bg-violet-600/35 text-violet-100"
                            : count > 0
                              ? "border-cyan-400/45 bg-cyan-500/20 text-cyan-100"
                              : "border-white/10 bg-neutral-900 text-neutral-400"
                        }`}
                      >
                        {formatRestroomDisplay(count)}
                      </span>
                      <span className="truncate text-xs font-bold text-neutral-100">
                        {m.name}
                        {m.operating ? " (운영)" : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={unlimited || count <= 0}
                        onClick={() => {
                          onApplyDelta(m.id, -1, 1, note || "빠른 차감");
                          if (note) setQuickNote("");
                        }}
                        title="1회 차감"
                        className="px-2 py-1 rounded-md border border-rose-500/40 bg-rose-950/60 hover:bg-rose-900/80 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-bold text-rose-200 transition"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (unlimited) return;
                          onApplyDelta(m.id, 1, 1, note || "빠른 추가");
                          if (note) setQuickNote("");
                        }}
                        disabled={unlimited}
                        title={unlimited ? "무제한 상태입니다" : "1회 추가"}
                        className="px-2 py-1 rounded-md border border-cyan-500/45 bg-cyan-950/60 hover:bg-cyan-800/70 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-bold text-cyan-100 transition"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        disabled={!unlimited && count === 0}
                        onClick={() => {
                          onSetAbsolute(
                            m.id,
                            0,
                            note || (unlimited ? "무제한 해제" : "0으로 초기화")
                          );
                          if (note) setQuickNote("");
                        }}
                        title="0으로 초기화"
                        className="px-2 py-1 rounded-md border border-white/15 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-semibold text-neutral-200 transition"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSetAbsolute(
                            m.id,
                            unlimited ? 0 : RESTROOM_UNLIMITED,
                            unlimited ? note || "무제한 해제" : note ? `무제한 · ${note}` : "무제한"
                          );
                          if (note) setQuickNote("");
                        }}
                        title={unlimited ? "클릭 시 무제한 해제(0)" : "무제한(∞) 설정"}
                        className={`px-2 py-1 rounded-md border text-xs font-bold transition ${
                          unlimited
                            ? "border-violet-400 bg-violet-600/70 text-white"
                            : "border-violet-500/35 bg-violet-950/40 hover:bg-violet-900/60 text-violet-200"
                        }`}
                      >
                        {RESTROOM_UNLIMITED_SYMBOL}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 원하는 횟수 직접 반영 */}
          <div className="rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="text-xs font-semibold text-neutral-300 mb-2">
              ✏️ 횟수 지정 추가 · 차감
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={customMode}
                onChange={(e) => {
                  const v = e.target.value;
                  setCustomMode(v === "minus" ? "minus" : v === "unlimited" ? "unlimited" : "plus");
                }}
                className="rounded-lg border border-white/15 bg-neutral-900 px-2.5 py-1.5 text-neutral-100"
              >
                <option value="plus">추가(+)</option>
                <option value="minus">차감(-)</option>
                <option value="unlimited">무제한({RESTROOM_UNLIMITED_SYMBOL})</option>
              </select>
              <select
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="rounded-lg border border-white/15 bg-neutral-900 px-2.5 py-1.5 text-neutral-100"
              >
                {members.map((m) => (
                  <option key={`rp-sel-${m.id}`} value={m.id}>
                    {m.name} ({formatRestroomDisplay(m.restroom)})
                  </option>
                ))}
              </select>
              {customMode !== "unlimited" && (
                <DraftNumberInput
                  min={0}
                  max={999}
                  emptyAsZero={true}
                  commitOnChange={true}
                  value={customAmount}
                  onCommit={(val) => setCustomAmount(Math.max(0, val))}
                  placeholder="횟수"
                  className="w-24 rounded-lg border border-white/15 bg-neutral-900 px-2.5 py-1.5 text-right font-mono text-neutral-100"
                />
              )}
              <button
                type="button"
                onClick={handleCustomApply}
                className={`rounded-lg px-3.5 py-1.5 font-bold text-white transition ${
                  customMode === "unlimited"
                    ? "bg-violet-600 hover:bg-violet-500"
                    : customMode === "plus"
                      ? "bg-cyan-600 hover:bg-cyan-500"
                      : "bg-rose-600 hover:bg-rose-500"
                }`}
              >
                {customMode === "unlimited" ? "무제한 적용" : "반영"}
              </button>
            </div>
          </div>

          {/* 최근 화장실 기록부 (추가/차감 로그 & 삭제/되돌리기) */}
          <div className="rounded-xl border border-white/10 bg-black/25 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-neutral-200">
                📜 최근 기록 ({sortedLogs.length}건)
              </span>
              {sortedLogs.length > 0 && (
                confirmClearAll ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-rose-300">로그만 전부 비울까요?</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearLogs();
                        setConfirmClearAll(false);
                      }}
                      className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-[11px] font-bold text-white"
                    >
                      확인(전체 삭제)
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-0.5 rounded bg-neutral-700 hover:bg-neutral-600 text-[11px] text-neutral-200"
                    >
                      취소
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="px-2.5 py-1 rounded border border-white/10 bg-neutral-800 hover:bg-neutral-700 text-[11px] text-neutral-300"
                  >
                    기록 전체 삭제 (멤버 횟수 유지)
                  </button>
                )
              )}
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-white/5">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#121928] text-neutral-400">
                  <tr>
                    <th className="p-2 text-left font-medium">시각</th>
                    <th className="p-2 text-left font-medium">멤버</th>
                    <th className="p-2 text-left font-medium">구분</th>
                    <th className="p-2 text-right font-medium">횟수</th>
                    <th className="p-2 text-left font-medium">메모</th>
                    <th className="p-2 text-right font-medium">작업</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedLogs.map((log) => {
                    const member = members.find((m) => m.id === log.memberId);
                    const unlimitedLog = isRestroomUnlimitedLog(log);
                    return (
                      <tr key={`rp-log-${log.id}`} className="border-t border-white/5 hover:bg-white/[0.02]">
                        <td className="p-2 text-neutral-400 tabular-nums whitespace-nowrap">
                          {new Date(log.at).toLocaleTimeString("ko-KR", {
                            timeZone: "Asia/Seoul",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </td>
                        <td className="p-2 font-semibold text-neutral-200 whitespace-nowrap">
                          {member?.name || log.memberId}
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {unlimitedLog ? (
                            <span className="text-violet-300 font-semibold">무제한</span>
                          ) : log.delta > 0 ? (
                            <span className="text-cyan-300 font-semibold">추가</span>
                          ) : (
                            <span className="text-rose-300 font-semibold">차감</span>
                          )}
                        </td>
                        <td className="p-2 text-right font-mono whitespace-nowrap">
                          {unlimitedLog ? RESTROOM_UNLIMITED_SYMBOL : log.amount.toLocaleString("ko-KR")}
                        </td>
                        <td className="p-2 text-neutral-400">{log.note || "-"}</td>
                        <td className="p-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onUndoLog(log)}
                              title="멤버 횟수를 이전으로 복구하고 이 기록을 삭제합니다"
                              className="px-2 py-0.5 rounded bg-amber-700/80 hover:bg-amber-600 text-[11px] font-semibold text-white"
                            >
                              되돌리기
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteLog(log.id)}
                              title="이 기록만 삭제합니다 (멤버 횟수는 유지)"
                              className="px-2 py-0.5 rounded bg-neutral-700 hover:bg-neutral-600 text-[11px] font-semibold text-neutral-200"
                            >
                              삭제
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {sortedLogs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-4 text-center text-neutral-500">
                        기록 없음
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

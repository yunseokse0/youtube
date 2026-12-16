"use client";

import React, { useState, useEffect, useRef } from "react";
import type { AppState, Member, ZubzubLayoutTheme, ZubZubQueueItem, ZubZubSettings } from "@/types";
import { hasRandomSigKeyword } from "@/lib/donation/random-sig";
import {
  ZUBZUB_LAYOUT_THEME_OPTIONS,
  ZubzubOverlayBanner,
  type ZubzubClaimedEvent,
} from "@/components/overlay/ZubzubOverlayBanner";

type ZubzubBonusHistoryItem = {
  id: string;
  name: string;
  amount: number;
  memberId: string;
  zubzubQueueId?: string;
  at: number;
};

type Props = {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  userId: string;
};

export function ZubzubAdminPanel({ state, onUpdateState, userId }: Props) {
  const settings: ZubZubSettings = state.zubzubSettings || {
    enabled: false,
    minSigPrice: 0,
    priorityMode: "fifo",
  };

  const [loading, setLoading] = useState(false);
  const [waitingItems, setWaitingItems] = useState<ZubZubQueueItem[]>(
    state.zubzubWaitingItems || []
  );

  const overlayScale = Math.min(4, Math.max(0.5, Number(settings.overlayScale) || 1));
  const [overlayScaleDraft, setOverlayScaleDraft] = useState(overlayScale);
  const overlayScaleSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxVisibleItems = Math.min(10, Math.max(1, Math.round(Number(settings.maxVisibleItems) || 3)));

  useEffect(() => {
    setOverlayScaleDraft(overlayScale);
  }, [overlayScale]);

  useEffect(
    () => () => {
      if (overlayScaleSaveTimer.current) clearTimeout(overlayScaleSaveTimer.current);
    },
    []
  );

  // 수동 줍줍 추가 폼 상태
  const [manualSigName, setManualSigName] = useState("");
  const [manualBonusAmount, setManualBonusAmount] = useState("50000");
  const [manualTargetMemberId, setManualTargetMemberId] = useState("");
  const [submittingManual, setSubmittingManual] = useState(false);
  const [multiplierSaveStatus, setMultiplierSaveStatus] = useState<{
    state: "idle" | "saving" | "saved" | "error";
    multiplier?: number;
    at?: string;
    error?: string;
  }>({ state: "idle" });
  const [toggleSaveStatus, setToggleSaveStatus] = useState<{
    state: "idle" | "saving" | "saved" | "error";
    enabled?: boolean;
    offMode?: "full_off" | "queue_only";
    at?: string;
    error?: string;
  }>({ state: "idle" });
  const activeMultiplier = Math.max(
    1,
    Math.min(10, Math.round(Number(settings.multiplier) || (settings.doubleContribution === false ? 1 : 2)))
  );
  const [multiplierDraft, setMultiplierDraft] = useState(String(activeMultiplier));

  useEffect(() => {
    setMultiplierDraft(String(activeMultiplier));
  }, [activeMultiplier]);

  const commitMultiplierDraft = () => {
    const raw = multiplierDraft.trim();
    const parsed = Math.round(Number(raw));
    if (!raw || !Number.isFinite(parsed)) {
      setMultiplierDraft(String(activeMultiplier));
      return;
    }
    const clamped = Math.max(1, Math.min(10, parsed));
    setMultiplierDraft(String(clamped));
    if (clamped !== activeMultiplier) {
      void updateSettings({ multiplier: clamped, doubleContribution: clamped > 1 });
    }
  };

  // 대표 멤버 자동 탐색
  const autoRep = (state.members || []).find((m) => {
    const pos = String(
      state.memberPositions?.[m.id] ||
      (m.name ? state.memberPositions?.[m.name] : "") ||
      ""
    ).trim();
    if (pos === "대표") return true;
    if (pos.includes("부대표")) return false;
    return pos.includes("대표");
  });

  const repId = settings.representativeMemberId || autoRep?.id || state.members?.[0]?.id || "";
  const repName = (state.members || []).find((m) => m.id === repId)?.name || "대표 미지정";

  // 대기열 목록 불러오기
  const fetchWaitingItems = async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/zubzub?u=${encodeURIComponent(userId)}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.waitingItems)) {
        setWaitingItems(data.waitingItems);
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] fetch error:", err);
    }
  };

  useEffect(() => {
    if (Array.isArray(state.zubzubWaitingItems)) {
      setWaitingItems(state.zubzubWaitingItems);
    }
  }, [state.zubzubWaitingItems]);

  useEffect(() => {
    fetchWaitingItems();
    // 10초 주기 폴링 (SSE 미수신 시 보조)
    const interval = setInterval(fetchWaitingItems, 10000);
    return () => clearInterval(interval);
  }, [userId]);

  // 설정 저장
  const updateSettings = async (patch: Partial<ZubZubSettings>) => {
    const isMultiplierChange = patch.multiplier !== undefined;
    const isEnabledChange = patch.enabled !== undefined || patch.offMode !== undefined;
    const nextSettings: ZubZubSettings = {
      ...settings,
      ...patch,
      minSigPrice: 0,
    };
    const nextWaitingItems = isMultiplierChange
      ? waitingItems.map((item) => ({
          ...item,
          multiplier: Math.max(1, Math.min(10, Math.round(Number(patch.multiplier) || 1))),
        }))
      : waitingItems;
    if (isMultiplierChange) {
      setWaitingItems(nextWaitingItems);
    }
    const nextState: AppState = {
      ...state,
      zubzubSettings: nextSettings,
      ...(isMultiplierChange ? { zubzubWaitingItems: nextWaitingItems } : {}),
    };
    onUpdateState(nextState);
    if (isMultiplierChange) {
      setMultiplierSaveStatus({
        state: "saving",
        multiplier: Math.max(1, Math.min(10, Math.round(Number(patch.multiplier) || 1))),
      });
    }
    if (isEnabledChange) {
      setToggleSaveStatus({
        state: "saving",
        enabled: nextSettings.enabled,
        offMode: nextSettings.offMode,
      });
    }

    try {
      const res = await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "update_settings",
          ...nextSettings,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const errMsg = data?.error ? String(data.error) : `HTTP ${res.status}`;
        if (isMultiplierChange) {
          setMultiplierSaveStatus({ state: "error", error: errMsg });
        }
        if (isEnabledChange) {
          setToggleSaveStatus({ state: "error", error: errMsg });
          onUpdateState(state);
        }
        return;
      }
      const appliedSettings: ZubZubSettings = data.settings
        ? { ...nextSettings, ...data.settings }
        : nextSettings;
      const appliedWaitings = Array.isArray(data.waitingItems) ? data.waitingItems : nextState.zubzubWaitingItems;
      if (Array.isArray(data.waitingItems)) {
        setWaitingItems(data.waitingItems);
      }
      onUpdateState({
        ...nextState,
        zubzubSettings: appliedSettings,
        ...(appliedWaitings ? { zubzubWaitingItems: appliedWaitings } : {}),
        updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : Date.now(),
      });
      broadcastZubzubTabEvent({
        type: "zubzub_settings_updated",
        userId,
        settings: appliedSettings,
        timestamp: Date.now(),
      });
      const nowLabel = new Date().toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      if (isMultiplierChange) {
        const applied = Math.max(
          1,
          Math.min(10, Math.round(Number(appliedSettings.multiplier) || 1))
        );
        setMultiplierSaveStatus({
          state: "saved",
          multiplier: applied,
          at: nowLabel,
        });
      }
      if (isEnabledChange) {
        setToggleSaveStatus({
          state: "saved",
          enabled: Boolean(appliedSettings.enabled),
          offMode: appliedSettings.offMode,
          at: nowLabel,
        });
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] update error:", err);
      if (isMultiplierChange) {
        setMultiplierSaveStatus({
          state: "error",
          error: "네트워크 오류로 저장하지 못했습니다.",
        });
      }
      if (isEnabledChange) {
        setToggleSaveStatus({
          state: "error",
          error: "네트워크 오류로 저장하지 못했습니다.",
        });
        onUpdateState(state);
      }
    }
  };

  // 단건 취소
  const handleCancelItem = async (queueId: string) => {
    if (!confirm("이 줍줍 대기열을 취소하시겠습니까?")) return;
    setLoading(true);
    try {
      const res = await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "cancel",
          queueId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        await fetchWaitingItems();
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] cancel error:", err);
    } finally {
      setLoading(false);
    }
  };

  // 전체 취소
  const handleCancelAll = async () => {
    if (!confirm("현재 대기 중인 모든 줍줍 대기열을 취소하시겠습니까?")) return;
    setLoading(true);
    try {
      const res = await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "cancel_all",
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setWaitingItems([]);
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] cancel all error:", err);
    } finally {
      setLoading(false);
    }
  };

  // 줍줍 대기열에 수동 추가
  const handleManualEnqueue = async () => {
    const sigName = manualSigName.trim() || "대표 줍줍 시그";
    const bonusAmount = Math.max(1000, parseInt(manualBonusAmount, 10) || 50000);

    setSubmittingManual(true);
    try {
      const res = await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "enqueue_manual",
          sigName,
          bonusAmount,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setManualSigName("");
        await fetchWaitingItems();
        alert(`[${sigName}] +${bonusAmount.toLocaleString()}점이 줍줍 대기열에 등록되었습니다!\n동일한 금액(시그 단가)의 시그를 쏘는 일반 멤버가 획득합니다.`);
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] manual enqueue error:", err);
    } finally {
      setSubmittingManual(false);
    }
  };

  const broadcastZubzubTabEvent = (payload: unknown) => {
    if (typeof window === "undefined" || !userId || typeof BroadcastChannel === "undefined") return;
    try {
      const bc = new BroadcastChannel(`din-zubzub:${userId}`);
      bc.postMessage(payload);
      bc.close();
    } catch {}
  };

  // 특정 멤버에게 줍줍 직접 수동 지급
  const handleManualDirectClaim = async () => {
    if (!manualTargetMemberId) {
      alert("줍줍을 지급받을 멤버를 선택해주세요.");
      return;
    }
    const targetMember = (state.members || []).find((m) => m.id === manualTargetMemberId);
    const memberName = targetMember?.name || "멤버";
    const sigName = manualSigName.trim() || "대표 줍줍 시그";
    const bonusAmount = Math.max(1000, parseInt(manualBonusAmount, 10) || 50000);

    if (!confirm(`[${memberName}] 멤버에게 [${sigName}] (+${bonusAmount.toLocaleString()}점) 줍줍 보너스를 즉시 지급하시겠습니까?`)) {
      return;
    }

    setSubmittingManual(true);
    try {
      const res = await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "claim_manual",
          memberId: manualTargetMemberId,
          sigName,
          bonusAmount,
        }),
      });
      const data = await res.json();
      if (data.ok && data.newState) {
        const awardedBonus = Number(data.contributionLog?.amount ?? bonusAmount * activeMultiplier);
        const claimEv: ZubzubClaimedEvent = {
          type: "zubzub_claimed",
          queueItem: {
            id: data.contributionLog?.zubzubQueueId || `zubzub_manual_claim_${Date.now()}`,
            userId,
            triggerDonationId: `manual_${Date.now()}`,
            sigName,
            bonusAmount,
            status: "CLAIMED",
            createdAt: Date.now(),
          },
          memberId: manualTargetMemberId,
          memberName,
          bonusAmount: awardedBonus,
          timestamp: Date.now(),
        };
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("zubzub_claimed", { detail: claimEv }));
        }
        broadcastZubzubTabEvent({ ...claimEv, userId });
        onUpdateState(data.newState);
        setManualSigName("");
        await fetchWaitingItems();
        alert(`[${memberName}] 멤버에게 +${awardedBonus.toLocaleString()}점 줍줍 보너스가 즉시 지급되었습니다.`);
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] manual claim error:", err);
    } finally {
      setSubmittingManual(false);
    }
  };

  // 이미 획득한 줍줍 보너스 회수/취소
  const handleRevertBonus = async (bonus: ZubzubBonusHistoryItem) => {
    const targetName = bonus.name || "줍줍 보너스";
    const targetAmount = Number(bonus.amount || 0).toLocaleString();
    if (!confirm(`[${targetName}] (+${targetAmount}점) 줍줍 보너스를 회수하고 해당 멤버의 기여도를 차감하시겠습니까?`)) {
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "revert_bonus",
          donorId: bonus.id,
          queueId: bonus.zubzubQueueId,
        }),
      });
      const data = await res.json();
      if (data.ok && data.newState) {
        onUpdateState(data.newState);
        await fetchWaitingItems();
        alert(`줍줍 보너스가 정상적으로 회수되었습니다.`);
      }
    } catch (err) {
      console.error("[ZubzubAdminPanel] revert error:", err);
    } finally {
      setLoading(false);
    }
  };

  // 줍줍 보너스는 기여도 로그에서만 조회하고, 구버전 후원 행도 회수 가능하도록 함께 표시한다.
  const zubzubBonusHistory: ZubzubBonusHistoryItem[] = [
    ...(state.contributionLogs || [])
      .filter((log) => log.isZubzubBonus)
      .map((log) => ({
        id: log.id,
        name: log.note || "대표 시그 줍줍",
        amount: Number(log.amount) || 0,
        memberId: log.memberId,
        zubzubQueueId: log.zubzubQueueId,
        at: Number(log.at) || 0,
      })),
    ...(state.donors || [])
      .filter((donor) => donor.isZubzubBonus || donor.id?.startsWith("zubzub_bonus_"))
      .map((donor) => ({
        id: donor.id,
        name: donor.message || donor.name || "대표 시그 줍줍",
        amount: Number(donor.amount) || 0,
        memberId: donor.memberId || "",
        zubzubQueueId: donor.zubzubQueueId,
        at: Number(donor.at) || 0,
      })),
  ];
  const recentZubzubDonors = Array.from(
    new Map(
      zubzubBonusHistory.map((item) => [item.zubzubQueueId || item.id, item] as const)
    ).values()
  )
    .sort((a, b) => a.at - b.at)
    .slice(-10)
    .reverse();

  const [testClaimActive, setTestClaimActive] = useState(false);
  const [previewClaimEvent, setPreviewClaimEvent] = useState<ZubzubClaimedEvent | null>(null);
  const clearPreviewClaimEvent = React.useCallback(() => {
    setPreviewClaimEvent(null);
    setTestClaimActive(false);
  }, []);

  // 테스트 줍줍 성공 알림 발동 (시뮬레이션)
  const triggerTestClaim = async () => {
    const sampleMember =
      (state.members || []).find((m) => m.id !== repId) ||
      (state.members && state.members[1]) ||
      (state.members && state.members[0]);
    const dummyClaim: ZubzubClaimedEvent = {
      type: "zubzub_claimed",
      queueItem: {
        id: `test_${Date.now()}`,
        userId,
        triggerDonationId: "test_trigger",
        sigName: "NO BATIDÃO",
        bonusAmount: 130000,
        status: "CLAIMED",
        createdAt: Date.now(),
      },
      memberId: sampleMember?.id || "m_test",
      memberName: sampleMember?.name || "진아",
      bonusAmount: 130000 * Math.max(0, activeMultiplier - 1),
      timestamp: Date.now(),
    };

    setTestClaimActive(true);
    setPreviewClaimEvent(dummyClaim);

    // 1. 브라우저 이벤트 및 동일 브라우저 탭(BroadcastChannel) 전파
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("zubzub_claimed", { detail: dummyClaim }));
    }
    broadcastZubzubTabEvent({ ...dummyClaim, userId });

    // 2. 서버 SSE + 최근 이벤트 KV/메모리 저장 (OBS 오버레이 및 폴링 연동)
    try {
      await fetch("/api/zubzub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          action: "test_claim",
          event: dummyClaim,
        }),
      });
    } catch {}
  };

  return (
    <div className="space-y-4 text-xs text-neutral-300">
      {/* 1. 상단 마스터 스위치 및 상태 배지 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-neutral-900/80 p-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-white">🎁 대표 시그 줍줍 엔진</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                settings.enabled
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  : settings.offMode === "queue_only"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "bg-neutral-800 text-neutral-400 border border-neutral-700"
              }`}
            >
              {settings.enabled
                ? "● 줍줍 활성화 (무제한 대기)"
                : settings.offMode === "queue_only"
                  ? "📥 OFF · 리스트만 쌓임"
                  : "○ 완전 OFF"}
            </span>
          </div>
          <p className="text-[11px] text-neutral-400">
            {settings.enabled
              ? <>대표에게 시그니처가 터지면 대기열에 적재되고, 다음 일반 멤버가 <b>동일한 시그(같은 후원금액)</b>를 쏘면 그 대기 건을 획득해 점수를 복제 지급합니다. (실정산 현금 0원, 랭킹 기여도만 반영)</>
              : settings.offMode === "queue_only"
                ? <>대표 시그가 터지면 <b>대기열 리스트에는 계속 쌓이지만</b>, 일반 멤버가 시그를 받아도 <b>자동 획득/기여도 지급은 보류</b>됩니다. (다시 ON 하면 쌓인 리스트부터 획득 가능)</>
                : <>완전 비활성화 상태입니다. 대표 시그 적재와 멤버 획득이 모두 중단됩니다.</>}
          </p>
        </div>

        <div className="flex flex-col items-end gap-1">
          <div className="inline-flex rounded-lg border border-white/10 bg-neutral-950/80 p-0.5 gap-0.5">
            <button
              type="button"
              disabled={toggleSaveStatus.state === "saving"}
              onClick={() => updateSettings({ enabled: true })}
              className={`rounded-md px-3 py-1.5 font-bold text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                settings.enabled
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-neutral-400 hover:text-white hover:bg-neutral-800"
              }`}
            >
              ● 줍줍 ON
            </button>
            <button
              type="button"
              disabled={toggleSaveStatus.state === "saving"}
              onClick={() => updateSettings({ enabled: false, offMode: "queue_only" })}
              className={`rounded-md px-3 py-1.5 font-bold text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                !settings.enabled && settings.offMode === "queue_only"
                  ? "bg-amber-600 text-white shadow-sm"
                  : "text-neutral-400 hover:text-white hover:bg-neutral-800"
              }`}
              title="대표 시그가 터지면 대기열 리스트에는 계속 쌓이고, 멤버 획득은 OFF 상태로 둡니다"
            >
              📥 리스트만 쌓임 (OFF)
            </button>
            <button
              type="button"
              disabled={toggleSaveStatus.state === "saving"}
              onClick={() => updateSettings({ enabled: false, offMode: "full_off" })}
              className={`rounded-md px-3 py-1.5 font-bold text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                !settings.enabled && settings.offMode !== "queue_only"
                  ? "bg-neutral-700 text-white shadow-sm"
                  : "text-neutral-400 hover:text-white hover:bg-neutral-800"
              }`}
              title="대기열 적재와 멤버 획득을 모두 완전히 끕니다"
            >
              ○ 완전 OFF
            </button>
          </div>
          {toggleSaveStatus.state === "saved" && (
            <span className="text-[10px] font-bold text-emerald-300">
              ✅{" "}
              {toggleSaveStatus.enabled
                ? "ON"
                : toggleSaveStatus.offMode === "queue_only"
                  ? "OFF (리스트만 쌓임)"
                  : "완전 OFF"}{" "}
              실시간 적용됨 · {toggleSaveStatus.at}
            </span>
          )}
          {toggleSaveStatus.state === "error" && (
            <span className="text-[10px] font-bold text-rose-300">
              ❌ 저장 실패 ({toggleSaveStatus.error})
            </span>
          )}
        </div>
      </div>

      {/* OBS 오버레이 연동 옵션 & 단독 URL 복사 */}
      <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-2.5 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-neutral-200">
            <span className="text-base">📺</span>
            <div>
              <div className="font-bold text-indigo-300">독립 분리형 줍줍 오버레이 (`/overlay/zubzub`)</div>
              <div className="text-[11px] text-neutral-400">
                OBS 브라우저 소스로 등록하여 원하는 위치에 줍줍 배너를 단독으로 띄울 수 있습니다.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5" title="배너 크기를 저장하고 OBS 오버레이에 실시간 반영합니다.">
              <span className="text-[11px] text-neutral-400">배너 크기</span>
              <input
                type="range"
                min="0.5"
                max="4"
                step="0.1"
                value={overlayScaleDraft}
                onChange={(e) => {
                  const nextScale = Number(e.target.value);
                  setOverlayScaleDraft(nextScale);
                  if (overlayScaleSaveTimer.current) clearTimeout(overlayScaleSaveTimer.current);
                  overlayScaleSaveTimer.current = setTimeout(
                    () => updateSettings({ overlayScale: nextScale }),
                    180
                  );
                }}
                className="w-24 accent-indigo-400"
              />
              <span className="w-9 text-[10px] text-neutral-300">{overlayScaleDraft.toFixed(1)}배</span>
            </label>
            <label className="flex items-center gap-1.5" title="대기 중인 줍줍 항목의 최대 표시 개수입니다.">
              <span className="text-[11px] text-neutral-400">최대 표시</span>
              <select
                value={maxVisibleItems}
                onChange={(e) => updateSettings({ maxVisibleItems: Number(e.target.value) })}
                className="rounded bg-neutral-900 border border-white/10 px-2 py-1 text-[11px] text-white"
              >
                {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => (
                  <option key={count} value={count}>{count}개</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                const origin = typeof window !== "undefined" ? window.location.origin : "";
                const url = `${origin}/overlay/zubzub?u=${encodeURIComponent(userId)}&host=obs`;
                navigator.clipboard.writeText(url);
                alert(`독립 줍줍 오버레이 실방송용 URL이 복사되었습니다:\n${url}\n\n* 크기와 표시 개수는 관리자 설정 변경 시 OBS에 실시간 반영됩니다.`);
              }}
              className="rounded bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-white font-bold text-[11px] shadow-sm flex items-center gap-1 cursor-pointer"
            >
              📋 실방송용 URL 복사
            </button>
            <button
              type="button"
              onClick={() => {
                const origin = typeof window !== "undefined" ? window.location.origin : "";
                const url = `${origin}/overlay/zubzub?u=${encodeURIComponent(userId)}&host=obs&demo=1`;
                navigator.clipboard.writeText(url);
                alert(`OBS 미리보기 URL이 복사되었습니다:\n${url}\n\n* 미리보기에서 위치를 확인하고, 크기는 관리자 설정에서 실시간 조절할 수 있습니다.`);
              }}
              className="rounded bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-white font-bold text-[11px] shadow-sm flex items-center gap-1 cursor-pointer"
            >
              👁️ OBS 위치 조절용 미리보기 URL 복사
            </button>
            <a
              href={`/overlay/zubzub?u=${encodeURIComponent(userId)}&host=obs&demo=1`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1.5 text-neutral-300 border border-white/10 text-[11px] font-medium"
            >
              ↗️ 미리보기 열기
            </a>
          </div>
        </div>

        {/* 항상 줍줍 대기 뱃지 표시 토글 + 우측 엑셀표 하단 통합 표시 */}
        <div className="pt-2 border-t border-white/5 space-y-2">
          <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              className="rounded bg-neutral-900 border-white/20 text-indigo-500 focus:ring-0"
              checked={Boolean(settings.embedInMainOverlay)}
              onChange={(e) => updateSettings({ embedInMainOverlay: e.target.checked })}
            />
            <span className="font-semibold text-white">📊 우측 엑셀표 하단에 대표 줍줍 함께 표시</span>
            <span className="text-neutral-500 text-[10px]">(체크 시 메인 오버레이 엑셀표 바로 아래에 줍줍 배너가 자동으로 붙습니다)</span>
          </label>

          <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              className="rounded bg-neutral-900 border-white/20 text-amber-500 focus:ring-0"
              checked={settings.alwaysShowWaiting !== false}
              onChange={(e) => updateSettings({ alwaysShowWaiting: e.target.checked })}
            />
            <span className="font-semibold text-white">🎁 줍줍 대기 뱃지 항상 표시</span>
            <span className="text-neutral-500 text-[10px]">(대기 중인 시그가 없을 때도 방송에 '🎁 대표 줍줍 : 대기 없음' 뱃지를 항상 유지합니다)</span>
          </label>
        </div>

        {/* 대표 줍줍 레이아웃 테마 선택 */}
        <div className="pt-2.5 border-t border-white/5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-white">🎨 우측 엑셀표 하단 / 대표 줍줍 레이아웃 테마</span>
              <span className="ml-2 text-neutral-400 text-[10px]">
                (선택 즉시 OBS 오버레이에 실시간 반영됩니다)
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {ZUBZUB_LAYOUT_THEME_OPTIONS.map((opt) => {
              const activeTheme: ZubzubLayoutTheme = settings.layoutTheme || "pill";
              const isSelected = activeTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSettings({ layoutTheme: opt.id })}
                  className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition cursor-pointer ${
                    isSelected
                      ? "border-cyan-400 bg-cyan-950/40 ring-1 ring-cyan-400/50 shadow-[0_0_14px_rgba(34,211,238,0.2)]"
                      : "border-white/10 bg-neutral-900/70 hover:bg-neutral-800/80 hover:border-white/20"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className={`text-xs font-bold ${isSelected ? "text-cyan-300" : "text-white"}`}>
                      {opt.label}
                    </span>
                    {isSelected && (
                      <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-black text-cyan-200">
                        적용중
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-neutral-400 leading-snug">{opt.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 줍줍 배율 조절 및 기여도 지급 설정 */}
        <div className="pt-2.5 border-t border-white/5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-white">🔥 줍줍 기여도 배율 설정</span>
              {(() => {
                const activeMult = Math.max(
                  1,
                  Math.min(10, Math.round(Number(settings.multiplier) || (settings.doubleContribution === false ? 1 : 2)))
                );
                return (
                  <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                    현재 적용: {activeMult}배
                  </span>
                );
              })()}
              {multiplierSaveStatus.state === "saving" && (
                <span className="rounded-full border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                  서버 저장 중… ({multiplierSaveStatus.multiplier}배)
                </span>
              )}
              {multiplierSaveStatus.state === "saved" && (
                <span className="rounded-full border border-emerald-400/60 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                  ✅ {multiplierSaveStatus.multiplier}배 실시간 적용됨 · {multiplierSaveStatus.at}
                </span>
              )}
              {multiplierSaveStatus.state === "error" && (
                <span className="rounded-full border border-rose-400/60 bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                  ❌ 저장 실패 ({multiplierSaveStatus.error})
                </span>
              )}
              <span className="text-neutral-400 text-[10px]">
                (대표 시그 줍줍 시 획득 멤버에게 지급되는 총 기여도 배율)
              </span>
            </div>
            {/* 배율 프리셋 버튼 및 직접 입력 */}
            <div className="flex items-center gap-1.5">
              {[
                { label: "1배 (기본)", val: 1 },
                { label: "2배 (기본추천)", val: 2 },
                { label: "3배", val: 3 },
                { label: "4배", val: 4 },
                { label: "5배", val: 5 },
              ].map((p) => {
                const currentMult = Math.max(1, Math.min(10, Math.round(Number(settings.multiplier) || (settings.doubleContribution === false ? 1 : 2))));
                const isSelected = currentMult === p.val;
                return (
                  <button
                    key={`mult-btn-${p.val}`}
                    type="button"
                    onClick={() => updateSettings({ multiplier: p.val, doubleContribution: p.val > 1 })}
                    className={`px-2.5 py-1 rounded text-xs font-bold transition cursor-pointer ${
                      isSelected
                        ? "bg-amber-500 text-black shadow font-black"
                        : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white border border-white/10"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
              <div className="flex items-center gap-1 ml-1">
                <input
                  type="number"
                  min="1"
                  max="10"
                  step="1"
                  value={multiplierDraft}
                  onChange={(e) => setMultiplierDraft(e.target.value)}
                  onBlur={commitMultiplierDraft}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-14 px-2 py-0.5 rounded bg-neutral-900 border border-white/20 text-center font-bold text-amber-300 focus:outline-none focus:border-amber-400"
                />
                <span className="text-neutral-400 font-bold text-xs">배</span>
                <button
                  type="button"
                  onClick={commitMultiplierDraft}
                  className="rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 px-2 py-0.5 text-[11px] font-bold text-amber-200 transition cursor-pointer"
                >
                  적용
                </button>
              </div>
            </div>
          </div>

          {/* 배율 계산식 실시간 친절 안내 */}
          {(() => {
            const currentMult = Math.max(1, Math.min(10, Math.round(Number(settings.multiplier) || (settings.doubleContribution === false ? 1 : 2))));
            const sampleBase = 50000;
            const sampleBonus = sampleBase * Math.max(0, currentMult - 1);
            const sampleTotal = sampleBase * currentMult;
            return (
              <div className="p-2 rounded-lg bg-black/40 border border-amber-500/20 text-[11px] text-neutral-300 flex items-center justify-between">
                <span>
                  💡 <strong>예시 (50,000원 시그 줍줍 시):</strong> 본인 후원 50,000점 (1배) + 줍줍 보너스 {sampleBonus.toLocaleString()}점 ({currentMult - 1}배) = <strong className="text-amber-300 text-xs">총 {sampleTotal.toLocaleString()}점 ({currentMult}배)</strong> 기여도 적립
                </span>
                <span className="text-[10px] text-neutral-400 whitespace-nowrap ml-2">
                  * 3배로 튀지 않고 정확히 <b>{currentMult}배</b>만 증가합니다
                </span>
              </div>
            );
          })()}
        </div>

        {/* 퐁당퐁당 기여도 반영 여부 토글 */}
        <div className="pt-2 border-t border-white/5 space-y-2">
          <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              className="rounded bg-neutral-900 border-white/20 text-amber-500 focus:ring-0"
              checked={settings.applyContributionToPongdang !== false}
              onChange={(e) => updateSettings({ applyContributionToPongdang: e.target.checked })}
            />
            <span className="font-semibold text-white">🎪 퐁당퐁당(777데이) 기여도에도 줍줍 반영</span>
            <span className="text-neutral-500 text-[10px]">(끄면 퐁당퐁당 엑셀표 기여도에서 줍줍 보너스 점수가 제외됩니다)</span>
          </label>

          {/* 퐁당퐁당 배율 적용 여부 토글 */}
          {settings.applyContributionToPongdang !== false && (
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer pl-6">
              <input
                type="checkbox"
                className="rounded bg-neutral-900 border-white/20 text-amber-500 focus:ring-0"
                checked={settings.applyDoubleContributionToPongdang !== false}
                onChange={(e) => updateSettings({ applyDoubleContributionToPongdang: e.target.checked })}
              />
              <span className="font-semibold text-amber-200">
                🎪 퐁당퐁당 엑셀표에도 {Math.max(1, Math.min(10, Math.round(Number(settings.multiplier) || (settings.doubleContribution === false ? 1 : 2))))}배 보너스 적용
              </span>
              <span className="text-neutral-400 text-[10px]">
                (체크 시 퐁당퐁당에서도 {Math.max(1, Math.min(10, Math.round(Number(settings.multiplier) || (settings.doubleContribution === false ? 1 : 2))))}배, 체크 해제 시 기본 1배만 적용됩니다)
              </span>
            </label>
          )}
        </div>
      </div>

      {/* 💡 초간결 1줄 디자인 미리보기 & 테스트 */}
      <div className="rounded-lg border border-amber-500/25 bg-neutral-900/60 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-bold text-xs text-amber-300 flex items-center gap-1.5">
            <span>✨</span> 간결한 줍줍 오버레이 표시 미리보기 (초간결 1줄 디자인)
          </span>
          <button
            type="button"
            onClick={triggerTestClaim}
            className="rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-2.5 py-1 text-[11px] font-bold text-amber-200 transition flex items-center gap-1 cursor-pointer"
            title="방송 화면 및 오버레이에 4초간 줍줍 성공 알림을 시뮬레이션합니다"
          >
            <span>🎉</span> {testClaimActive ? "성공 연출 재생 중 (4초)" : "테스트 성공 알림 발동"}
          </button>
        </div>
        {previewClaimEvent && (
          <div className="rounded-lg border border-emerald-400/35 bg-black/75 p-3 overflow-visible">
            <div className="mb-1.5 flex items-center justify-between text-[10px] text-emerald-300 font-semibold">
              <span>✨ 실시간 성공 연출 미리보기 (적용 중인 테마: {ZUBZUB_LAYOUT_THEME_OPTIONS.find((t) => t.id === (settings.layoutTheme || "pill"))?.label || "기본"})</span>
              <span className="text-neutral-400">OBS 오버레이 동시 전송됨</span>
            </div>
            <ZubzubOverlayBanner
              embedded
              waitingItems={waitingItems}
              claimedEvent={previewClaimEvent}
              onClearClaimedEvent={clearPreviewClaimEvent}
              layoutTheme={settings.layoutTheme || "pill"}
              alwaysShowWaiting={settings.alwaysShowWaiting !== false}
              align="left"
              multiplier={activeMultiplier}
            />
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
          {(() => {
            const multBadgeClass =
              activeMultiplier >= 3
                ? "border-rose-400/70 bg-rose-500/25 text-rose-200"
                : activeMultiplier === 2
                  ? "border-amber-400/70 bg-amber-500/25 text-amber-200"
                  : "border-white/25 bg-white/10 text-neutral-200";
            const sampleBonus = 130000 * Math.max(0, activeMultiplier - 1);
            return (
              <>
                <div className="rounded border border-white/5 bg-black/60 p-2 space-y-1">
                  <div className="text-[10px] font-bold text-neutral-400">시그 대기 중 화면</div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-neutral-950/85 px-3 py-1 shadow-sm">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-500/20 text-[10px]">🎁</span>
                    <span className="text-[10px] font-bold text-amber-300">대표 줍줍 :</span>
                    <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-black leading-none ${multBadgeClass}`}>
                      {activeMultiplier}배
                    </span>
                    <span className="text-[11px] font-bold text-white">[NO BATIDÃO]</span>
                    <span className="font-mono text-[11px] font-black text-emerald-400">+{sampleBonus.toLocaleString()}</span>
                  </div>
                </div>
                <div className="rounded border border-white/5 bg-black/60 p-2 space-y-1">
                  <div className="text-[10px] font-bold text-neutral-400">대기 없을 때 (항상 표시)</div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-neutral-950/80 px-3 py-1 shadow-sm">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-500/15 text-[10px]">🎁</span>
                    <span className="text-[10px] font-bold text-amber-300/90">대표 줍줍 :</span>
                    <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-black leading-none ${multBadgeClass}`}>
                      {activeMultiplier}배
                    </span>
                    <span className="text-[11px] font-semibold text-neutral-400">대기 없음</span>
                  </div>
                </div>
                <div className="rounded border border-white/5 bg-black/60 p-2 space-y-1">
                  <div className="text-[10px] font-bold text-neutral-400">성공 알림 화면 (4초)</div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-neutral-950/90 px-3 py-1 shadow-sm">
                    <span className="text-xs">🎉</span>
                    <span className="text-[11px] font-black text-amber-300">진아</span>
                    <span className="text-[11px] font-bold text-white">줍줍 성공!</span>
                    <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-black leading-none ${multBadgeClass}`}>
                      {activeMultiplier}배
                    </span>
                    <span className="text-[10px] font-bold text-neutral-300">[NO BATIDÃO]</span>
                    <span className="font-mono text-[11px] font-black text-emerald-400">+{sampleBonus.toLocaleString()}</span>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* 2. 세부 설정 그리드 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-lg border border-white/10 bg-neutral-950/40 p-3">
        {/* 대표 멤버 선택 */}
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-neutral-400">
            👑 발동 기준 대표 멤버
          </label>
          <select
            className="w-full rounded bg-neutral-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
            value={settings.representativeMemberId || ""}
            onChange={(e) =>
              updateSettings({
                representativeMemberId: e.target.value || undefined,
              })
            }
          >
            <option value="">자동 판정 ({autoRep ? `${autoRep.name} 대표` : "대표 없음"})</option>
            {(state.members || []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} {m.id === autoRep?.id ? "(직급 대표)" : ""}
              </option>
            ))}
          </select>
        </div>

        {/* 발동 조건 안내 (등록된 시그 단가 일치 & 대표 시그만 반영) */}
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-neutral-400">
            🎯 자동 발동 조건
          </label>
          <div className="w-full rounded bg-neutral-900/70 border border-emerald-500/30 px-2.5 py-1.5 text-xs text-emerald-300">
            {(() => {
              const prices = (state.sigInventory || [])
                .filter((s) => !s.isRandomSig && !hasRandomSigKeyword(s.name))
                .map((s) => Math.round(Number(s.price) || 0))
                .filter((p) => p > 0);
              const minInv = prices.length > 0 ? Math.min(...prices) : 0;
              return minInv > 0
                ? `대표(${repName}) 시그만 반영 · 최소 시그 ${minInv.toLocaleString()}원 (미만 일반 텍스트 제외)`
                : `대표(${repName})에게 등록된 시그가 터진 경우만 반영`;
            })()}
          </div>
        </div>

        {/* 우선순위 모드 */}
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-neutral-400">
            ⚡ 줍줍 배정 우선순위
          </label>
          <select
            className="w-full rounded bg-neutral-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
            value={settings.priorityMode || "fifo"}
            onChange={(e) =>
              updateSettings({
                priorityMode: e.target.value === "highest" ? "highest" : "fifo",
              })
            }
          >
            <option value="fifo">선착순 (먼저 터진 멤버 시그 우선)</option>
            <option value="highest">금액 우선 (동시 유입 시 고액 시그 우선)</option>
          </select>
        </div>
      </div>

      {/* 3. 줍줍 수동 추가 및 멤버 직접 지급 카드 */}
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-300">
            <span>✨</span>
            <span>줍줍 수동 추가 및 멤버 직접 지급</span>
          </div>
          <span className="text-[10px] text-neutral-400">
            대표 후원 없이도 대기열을 바로 생성하거나, 특정 멤버에게 보너스를 즉시 줄 수 있습니다.
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
          {/* 시그니처 이름 (직접 입력 또는 인벤토리 선택) */}
          <div className="md:col-span-4 space-y-1">
            <label className="text-[10px] font-semibold text-neutral-300 flex justify-between">
              <span>시그니처명</span>
              {(state.sigInventory || []).length > 0 && (
                <span className="text-[10px] text-emerald-400 font-normal">인벤토리 연동 가능</span>
              )}
            </label>
            <div className="flex gap-1">
              <input
                type="text"
                list="zubzub-sig-inventory-list"
                value={manualSigName}
                onChange={(e) => {
                  const val = e.target.value;
                  setManualSigName(val);
                  const matched = (state.sigInventory || []).find((s) => s.name === val);
                  if (matched && matched.price) {
                    setManualBonusAmount(String(matched.price));
                  }
                }}
                placeholder="예: NO BATIDÃO / 시그A"
                className="w-full rounded bg-neutral-900 border border-white/10 px-2 py-1.5 text-xs text-white placeholder-neutral-500"
              />
              <datalist id="zubzub-sig-inventory-list">
                {(state.sigInventory || []).map((s, idx) => (
                  <option key={`${s.name}_${idx}`} value={s.name}>
                    {Number(s.price || 0).toLocaleString()}원
                  </option>
                ))}
              </datalist>
            </div>
          </div>

          {/* 보너스 점수 (금액) */}
          <div className="md:col-span-3 space-y-1">
            <label className="text-[10px] font-semibold text-neutral-300">
              보너스 점수 (금액)
            </label>
            <input
              type="number"
              step="10000"
              value={manualBonusAmount}
              onChange={(e) => setManualBonusAmount(e.target.value)}
              placeholder="50000"
              className="w-full rounded bg-neutral-900 border border-white/10 px-2 py-1.5 text-xs text-white"
            />
          </div>

          {/* 직접 지급 대상 멤버 (선택 사항) */}
          <div className="md:col-span-5 space-y-1">
            <label className="text-[10px] font-semibold text-neutral-300">
              실행 방식 선택
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submittingManual}
                onClick={handleManualEnqueue}
                className="flex-1 rounded bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition disabled:opacity-50 cursor-pointer"
                title="동일한 금액(시그 단가)의 시그를 쏘는 일반 멤버가 가져갈 수 있도록 줍줍 대기열에 추가합니다"
              >
                ➕ 대기열에 추가
              </button>

              <div className="flex items-center gap-1">
                <select
                  value={manualTargetMemberId}
                  onChange={(e) => setManualTargetMemberId(e.target.value)}
                  className="rounded bg-neutral-900 border border-white/10 px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="">멤버 선택(직접 지급)</option>
                  {(state.members || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={submittingManual || !manualTargetMemberId}
                  onClick={handleManualDirectClaim}
                  className="rounded bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm transition disabled:opacity-50 cursor-pointer"
                  title="선택한 멤버에게 줍줍 보너스를 즉시 지급합니다"
                >
                  🎁 즉시 지급
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. 실시간 대기 큐 모니터링 카드 */}
      <div className="rounded-lg border border-indigo-500/20 bg-indigo-950/10 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-indigo-300">
              🚨 현재 대기 중인 대표 시그 ({waitingItems.length}건)
            </span>
            {waitingItems.length > 0 && (
              <span className="animate-pulse rounded-full bg-rose-500/20 border border-rose-500/40 px-2 py-0.5 text-[10px] text-rose-300 font-bold">
                선착순 줍줍 진행 중!
              </span>
            )}
          </div>
          {waitingItems.length > 0 && (
            <button
              type="button"
              disabled={loading}
              onClick={handleCancelAll}
              className="rounded bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-300 transition-colors"
            >
              대기열 전체 비우기
            </button>
          )}
        </div>

        {waitingItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/10 bg-neutral-900/40 p-4 text-center text-xs text-neutral-500">
            현재 대기 중인 대표 시그가 없습니다.
            <br />
            대표({repName})에게 시그니처가 터지면 금액과 무관하게 자동으로 여기에 적재됩니다.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {waitingItems.map((item, idx) => {
              const itemMult =
                item.multiplier != null && Number.isFinite(Number(item.multiplier))
                  ? Math.max(1, Math.min(10, Math.round(Number(item.multiplier))))
                  : activeMultiplier;
              return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-indigo-500/30 bg-neutral-900/90 p-2.5 shadow-sm"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-indigo-600/30 text-indigo-300 font-black text-xs">
                    #{idx + 1}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-bold text-xs text-white">
                      {item.sigName}
                    </div>
                    <div className="text-[11px] font-semibold text-amber-400">
                      {itemMult}배 적용 · 보너스 +{(item.bonusAmount * Math.max(0, itemMult - 1)).toLocaleString()}점 (총 {(item.bonusAmount * itemMult).toLocaleString()}점)
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleCancelItem(item.id)}
                  className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1 text-[11px] text-neutral-300 border border-white/10 flex-shrink-0"
                >
                  취소
                </button>
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. 최근 줍줍 성공 이력 */}
      {recentZubzubDonors.length > 0 && (
        <div className="rounded-lg border border-white/10 bg-neutral-900/40 p-3 space-y-2">
          <div className="font-semibold text-xs text-neutral-300 flex items-center justify-between">
            <span>🎉 최근 줍줍 성공 내역</span>
            <span className="text-[10px] text-neutral-500">최근 {recentZubzubDonors.length}건</span>
          </div>

          <div className="divide-y divide-white/5">
            {recentZubzubDonors.map((d) => {
              const m = (state.members || []).find((mem) => mem.id === d.memberId);
              return (
                <div key={d.id} className="py-1.5 flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-emerald-400">[{m?.name || "멤버"}]</span>
                    <span className="text-neutral-200">{d.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="font-mono text-amber-300 font-semibold">
                      +{d.amount.toLocaleString()}점
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleRevertBonus(d)}
                      className="rounded bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/30 px-2 py-0.5 text-[10px] text-rose-300 transition-colors cursor-pointer"
                      title="이 줍줍 보너스를 회수하고 해당 멤버의 기여도를 차감합니다"
                    >
                      회수/삭제
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useEffect, useMemo, useState } from "react";
import { showAppToast } from "@/lib/app-toast";
import {
  canFireNansaBurst,
  getNansaDayEligibleMembers,
  isMemberNansaTtsEnabled,
  NANSA_OVERLAY_THEMES,
  NANSA_RANDOM_TTS_VOICE_ID,
  normalizeNansaDayLedger,
  normalizeNansaDayOverlayTheme,
  normalizeNansaDayState,
} from "@/lib/nansa-day";
import { pickPlayfulTypecastVoices, type TypecastVoiceItem } from "@/lib/nansa-day-tts";
import type { AppState, NansaDaySettings } from "@/types";

type Props = {
  state: AppState;
  userId: string;
  onSyncState?: (next: AppState) => void;
};

export function NansaDayAdminPanel({ state, userId, onSyncState }: Props) {
  const nansa = useMemo(() => normalizeNansaDayState(state.nansaDay), [state.nansaDay]);
  const settings = nansa.settings;
  const eligibleMembers = useMemo(() => getNansaDayEligibleMembers(state), [state]);

  const [busy, setBusy] = useState(false);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const apiChainRef = React.useRef<Promise<void>>(Promise.resolve());
  const [manualInputs, setManualInputs] = useState<Record<string, string>>({});
  const [manualPrizeInputs, setManualPrizeInputs] = useState<Record<string, string>>({});
  const [manualPenaltyInputs, setManualPenaltyInputs] = useState<Record<string, string>>({});
  const [unitDraft, setUnitDraft] = useState(String(settings.accumulateUnitWon));
  const [prizeDraft, setPrizeDraft] = useState(String(settings.prizePerBulletWon));
  const [penaltyDraft, setPenaltyDraft] = useState(String(settings.penaltyPerBulletWon));
  const [voices, setVoices] = useState<TypecastVoiceItem[]>([]);
  const [typecastConfigured, setTypecastConfigured] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState("");
  const [ttsPreviewBusy, setTtsPreviewBusy] = useState(false);
  const [sfxUploading, setSfxUploading] = useState(false);

  const handleSfxFileUpload = async (file: File | null) => {
    if (!file || !userId) return;
    setSfxUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/upload/nansa-sfx?u=${encodeURIComponent(userId)}`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.url) {
        showAppToast(data?.error || "효과음 업로드 실패", { variant: "error", durationMs: 3200 });
        return;
      }
      updateSettings(
        {
          sfxUrl: String(data.url),
          sfxName: String(data.name || file.name || "커스텀 효과음"),
          sfxEnabled: true,
        },
        `효과음 등록 완료: ${String(data.name || file.name)}`
      );
    } catch {
      showAppToast("효과음 업로드 중 네트워크 오류", { variant: "error", durationMs: 3000 });
    } finally {
      setSfxUploading(false);
    }
  };

  const previewSfxSound = () => {
    const volPct = Math.max(0, Math.min(200, Number(settings.sfxVolume ?? 80)));
    if (settings.sfxUrl) {
      try {
        const audio = new Audio(settings.sfxUrl);
        audio.volume = Math.max(0, Math.min(1, volPct / 100));
        void audio.play().catch(() => {
          showAppToast("효과음 재생에 실패했습니다.", { variant: "error", durationMs: 2500 });
        });
      } catch {
        showAppToast("효과음 재생에 실패했습니다.", { variant: "error", durationMs: 2500 });
      }
      return;
    }
    showAppToast("업로드된 효과음이 없어 기본 내장 총성이 사용됩니다.", {
      variant: "info",
      durationMs: 2500,
    });
  };

  useEffect(() => {
    setUnitDraft(String(settings.accumulateUnitWon));
  }, [settings.accumulateUnitWon]);

  useEffect(() => {
    setPrizeDraft(String(settings.prizePerBulletWon));
  }, [settings.prizePerBulletWon]);

  useEffect(() => {
    setPenaltyDraft(String(settings.penaltyPerBulletWon));
  }, [settings.penaltyPerBulletWon]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/nansa-day/tts?language=kor")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setTypecastConfigured(Boolean(data.configured));
        if (Array.isArray(data.voices)) setVoices(data.voices);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredVoices = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    if (!q) return voices;
    return voices.filter(
      (v) => v.name.toLowerCase().includes(q) || v.voiceId.toLowerCase().includes(q)
    );
  }, [voices, voiceSearch]);

  const previewTypecastVoice = async () => {
    const rawVid = String(settings.ttsVoiceId || "").trim();
    const vid =
      rawVid === NANSA_RANDOM_TTS_VOICE_ID && voices.length > 0
        ? voices[Math.floor(Math.random() * voices.length)]!.voiceId
        : rawVid;
    if (!vid || vid === NANSA_RANDOM_TTS_VOICE_ID) {
      showAppToast("먼저 Typecast 목소리를 선택해 주세요.", { variant: "info" });
      return;
    }
    setTtsPreviewBusy(true);
    try {
      const res = await fetch("/api/nansa-day/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "익명이 멤버에게 발사! 벌금 2만원!",
          voiceId: vid,
          volume: settings.ttsVolume ?? 80,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        showAppToast(err?.error || "Typecast TTS 테스트 실패", { variant: "error" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      audio.onerror = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch {
      showAppToast("TTS 재생에 실패했습니다.", { variant: "error" });
    } finally {
      setTtsPreviewBusy(false);
    }
  };

  const copyAllMemberLinks = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const lines = eligibleMembers.map(
      (m) => `${m.name}: ${origin}/nansa-day/member?u=${encodeURIComponent(userId)}&m=${encodeURIComponent(m.id)}`
    );
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showAppToast(`멤버 ${eligibleMembers.length}명의 발사 링크가 복사되었습니다.`, { variant: "success" });
    } catch {
      showAppToast("클립보드 복사 실패", { variant: "error" });
    }
  };

  const callNansaApi = (payload: Record<string, unknown>, successMsg?: string) => {
    if (!userId) return Promise.resolve();
    const run = async () => {
      setBusy(true);
      try {
        const res = await fetch("/api/nansa-day", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, ...payload }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          showAppToast(data?.error || "난사데이 요청 실패", { variant: "error" });
          return;
        }
        if (data.nansaDay && onSyncState) {
          onSyncState({
            ...stateRef.current,
            nansaDay: data.nansaDay,
            updatedAt: Date.now(),
          });
        }
        if (successMsg) showAppToast(successMsg, { variant: "success", durationMs: 2200 });
      } catch {
        showAppToast("난사데이 통신 오류", { variant: "error" });
      } finally {
        setBusy(false);
      }
    };
    const next = apiChainRef.current.then(run, run);
    apiChainRef.current = next;
    return next;
  };

  const updateSettings = (patch: Partial<NansaDaySettings>, msg?: string) => {
    void callNansaApi({ action: "update_settings", settings: patch }, msg);
  };

  const grantManual = (memberId: string, count: number, note?: string) => {
    if (!count) return;
    void callNansaApi(
      { action: "manual_grant", memberId, count, note: note || "관리자 수동 조정" },
      count > 0 ? `총알 +${count}발 추가됨` : `총알 ${count}발 차감됨`
    );
  };

  const adjustManualReward = (
    memberId: string,
    delta: { prizeDeltaWon?: number; penaltyDeltaWon?: number }
  ) => {
    const prizeDelta = Math.trunc(Number(delta.prizeDeltaWon) || 0);
    const penaltyDelta = Math.trunc(Number(delta.penaltyDeltaWon) || 0);
    if (prizeDelta === 0 && penaltyDelta === 0) return;
    const parts: string[] = [];
    if (prizeDelta !== 0) {
      parts.push(`상금 ${prizeDelta > 0 ? "+" : ""}${prizeDelta.toLocaleString("ko-KR")}원`);
    }
    if (penaltyDelta !== 0) {
      parts.push(`벌금 ${penaltyDelta > 0 ? "+" : ""}${penaltyDelta.toLocaleString("ko-KR")}원`);
    }
    void callNansaApi(
      { action: "manual_reward", memberId, prizeDeltaWon: prizeDelta, penaltyDeltaWon: penaltyDelta },
      `${parts.join(" · ")} 반영됨`
    );
  };

  const copyUrl = async (path: string, label: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const abs = `${origin}${path}`;
    try {
      await navigator.clipboard.writeText(abs);
      showAppToast(`${label} 복사됨`, { variant: "success", durationMs: 2000 });
    } catch {
      showAppToast(abs, { variant: "info", durationMs: 4000 });
    }
  };

  const recommendedVoices = useMemo(() => pickPlayfulTypecastVoices(voices, 10), [voices]);
  const recommendedVoiceIdSet = useMemo(
    () => new Set(recommendedVoices.map((v) => v.voiceId)),
    [recommendedVoices]
  );
  const otherVoices = useMemo(
    () => voices.filter((v) => !recommendedVoiceIdSet.has(v.voiceId)),
    [voices, recommendedVoiceIdSet]
  );

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of state.members || []) {
      if (m?.id) map.set(m.id, m.name);
    }
    return map;
  }, [state.members]);

  const totalBullets = useMemo(
    () =>
      eligibleMembers.reduce(
        (acc, m) => acc + normalizeNansaDayLedger(nansa.memberStats[m.id]).bullets,
        0
      ),
    [eligibleMembers, nansa.memberStats]
  );
  const totalPrize = useMemo(
    () =>
      eligibleMembers.reduce(
        (acc, m) => acc + normalizeNansaDayLedger(nansa.memberStats[m.id]).prizeWon,
        0
      ),
    [eligibleMembers, nansa.memberStats]
  );
  const totalPenalty = useMemo(
    () =>
      eligibleMembers.reduce(
        (acc, m) => acc + normalizeNansaDayLedger(nansa.memberStats[m.id]).penaltyWon,
        0
      ),
    [eligibleMembers, nansa.memberStats]
  );

  const copyExcelCsv = async () => {
    const header = "이름\t총알갯수\t상금\t벌금";
    const lines = eligibleMembers.map((m) => {
      const l = normalizeNansaDayLedger(nansa.memberStats[m.id]);
      const penaltyStr = l.penaltyWon > 0 ? `-${l.penaltyWon}` : "0";
      return `${m.name}\t${l.bullets}\t${l.prizeWon}\t${penaltyStr}`;
    });
    try {
      await navigator.clipboard.writeText([header, ...lines].join("\n"));
      showAppToast("엑셀 붙여넣기용 표(이름·총알갯수·상금·벌금)가 복사되었습니다.", { variant: "success" });
    } catch {
      showAppToast("클립보드 복사 실패", { variant: "error" });
    }
  };

  const overlayUrl = `/overlay/nansa-day?u=${encodeURIComponent(userId)}&host=obs`;
  const boardOverlayUrl = `/overlay/nansa-day-board?u=${encodeURIComponent(userId)}&host=obs`;
  const memberInputAllowed = settings.memberInputEnabled !== false;
  const currentRound = Math.max(1, Number(nansa.currentRound) || 1);
  const roundLogs = nansa.roundLogs || [];
  const playedMembers = eligibleMembers.filter(
    (m) => (normalizeNansaDayLedger(nansa.memberStats[m.id]).roundFiredCount || 0) >= 1
  );
  const pendingMembers = eligibleMembers.filter(
    (m) => (normalizeNansaDayLedger(nansa.memberStats[m.id]).roundFiredCount || 0) < 1
  );
  const allPlayedThisRound = eligibleMembers.length > 0 && pendingMembers.length === 0;

  const countFromAt = Math.max(
    Number(settings.resetAt || 0),
    Number(settings.enabledAt || 0)
  );
  const countFromLabel =
    countFromAt > 0
      ? new Date(countFromAt).toLocaleString("ko-KR", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      : null;
  const countFromReason =
    settings.resetAt && settings.resetAt >= (settings.enabledAt || 0)
      ? "초기화 이후"
      : settings.enabledAt
      ? "활성화 이후"
      : "활성화 상태의 신규 후원";

  return (
    <div className="space-y-4 text-xs text-neutral-200">
      {/* 상단 상태 & 마스터 스위치 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-950/20 p-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-rose-100">🔫 난사데이 (총알 · 익명 발사 · 상벌금)</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                settings.enabled
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                  : "bg-neutral-800 text-neutral-400 border border-white/10"
              }`}
            >
              {settings.enabled ? "● 활성화됨" : "○ 비활성화"}
            </span>
          </div>
          <p className="text-[11px] text-neutral-400">
            후원 {(settings.accumulateUnitWon / 10000).toLocaleString()}만원 누적마다 1발 장전 + toona 룰렛 총알 합산 · 보유 5의 배수일 때 연발 가능 · 대표는 총알/피격 제외
          </p>
          <p className="text-[11px]">
            {settings.enabled ? (
              <span className="text-amber-200 font-semibold">
                ⏱️ 후원 책정 시점:{" "}
                {countFromLabel ? `${countFromLabel} (${countFromReason})` : "활성화 시점 기록 없음 (신규 유입 후원부터 자동 적립)"}
                {" · "}
                <span className="text-neutral-400 font-normal">이전 후원은 소급 적용되지 않음</span>
              </span>
            ) : (
              <span className="text-neutral-400">
                ⏱️ 후원 책정 시점: <strong className="text-neutral-300">대기 중</strong> (난사데이 OFF 상태에서는 후원이 총알로 적립되지 않습니다)
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/admin/nansa-day?u=${encodeURIComponent(userId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded border border-indigo-400/40 bg-indigo-950/60 hover:bg-indigo-900/60 px-3 py-1.5 text-xs font-bold text-indigo-200"
          >
            📊 별도 창으로 열기 ↗
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              updateSettings(
                { memberInputEnabled: !memberInputAllowed },
                memberInputAllowed
                  ? "🔒 플레이어 발사 입력 불가(잠금) 상태로 전환됨"
                  : "🔓 플레이어 발사 입력 가능 상태로 전환됨"
              )
            }
            className={`rounded px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ${
              memberInputAllowed
                ? "bg-sky-600 hover:bg-sky-500 text-white"
                : "bg-neutral-800 hover:bg-neutral-700 text-sky-200 border border-sky-500/40"
            }`}
          >
            {memberInputAllowed ? "🔓 플레이어 입력 가능" : "🔒 플레이어 입력 불가"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              updateSettings(
                { overlayPaused: !settings.overlayPaused },
                !settings.overlayPaused
                  ? "⏸️ 오버레이 일시정지됨 (Pause 중 발현 안됨)"
                  : "▶️ 오버레이 송출 재개됨"
              )
            }
            className={`rounded px-3.5 py-1.5 text-xs font-bold ${
              settings.overlayPaused
                ? "bg-amber-600 hover:bg-amber-500 text-white"
                : "bg-neutral-800 hover:bg-neutral-700 text-amber-200 border border-amber-500/40"
            }`}
          >
            {settings.overlayPaused ? "⏸️ 오버레이 Pause 중 (클릭해 재개)" : "⏸️ 오버레이 Pause"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              updateSettings(
                { enabled: !settings.enabled },
                !settings.enabled ? "난사데이 활성화됨" : "난사데이 비활성화됨"
              )
            }
            className={`rounded px-3.5 py-1.5 text-xs font-bold ${
              settings.enabled
                ? "bg-rose-600 hover:bg-rose-500 text-white"
                : "bg-emerald-600 hover:bg-emerald-500 text-white"
            }`}
          >
            {settings.enabled ? "난사데이 끄기 (OFF)" : "난사데이 켜기 (ON)"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("난사데이 총알, 상금, 벌금 및 발사 기록을 모두 초기화할까요?")) return;
              void callNansaApi({ action: "reset" }, "난사데이 기록이 초기화되었습니다.");
            }}
            className="rounded border border-white/15 bg-neutral-800 hover:bg-neutral-700 px-3 py-1.5 text-xs font-semibold text-neutral-200"
          >
            난사데이 초기화
          </button>
        </div>
      </div>

      {/* 공용 오버레이 + TTS 제어 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-lg border border-white/10 bg-neutral-950/40 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-neutral-200">📺 공용 방송 오버레이 (익명 발사 알림 · 전자녀 TTS)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copyUrl(overlayUrl, "난사데이 오버레이 URL")}
                className="rounded bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white"
              >
                URL 복사
              </button>
              <a
                href={overlayUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-white/10 bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1 text-[11px] text-neutral-200"
              >
                열기 ↗
              </a>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
            <span className="text-[11px] text-neutral-300">📊 난사데이 별도 엑셀표 오버레이 (이름·총알·상금·벌금)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copyUrl(boardOverlayUrl, "난사데이 엑셀표 오버레이 URL")}
                className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-2 py-0.5 text-[10px]"
              >
                표 URL 복사
              </button>
              <a
                href={boardOverlayUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-2 py-0.5 text-[10px]"
              >
                표 열기 ↗
              </a>
            </div>
          </div>
          {eligibleMembers.length > 0 && (
            <div className="pt-2 border-t border-white/5 space-y-1.5">
              <div className="text-[11px] font-semibold text-neutral-300">
                🔗 멤버별 발사 페이지 바로 열기 (클릭 시 해당 멤버 창 열림)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {eligibleMembers.map((m) => (
                  <a
                    key={m.id}
                    href={`/nansa-day/member?u=${encodeURIComponent(userId)}&m=${encodeURIComponent(m.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded border border-rose-400/30 bg-rose-950/40 hover:bg-rose-900/50 px-2 py-1 text-[11px] font-semibold text-rose-100"
                  >
                    {m.name} ↗
                  </a>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.ttsEnabled !== false}
                onChange={(e) => updateSettings({ ttsEnabled: e.target.checked })}
              />
              <span>전자녀(TTS) 전체 출력</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.overlayShowMessage !== false}
                onChange={(e) => updateSettings({ overlayShowMessage: e.target.checked })}
              />
              <span>커스텀 메시지 표시</span>
            </label>
            <label
              className="flex items-center gap-1.5 cursor-pointer select-none"
              title="체크 시 오버레이 연출 재생을 기다리지 않고 발사 즉시 상금·벌금을 적립합니다"
            >
              <input
                type="checkbox"
                checked={Boolean(settings.instantRewardOnFire)}
                onChange={(e) =>
                  updateSettings(
                    { instantRewardOnFire: e.target.checked },
                    e.target.checked
                      ? "발사 즉시 상벌금 적립 모드 ON"
                      : "오버레이 연출 재생 시 상벌금 적립 모드 ON"
                  )
                }
              />
              <span>발사 즉시 상벌금 적립</span>
            </label>
            <label
              className="flex items-center gap-1.5 cursor-pointer select-none"
              title="해제 시(기본): 어드민에서 🔊 송출 버튼을 누르기 전까지 오버레이에 나오지 않습니다"
            >
              <input
                type="checkbox"
                checked={Boolean(settings.autoPlayOnFire)}
                onChange={(e) =>
                  updateSettings(
                    { autoPlayOnFire: e.target.checked },
                    e.target.checked
                      ? "발사 시 자동 송출 ON"
                      : "수동 송출 모드 ON (🔊 송출 클릭 시에만 재생)"
                  )
                }
              />
              <span>발사 시 자동 송출</span>
            </label>
            {settings.overlayPaused && (
              <span className="rounded bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                ⏸️ 현재 Pause 상태 — 오버레이 발현 차단 중
              </span>
            )}
          </div>
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-neutral-300 whitespace-nowrap">
              연출 오버레이 테마
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {NANSA_OVERLAY_THEMES.map((t) => {
                const active = normalizeNansaDayOverlayTheme(settings.overlayTheme) === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={busy}
                    title={t.desc}
                    onClick={() =>
                      updateSettings(
                        { overlayTheme: t.id },
                        `연출 오버레이 테마: ${t.label}`
                      )
                    }
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition ${
                      active
                        ? "bg-indigo-600 text-white border border-indigo-400/60"
                        : "bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-white/10"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-neutral-400">
              🎙️ TTS 보이스는 아래 <strong className="text-neutral-200">최근 발사 &amp; 멘트 입력 내역</strong>에서 송출할 때 선택합니다.
              {!typecastConfigured && " (TYPECAST_API_KEY 미설정 시 브라우저 TTS 폴백)"}
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-neutral-400 shrink-0">
              TTS 볼륨
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={settings.ttsVolume ?? 80}
                onChange={(e) => updateSettings({ ttsVolume: Number(e.target.value) })}
                className="w-20 accent-rose-500"
              />
              <span className="w-8 text-right text-neutral-200 tabular-nums">{settings.ttsVolume ?? 80}</span>
            </label>
          </div>
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.sfxEnabled !== false}
                  onChange={(e) =>
                    updateSettings(
                      { sfxEnabled: e.target.checked },
                      e.target.checked ? "총알 효과음 ON" : "총알 효과음 OFF"
                    )
                  }
                />
                <span>총알 효과음</span>
              </label>
              <label
                className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap border ${
                  sfxUploading
                    ? "bg-neutral-800 text-neutral-500 border-white/10 cursor-wait"
                    : "bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border-white/15"
                }`}
              >
                {sfxUploading ? "업로드 중..." : "파일 업로드 (mp3/wav)"}
                <input
                  type="file"
                  accept=".mp3,.wav,.ogg,.m4a,audio/*"
                  disabled={sfxUploading || busy}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.target.value = "";
                    void handleSfxFileUpload(f);
                  }}
                />
              </label>
              <span className="text-[11px] text-neutral-400 truncate max-w-[180px]" title={settings.sfxName || "기본 내장 총성"}>
                {settings.sfxUrl ? `등록됨: ${settings.sfxName || "커스텀 효과음"}` : "기본 내장 총성"}
              </span>
              {settings.sfxUrl && (
                <>
                  <button
                    type="button"
                    onClick={previewSfxSound}
                    className="rounded bg-sky-700/80 hover:bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white whitespace-nowrap"
                  >
                    미리 듣기
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm("등록된 커스텀 효과음을 삭제하고 기본 내장 총성으로 되돌릴까요?")) {
                        return;
                      }
                      updateSettings({ sfxUrl: "", sfxName: "" }, "기본 내장 총성으로 되돌렸습니다.");
                    }}
                    className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-2 py-0.5 text-[10px] text-neutral-300 whitespace-nowrap"
                  >
                    기본 총성으로
                  </button>
                </>
              )}
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-neutral-400 shrink-0">
              효과음 볼륨
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={settings.sfxVolume ?? 80}
                onChange={(e) => updateSettings({ sfxVolume: Number(e.target.value) })}
                className="w-20 accent-amber-500"
              />
              <span className="w-8 text-right text-neutral-200 tabular-nums">{settings.sfxVolume ?? 80}</span>
            </label>
          </div>
        </div>

        {/* 기준 금액 설정 */}
        <div className="rounded-lg border border-white/10 bg-neutral-950/40 p-3 space-y-2">
          <div className="font-semibold text-neutral-200">⚙️ 기준 금액 설정</div>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-neutral-400">누적 1발 기준 (원)</span>
              <input
                type="number"
                className="w-full rounded border border-white/10 bg-neutral-900 px-2 py-1 text-xs"
                value={unitDraft}
                onChange={(e) => setUnitDraft(e.target.value)}
                onBlur={() => {
                  const n = Math.max(1000, Number.parseInt(unitDraft || "300000", 10) || 300000);
                  setUnitDraft(String(n));
                  if (n !== settings.accumulateUnitWon) updateSettings({ accumulateUnitWon: n }, "누적 기준 저장됨");
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-neutral-400">발사 상금/발 (원)</span>
              <input
                type="number"
                className="w-full rounded border border-white/10 bg-neutral-900 px-2 py-1 text-xs"
                value={prizeDraft}
                onChange={(e) => setPrizeDraft(e.target.value)}
                onBlur={() => {
                  const n = Math.max(0, Number.parseInt(prizeDraft || "20000", 10) || 0);
                  setPrizeDraft(String(n));
                  if (n !== settings.prizePerBulletWon) updateSettings({ prizePerBulletWon: n }, "상금 기준 저장됨");
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-neutral-400">피격 벌금/발 (원)</span>
              <input
                type="number"
                className="w-full rounded border border-white/10 bg-neutral-900 px-2 py-1 text-xs"
                value={penaltyDraft}
                onChange={(e) => setPenaltyDraft(e.target.value)}
                onBlur={() => {
                  const n = Math.max(0, Number.parseInt(penaltyDraft || "20000", 10) || 0);
                  setPenaltyDraft(String(n));
                  if (n !== settings.penaltyPerBulletWon) updateSettings({ penaltyPerBulletWon: n }, "벌금 기준 저장됨");
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* 난사데이 엑셀표 */}
      <div className="rounded-lg border border-white/10 bg-neutral-950/50 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-sm text-white">📊 난사데이 엑셀표 (총알 · 상벌금 · 멤버별 링크/TTS)</div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span>보유 총알 합계: <strong className="text-amber-300">{totalBullets}발</strong></span>
            <span>총 상금: <strong className="text-emerald-300">+{totalPrize.toLocaleString("ko-KR")}원</strong></span>
            <span>총 벌금: <strong className="text-rose-300">-{totalPenalty.toLocaleString("ko-KR")}원</strong></span>
            <button
              type="button"
              onClick={() => void copyExcelCsv()}
              className="rounded bg-emerald-800/70 hover:bg-emerald-700 border border-emerald-500/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-100"
            >
              📥 엑셀 표 복사
            </button>
            <button
              type="button"
              onClick={() => void copyAllMemberLinks()}
              className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-neutral-200"
            >
              📋 전체 멤버 링크 복사
            </button>
          </div>
        </div>

        {/* 전체 인원 1회 플레이 체크 배너 */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
            allPlayedThisRound
              ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-200"
              : "border-white/10 bg-neutral-900/60 text-neutral-300"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-white">
              🔄 제 {currentRound}라운드 전체 인원 1회 플레이 체크:
            </span>
            <span className="font-bold text-amber-300">
              {playedMembers.length} / {eligibleMembers.length}명 완료
            </span>
            {allPlayedThisRound ? (
              <span className="rounded bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                🎉 전원 1회 이상 플레이 완료 (기록 저장됨)
              </span>
            ) : pendingMembers.length > 0 ? (
              <span className="text-neutral-400">
                미플레이: {pendingMembers.map((m) => m.name).join(", ")}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                !window.confirm(
                  `현재 제 ${currentRound}라운드 체크를 마무리하고 제 ${currentRound + 1}라운드를 시작할까요? (총알·상금·벌금은 유지됩니다)`
                )
              ) {
                return;
              }
              void callNansaApi(
                { action: "next_round" },
                `제 ${currentRound + 1}라운드가 시작되었습니다.`
              );
            }}
            className="rounded border border-indigo-400/40 bg-indigo-950/60 hover:bg-indigo-900/60 px-2.5 py-1 text-[10px] font-bold text-indigo-200"
          >
            다음 라운드 시작 (체크 초기화)
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] text-neutral-400">
                <th className="py-2 px-2">이름</th>
                <th className="py-2 px-2 text-center">1회 플레이</th>
                <th className="py-2 px-2">총알 갯수</th>
                <th className="py-2 px-2">누적 진행</th>
                <th className="py-2 px-2">수동 총알</th>
                <th className="py-2 px-2 text-right">상금</th>
                <th className="py-2 px-2 text-right">벌금</th>
                <th className="py-2 px-2 text-right">순합계</th>
                <th className="py-2 px-2 text-center">연출/TTS</th>
                <th className="py-2 px-2 text-right">개인 발사 링크</th>
              </tr>
            </thead>
            <tbody>
              {eligibleMembers.map((m) => {
                const l = normalizeNansaDayLedger(nansa.memberStats[m.id]);
                const burstOk = canFireNansaBurst(l.bullets);
                const net = l.prizeWon - l.penaltyWon;
                const playedCount = l.roundFiredCount || 0;
                const ttsOn = isMemberNansaTtsEnabled(settings, m.id);
                const memberFirePath = `/nansa-day/member?u=${encodeURIComponent(userId)}&m=${encodeURIComponent(m.id)}`;
                const customVal = manualInputs[m.id] ?? "";
                const customPrizeVal = manualPrizeInputs[m.id] ?? "";
                const customPenaltyVal = manualPenaltyInputs[m.id] ?? "";
                const prizeStep = Math.max(1000, settings.prizePerBulletWon || 20_000);
                const penaltyStep = Math.max(1000, settings.penaltyPerBulletWon || 20_000);
                const prizeStepLabel =
                  prizeStep % 10_000 === 0
                    ? `${prizeStep / 10_000}만`
                    : prizeStep.toLocaleString("ko-KR");
                const penaltyStepLabel =
                  penaltyStep % 10_000 === 0
                    ? `${penaltyStep / 10_000}만`
                    : penaltyStep.toLocaleString("ko-KR");
                return (
                  <tr key={m.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="py-2 px-2 font-semibold text-white whitespace-nowrap">{m.name}</td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          playedCount >= 1
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                            : "bg-neutral-800 text-neutral-400 border border-white/10"
                        }`}
                      >
                        {playedCount >= 1 ? `✅ 완료 (${playedCount}회)` : "⬜ 미완료"}
                      </span>
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <span className="font-bold text-amber-300">{l.bullets}발</span>
                      {burstOk && (
                        <span className="ml-1.5 rounded bg-rose-500/20 border border-rose-400/40 px-1.5 py-0.5 text-[10px] text-rose-200">
                          연발 가능
                        </span>
                      )}
                      <span className="ml-1.5 text-[10px] text-neutral-500">
                        (발사 {l.firedBullets} / 피격 {l.hitBullets})
                      </span>
                    </td>
                    <td className="py-2 px-2 text-[11px] text-neutral-400 whitespace-nowrap">
                      {l.accumulatedCarryWon.toLocaleString("ko-KR")} / {settings.accumulateUnitWon.toLocaleString("ko-KR")}원
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => grantManual(m.id, -1)}
                          className="rounded bg-neutral-800 hover:bg-neutral-700 px-1.5 py-0.5 text-[11px]"
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          onClick={() => grantManual(m.id, 1)}
                          className="rounded bg-amber-700 hover:bg-amber-600 px-1.5 py-0.5 text-[11px] text-white"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() => grantManual(m.id, 5)}
                          className="rounded bg-rose-700 hover:bg-rose-600 px-1.5 py-0.5 text-[11px] text-white"
                        >
                          +5
                        </button>
                        <input
                          type="number"
                          placeholder="수량"
                          className="w-12 rounded border border-white/10 bg-neutral-900 px-1 py-0.5 text-[11px]"
                          value={customVal}
                          onChange={(e) => setManualInputs((prev) => ({ ...prev, [m.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          disabled={!customVal}
                          onClick={() => {
                            const n = Number.parseInt(customVal, 10);
                            if (Number.isFinite(n) && n !== 0) {
                              grantManual(m.id, n);
                              setManualInputs((prev) => ({ ...prev, [m.id]: "" }));
                            }
                          }}
                          className="rounded bg-neutral-700 hover:bg-neutral-600 px-1.5 py-0.5 text-[11px]"
                        >
                          추가
                        </button>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right whitespace-nowrap">
                      <div className="font-semibold text-emerald-300">
                        {l.prizeWon > 0 ? `+${l.prizeWon.toLocaleString("ko-KR")}원` : "0원"}
                      </div>
                      <div className="mt-1 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => adjustManualReward(m.id, { prizeDeltaWon: -prizeStep })}
                          className="rounded bg-neutral-800 hover:bg-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300"
                          title={`상금 -${prizeStep.toLocaleString("ko-KR")}원`}
                        >
                          -{prizeStepLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => adjustManualReward(m.id, { prizeDeltaWon: prizeStep })}
                          className="rounded bg-emerald-800/80 hover:bg-emerald-700 px-1.5 py-0.5 text-[10px] text-emerald-100"
                          title={`상금 +${prizeStep.toLocaleString("ko-KR")}원`}
                        >
                          +{prizeStepLabel}
                        </button>
                        <input
                          type="number"
                          placeholder="원"
                          className="w-16 rounded border border-white/10 bg-neutral-900 px-1 py-0.5 text-[10px] text-right"
                          value={customPrizeVal}
                          onChange={(e) =>
                            setManualPrizeInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          disabled={!customPrizeVal}
                          onClick={() => {
                            const n = Number.parseInt(customPrizeVal, 10);
                            if (Number.isFinite(n) && n !== 0) {
                              adjustManualReward(m.id, { prizeDeltaWon: n });
                              setManualPrizeInputs((prev) => ({ ...prev, [m.id]: "" }));
                            }
                          }}
                          className="rounded bg-neutral-700 hover:bg-neutral-600 px-1.5 py-0.5 text-[10px] text-white"
                        >
                          적용
                        </button>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right whitespace-nowrap">
                      <div className="font-semibold text-rose-300">
                        {l.penaltyWon > 0 ? `-${l.penaltyWon.toLocaleString("ko-KR")}원` : "0원"}
                      </div>
                      <div className="mt-1 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => adjustManualReward(m.id, { penaltyDeltaWon: -penaltyStep })}
                          className="rounded bg-neutral-800 hover:bg-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300"
                          title={`벌금 -${penaltyStep.toLocaleString("ko-KR")}원`}
                        >
                          -{penaltyStepLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => adjustManualReward(m.id, { penaltyDeltaWon: penaltyStep })}
                          className="rounded bg-rose-800/80 hover:bg-rose-700 px-1.5 py-0.5 text-[10px] text-rose-100"
                          title={`벌금 +${penaltyStep.toLocaleString("ko-KR")}원`}
                        >
                          +{penaltyStepLabel}
                        </button>
                        <input
                          type="number"
                          placeholder="원"
                          className="w-16 rounded border border-white/10 bg-neutral-900 px-1 py-0.5 text-[10px] text-right"
                          value={customPenaltyVal}
                          onChange={(e) =>
                            setManualPenaltyInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          disabled={!customPenaltyVal}
                          onClick={() => {
                            const n = Number.parseInt(customPenaltyVal, 10);
                            if (Number.isFinite(n) && n !== 0) {
                              adjustManualReward(m.id, { penaltyDeltaWon: n });
                              setManualPenaltyInputs((prev) => ({ ...prev, [m.id]: "" }));
                            }
                          }}
                          className="rounded bg-neutral-700 hover:bg-neutral-600 px-1.5 py-0.5 text-[10px] text-white"
                        >
                          적용
                        </button>
                      </div>
                    </td>
                    <td
                      className={`py-2 px-2 text-right font-bold whitespace-nowrap ${
                        net > 0 ? "text-emerald-300" : net < 0 ? "text-rose-300" : "text-neutral-400"
                      }`}
                    >
                      {net > 0 ? `+${net.toLocaleString("ko-KR")}원` : `${net.toLocaleString("ko-KR")}원`}
                    </td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            updateSettings({
                              memberTtsEnabled: { [m.id]: !ttsOn },
                            })
                          }
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            ttsOn
                              ? "bg-emerald-700/60 text-emerald-200 border border-emerald-400/40"
                              : "bg-neutral-800 text-neutral-400 border border-white/10"
                          }`}
                        >
                          {ttsOn ? "ON" : "OFF"}
                        </button>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void copyUrl(memberFirePath, `${m.name} 발사 링크`)}
                          className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-2 py-0.5 text-[10px]"
                        >
                          링크 복사
                        </button>
                        <a
                          href={memberFirePath}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 px-1.5 py-0.5 text-[10px]"
                        >
                          ↗
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {eligibleMembers.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-4 text-center text-neutral-500">
                    대상 멤버가 없습니다. (대표/운영비는 제외됩니다)
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 최근 발사 & 획득 로그 */}
      {(() => {
        const pendingLogs = nansa.logs.filter((l) => !l.effectPlayed);
        const completedLogs = nansa.logs.filter((l) => l.effectPlayed);
        const unrewardedCount = pendingLogs.filter((l) => !l.rewardApplied).length;
        const renderShotLogCard = (log: (typeof nansa.logs)[number]) => {
          const shooterName = log.shooterMemberId
            ? memberNameById.get(log.shooterMemberId) || log.shooterMemberId
            : "익명";
          return (
            <div key={log.id} className="rounded border border-white/5 bg-neutral-900/60 px-2 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-rose-200 font-semibold">
                  {shooterName} → {log.targetMemberName} ({log.bulletCount}발 · 상금 +{log.prizeWon.toLocaleString("ko-KR")} / 벌금 -{log.penaltyWon.toLocaleString("ko-KR")}원)
                </span>
                <span className="flex items-center gap-1.5 text-[10px]">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      log.effectPlayed
                        ? "bg-emerald-500/20 text-emerald-300"
                        : log.rewardApplied
                        ? "bg-sky-500/20 text-sky-200"
                        : "bg-amber-500/20 text-amber-200"
                    }`}
                  >
                    {log.effectPlayed
                      ? "연출완료"
                      : log.rewardApplied
                      ? "즉시적립·연출대기"
                      : "연출대기"}
                  </span>
                  {!log.effectPlayed && !log.rewardApplied && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void callNansaApi(
                          { action: "ack_play", shotId: log.id },
                          "상벌금이 반영되었습니다."
                        )
                      }
                      className="rounded bg-amber-700/70 hover:bg-amber-600 px-1.5 py-0.5 font-semibold text-white"
                    >
                      반영
                    </button>
                  )}
                  <span className="text-neutral-500">
                    {new Date(log.at).toLocaleTimeString("ko-KR")}
                  </span>
                </span>
              </div>
              {log.message ? (
                <div className="text-neutral-200 mt-0.5">💬 {log.message}</div>
              ) : (
                <div className="text-neutral-500 mt-0.5">(멘트 없음)</div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/5">
                <span className="text-[10px] text-neutral-400">🎙️ 이 메시지 TTS:</span>
                <select
                  disabled={busy}
                  className="flex-1 min-w-[140px] max-w-[220px] rounded border border-white/10 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-200"
                  value={log.ttsVoiceId || ""}
                  onChange={(e) => {
                    const vid = e.target.value;
                    const found = voices.find((v) => v.voiceId === vid);
                    void callNansaApi(
                      { action: "update_shot_tts", shotId: log.id, ttsVoiceId: vid },
                      vid === NANSA_RANDOM_TTS_VOICE_ID
                        ? "이 메시지 TTS: 🎲 랜덤 설정됨"
                        : found
                        ? `이 메시지 TTS: ${found.name}`
                        : "이 메시지 TTS: 기본 보이스"
                    );
                  }}
                >
                  <option value="">기본 보이스</option>
                  <option value={NANSA_RANDOM_TTS_VOICE_ID}>🎲 랜덤 TTS</option>
                  {recommendedVoices.length > 0 && (
                    <optgroup label="⭐ 장난스러운 추천 (난사데이 PICK)">
                      {recommendedVoices.map((v) => (
                        <option key={`rec_${v.voiceId}`} value={v.voiceId}>
                          ⭐ {v.name}{v.gender ? ` (${v.gender})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {otherVoices.length > 0 && (
                    <optgroup label={`전체 보이스 (${otherVoices.length})`}>
                      {otherVoices.map((v) => (
                        <option key={v.voiceId} value={v.voiceId}>
                          {v.name}{v.gender ? ` (${v.gender})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  title={
                    recommendedVoices.length > 0
                      ? "장난스러운 추천 보이스 중에서 랜덤 선택합니다"
                      : "랜덤 보이스를 선택합니다"
                  }
                  onClick={() => {
                    const basePool = recommendedVoices.length > 0 ? recommendedVoices : voices;
                    if (basePool.length > 0) {
                      const candidates =
                        basePool.length > 1
                          ? basePool.filter((v) => v.voiceId !== log.ttsVoiceId)
                          : basePool;
                      const pool = candidates.length > 0 ? candidates : basePool;
                      const picked = pool[Math.floor(Math.random() * pool.length)]!;
                      void callNansaApi(
                        { action: "update_shot_tts", shotId: log.id, ttsVoiceId: picked.voiceId },
                        `🎲 추천 랜덤 TTS 적용: ${picked.name}`
                      );
                    } else {
                      void callNansaApi(
                        { action: "update_shot_tts", shotId: log.id, ttsVoiceId: NANSA_RANDOM_TTS_VOICE_ID },
                        "🎲 랜덤 TTS 적용됨"
                      );
                    }
                  }}
                  className="rounded bg-amber-700/80 hover:bg-amber-600 disabled:opacity-40 px-2 py-0.5 text-[10px] font-semibold text-white whitespace-nowrap shrink-0"
                >
                  🎲 추천 랜덤
                </button>
                <button
                  type="button"
                  disabled={busy || Boolean(settings.overlayPaused)}
                  title={
                    settings.overlayPaused
                      ? "오버레이 Pause 해제 후 송출할 수 있습니다"
                      : "설정한 TTS로 오버레이에 송출/재송출합니다"
                  }
                  onClick={() => {
                    if (
                      log.effectPlayed &&
                      !window.confirm("이미 연출이 완료된 메시지입니다. 오버레이로 다시 송출할까요?")
                    ) {
                      return;
                    }
                    void callNansaApi(
                      { action: "replay_shot", shotId: log.id },
                      "오버레이로 송출했습니다."
                    );
                  }}
                  className="ml-auto rounded bg-sky-700/80 hover:bg-sky-600 disabled:opacity-40 px-2.5 py-0.5 text-[10px] font-semibold text-white whitespace-nowrap shrink-0"
                >
                  {log.effectPlayed ? "🔊 재송출" : "🔊 송출"}
                </button>
              </div>
            </div>
          );
        };

        return (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* 연출 대기 섹션 */}
              <div className="rounded-lg border border-amber-500/30 bg-amber-950/10 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-amber-200">
                    ⏳ 연출 대기 내역 ({pendingLogs.length}건 · 관리자용 발사자 표시)
                  </div>
                  {unrewardedCount > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void callNansaApi(
                          { action: "ack_all_pending" },
                          "연출대기 건의 상벌금이 일괄 반영되었습니다."
                        )
                      }
                      className="rounded border border-amber-400/40 bg-amber-950/60 hover:bg-amber-900/60 px-2 py-0.5 text-[10px] font-bold text-amber-200"
                    >
                      미반영 상벌금 일괄 반영 ({unrewardedCount}건)
                    </button>
                  )}
                </div>
                <div className="max-h-60 overflow-y-auto space-y-1.5 text-[11px]">
                  {pendingLogs.slice(0, 30).map(renderShotLogCard)}
                  {pendingLogs.length === 0 && (
                    <div className="text-neutral-500 py-2">대기 중인 발사 내역이 없습니다.</div>
                  )}
                </div>
              </div>

              {/* 연출 완료 섹션 */}
              <div className="rounded-lg border border-emerald-500/25 bg-neutral-950/40 p-3 space-y-2">
                <div className="font-semibold text-emerald-300">
                  ✅ 연출 완료 내역 ({completedLogs.length}건 · 재송출 가능)
                </div>
                <div className="max-h-60 overflow-y-auto space-y-1.5 text-[11px]">
                  {completedLogs.slice(0, 30).map(renderShotLogCard)}
                  {completedLogs.length === 0 && (
                    <div className="text-neutral-500 py-2">아직 연출 완료된 내역이 없습니다.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

        <div className="rounded-lg border border-white/10 bg-neutral-950/40 p-3 space-y-2">
          <div className="font-semibold text-neutral-200">🎯 최근 총알 장전/룰렛/수동 내역 ({(nansa.bulletGrants || []).length}건)</div>
          <div className="max-h-48 overflow-y-auto space-y-1 text-[11px]">
            {(nansa.bulletGrants || []).slice(0, 30).map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-2 rounded border border-white/5 bg-neutral-900/60 px-2 py-1">
                <span>
                  <strong className="text-white">{g.memberName}</strong>{" "}
                  <span className={g.count >= 0 ? "text-amber-300" : "text-neutral-400"}>
                    {g.count >= 0 ? `+${g.count}발` : `${g.count}발`}
                  </span>{" "}
                  <span className="text-neutral-400">
                    [{g.source === "accumulate" ? "30만누적" : g.source === "roulette" ? "룰렛" : "수동"}] {g.note || ""}
                  </span>
                </span>
                <span className="text-[10px] text-neutral-500">
                  {new Date(g.at).toLocaleTimeString("ko-KR")}
                </span>
              </div>
            ))}
            {(nansa.bulletGrants || []).length === 0 && <div className="text-neutral-500">장전 기록이 없습니다.</div>}
          </div>
        </div>

      {/* 전체 인원 순회 완료 기록 */}
      <div className="rounded-lg border border-white/10 bg-neutral-950/40 p-3 space-y-2">
        <div className="font-semibold text-neutral-200">
          🔄 전체 인원 순회(라운드) 완료 기록 ({roundLogs.length}건)
        </div>
        <div className="max-h-40 overflow-y-auto space-y-1 text-[11px]">
          {roundLogs.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/20 bg-emerald-950/20 px-2.5 py-1.5"
            >
              <div>
                <span className="font-bold text-emerald-300">🎉 제 {r.roundNumber}라운드 완료</span>
                <span className="ml-2 text-neutral-300">
                  ({r.memberNames.length}명 · {r.totalShots}회 발사 / {r.totalBullets}발)
                </span>
                <div className="text-[10px] text-neutral-400 mt-0.5">
                  참여 멤버: {r.memberNames.join(", ")}
                </div>
              </div>
              <span className="text-[10px] text-neutral-400">
                {new Date(r.completedAt).toLocaleString("ko-KR")}
              </span>
            </div>
          ))}
          {roundLogs.length === 0 && (
            <div className="text-neutral-500">
              아직 완료된 라운드 기록이 없습니다.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

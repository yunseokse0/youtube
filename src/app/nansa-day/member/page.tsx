"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  canFireNansaBurst,
  EMPTY_NANSA_LEDGER,
  NANSA_RANDOM_TTS_VOICE_ID,
  normalizeNansaDayLedger,
} from "@/lib/nansa-day";
import { useSSEConnection } from "@/lib/sse-client";
import type { NansaDayShotEvent, NansaDayState } from "@/types";

type PublicShot = Omit<NansaDayShotEvent, "shooterMemberId">;

type EligibleMember = { id: string; name: string };
type TypecastVoiceItem = { voiceId: string; name: string; language: string | null; gender: string | null };

function MemberFireInner() {
  const sp = useSearchParams();
  const userId = (sp.get("u") || "").trim();
  const memberId = (sp.get("m") || "").trim();

  const [nansaDay, setNansaDay] = useState<NansaDayState | null>(null);
  const [eligibleMembers, setEligibleMembers] = useState<EligibleMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [targetMemberId, setTargetMemberId] = useState("");
  const [fireCount, setFireCount] = useState(1);
  const [message, setMessage] = useState("");
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [voices, setVoices] = useState<TypecastVoiceItem[]>([]);
  const [firing, setFiring] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/nansa-day/tts?language=kor")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.voices)) setVoices(data.voices);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/nansa-day?u=${encodeURIComponent(userId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || "데이터를 불러오지 못했습니다.");
        return;
      }
      setNansaDay(data.nansaDay);
      setEligibleMembers(Array.isArray(data.eligibleMembers) ? data.eligibleMembers : []);
      setErrorMsg("");
    } catch {
      setErrorMsg("서버 연결에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
    const id = window.setInterval(() => void loadData(), 15_000);
    return () => window.clearInterval(id);
  }, [loadData]);

  const onSSE = useCallback(
    (incoming: unknown) => {
      const msg = incoming as { type?: string; userId?: string; nansaDay?: NansaDayState };
      if (!msg || (msg.userId && msg.userId !== userId)) return;
      if (msg.type === "nansa_day_updated" && msg.nansaDay) {
        setNansaDay(msg.nansaDay);
      }
    },
    [userId]
  );
  useSSEConnection(onSSE);

  const me = useMemo(
    () => eligibleMembers.find((m) => m.id === memberId) || null,
    [eligibleMembers, memberId]
  );
  const targets = useMemo(
    () => eligibleMembers.filter((m) => m.id !== memberId),
    [eligibleMembers, memberId]
  );

  useEffect(() => {
    if (!targetMemberId && targets.length > 0) {
      setTargetMemberId(targets[0]!.id);
    }
  }, [targetMemberId, targets]);

  const ledger = useMemo(() => {
    if (!nansaDay || !memberId) return EMPTY_NANSA_LEDGER;
    return normalizeNansaDayLedger(nansaDay.memberStats?.[memberId]);
  }, [nansaDay, memberId]);

  const burstAllowed = canFireNansaBurst(ledger.bullets);

  useEffect(() => {
    if (!burstAllowed) {
      setFireCount(1);
    } else if (fireCount > ledger.bullets) {
      setFireCount(Math.max(1, ledger.bullets));
    }
  }, [burstAllowed, fireCount, ledger.bullets]);

  const incomingShots = useMemo(() => {
    const logs = (nansaDay?.logs || []) as PublicShot[];
    return logs.filter((l) => l.targetMemberId === memberId);
  }, [nansaDay?.logs, memberId]);

  const handleFire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !memberId || !targetMemberId || firing) return;
    setFiring(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/nansa-day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "fire",
          userId,
          shooterMemberId: memberId,
          targetMemberId,
          count: burstAllowed ? fireCount : 1,
          message,
          ...(selectedVoiceId ? { ttsVoiceId: selectedVoiceId } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setFeedback({ kind: "err", text: data?.error || "발사에 실패했습니다." });
        return;
      }
      if (data.nansaDay) setNansaDay(data.nansaDay);
      setMessage("");
      setFireCount(1);
      setFeedback({
        kind: "ok",
        text: nansaDay?.settings?.instantRewardOnFire
          ? `익명 발사 완료! 상금 +${Number(data.shot?.prizeWon || 0).toLocaleString("ko-KR")}원 즉시 적립됨`
          : `익명 발사 완료! 오버레이 연출 재생 시 상금 +${Number(data.shot?.prizeWon || 0).toLocaleString("ko-KR")}원 반영`,
      });
    } catch {
      setFeedback({ kind: "err", text: "네트워크 오류가 발생했습니다." });
    } finally {
      setFiring(false);
    }
  };

  if (!userId || !memberId) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-200 flex items-center justify-center p-6">
        <div className="rounded-xl border border-white/10 bg-neutral-900 p-6 text-sm">
          잘못된 난사데이 멤버 링크입니다. 관리자 페이지에서 링크를 다시 복사해 주세요.
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-400 flex items-center justify-center p-6 text-sm">
        불러오는 중...
      </div>
    );
  }

  if (errorMsg || !me) {
    return (
      <div className="min-h-screen bg-neutral-950 text-rose-300 flex items-center justify-center p-6 text-sm">
        {errorMsg || "대상 멤버를 찾을 수 없거나 대표/운영비 멤버입니다."}
      </div>
    );
  }

  const enabled = Boolean(nansaDay?.settings?.enabled);
  const memberInputAllowed = enabled && nansaDay?.settings?.memberInputEnabled !== false;
  const currentRound = Math.max(1, Number(nansaDay?.currentRound) || 1);
  const playedThisRound = (ledger.roundFiredCount || 0) >= 1;
  const net = ledger.prizeWon - ledger.penaltyWon;

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 p-4 sm:p-6">
      <div className="mx-auto max-w-xl space-y-4">
        <div className="rounded-xl border border-rose-500/30 bg-gradient-to-br from-rose-950/40 to-neutral-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs text-rose-300 font-semibold">🔫 난사데이 익명 발사 페이지</div>
              <h1 className="text-xl font-black text-white mt-0.5">{me.name}</h1>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                  playedThisRound
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                    : "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                }`}
              >
                {currentRound}라운드 {playedThisRound ? "✅ 플레이 완료" : "⏳ 미플레이"}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                  memberInputAllowed
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                    : enabled
                    ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                    : "bg-neutral-800 text-neutral-400 border border-white/10"
                }`}
              >
                {memberInputAllowed ? "입력 가능" : enabled ? "입력 잠금" : "난사데이 OFF"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-white/10 bg-black/30 p-2.5">
              <div className="text-[11px] text-neutral-400">보유 총알</div>
              <div className="text-lg font-black text-amber-300">{ledger.bullets}발</div>
              {burstAllowed && (
                <div className="text-[10px] text-rose-300 font-semibold">5배수 연발 가능!</div>
              )}
            </div>
            <div className="rounded-lg border border-white/10 bg-black/30 p-2.5">
              <div className="text-[11px] text-neutral-400">내 상금</div>
              <div className="text-base font-bold text-emerald-300">
                +{ledger.prizeWon.toLocaleString("ko-KR")}원
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/30 p-2.5">
              <div className="text-[11px] text-neutral-400">내 벌금</div>
              <div className="text-base font-bold text-rose-300">
                {ledger.penaltyWon > 0 ? `-${ledger.penaltyWon.toLocaleString("ko-KR")}원` : "0원"}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-neutral-400 pt-1">
            <span>
              다음 1발 누적: {ledger.accumulatedCarryWon.toLocaleString("ko-KR")} /{" "}
              {(nansaDay?.settings?.accumulateUnitWon || 300000).toLocaleString("ko-KR")}원
            </span>
            <span>
              순합계:{" "}
              <strong className={net >= 0 ? "text-emerald-300" : "text-rose-300"}>
                {net > 0 ? `+${net.toLocaleString("ko-KR")}원` : `${net.toLocaleString("ko-KR")}원`}
              </strong>
            </span>
          </div>
        </div>

        {/* 발사 폼 */}
        <form onSubmit={handleFire} className="rounded-xl border border-white/10 bg-neutral-900/90 p-4 space-y-3">
          <div className="text-sm font-bold text-white">🎯 익명 발사하기</div>

          <label className="block space-y-1">
            <span className="text-xs text-neutral-400">대상 멤버 (대표 제외)</span>
            <select
              className="w-full rounded-lg border border-white/10 bg-neutral-950 px-3 py-2 text-sm text-white"
              value={targetMemberId}
              onChange={(e) => setTargetMemberId(e.target.value)}
              disabled={!memberInputAllowed || ledger.bullets <= 0}
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs text-neutral-400">발사 개수</span>
              <span className="text-[11px] text-neutral-400">
                {burstAllowed
                  ? `5의 배수 보유 중 (1 ~ ${ledger.bullets}발 자유 선택)`
                  : "일반 상태 (1발씩 발사 가능 · 5의 배수일 때 연발)"}
              </span>
            </div>
            {burstAllowed ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={ledger.bullets}
                  value={fireCount}
                  onChange={(e) =>
                    setFireCount(Math.max(1, Math.min(ledger.bullets, Number(e.target.value) || 1)))
                  }
                  className="w-24 rounded-lg border border-white/10 bg-neutral-950 px-3 py-1.5 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => setFireCount(1)}
                  className="rounded bg-neutral-800 hover:bg-neutral-700 px-2.5 py-1.5 text-xs"
                >
                  1발
                </button>
                <button
                  type="button"
                  onClick={() => setFireCount(Math.min(5, ledger.bullets))}
                  className="rounded bg-rose-800 hover:bg-rose-700 px-2.5 py-1.5 text-xs"
                >
                  5발
                </button>
                <button
                  type="button"
                  onClick={() => setFireCount(ledger.bullets)}
                  className="rounded bg-amber-700 hover:bg-amber-600 px-2.5 py-1.5 text-xs"
                >
                  전량 ({ledger.bullets}발)
                </button>
              </div>
            ) : (
              <div className="rounded-lg border border-white/10 bg-neutral-950 px-3 py-2 text-xs text-neutral-300">
                1발 (연발 잠금)
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-neutral-400">커스텀 메시지 (Typecast TTS로 읽힘 · 익명)</span>
            <input
              type="text"
              maxLength={120}
              placeholder="예: 정신 차려라!"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={!memberInputAllowed || ledger.bullets <= 0}
              className="w-full rounded-lg border border-white/10 bg-neutral-950 px-3 py-2 text-sm text-white placeholder-neutral-500"
            />
          </label>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-neutral-400">TTS 종류 / 목소리 선택</span>
              <button
                type="button"
                disabled={!memberInputAllowed || ledger.bullets <= 0}
                onClick={() => {
                  if (voices.length > 0) {
                    const picked = voices[Math.floor(Math.random() * voices.length)]!;
                    setSelectedVoiceId(picked.voiceId);
                  } else {
                    setSelectedVoiceId(NANSA_RANDOM_TTS_VOICE_ID);
                  }
                }}
                className="rounded border border-amber-400/40 bg-amber-950/60 hover:bg-amber-900/60 disabled:opacity-40 px-2 py-0.5 text-[11px] font-bold text-amber-200"
              >
                🎲 랜덤 돌리기
              </button>
            </div>
            <select
              className="w-full rounded-lg border border-white/10 bg-neutral-950 px-3 py-2 text-sm text-white"
              value={selectedVoiceId}
              onChange={(e) => setSelectedVoiceId(e.target.value)}
              disabled={!memberInputAllowed || ledger.bullets <= 0}
            >
              <option value="">방송 기본 설정 TTS (전자녀)</option>
              <option value={NANSA_RANDOM_TTS_VOICE_ID}>🎲 랜덤 TTS (발사 시 무작위)</option>
              {voices.map((v) => (
                <option key={v.voiceId} value={v.voiceId}>
                  Typecast · {v.name}{v.gender ? ` (${v.gender})` : ""}
                </option>
              ))}
            </select>
          </div>

          {feedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                feedback.kind === "ok"
                  ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                  : "bg-rose-500/20 text-rose-200 border border-rose-400/40"
              }`}
            >
              {feedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={!memberInputAllowed || ledger.bullets <= 0 || !targetMemberId || firing}
            className="w-full rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-neutral-800 disabled:text-neutral-500 py-2.5 text-sm font-black text-white transition-colors"
          >
            {firing
              ? "발사 중..."
              : !enabled
              ? "난사데이 비활성화됨"
              : !memberInputAllowed
              ? "어드민에서 입력 잠금 상태"
              : ledger.bullets <= 0
              ? "보유 총알 없음"
              : `🔫 익명 발사 (${burstAllowed ? fireCount : 1}발)`}
          </button>
        </form>

        {/* 나에게 온 익명 메시지 */}
        <div className="rounded-xl border border-white/10 bg-neutral-900/80 p-4 space-y-2">
          <div className="text-sm font-bold text-white">💬 나에게 날아온 익명 총알 ({incomingShots.length}건)</div>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {incomingShots.map((s) => (
              <div key={s.id} className="rounded-lg border border-rose-500/20 bg-neutral-950/80 p-2.5 text-xs">
                <div className="flex items-center justify-between text-rose-300 font-bold">
                  <span>
                    익명이 {s.bulletCount > 1 ? `${s.bulletCount}연발 ` : ""}발사! 벌금 -{s.penaltyWon.toLocaleString("ko-KR")}원
                  </span>
                  <span className="text-[10px] text-neutral-500">
                    {new Date(s.at).toLocaleTimeString("ko-KR")}
                  </span>
                </div>
                {s.message && <div className="mt-1 text-neutral-100">“{s.message}”</div>}
              </div>
            ))}
            {incomingShots.length === 0 && (
              <div className="text-xs text-neutral-500 py-2">아직 맞은 총알이 없습니다.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function NansaDayMemberPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-neutral-950" />}>
      <MemberFireInner />
    </Suspense>
  );
}

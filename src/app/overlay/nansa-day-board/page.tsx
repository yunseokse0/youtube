"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { normalizeNansaDayLedger } from "@/lib/nansa-day";
import { useSSEConnection } from "@/lib/sse-client";
import type { NansaDayState } from "@/types";

type EligibleMember = { id: string; name: string };

function NansaDayBoardInner() {
  const sp = useSearchParams();
  const userId = (sp.get("u") || "").trim();

  const [nansaDay, setNansaDay] = useState<NansaDayState | null>(null);
  const [members, setMembers] = useState<EligibleMember[]>([]);

  const loadData = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/nansa-day?u=${encodeURIComponent(userId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) return;
      if (data.nansaDay) setNansaDay(data.nansaDay);
      if (Array.isArray(data.eligibleMembers)) setMembers(data.eligibleMembers);
    } catch {
      /* noop */
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
    const id = window.setInterval(() => void loadData(), 8000);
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

  const rows = useMemo(() => {
    const stats = nansaDay?.memberStats || {};
    return members.map((m) => {
      const l = normalizeNansaDayLedger(stats[m.id]);
      return {
        id: m.id,
        name: m.name,
        bullets: l.bullets,
        prizeWon: l.prizeWon,
        penaltyWon: l.penaltyWon,
        played: (l.roundFiredCount || 0) >= 1,
      };
    });
  }, [members, nansaDay?.memberStats]);

  const currentRound = Math.max(1, Number(nansaDay?.currentRound) || 1);
  const playedCount = rows.filter((r) => r.played).length;

  if (!userId) return null;

  return (
    <div className="min-h-screen w-full bg-transparent p-4 select-none">
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-500/40 bg-neutral-950/90 p-4 shadow-2xl backdrop-blur-md">
        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-lg">🔫</span>
            <h1 className="text-base font-black text-white tracking-tight">난사데이 현황표</h1>
            <span className="rounded bg-white/10 px-2 py-0.5 text-[11px] font-bold text-amber-200">
              {currentRound}라운드 {playedCount}/{rows.length}명
            </span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              nansaDay?.settings?.enabled
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                : "bg-neutral-800 text-neutral-400 border border-white/10"
            }`}
          >
            {nansaDay?.settings?.enabled ? "진행중" : "대기"}
          </span>
        </div>

        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-white/15 text-xs text-neutral-400">
              <th className="py-2 px-3 text-left">이름</th>
              <th className="py-2 px-3 text-center">플레이</th>
              <th className="py-2 px-3 text-center">총알갯수</th>
              <th className="py-2 px-3 text-right">상금</th>
              <th className="py-2 px-3 text-right">벌금</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-white/5">
                <td className="py-2 px-3 font-bold text-white">{r.name}</td>
                <td className="py-2 px-3 text-center text-xs">
                  {r.played ? (
                    <span className="text-emerald-300 font-bold">✅</span>
                  ) : (
                    <span className="text-neutral-500">⬜</span>
                  )}
                </td>
                <td className="py-2 px-3 text-center font-black text-amber-300 tabular-nums">
                  {r.bullets}발
                </td>
                <td className="py-2 px-3 text-right font-bold text-emerald-300 tabular-nums">
                  {r.prizeWon > 0 ? `+${r.prizeWon.toLocaleString("ko-KR")}원` : "0원"}
                </td>
                <td className="py-2 px-3 text-right font-bold text-rose-400 tabular-nums">
                  {r.penaltyWon > 0 ? `-${r.penaltyWon.toLocaleString("ko-KR")}원` : "0원"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function NansaDayBoardOverlayPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-transparent" />}>
      <NansaDayBoardInner />
    </Suspense>
  );
}

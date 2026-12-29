"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { audioManager } from "@/lib/audioManager";
import { ONE_SHOT_SIG_ID } from "@/lib/sig-roulette";
import { MOCK_SIGS } from "@/lib/sigClient";
import { DEFAULT_SIG_RAIN_CONFIG, DEFAULT_SIG_RAIN_PRESETS } from "@/lib/sig-rain-engine";
import { connectSigRainSync, postSigRainAction } from "@/lib/sig-rain-sync";
import type { SigItem } from "@/types/sig";
import type { SigRainConfig, SigRainItem, SigRainPreset, SigRainSoldLog } from "@/types/sig-rain";

export default function AdminSigRainPage() {
  const [roomId, setRoomId] = useState("default");
  const [accountUserId, setAccountUserId] = useState("");
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [sigs, setSigs] = useState<SigItem[]>(MOCK_SIGS);
  const [sigSource, setSigSource] = useState<"external" | "mock">("mock");
  const [sigSearch, setSigSearch] = useState("");
  const [config, setConfig] = useState<SigRainConfig>(DEFAULT_SIG_RAIN_CONFIG);
  const [items, setItems] = useState<SigRainItem[]>([]);
  const [soldLogs, setSoldLogs] = useState<SigRainSoldLog[]>([]);
  const [buyerNote, setBuyerNote] = useState("");
  const [fallingSearch, setFallingSearch] = useState("");
  const [sfxUploading, setSfxUploading] = useState(false);
  const [expireSfxUploading, setExpireSfxUploading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const sfxInputRef = useRef<HTMLInputElement | null>(null);
  const expireSfxInputRef = useRef<HTMLInputElement | null>(null);
  const serverOffsetRef = useRef<number>(0);
  const configTimerRef = useRef<number | null>(null);
  const ignoreConfigSyncUntilRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  }, []);

  const loadSigs = useCallback(async (uParam?: string) => {
    try {
      let resolvedUid = uParam || "";
      if (!resolvedUid) {
        const meRes = await fetch("/api/auth/me", { cache: "no-store" });
        if (meRes.ok) {
          const meData = (await meRes.json()) as { user?: { id?: string } | null };
          resolvedUid = String(meData?.user?.id || "").trim();
        }
      }
      if (resolvedUid) {
        setAccountUserId(resolvedUid);
      }

      const stateUrl = resolvedUid
        ? `/api/state?u=${encodeURIComponent(resolvedUid)}`
        : "/api/state";
      const stateRes = await fetch(stateUrl, { cache: "no-store" });
      if (stateRes.ok) {
        const data = (await stateRes.json()) as {
          members?: Array<{ id: string; name: string }>;
          sigInventory?: Array<{ id?: string; name?: string; price?: number; imageUrl?: string }>;
        };
        if (Array.isArray(data.members)) {
          const validMembers = data.members.filter(
            (m) => m && String(m.name || "").trim() && !String(m.name).includes("운영비")
          );
          setMembers(validMembers);
          setSelectedMemberId((prev) =>
            prev && validMembers.some((m) => m.id === prev)
              ? prev
              : validMembers[0]?.id || ""
          );
        }
        if (Array.isArray(data.sigInventory)) {
          const mapped = data.sigInventory
            .map((it, idx) => ({
              id: String(it.id || `inv-${idx}`),
              sigCode: String(it.name || it.id || `SIG_${idx}`),
              name: String(it.name || `시그 ${idx + 1}`),
              price: Math.max(0, Math.round(Number(it.price || 0))),
              imageUrl: it.imageUrl ? String(it.imageUrl) : undefined,
            }))
            .filter(
              (it) =>
                it.price > 0 &&
                it.id !== ONE_SHOT_SIG_ID &&
                !/^한방\s*(시그|구매)/.test(it.name.trim())
            );
          if (mapped.length > 0) {
            setSigs(mapped);
            setSigSource("external");
            return;
          }
        }
      }
      const res = await fetch("/api/sigs", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { sigs?: SigItem[]; source?: "external" | "mock" };
        if (Array.isArray(data.sigs) && data.sigs.length > 0) {
          setSigs(data.sigs.filter((s) => s.price > 0));
          setSigSource(data.source || "mock");
        }
      }
    } catch {
      setSigs(MOCK_SIGS);
      setSigSource("mock");
    }
  }, []);

  useEffect(() => {
    const uParam = new URLSearchParams(window.location.search).get("u")?.trim();
    const rParam = new URLSearchParams(window.location.search).get("roomId")?.trim();
    if (rParam || uParam) {
      setRoomId(rParam || uParam || "default");
    }
    void loadSigs(uParam || undefined);
  }, [loadSigs]);

  useEffect(() => {
    const unsub = connectSigRainSync(roomId, (event) => {
      if (event.type === "sigRain:sync") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setConfig(event.payload.config);
        setItems(event.payload.items || []);
        setSoldLogs(event.payload.soldLogs || []);
      } else if (event.type === "sigRain:spawn") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems((prev) =>
          prev.some((it) => it.id === event.payload.item.id) ? prev : [...prev, event.payload.item]
        );
      } else if (event.type === "sigRain:sold") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems((prev) =>
          prev.map((it) => (it.id === event.payload.item.id ? event.payload.item : it))
        );
        setSoldLogs((prev) => [event.payload.log, ...prev].slice(0, 50));
      } else if (event.type === "sigRain:expire") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems((prev) =>
          prev.map((it) =>
            it.id === event.payload.itemId
              ? { ...it, status: "EXPIRED", expiredAt: event.payload.serverNow }
              : it
          )
        );
      } else if (event.type === "sigRain:config") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        if (Date.now() >= ignoreConfigSyncUntilRef.current) {
          setConfig(event.payload.config);
        }
      } else if (event.type === "sigRain:logs") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setSoldLogs(event.payload.soldLogs || []);
      } else if (event.type === "sigRain:clear") {
        serverOffsetRef.current = event.payload.serverNow - Date.now();
        setItems([]);
      }
    });
    return unsub;
  }, [roomId]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetRef.current);
    }, 150);
    return () => window.clearInterval(id);
  }, []);

  const fallingItems = useMemo(() => {
    const base = items.filter((it) => it.status === "FALLING");
    const q = fallingSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (it) => it.name.toLowerCase().includes(q) || String(it.price).includes(q)
    );
  }, [fallingSearch, items]);

  const filteredSigs = useMemo(() => {
    const q = sigSearch.trim().toLowerCase();
    if (!q) return sigs.slice(0, 60);
    return sigs
      .filter((s) => s.name.toLowerCase().includes(q) || String(s.price).includes(q))
      .slice(0, 60);
  }, [sigSearch, sigs]);

  const presets = config.presets && config.presets.length > 0 ? config.presets : DEFAULT_SIG_RAIN_PRESETS;
  const activePresetIdx = Math.max(
    0,
    Math.min(presets.length - 1, config.currentPresetIndex ?? 0)
  );
  const activePreset = presets[activePresetIdx];
  const nextPresetIdx = (activePresetIdx + 1) % presets.length;
  const usePresetSeq = config.usePresetSequence !== false;

  const matchingRangeCount = useMemo(() => {
    const minP = Math.max(0, (usePresetSeq && activePreset ? activePreset.minPrice : config.minPrice) || 0);
    const maxP = Math.max(0, (usePresetSeq && activePreset ? activePreset.maxPrice : config.maxPrice) || 0);
    return sigs.filter((s) => {
      if (minP > 0 && s.price < minP) return false;
      if (maxP > 0 && s.price > maxP) return false;
      return true;
    }).length;
  }, [activePreset, config.maxPrice, config.minPrice, sigs, usePresetSeq]);

  const weightSum =
    config.weights.x1 +
    config.weights.x2 +
    config.weights.x3 +
    (config.weights.x4 ?? 0) +
    config.weights.x5;

  const pushConfig = (next: SigRainConfig, immediate = false) => {
    setConfig(next);
    ignoreConfigSyncUntilRef.current = Date.now() + 1200;
    if (configTimerRef.current !== null) {
      window.clearTimeout(configTimerRef.current);
      configTimerRef.current = null;
    }
    if (immediate) {
      void postSigRainAction(roomId, {
        type: "sigRain:config",
        config: next,
        catalog: sigs,
      });
    } else {
      configTimerRef.current = window.setTimeout(() => {
        configTimerRef.current = null;
        void postSigRainAction(roomId, {
          type: "sigRain:config",
          config: next,
          catalog: sigs,
        });
      }, 280);
    }
  };

  const updatePreset = (idx: number, patch: Partial<SigRainPreset>) => {
    const nextPresets = presets.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    pushConfig({ ...config, presets: nextPresets });
  };

  const addPreset = () => {
    const nextIdx = presets.length + 1;
    const nextPresets: SigRainPreset[] = [
      ...presets,
      {
        id: `preset-${Date.now()}`,
        name: `${nextIdx}단계`,
        spawnCount: 5,
        minPrice: 0,
        maxPrice: 0,
        fallDurationSec: 10,
        spreadSec: 4,
        randomMultiplierEnabled: true,
      },
    ];
    pushConfig({ ...config, presets: nextPresets });
  };

  const removePreset = (idx: number) => {
    if (presets.length <= 1) return;
    const nextPresets = presets.filter((_, i) => i !== idx);
    const nextCurrent = Math.max(0, Math.min(nextPresets.length - 1, activePresetIdx));
    pushConfig({ ...config, presets: nextPresets, currentPresetIndex: nextCurrent });
  };

  const playSoldSfxPreview = () => {
    const vol = config.soldSfxVolume ?? 0.8;
    if (config.soldSfxUrl) {
      const audio = new Audio(config.soldSfxUrl);
      audio.volume = Math.max(0, Math.min(1, vol));
      void audio.play().catch(() => {
        audioManager.setMuted(false);
        audioManager.setVolume(vol);
        audioManager.play("CLEAR");
      });
      return;
    }
    audioManager.setMuted(false);
    audioManager.setVolume(vol);
    audioManager.play("CLEAR");
  };

  const handleUploadSfxFile = async (file: File) => {
    setSfxUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const uid = accountUserId || roomId;
      const url = uid
        ? `/api/upload/nansa-sfx?u=${encodeURIComponent(uid)}`
        : "/api/upload/nansa-sfx";
      const res = await fetch(url, { method: "POST", body: form });
      const data = (await res.json()) as { ok?: boolean; url?: string; name?: string; error?: string };
      if (!res.ok || !data.ok || !data.url) {
        showToast(data.error || "효과음 업로드에 실패했습니다.");
        return;
      }
      pushConfig(
        {
          ...config,
          soldSfxEnabled: true,
          soldSfxUrl: data.url,
          soldSfxName: data.name || file.name,
        },
        true
      );
      showToast(`효과음 적용 완료: ${data.name || file.name}`);
    } catch {
      showToast("효과음 업로드 중 오류가 발생했습니다.");
    } finally {
      setSfxUploading(false);
    }
  };

  const playExpireSfxPreview = (specificUrl?: string) => {
    const vol = Math.max(0, Math.min(1, config.expireSfxVolume ?? 0.8));
    const list = config.expireSfxFiles ?? [];
    const chosenUrl =
      specificUrl ||
      (list.length > 0 ? list[Math.floor(Math.random() * list.length)]?.url : undefined);
    if (chosenUrl) {
      const audio = new Audio(chosenUrl);
      audio.volume = vol;
      void audio.play().catch(() => {
        audioManager.setMuted(false);
        audioManager.setVolume(vol);
        audioManager.play("FAIL");
      });
      return;
    }
    audioManager.setMuted(false);
    audioManager.setVolume(vol);
    audioManager.play("FAIL");
  };

  const handleUploadExpireSfxFile = async (file: File) => {
    const currentList = config.expireSfxFiles ?? [];
    if (currentList.length >= 5) {
      showToast("폭파 효과음은 최대 5개까지 등록할 수 있습니다.");
      return;
    }
    setExpireSfxUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const uid = accountUserId || roomId;
      const url = uid
        ? `/api/upload/nansa-sfx?u=${encodeURIComponent(uid)}`
        : "/api/upload/nansa-sfx";
      const res = await fetch(url, { method: "POST", body: form });
      const data = (await res.json()) as { ok?: boolean; url?: string; name?: string; error?: string };
      if (!res.ok || !data.ok || !data.url) {
        showToast(data.error || "폭파 효과음 업로드에 실패했습니다.");
        return;
      }
      const nextList = [
        ...currentList,
        {
          id: `exp-sfx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          url: data.url,
          name: data.name || file.name,
        },
      ].slice(0, 5);
      pushConfig(
        {
          ...config,
          expireSfxEnabled: true,
          expireSfxFiles: nextList,
        },
        true
      );
      showToast(`폭파 효과음 등록 완료 (${nextList.length}/5): ${data.name || file.name}`);
    } catch {
      showToast("폭파 효과음 업로드 중 오류가 발생했습니다.");
    } finally {
      setExpireSfxUploading(false);
    }
  };

  const handlePlayRound = async () => {
    if (configTimerRef.current !== null) {
      window.clearTimeout(configTimerRef.current);
      configTimerRef.current = null;
    }
    await postSigRainAction(roomId, {
      type: "sigRain:config",
      config,
      catalog: sigs,
    });
    const res = await postSigRainAction<{
      ok?: boolean;
      reason?: string;
      items?: SigRainItem[];
      playedPreset?: SigRainPreset;
      nextPresetIndex?: number;
    }>(roomId, {
      type: "sigRain:play",
      catalog: sigs,
    });
    if (res?.ok) {
      const label = res.playedPreset ? `[${res.playedPreset.name}] ` : "";
      showToast(`▶ ${label}${res.items?.length ?? config.spawnCount}개 시그 낙하 시작!`);
    } else if (res?.reason === "no_matching_sigs") {
      showToast("현재 단계 금액대에 해당하는 시그가 없습니다.");
    }
  };

  const handleSpawn = (sig: SigItem) => {
    void postSigRainAction(roomId, {
      type: "sigRain:spawn",
      sig,
      catalog: sigs,
    });
  };

  const handleRandomSpawn = () => {
    const pool = sigs.length > 0 ? sigs : MOCK_SIGS;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen) handleSpawn(chosen);
  };

  const handleComplete = async (itemId: string) => {
    const targetMember = members.find((m) => m.id === selectedMemberId);
    if (!targetMember) {
      showToast("먼저 판매 완료할 대상 멤버를 선택해 주세요.");
      return;
    }
    const res = await postSigRainAction<{
      ok?: boolean;
      reason?: string;
      contribution?: {
        applied?: boolean;
        bonusAmount?: number;
        memberName?: string;
      };
    }>(roomId, {
      type: "sigRain:complete",
      itemId,
      soldBy: buyerNote.trim() || undefined,
      userId: accountUserId || undefined,
      targetMemberId: targetMember.id,
      targetMemberName: targetMember.name,
    });
    if (res?.ok) {
      if (res.contribution?.applied && (res.contribution.bonusAmount ?? 0) > 0) {
        showToast(
          `판매 완료! ${res.contribution.memberName || targetMember.name} 기여도 +${(
            res.contribution.bonusAmount ?? 0
          ).toLocaleString()} 반영`
        );
      } else {
        showToast(`판매 완료! (${targetMember.name})`);
      }
    } else if (res?.reason === "already_completed") {
      showToast("이미 판매 완료된 시그입니다.");
    } else if (res?.reason === "already_expired" || res?.reason === "not_found") {
      showToast("이미 바닥에 닿아 만료된 시그입니다.");
    }
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/70 px-5 py-3 backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/admin#overlay-settings"
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold border border-white/10"
          >
            ← 관리자 대시보드
          </Link>
          <div>
            <h1 className="text-base font-black">🌧️ 시그 낙하 (산성비) 제어 패널</h1>
            <p className="text-[11px] text-neutral-400">
              룸: <code className="text-sky-300">{roomId}</code> · 시그{" "}
              {sigs.length}개 ({sigSource === "external" ? "방송 인벤토리" : "기본 목 데이터"})
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const url = `${window.location.origin}/overlay/sig-rain?roomId=${encodeURIComponent(roomId)}&orientation=horizontal`;
              void navigator.clipboard?.writeText(url);
              showToast("가로(1920×1080) 오버레이 URL 복사 완료");
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-500"
          >
            가로 오버레이 URL 복사
          </button>
          <button
            type="button"
            onClick={() => {
              const url = `${window.location.origin}/overlay/sig-rain?roomId=${encodeURIComponent(roomId)}&orientation=vertical`;
              void navigator.clipboard?.writeText(url);
              showToast("세로(1080×1920) 오버레이 URL 복사 완료");
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500"
          >
            세로 오버레이 URL 복사
          </button>
          <Link
            href={`/overlay/sig-rain?roomId=${encodeURIComponent(roomId)}`}
            target="_blank"
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-neutral-800 hover:bg-neutral-700 border border-white/10"
          >
            오버레이 열기 ↗
          </Link>
        </div>
      </header>

      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xl">
          {toast}
        </div>
      ) : null}

      <main className="mx-auto max-w-7xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 좌측: 자동 낙하 / 배수 확률 / 시그 투하 */}
        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-xl border border-sky-400/30 bg-gradient-to-br from-sky-950/60 via-neutral-900/80 to-neutral-900/80 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold">▶ 라운드 PLAY · 단계별 프리셋</h2>
                {usePresetSeq && activePreset ? (
                  <p className="text-[11px] text-emerald-300 mt-0.5">
                    다음 실행: <strong>{activePreset.name}</strong> ({activePreset.spawnCount}개) →
                    실행 후 <strong>{presets[nextPresetIdx]?.name}</strong> 대기
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePlayRound()}
                  className="px-4 py-2 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25 transition"
                >
                  ▶ PLAY ({usePresetSeq && activePreset ? activePreset.name : `${config.spawnCount}개`})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void postSigRainAction(roomId, { type: "sigRain:clear" });
                    showToast("화면을 초기화했습니다.");
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-rose-950/80 hover:bg-rose-900 border border-rose-500/40 text-rose-200"
                >
                  초기화
                </button>
              </div>
            </div>

            {/* 단계별 프리셋 시퀀스 */}
            <div className="space-y-2 rounded-xl border border-white/10 bg-neutral-950/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={usePresetSeq}
                    onChange={(e) =>
                      pushConfig({ ...config, usePresetSequence: e.target.checked })
                    }
                    className="accent-emerald-400"
                  />
                  <span>프리셋 단계 순차 진행 (PLAY 시 다음 단계로 이동)</span>
                </label>
                <button
                  type="button"
                  onClick={addPreset}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-600 hover:bg-sky-500 text-white"
                >
                  + 단계 추가
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {presets.map((preset, idx) => {
                  const isCurrent = usePresetSeq && idx === activePresetIdx;
                  return (
                    <div
                      key={preset.id}
                      className={`rounded-lg border p-2.5 space-y-2 transition ${
                        isCurrent
                          ? "border-emerald-400 bg-emerald-950/30 ring-1 ring-emerald-400/40"
                          : "border-white/10 bg-neutral-900/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          {isCurrent ? (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-black">
                              ▶ 대기중
                            </span>
                          ) : null}
                          <input
                            value={preset.name}
                            onChange={(e) => updatePreset(idx, { name: e.target.value })}
                            className="w-full rounded bg-neutral-950 border border-white/10 px-2 py-1 text-xs font-bold text-white"
                          />
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              pushConfig({ ...config, currentPresetIndex: idx })
                            }
                            className="px-2 py-1 rounded text-[10px] font-bold bg-neutral-800 hover:bg-neutral-700 text-sky-300 border border-white/10"
                          >
                            선택
                          </button>
                          <button
                            type="button"
                            disabled={presets.length <= 1}
                            onClick={() => removePreset(idx)}
                            className="px-2 py-1 rounded text-[10px] font-bold bg-rose-950/60 hover:bg-rose-900 disabled:opacity-30 text-rose-200 border border-rose-500/30"
                          >
                            삭제
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5 text-[10px] text-neutral-400">
                        <label className="space-y-0.5">
                          <span>갯수</span>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={preset.spawnCount || ""}
                            onChange={(e) => {
                              const raw = e.target.value;
                              updatePreset(idx, {
                                spawnCount: raw === "" ? 0 : Math.min(30, Math.round(Number(raw) || 0)),
                              });
                            }}
                            onBlur={() => {
                              if (!preset.spawnCount || preset.spawnCount < 1) {
                                updatePreset(idx, { spawnCount: 1 });
                              }
                            }}
                            className="w-full rounded bg-neutral-950 border border-white/10 px-1.5 py-1 text-xs text-white"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span>최소금액</span>
                          <input
                            type="number"
                            min={0}
                            step={10}
                            value={preset.minPrice}
                            onChange={(e) =>
                              updatePreset(idx, {
                                minPrice: Math.max(0, Math.round(Number(e.target.value) || 0)),
                              })
                            }
                            className="w-full rounded bg-neutral-950 border border-white/10 px-1.5 py-1 text-xs text-white"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span>최대금액</span>
                          <input
                            type="number"
                            min={0}
                            step={10}
                            value={preset.maxPrice}
                            onChange={(e) =>
                              updatePreset(idx, {
                                maxPrice: Math.max(0, Math.round(Number(e.target.value) || 0)),
                              })
                            }
                            className="w-full rounded bg-neutral-950 border border-white/10 px-1.5 py-1 text-xs text-white"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span>낙하(초)</span>
                          <input
                            type="number"
                            min={2}
                            max={600}
                            value={preset.fallDurationSec || ""}
                            onChange={(e) => {
                              const raw = e.target.value;
                              updatePreset(idx, {
                                fallDurationSec: raw === "" ? 0 : Math.min(600, Number(raw) || 0),
                              });
                            }}
                            onBlur={() => {
                              if (!preset.fallDurationSec || preset.fallDurationSec < 2) {
                                updatePreset(idx, { fallDurationSec: 2 });
                              }
                            }}
                            className="w-full rounded bg-neutral-950 border border-white/10 px-1.5 py-1 text-xs text-white"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span>분산(초)</span>
                          <input
                            type="number"
                            min={0}
                            max={300}
                            step={0.5}
                            value={preset.spreadSec}
                            onChange={(e) =>
                              updatePreset(idx, {
                                spreadSec: Math.max(0, Math.min(300, Number(e.target.value) || 0)),
                              })
                            }
                            className="w-full rounded bg-neutral-950 border border-white/10 px-1.5 py-1 text-xs text-white"
                          />
                        </label>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={preset.randomMultiplierEnabled}
                          onChange={(e) =>
                            updatePreset(idx, { randomMultiplierEnabled: e.target.checked })
                          }
                          className="accent-emerald-400"
                        />
                        <span>이 단계 기여도 배수 랜덤 적용</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="text-xs text-neutral-300 space-y-1">
                <span>낙하 갯수 (개)</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={config.spawnCount || ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    pushConfig({
                      ...config,
                      spawnCount: raw === "" ? 0 : Math.min(30, Math.round(Number(raw) || 0)),
                    });
                  }}
                  onBlur={() => {
                    if (!config.spawnCount || config.spawnCount < 1) {
                      pushConfig({ ...config, spawnCount: 1 }, true);
                    }
                  }}
                  className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                />
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>낙하 시간 (초)</span>
                <input
                  type="number"
                  min={2}
                  max={600}
                  step={1}
                  value={config.fallDurationSec || ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    pushConfig({
                      ...config,
                      fallDurationSec: raw === "" ? 0 : Math.min(600, Number(raw) || 0),
                    });
                  }}
                  onBlur={() => {
                    if (!config.fallDurationSec || config.fallDurationSec < 2) {
                      pushConfig({ ...config, fallDurationSec: 2 }, true);
                    }
                  }}
                  className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                />
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>출발 분산 (초)</span>
                <input
                  type="number"
                  min={0}
                  max={300}
                  step={0.5}
                  value={config.spreadSec}
                  onChange={(e) =>
                    pushConfig({
                      ...config,
                      spreadSec: Math.max(0, Math.min(300, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="text-xs text-neutral-300 space-y-1">
                <span>최소 금액 (0 = 제한없음)</span>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={config.minPrice}
                  onChange={(e) =>
                    pushConfig({
                      ...config,
                      minPrice: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                />
              </label>
              <label className="text-xs text-neutral-300 space-y-1">
                <span>최대 금액 (0 = 제한없음)</span>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={config.maxPrice}
                  onChange={(e) =>
                    pushConfig({
                      ...config,
                      maxPrice: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
              <span>
                현재 금액대 해당 시그:{" "}
                <strong className={matchingRangeCount > 0 ? "text-sky-300" : "text-rose-400"}>
                  {matchingRangeCount}개
                </strong>
              </span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-neutral-300">
                  <span>UI 크기:</span>
                  <input
                    type="range"
                    min={50}
                    max={200}
                    step={5}
                    value={config.cardScalePct ?? 100}
                    onChange={(e) =>
                      pushConfig({
                        ...config,
                        cardScalePct: Math.max(50, Math.min(200, Number(e.target.value) || 100)),
                      })
                    }
                    className="w-24 accent-sky-400"
                  />
                  <span className="w-10 text-right font-bold text-sky-300 tabular-nums">
                    {config.cardScalePct ?? 100}%
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    pushConfig({
                      ...config,
                      soldSfxEnabled: !(config.soldSfxEnabled ?? true),
                    }, true)
                  }
                  className={`px-2.5 py-1 rounded-md font-bold border transition ${
                    (config.soldSfxEnabled ?? true)
                      ? "bg-emerald-700 border-emerald-400 text-white"
                      : "bg-neutral-800 border-white/10 text-neutral-400"
                  }`}
                >
                  {(config.soldSfxEnabled ?? true) ? "🔊 효과음 ON" : "🔇 효과음 OFF"}
                </button>
                {(config.soldSfxEnabled ?? true) ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.soldSfxVolume ?? 0.8}
                      onChange={(e) =>
                        pushConfig({
                          ...config,
                          soldSfxVolume: Number(e.target.value),
                        })
                      }
                      className="w-16 accent-emerald-400"
                      title="판매 완료 효과음 볼륨"
                    />
                    <button
                      type="button"
                      onClick={playSoldSfxPreview}
                      className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-[10px] font-bold text-emerald-200 whitespace-nowrap"
                    >
                      테스트
                    </button>
                    <input
                      ref={sfxInputRef}
                      type="file"
                      accept=".mp3,.wav,.ogg,.m4a,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void handleUploadSfxFile(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={sfxUploading}
                      onClick={() => sfxInputRef.current?.click()}
                      className="px-2 py-1 rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-400/40 text-[10px] font-bold text-sky-200 whitespace-nowrap disabled:opacity-50"
                    >
                      {sfxUploading ? "업로드 중..." : "📁 효과음 파일"}
                    </button>
                    {config.soldSfxUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          pushConfig(
                            { ...config, soldSfxUrl: "", soldSfxName: "" },
                            true
                          )
                        }
                        className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-[10px] text-neutral-300 whitespace-nowrap"
                        title={`현재: ${config.soldSfxName || "커스텀 효과음"}`}
                      >
                        기본음({config.soldSfxName?.slice(0, 10) || "커스텀"}) ✕
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() =>
                    pushConfig({ ...config, autoSpawnEnabled: !config.autoSpawnEnabled })
                  }
                  className={`px-2.5 py-1 rounded-md font-bold border transition ${
                    config.autoSpawnEnabled
                      ? "bg-sky-600 border-sky-400 text-white"
                      : "bg-neutral-800 border-white/10 text-neutral-400"
                  }`}
                >
                  {config.autoSpawnEnabled ? "🔁 연속 자동낙하 ON" : "⏸ 연속 자동낙하 OFF"}
                </button>
              </div>
            </div>

            {/* 타임오버 폭파 효과음 (최대 5개 랜덤 재생) */}
            <div className="space-y-2 pt-2 border-t border-white/10 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      pushConfig(
                        { ...config, expireSfxEnabled: !(config.expireSfxEnabled ?? true) },
                        true
                      )
                    }
                    className={`px-2.5 py-1 rounded-md font-bold border transition ${
                      (config.expireSfxEnabled ?? true)
                        ? "bg-orange-700 border-orange-400 text-white"
                        : "bg-neutral-800 border-white/10 text-neutral-400"
                    }`}
                  >
                    {(config.expireSfxEnabled ?? true) ? "💥 폭파음 ON" : "🔇 폭파음 OFF"}
                  </button>
                  <span className="text-neutral-300 font-semibold">
                    타임오버 폭파 효과음 ({(config.expireSfxFiles ?? []).length}/5)
                  </span>
                </div>
                {(config.expireSfxEnabled ?? true) ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.expireSfxVolume ?? 0.8}
                      onChange={(e) =>
                        pushConfig({ ...config, expireSfxVolume: Number(e.target.value) })
                      }
                      className="w-16 accent-orange-400"
                      title="폭파 효과음 볼륨"
                    />
                    <button
                      type="button"
                      onClick={() => playExpireSfxPreview()}
                      className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-[10px] font-bold text-orange-200 whitespace-nowrap"
                    >
                      🎲 랜덤 테스트
                    </button>
                    <input
                      ref={expireSfxInputRef}
                      type="file"
                      accept=".mp3,.wav,.ogg,.m4a,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void handleUploadExpireSfxFile(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={expireSfxUploading || (config.expireSfxFiles ?? []).length >= 5}
                      onClick={() => expireSfxInputRef.current?.click()}
                      className="px-2 py-1 rounded bg-orange-900/70 hover:bg-orange-800 border border-orange-400/40 text-[10px] font-bold text-orange-200 whitespace-nowrap disabled:opacity-40"
                    >
                      {expireSfxUploading ? "업로드 중..." : "+ 폭파음 등록"}
                    </button>
                  </div>
                ) : null}
              </div>

              {(config.expireSfxFiles ?? []).length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {(config.expireSfxFiles ?? []).map((sfx, sIdx) => (
                    <div
                      key={sfx.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-neutral-950/70 border border-white/10 px-2.5 py-1"
                    >
                      <span className="truncate text-neutral-200">
                        {sIdx + 1}. {sfx.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => playExpireSfxPreview(sfx.url)}
                          className="px-1.5 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-[10px] text-orange-200"
                        >
                          재생
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextList = (config.expireSfxFiles ?? []).filter(
                              (f) => f.id !== sfx.id
                            );
                            pushConfig({ ...config, expireSfxFiles: nextList }, true);
                          }}
                          className="px-1.5 py-0.5 rounded bg-rose-950/70 hover:bg-rose-900 text-[10px] text-rose-200"
                        >
                          삭제
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[10px] text-neutral-500">
                  등록된 폭파 효과음이 없으면 기본 실패음이 재생됩니다. (최대 5개 등록 시 랜덤 재생)
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-2 font-semibold text-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.randomMultiplierEnabled}
                    onChange={(e) =>
                      pushConfig({ ...config, randomMultiplierEnabled: e.target.checked })
                    }
                    className="accent-emerald-400"
                  />
                  <span>기여도 배수 랜덤 적용</span>
                </label>
                <span className={weightSum <= 0 ? "text-rose-400 font-bold" : "text-neutral-400"}>
                  가중치 합계: {weightSum} {weightSum <= 0 ? "(0 이하 불가 · 기본값 적용)" : ""}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {(["x1", "x2", "x3", "x4", "x5"] as const).map((key) => (
                  <label key={key} className="text-[11px] text-neutral-400 space-y-1">
                    <span className="font-bold text-white uppercase">{key}</span>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      disabled={!config.randomMultiplierEnabled}
                      value={config.weights[key] ?? 0}
                      onChange={(e) =>
                        pushConfig({
                          ...config,
                          weights: {
                            ...config.weights,
                            [key]: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className="w-full rounded bg-neutral-950 border border-white/10 px-2 py-1 text-xs text-white disabled:opacity-40"
                    />
                  </label>
                ))}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">🎯 시그 투하</h2>
              <button
                type="button"
                onClick={handleRandomSpawn}
                className="px-3 py-1.5 rounded-lg text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950"
              >
                🎲 랜덤 시그 투하
              </button>
            </div>
            <input
              value={sigSearch}
              onChange={(e) => setSigSearch(e.target.value)}
              placeholder="시그 이름 또는 가격 검색..."
              className="w-full rounded-lg bg-neutral-950 border border-white/10 px-3 py-2 text-xs text-white"
            />
            <div className="max-h-72 overflow-y-auto grid grid-cols-2 gap-2 pr-1">
              {filteredSigs.map((sig) => (
                <button
                  key={sig.id}
                  type="button"
                  onClick={() => handleSpawn(sig)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-neutral-950/70 hover:border-sky-400/60 hover:bg-sky-950/30 px-2.5 py-2 text-left transition"
                >
                  <span className="text-xs font-bold text-white truncate">{sig.name}</span>
                  <span className="text-[11px] font-bold text-amber-300 shrink-0">
                    {sig.price.toLocaleString()}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* 우측: 실시간 낙하 중 목록 + 판매 완료 로그 */}
        <div className="lg:col-span-7 space-y-5">
          <section className="rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">
                🌧️ 실시간 낙하 중 ({fallingItems.length}건)
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={fallingSearch}
                  onChange={(e) => setFallingSearch(e.target.value)}
                  placeholder="낙하 중 시그 검색..."
                  className="w-40 rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={buyerNote}
                  onChange={(e) => setBuyerNote(e.target.value)}
                  placeholder="구매자/메모 (선택)"
                  className="w-40 rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>

            {/* 대상 멤버 원클릭 선택 바 (판매 완료 전 필수 지정) */}
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-emerald-200">
                  👤 판매 완료 대상 멤버 선택 (필수)
                </span>
                {selectedMemberId ? (
                  <span className="text-emerald-300 font-bold">
                    선택됨: {members.find((m) => m.id === selectedMemberId)?.name}
                  </span>
                ) : (
                  <span className="text-rose-300 font-bold">멤버를 선택하세요</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {members.map((m) => {
                  const active = m.id === selectedMemberId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMemberId(m.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                        active
                          ? "bg-emerald-500 border-emerald-300 text-slate-950 shadow"
                          : "bg-neutral-900 border-white/10 text-neutral-300 hover:border-emerald-400/50"
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {fallingItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/10 py-10 text-center text-xs text-neutral-500">
                현재 떨어지는 시그가 없습니다. 좌측에서 ▶ PLAY를 누르거나 시그를 투하하세요.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
                {fallingItems.map((item) => {
                  const waitingSec = Math.max(0, (item.startedAt - nowMs) / 1000);
                  const elapsedSec = Math.max(0, (nowMs - item.startedAt) / 1000);
                  const pct =
                    nowMs < item.startedAt
                      ? 0
                      : Math.min(
                          100,
                          Math.round(((elapsedSec * item.speedPxPerSec) / 1100) * 100)
                        );
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-white/15 bg-neutral-950/85 p-2.5 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.imageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="w-12 h-9 rounded-md object-contain bg-black/50 border border-white/10 shrink-0"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-sky-500/20 text-sky-300 border border-sky-400/40 shrink-0">
                              x{item.multiplier}
                            </span>
                            <span className="text-xs font-black text-white truncate">
                              {item.name}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[11px]">
                            <span className="font-bold text-amber-300 tabular-nums">
                              {item.price.toLocaleString()}
                              {item.multiplier > 1
                                ? ` (+${(item.price * (item.multiplier - 1)).toLocaleString()})`
                                : ""}
                            </span>
                            {waitingSec > 0.1 ? (
                              <span className="text-[10px] text-neutral-400">
                                {waitingSec.toFixed(1)}s 대기
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-neutral-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-150"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!selectedMemberId}
                        onClick={() => void handleComplete(item.id)}
                        className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-neutral-800 disabled:text-neutral-500 text-slate-950 text-xs font-black shadow transition"
                      >
                        {selectedMemberId ? "판매 완료" : "멤버 선택 필요"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">🧾 판매 완료 로그 ({soldLogs.length}건)</h2>
              {soldLogs.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    void postSigRainAction(roomId, {
                      type: "sigRain:deleteLog",
                      logId: "ALL",
                    });
                    showToast("판매 완료 내역을 전체 삭제했습니다.");
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-[11px] font-bold text-rose-200"
                >
                  전체 삭제
                </button>
              ) : null}
            </div>
            {soldLogs.length === 0 ? (
              <div className="text-xs text-neutral-500 py-4 text-center">
                아직 판매 완료된 기록이 없습니다.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-white/5">
                {soldLogs.map((log) => (
                  <div
                    key={log.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-neutral-500 tabular-nums">
                        {new Date(log.soldAt).toLocaleTimeString("ko-KR")}
                      </span>
                      {log.soldMemberName ? (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 font-bold shrink-0">
                          {log.soldMemberName}
                        </span>
                      ) : null}
                      <span className="font-bold text-white truncate">{log.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                        x{log.multiplier}
                      </span>
                      {log.soldBy ? (
                        <span className="text-neutral-400 truncate">({log.soldBy})</span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-amber-300 tabular-nums">
                        {log.price.toLocaleString()} → {log.finalContribution.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void postSigRainAction(roomId, {
                            type: "sigRain:deleteLog",
                            logId: log.id,
                          });
                        }}
                        className="px-1.5 py-0.5 rounded bg-neutral-800 hover:bg-rose-900 text-neutral-400 hover:text-rose-200 text-[10px] font-bold"
                        title="이 내역 삭제"
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DEFAULT_BOARD, GOLDEN_KEY_CARDS, INITIAL_GAME_STATE } from "@/data/defaultBoard";
import { DEFAULT_SIG_RULES } from "@/lib/marble-engine";
import {
  applyGoldenKeyCardEffect,
  applyPhaseResult,
  BOARD_SIZE,
  computeMovePath,
  createBroadcastSyncAdapter,
  getNextActiveTurnIndex,
  pickSigForTile,
  pickSuddenMission,
  resetPhaseToIdle,
  resolveEffectiveTimerSeconds,
  rollTwoDice,
  stampState,
} from "@/lib/marble-sync";
import { isOperatingSettlementMember } from "@/lib/settlement-utils";
import { ONE_SHOT_SIG_ID } from "@/lib/sig-roulette";
import {
  connectSync,
  consumeMarbleQueue,
  pushGameState,
  removeMarbleQueue,
  updateMarbleSettings,
} from "@/lib/sync";
import type { BoardTile, CrewMember, GameState, MarbleBoardTheme, ResultType, TileType } from "@/types/game";
import type { SigItem } from "@/types/sig";
import type { QueuedRoll, SigRule } from "@/types/webhook";

const CREW_COLOR_PRESETS = ["#38bdf8", "#f472b6", "#a78bfa", "#34d399", "#fbbf24", "#fb7185"];

const BOARD_THEMES: Array<{
  id: MarbleBoardTheme;
  label: string;
  desc: string;
  previewBg: string;
}> = [
  { id: "classicGlass", label: "다크 글래스", desc: "반투명 다크 + 컬러 띠", previewBg: "linear-gradient(135deg,#0f172a,#1e293b)" },
  { id: "toonPop", label: "툰 · 카툰 팝", desc: "만화 잉크 외곽선 + 밝은 카드", previewBg: "linear-gradient(135deg,#fef3c7,#fde68a)" },
  { id: "royalGold", label: "로얄 골드", desc: "네이비 + 럭셔리 골드 프레임", previewBg: "linear-gradient(135deg,#0b132b,#78350f)" },
  { id: "pastelCandy", label: "파스텔 캔디", desc: "부드러운 파스텔 보드", previewBg: "linear-gradient(135deg,#fce7f3,#e0e7ff)" },
  { id: "cyberArcade", label: "사이버 아케이드", desc: "시안/마젠타 아케이드", previewBg: "linear-gradient(135deg,#090d16,#311042)" },
];

const TILE_TYPES: { value: TileType; label: string }[] = [
  { value: "START", label: "출발 (#00)" },
  { value: "SIG_MYSTERY", label: "??? 시그칸" },
  { value: "MULTIPLIER_2X", label: "기여도 2배" },
  { value: "MULTIPLIER_3X", label: "기여도 3배" },
  { value: "DOUBLE_OR_NOTHING", label: "돌발 미션" },
  { value: "HELL", label: "지옥칸" },
  { value: "PRISON", label: "감옥 (#07)" },
  { value: "CHANCE", label: "행운의 찬스카드" },
  { value: "WORLD_TOUR", label: "월드투어" },
];

export default function MarbleAdminPage() {
  const [gameState, setGameState] = useState<GameState>(INITIAL_GAME_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [newCrewName, setNewCrewName] = useState("");
  const [newCrewAvatar, setNewCrewAvatar] = useState("");
  const [newCrewColor, setNewCrewColor] = useState(CREW_COLOR_PRESETS[3]);
  const [selectedCrewId, setSelectedCrewId] = useState<string>("");
  const [openCardOnClick, setOpenCardOnClick] = useState(false);
  const [boardClickMode, setBoardClickMode] = useState<"MOVE" | "EDIT">("EDIT");
  const [adminTab, setAdminTab] = useState<"PLAY" | "BOARD" | "SETTINGS">("PLAY");
  const [editingTileId, setEditingTileId] = useState<number>(1);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [rollQueue, setRollQueue] = useState<QueuedRoll[]>([]);
  const [autoTriggerEnabled, setAutoTriggerEnabled] = useState<boolean>(true);
  const [sigRules, setSigRules] = useState<SigRule[]>(DEFAULT_SIG_RULES);
  const [sigs, setSigs] = useState<SigItem[]>([]);
  const [sigSource, setSigSource] = useState<"external" | "mock">("mock");
  const [sigLoading, setSigLoading] = useState(false);
  const [sigSearch, setSigSearch] = useState("");
  const [memberSyncLoading, setMemberSyncLoading] = useState(false);
  const [swapTargetCrewId, setSwapTargetCrewId] = useState<string>("");
  const [dragTileId, setDragTileId] = useState<number | null>(null);

  const adapterRef = useRef<ReturnType<typeof createBroadcastSyncAdapter> | null>(null);
  const stateRef = useRef<GameState>(INITIAL_GAME_STATE);
  const timersRef = useRef<number[]>([]);
  const tileSyncTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clearScheduledAnimations = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    const id = window.setTimeout(() => setToast(null), 2200);
    timersRef.current.push(id);
  }, []);

  const commitState = useCallback(
    (updater: (prev: GameState) => GameState, opts?: { localOnly?: boolean }) => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setGameState(next);
      if (opts?.localOnly) {
        adapterRef.current?.publish(next);
      } else {
        void pushGameState(next);
      }
    },
    []
  );

  const syncBroadcastMembers = useCallback(async () => {
    setMemberSyncLoading(true);
    try {
      const uParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("u")?.trim() || ""
          : "";
      const url = uParam ? `/api/state?u=${encodeURIComponent(uParam)}` : "/api/state";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        showToast("방송 멤버를 불러오지 못했습니다. (로그인 또는 ?u=계정 확인)");
        return;
      }
      const data = (await res.json()) as {
        members?: Array<{ id: string; name: string; imageUrl?: string; avatarUrl?: string }>;
        excludedMemberIds?: string[];
      };
      const rawMembers = Array.isArray(data?.members) ? data.members : [];
      const excludedSet = new Set(
        Array.isArray(data?.excludedMemberIds) ? data.excludedMemberIds : []
      );
      const filtered = rawMembers.filter(
        (m) =>
          m &&
          String(m.name || "").trim() &&
          !isOperatingSettlementMember(m as Parameters<typeof isOperatingSettlementMember>[0]) &&
          !String(m.name).includes("운영비")
      );
      if (filtered.length === 0) {
        showToast("가져올 방송 멤버가 없습니다.");
        return;
      }
      commitState((prev) => {
        const nextCrew: CrewMember[] = filtered.map((m, idx) => {
          const existing = prev.crew.find(
            (c) => c.id === m.id || c.name === String(m.name).trim()
          );
          return {
            id: m.id || `crew-${idx + 1}`,
            name: String(m.name).trim(),
            avatarUrl: existing?.avatarUrl || m.avatarUrl || m.imageUrl || "",
            color:
              existing?.color ||
              CREW_COLOR_PRESETS[idx % CREW_COLOR_PRESETS.length],
            position: existing?.position ?? 0,
            excluded: existing?.excluded ?? excludedSet.has(m.id),
          };
        });
        const firstActiveIdx = Math.max(0, nextCrew.findIndex((c) => !c.excluded));
        return stampState(prev, {
          crew: nextCrew,
          currentTurnIndex: firstActiveIdx,
        });
      });
      showToast(`방송 멤버 ${filtered.length}명을 불러왔습니다.`);
    } catch {
      showToast("방송 멤버 불러오기 중 오류가 발생했습니다.");
    } finally {
      setMemberSyncLoading(false);
    }
  }, [commitState, showToast]);

  const syncSigs = useCallback(
    async (refresh = false) => {
      setSigLoading(true);
      try {
        // 1. Toona 허브 연결 여부 확인 후 연결된 경우에만 실시간 시그 목록 조회 (409 방지)
        const hubRes = await fetch("/api/toona/hub", { cache: "no-store" });
        const hubData = hubRes.ok
          ? ((await hubRes.json()) as { linked?: boolean })
          : { linked: false };

        if (hubData.linked) {
          const toonaRes = await fetch("/api/toona/signatures", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ useHubSession: true }),
            cache: "no-store",
          });
          if (toonaRes.ok) {
            const toonaData = (await toonaRes.json()) as {
              ok?: boolean;
              items?: Array<{ id?: string; name?: string; price?: number; imageUrl?: string }>;
            };
            if (toonaData.ok && Array.isArray(toonaData.items)) {
              const mapped: SigItem[] = toonaData.items
                .map((it, idx) => ({
                  id: String(it.id || `toona-${idx}`),
                  sigCode: String(it.name || it.id || `SIG_${idx}`),
                  name: String(it.name || `시그 ${idx + 1}`),
                  price: Math.max(0, Math.round(Number(it.price || 0))),
                  category: "Toona",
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
                if (refresh) {
                  showToast(`Toona 허브 시그 ${mapped.length}개를 동기화했습니다.`);
                }
                return;
              }
            }
          }
        }

        // 2. 메인 방송 상태(/api/state -> sigInventory)에서 price > 0 시그만 조회
        const stateRes = await fetch("/api/state", { cache: "no-store" });
        if (stateRes.ok) {
          const stateData = (await stateRes.json()) as {
            sigInventory?: Array<{ id?: string; name?: string; price?: number; imageUrl?: string }>;
          };
          if (Array.isArray(stateData.sigInventory)) {
            const mapped: SigItem[] = stateData.sigInventory
              .map((it, idx) => ({
                id: String(it.id || `inv-${idx}`),
                sigCode: String(it.name || it.id || `SIG_${idx}`),
                name: String(it.name || `시그 ${idx + 1}`),
                price: Math.max(0, Math.round(Number(it.price || 0))),
                category: "방송 시그",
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
              if (refresh) {
                showToast(`방송 시그 인벤토리 ${mapped.length}개를 동기화했습니다.`);
              }
              return;
            }
          }
        }

        // 3. 폴백: /api/sigs (SIG_API_BASE_URL 또는 로컬 목 데이터)
        const res = await fetch(`/api/sigs${refresh ? "?refresh=true" : ""}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          sigs?: SigItem[];
          source?: "external" | "mock";
        };
        if (Array.isArray(data.sigs)) setSigs(data.sigs.filter((s) => s.price > 0));
        if (data.source) setSigSource(data.source);
        if (refresh) {
          showToast(
            `시그 리스트 동기화 완료 (${data.sigs?.length ?? 0}개 · ${
              data.source === "external" ? "외부 API" : "로컬 목 데이터"
            })`
          );
        }
      } catch {
        if (refresh) showToast("시그 리스트 동기화에 실패했습니다.");
      } finally {
        setSigLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    const adapter = createBroadcastSyncAdapter();
    adapterRef.current = adapter;
    const initial = adapter.loadInitial() ?? INITIAL_GAME_STATE;
    stateRef.current = initial;
    setGameState(initial);
    setSelectedCrewId(initial.crew[initial.currentTurnIndex]?.id || initial.crew[0]?.id || "");
    setHydrated(true);
    void syncSigs(false);

    let pushedLocalToServer = false;
    const reconcileWithServer = (snap: {
      gameState?: GameState;
      rollQueue?: QueuedRoll[];
      autoTriggerEnabled?: boolean;
      sigRules?: SigRule[];
    }) => {
      if (snap.gameState) {
        if (snap.gameState.revision > stateRef.current.revision) {
          stateRef.current = snap.gameState;
          setGameState(snap.gameState);
          adapterRef.current?.publish(snap.gameState);
        } else if (
          !pushedLocalToServer &&
          stateRef.current.revision > snap.gameState.revision
        ) {
          pushedLocalToServer = true;
          void pushGameState(stateRef.current);
        }
      }
      if (Array.isArray(snap.rollQueue)) setRollQueue(snap.rollQueue);
      if (typeof snap.autoTriggerEnabled === "boolean") {
        setAutoTriggerEnabled(snap.autoTriggerEnabled);
      }
      if (Array.isArray(snap.sigRules) && snap.sigRules.length > 0) {
        setSigRules(snap.sigRules);
      }
    };

    void fetch("/api/marble/state", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const snap = (await res.json()) as {
          gameState?: GameState;
          rollQueue?: QueuedRoll[];
          autoTriggerEnabled?: boolean;
          sigRules?: SigRule[];
        };
        reconcileWithServer(snap);
      })
      .catch(() => {
        // ignore initial fetch error
      });

    const unsubscribe = connectSync({
      onStateSync: reconcileWithServer,
      onQueueUpdate: (q) => setRollQueue(q),
    });

    return () => {
      unsubscribe();
      clearScheduledAnimations();
    };
  }, [clearScheduledAnimations]);

  useEffect(() => {
    if (!gameState.timerRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [gameState.timerRunning]);

  // 주사위 연출(ROLLING/MOVING/CARD_POPUP) 중 SSE가 누락되더라도 어드민이 멈추지 않도록 보정 폴링
  useEffect(() => {
    if (
      gameState.phase !== "ROLLING" &&
      gameState.phase !== "MOVING" &&
      gameState.phase !== "CARD_POPUP"
    ) {
      return;
    }
    let cancelled = false;
    const id = window.setInterval(() => {
      void fetch("/api/marble/state", { cache: "no-store" })
        .then(async (res) => {
          if (!res.ok || cancelled) return;
          const snap = (await res.json()) as { gameState?: GameState };
          if (snap?.gameState && snap.gameState.revision > stateRef.current.revision) {
            stateRef.current = snap.gameState;
            setGameState(snap.gameState);
            adapterRef.current?.publish(snap.gameState);
          }
        })
        .catch(() => {
          // ignore transient poll errors
        });
    }, 700);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [gameState.phase]);

  const activeCrew =
    (gameState.crew[gameState.currentTurnIndex] &&
    !gameState.crew[gameState.currentTurnIndex].excluded
      ? gameState.crew[gameState.currentTurnIndex]
      : gameState.crew.find((c) => !c.excluded)) ?? null;
  const participatingCrew = gameState.crew.filter((c) => !c.excluded);
  const effectiveTargetCrewId =
    gameState.crew.some((c) => c.id === selectedCrewId)
      ? selectedCrewId
      : activeCrew?.id || "";

  const effectiveTimerSeconds = resolveEffectiveTimerSeconds(gameState, nowMs);

  const handleRollDice = useCallback(
    (forcedRoll?: number, mode: "NORMAL" | "GOLDEN" = "NORMAL") => {
      const current = stateRef.current;
      const crew = current.crew[current.currentTurnIndex] ?? current.crew[0];
      if (!crew) return;
      clearScheduledAnimations();

      void fetch("/api/marble/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "ROLL_DICE",
          forcedRoll,
          mode,
          sigs,
          gameState: current,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const snap = (await res.json()) as { gameState?: GameState };
          if (snap?.gameState && snap.gameState.revision >= stateRef.current.revision) {
            stateRef.current = snap.gameState;
            setGameState(snap.gameState);
          }
        })
        .catch(() => {
          showToast("주사위 요청 전송에 실패했습니다.");
        });
    },
    [clearScheduledAnimations, showToast, sigs]
  );

  const handleForceMoveToTile = useCallback(
    (tileId: number) => {
      const targetId = effectiveTargetCrewId;
      if (!targetId) return;
      clearScheduledAnimations();
      commitState((prev) => {
        const targetMember = prev.crew.find((c) => c.id === targetId);
        const prevPos = targetMember?.position ?? 0;
        const nextCrew = prev.crew.map((c) =>
          c.id === targetId ? { ...c, position: tileId } : c
        );
        const tile = prev.board[tileId];
        const dur = tile?.defaultTimerSec ?? 30;
        const drawnKey =
          tile?.type === "CHANCE"
            ? GOLDEN_KEY_CARDS[Math.floor(Math.random() * GOLDEN_KEY_CARDS.length)]
            : null;
        const openedSig = openCardOnClick ? pickSigForTile(tile, sigs) : null;
        const suddenMission =
          openCardOnClick && tile?.type === "DOUBLE_OR_NOTHING" ? pickSuddenMission() : null;
        const shouldAutoStartTimer =
          Boolean(openedSig) || tile?.type === "DOUBLE_OR_NOTHING";
        return stampState(prev, {
          crew: nextCrew,
          previousPosition: prevPos,
          movingPath: [tileId],
          ...(openCardOnClick
            ? {
                phase: "CARD_POPUP",
                activeTileIndex: tileId,
                goldenKeyCard: drawnKey,
                openedSig,
                statusBanner:
                  tile?.type === "HELL"
                    ? "해당 시그 판매 실패 시 출발지로 이동"
                    : tile?.type === "DOUBLE_OR_NOTHING" && suddenMission
                    ? `돌발 미션: ${suddenMission.title} (${suddenMission.description})`
                    : "시그 판매 대기",
                timerSeconds: dur,
                timerDurationSeconds: dur,
                timerRunning: shouldAutoStartTimer,
                timerLastTickAt: shouldAutoStartTimer ? Date.now() : null,
              }
            : {}),
        });
      });
      showToast(`크루원 말을 ${tileId}번 칸으로 이동했습니다.`);
    },
    [effectiveTargetCrewId, openCardOnClick, clearScheduledAnimations, commitState, showToast, sigs]
  );

  const handleStartMissionDock = useCallback(() => {
    clearScheduledAnimations();
    commitState((prev) => {
      const tileIdx =
        prev.activeTileIndex ??
        prev.crew[prev.currentTurnIndex]?.position ??
        0;
      const tile = prev.board[tileIdx];
      const dur = prev.timerDurationSeconds || tile?.defaultTimerSec || 30;
      return stampState(prev, {
        phase: "ACTIVE_DOCKED",
        activeTileIndex: tileIdx,
        timerDurationSeconds: dur,
        timerSeconds: prev.timerSeconds > 0 ? prev.timerSeconds : dur,
        timerRunning: true,
        timerLastTickAt: Date.now(),
      });
    });
  }, [clearScheduledAnimations, commitState]);

  const handleToggleTimer = useCallback(() => {
    const now = Date.now();
    commitState((prev) => {
      if (prev.timerRunning) {
        const remaining = resolveEffectiveTimerSeconds(prev, now);
        return stampState(prev, {
          timerSeconds: remaining,
          timerRunning: false,
          timerLastTickAt: null,
        });
      }
      const tileIdx =
        prev.activeTileIndex ??
        prev.crew[prev.currentTurnIndex]?.position ??
        0;
      const dur = prev.timerDurationSeconds || prev.board[tileIdx]?.defaultTimerSec || 30;
      return stampState(prev, {
        phase: prev.phase === "IDLE" || prev.phase === "CARD_POPUP" ? "ACTIVE_DOCKED" : prev.phase,
        activeTileIndex: tileIdx,
        timerDurationSeconds: dur,
        timerSeconds: prev.timerSeconds > 0 ? prev.timerSeconds : dur,
        timerRunning: true,
        timerLastTickAt: now,
      });
    });
  }, [commitState]);

  const handleResetTimer = useCallback(() => {
    commitState((prev) => {
      const tileIdx =
        prev.activeTileIndex ??
        prev.crew[prev.currentTurnIndex]?.position ??
        0;
      const dur = prev.board[tileIdx]?.defaultTimerSec ?? 30;
      return stampState(prev, {
        timerSeconds: dur,
        timerDurationSeconds: dur,
        timerRunning: false,
        timerLastTickAt: null,
      });
    });
  }, [commitState]);

  const handleResult = useCallback(
    (resultType: ResultType) => {
      clearScheduledAnimations();
      const snapshotBefore = stateRef.current;
      let penaltyToast: string | null = null;
      commitState((prev) => {
        const next = applyPhaseResult(prev, resultType);
        if (resultType === "FAIL" && next.failPenalty) {
          penaltyToast = next.failPenalty.autoShieldUsed
            ? next.failPenalty.title
            : `실패 처리 → ${next.failPenalty.title}`;
        }
        return next;
      });
      if (resultType === "CLEAR" && snapshotBefore.openedSig) {
        const sig = snapshotBefore.openedSig;
        const tileIdx = snapshotBefore.activeTileIndex;
        const tile = tileIdx !== null ? snapshotBefore.board[tileIdx] : undefined;
        const mult = Math.max(1, Number(sig.multiplier ?? tile?.multiplier ?? 1));
        const targetCrew =
          (snapshotBefore.crew[snapshotBefore.currentTurnIndex] &&
          !snapshotBefore.crew[snapshotBefore.currentTurnIndex].excluded
            ? snapshotBefore.crew[snapshotBefore.currentTurnIndex]
            : snapshotBefore.crew.find((c) => !c.excluded)) ?? null;
        if (sig.price > 0 && mult > 1 && targetCrew) {
          const uParam =
            typeof window !== "undefined"
              ? new URLSearchParams(window.location.search).get("u")?.trim() || ""
              : "";
          void fetch("/api/marble/contribution", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: uParam || undefined,
              memberId: targetCrew.id,
              memberName: targetCrew.name,
              baseSigPrice: sig.price,
              multiplier: mult,
              sigName: sig.name,
              logId: `marble_bonus_${snapshotBefore.revision}_${Date.now()}`,
            }),
          })
            .then(async (res) => {
              if (!res.ok) return;
              const data = (await res.json()) as {
                applied?: boolean;
                bonusAmount?: number;
                memberName?: string;
              };
              if (data.applied && (data.bonusAmount ?? 0) > 0) {
                showToast(
                  `${data.memberName || targetCrew.name} 기여도 +${(
                    data.bonusAmount ?? 0
                  ).toLocaleString()} 반영 (${mult}배 보너스)`
                );
              }
            })
            .catch(() => {
              /* ignore contribution sync errors */
            });
        }
      }
      if (penaltyToast) showToast(penaltyToast);
      const displayMs = resultType === "FAIL" ? 2800 : 1500;
      const idleId = window.setTimeout(() => {
        commitState((prev) => resetPhaseToIdle(prev, true));
      }, displayMs);
      timersRef.current.push(idleId);
    },
    [clearScheduledAnimations, commitState, showToast]
  );

  const handleForceClose = useCallback(() => {
    clearScheduledAnimations();
    commitState((prev) => resetPhaseToIdle(prev, false));
  }, [clearScheduledAnimations, commitState]);

  const readAvatarFile = useCallback(async (file: File): Promise<string> => {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("image_load_failed"));
        el.src = objectUrl;
      });
      const size = 256;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no_canvas_context");
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const side = Math.min(srcW, srcH);
      const sx = (srcW - side) / 2;
      // 세로 사진은 얼굴이 잘리지 않도록 상단 기준 크롭
      const sy = srcH > srcW ? Math.min((srcH - side) * 0.15, srcH - side) : 0;
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      return canvas.toDataURL("image/jpeg", 0.88);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }, []);

  const handleUpdateCrewAvatarFile = useCallback(
    async (crewId: string, file: File | null) => {
      if (!file) return;
      try {
        const dataUrl = await readAvatarFile(file);
        commitState((prev) =>
          stampState(prev, {
            crew: prev.crew.map((c) => (c.id === crewId ? { ...c, avatarUrl: dataUrl } : c)),
          })
        );
        showToast("프로필 사진을 업데이트했습니다.");
      } catch {
        showToast("이미지 파일을 읽지 못했습니다.");
      }
    },
    [commitState, readAvatarFile, showToast]
  );

  const handleAddCrew = () => {
    const name = newCrewName.trim();
    if (!name) return;
    const newMember: CrewMember = {
      id: `crew-${Date.now()}`,
      name,
      avatarUrl: newCrewAvatar.trim(),
      color: newCrewColor,
      position: 0,
    };
    commitState((prev) =>
      stampState(prev, {
        crew: [...prev.crew, newMember],
      })
    );
    setNewCrewName("");
    setNewCrewAvatar("");
    setNewCrewColor(CREW_COLOR_PRESETS[(gameState.crew.length + 1) % CREW_COLOR_PRESETS.length]);
  };

  const handleRemoveCrew = (id: string) => {
    commitState((prev) => {
      const nextCrew = prev.crew.filter((c) => c.id !== id);
      const nextTurn =
        nextCrew.length === 0 ? 0 : Math.min(prev.currentTurnIndex, nextCrew.length - 1);
      return stampState(prev, {
        crew: nextCrew,
        currentTurnIndex: nextTurn,
      });
    });
  };

  const handleMoveCrewOrder = (index: number, delta: -1 | 1) => {
    commitState((prev) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= prev.crew.length) return prev;
      const nextCrew = [...prev.crew];
      const [item] = nextCrew.splice(index, 1);
      nextCrew.splice(targetIdx, 0, item);
      let nextTurn = prev.currentTurnIndex;
      if (prev.currentTurnIndex === index) nextTurn = targetIdx;
      else if (prev.currentTurnIndex === targetIdx) nextTurn = index;
      return stampState(prev, { crew: nextCrew, currentTurnIndex: nextTurn });
    });
  };

  const handleUpdateTile = useCallback(
    (tileId: number, patch: Partial<BoardTile>, immediate = false) => {
      const next = stampState(stateRef.current, {
        board: stateRef.current.board.map((t) => (t.id === tileId ? { ...t, ...patch } : t)),
      });
      stateRef.current = next;
      setGameState(next);
      adapterRef.current?.publish(next);

      if (tileSyncTimerRef.current !== null) {
        window.clearTimeout(tileSyncTimerRef.current);
        tileSyncTimerRef.current = null;
      }
      if (immediate) {
        void pushGameState(next);
      } else {
        tileSyncTimerRef.current = window.setTimeout(() => {
          tileSyncTimerRef.current = null;
          void pushGameState(stateRef.current);
        }, 220);
      }
    },
    []
  );

  const handleSwapTiles = useCallback(
    (fromId: number, toId: number) => {
      if (fromId === toId) return;
      if (tileSyncTimerRef.current !== null) {
        window.clearTimeout(tileSyncTimerRef.current);
        tileSyncTimerRef.current = null;
      }
      commitState((prev) => {
        const a = prev.board.find((t) => t.id === fromId);
        const b = prev.board.find((t) => t.id === toId);
        if (!a || !b) return prev;
        return stampState(prev, {
          board: prev.board.map((t) => {
            if (t.id === fromId) return { ...b, id: fromId };
            if (t.id === toId) return { ...a, id: toId };
            return t;
          }),
        });
      });
      setEditingTileId(toId);
      showToast(`#${String(fromId).padStart(2, "0")} ↔ #${String(toId).padStart(2, "0")} 칸 위치를 바꿨습니다.`);
    },
    [commitState, showToast]
  );

  const applyTileTypeDefaults = useCallback(
    (tileId: number, nextType: TileType) => {
      const template = DEFAULT_BOARD.find((t) => t.type === nextType);
      if (!template) {
        handleUpdateTile(tileId, { type: nextType }, true);
        return;
      }
      handleUpdateTile(
        tileId,
        {
          type: nextType,
          title: template.title,
          shortTitle: template.shortTitle,
          description: template.description,
          imageUrl: template.imageUrl,
          multiplier: template.multiplier,
          defenseSig: template.defenseSig,
          linkedSigId: undefined,
        },
        true
      );
    },
    [handleUpdateTile]
  );

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(gameState.board, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marble-board-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${BOARD_SIZE}칸 보드 JSON을 내보냈습니다.`);
  };

  const handleImportJson = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed) || parsed.length !== BOARD_SIZE) {
        showToast(`${BOARD_SIZE}칸 형식의 올바른 JSON 배열이 아닙니다.`);
        return;
      }
      commitState((prev) =>
        stampState(prev, {
          board: parsed.map((item, idx) => ({
            id: idx,
            title: String(item.title || `칸 ${idx}`),
            type: item.type || "SIG_MYSTERY",
            description: String(item.description || ""),
            defenseSig: item.defenseSig ? String(item.defenseSig) : undefined,
            defaultTimerSec: Number(item.defaultTimerSec) || 30,
            multiplier: item.multiplier === 2 || item.multiplier === 3 ? item.multiplier : undefined,
          })),
        })
      );
      showToast("보드 JSON을 불러왔습니다.");
    } catch {
      showToast("JSON 파일을 읽는 중 오류가 발생했습니다.");
    }
  };

  const editingTile = useMemo(
    () => gameState.board.find((t) => t.id === editingTileId) ?? gameState.board[0],
    [gameState.board, editingTileId]
  );

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-300 flex items-center justify-center">
        부루마불 PD 어드민 로딩 중...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 p-4 md:p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* 헤더 */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-neutral-900/70 px-4 py-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-bold tracking-tight">부루마불 PD 어드민</h1>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-500/15 text-sky-300 border border-sky-400/25">
                {gameState.phase}
              </span>
              {activeCrew ? (
                <span className="text-xs text-neutral-400">
                  현재 턴: <strong className="text-white">{activeCrew.name}</strong> ({activeCrew.position}번 칸)
                </span>
              ) : null}
            </div>
            <p className="text-xs text-neutral-400 mt-0.5">
              OBS/PRISM 세로 방송(1080×1920, 9:16)용{" "}
              <code className="text-sky-300">/marble/overlay</code>와 실시간 동기화됩니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const prev = autoTriggerEnabled;
                const next = !prev;
                setAutoTriggerEnabled(next);
                const res = await updateMarbleSettings({ autoTriggerEnabled: next });
                if (!res) {
                  setAutoTriggerEnabled(prev);
                  showToast("웹훅 설정 저장에 실패했습니다.");
                  return;
                }
                setAutoTriggerEnabled(res.autoTriggerEnabled);
                showToast(
                  res.autoTriggerEnabled
                    ? "자동 트리거(AUTO): IDLE 시 주사위 후원이 즉시 굴려집니다."
                    : "수동 대기(MANUAL): 주사위 후원이 대기열에만 쌓입니다."
                );
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                autoTriggerEnabled
                  ? "bg-sky-950/70 border-sky-400/40 text-sky-200"
                  : "bg-amber-950/70 border-amber-400/40 text-amber-200"
              }`}
              title="웹훅 주사위 자동 굴림 / 수동 대기열 전환"
            >
              {autoTriggerEnabled ? "⚡ 웹훅 AUTO" : "⏸ 웹훅 MANUAL"}
            </button>
            <button
              type="button"
              onClick={() =>
                commitState((prev) => stampState(prev, { sfxMuted: !prev.sfxMuted }))
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                gameState.sfxMuted
                  ? "bg-rose-950/70 border-rose-500/40 text-rose-200"
                  : "bg-emerald-950/70 border-emerald-500/40 text-emerald-200"
              }`}
              title="OBS 오버레이 효과음 켜기/끄기"
            >
              {gameState.sfxMuted ? "🔇 효과음 음소거" : "🔊 효과음 ON"}
            </button>
            <label className="flex items-center gap-1.5 text-xs text-neutral-300 bg-neutral-800/80 border border-white/10 rounded-lg px-2.5 py-1">
              <span>볼륨</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={gameState.sfxVolume ?? 0.8}
                onChange={(e) =>
                  commitState((prev) =>
                    stampState(prev, { sfxVolume: Number(e.target.value) })
                  )
                }
                className="w-20 accent-sky-400"
              />
            </label>
            <Link
              href="/marble/overlay"
              target="_blank"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white transition"
            >
              오버레이 열기 (/marble/overlay)
            </Link>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/marble/overlay`;
                void navigator.clipboard?.writeText(url);
                showToast("오버레이 URL 복사 완료 — OBS 브라우저 소스 해상도를 1080×1920으로 설정하세요.");
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10 transition"
            >
              URL 복사
            </button>
            <button
              type="button"
              onClick={() => {
                clearScheduledAnimations();
                commitState(() => ({ ...INITIAL_GAME_STATE, updatedAt: Date.now(), revision: stateRef.current.revision + 1 }));
                showToast("게임 상태를 초기화했습니다.");
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-rose-200 transition"
            >
              전체 초기화
            </button>
          </div>
        </header>

        {toast ? (
          <div className="fixed top-4 right-4 z-50 rounded-lg border border-sky-400/40 bg-sky-950/95 px-3.5 py-2 text-xs text-sky-100 shadow-lg backdrop-blur">
            {toast}
          </div>
        ) : null}

        {/* 심플 3탭 네비게이션 */}
        <nav className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-neutral-900/70 p-1.5">
          {[
            { id: "PLAY" as const, label: "🎮 게임 진행", desc: "주사위 · 타이머 · 판정 · 크루" },
            { id: "BOARD" as const, label: "🗺️ 보드 · 미션 편집", desc: "22칸 미션 · 이동" },
            {
              id: "SETTINGS" as const,
              label: `⚙️ 방송 설정${rollQueue.length > 0 ? ` (${rollQueue.length})` : ""}`,
              desc: "테마 · 완주 룰 · 여백 · 웹훅",
            },
          ].map((tab) => {
            const active = adminTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAdminTab(tab.id)}
                className={`flex-1 min-w-[160px] rounded-lg px-4 py-2 text-left transition cursor-pointer ${
                  active
                    ? "bg-sky-600 text-white shadow"
                    : "text-neutral-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <div className="text-sm font-bold leading-tight">{tab.label}</div>
                <div className={`text-[11px] mt-0.5 ${active ? "text-sky-100" : "text-neutral-500"}`}>
                  {tab.desc}
                </div>
              </button>
            );
          })}
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 좌측 컬럼 */}
          <div
            className={
              adminTab === "BOARD"
                ? "hidden"
                : adminTab === "PLAY"
                ? "lg:col-span-12 grid grid-cols-1 lg:grid-cols-2 gap-5 items-start"
                : "lg:col-span-5 space-y-5"
            }
          >
            {/* 오버레이 화면 비율 선택 (세로형 / 가로형 실시간 반영) */}
            <section className={adminTab === "SETTINGS" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-2.5" : "hidden"}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">📐 오버레이 화면 비율 (실시간 반영)</h2>
                <span className="text-[11px] text-neutral-400">
                  현재: {gameState.overlayOrientation === "HORIZONTAL" ? "가로형 (1920×1080)" : "세로형 (1080×1920)"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "VERTICAL" as const, label: "📱 세로형 (9:16)", desc: "OBS 1080×1920 권장" },
                  { id: "HORIZONTAL" as const, label: "🖥️ 가로형 (16:9)", desc: "OBS 1920×1080 권장" },
                ].map((opt) => {
                  const active = (gameState.overlayOrientation || "VERTICAL") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        commitState((prev) => stampState(prev, { overlayOrientation: opt.id }));
                        showToast(`오버레이 비율 변경: ${opt.label} (${opt.desc})`);
                      }}
                      className={`rounded-lg p-2.5 text-left border transition cursor-pointer ${
                        active
                          ? "border-sky-400 bg-sky-950/50 ring-1 ring-sky-400/50"
                          : "border-white/10 bg-neutral-950/60 hover:border-white/25"
                      }`}
                    >
                      <div className="text-xs font-bold text-white">{opt.label}</div>
                      <div className="text-[10px] text-neutral-400 mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 보드 테마 선택 (실시간 반영) */}
            <section className={adminTab === "SETTINGS" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-2.5" : "hidden"}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">🎨 보드 테마 설정 (실시간 반영)</h2>
                <span className="text-[11px] text-neutral-400">
                  현재: {BOARD_THEMES.find((t) => t.id === (gameState.boardTheme || "classicGlass"))?.label}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {BOARD_THEMES.map((theme) => {
                  const active = (gameState.boardTheme || "classicGlass") === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => {
                        commitState((prev) => stampState(prev, { boardTheme: theme.id }));
                        showToast(`보드 테마 변경: ${theme.label}`);
                      }}
                      className={`rounded-lg p-2 text-left border transition cursor-pointer ${
                        active
                          ? "border-sky-400 bg-sky-950/50 ring-1 ring-sky-400/50"
                          : "border-white/10 bg-neutral-950/60 hover:border-white/25"
                      }`}
                    >
                      <div
                        className="h-3 w-full rounded mb-1.5 border border-white/20"
                        style={{ background: theme.previewBg }}
                      />
                      <div className="text-xs font-bold text-white leading-snug">{theme.label}</div>
                      <div className="text-[10px] text-neutral-400 leading-snug mt-0.5">{theme.desc}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 세로 방송 Safe Margin 설정 */}
            <section className={adminTab === "SETTINGS" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3" : "hidden"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">세로 방송 여백 (Safe Margin)</h2>
                  <p className="text-[11px] text-neutral-400">
                    유튜브 세로 라이브의 상단 프로필/하단 채팅창 가림 방지 (1080×1920 기준)
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => stampState(prev, { safeMargin: { top: 0, bottom: 0 } }))
                    }
                    className="px-2 py-1 rounded text-[11px] font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10"
                  >
                    OBS 풀프레임 (0/0)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) =>
                        stampState(prev, { safeMargin: { top: 120, bottom: 320 } })
                      )
                    }
                    className="px-2 py-1 rounded text-[11px] font-semibold bg-sky-950/70 hover:bg-sky-900 border border-sky-400/30 text-sky-200"
                  >
                    유튜브 세로 (120/320)
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-neutral-400 space-y-1">
                  <span>상단 여백 (px)</span>
                  <input
                    type="number"
                    min={0}
                    max={400}
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                    value={gameState.safeMargin?.top ?? 0}
                    onChange={(e) =>
                      commitState((prev) =>
                        stampState(prev, {
                          safeMargin: {
                            top: Math.max(0, Math.min(400, Number(e.target.value) || 0)),
                            bottom: prev.safeMargin?.bottom ?? 0,
                          },
                        })
                      )
                    }
                  />
                </label>
                <label className="text-xs text-neutral-400 space-y-1">
                  <span>하단 여백 (px)</span>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-sm text-white"
                    value={gameState.safeMargin?.bottom ?? 0}
                    onChange={(e) =>
                      commitState((prev) =>
                        stampState(prev, {
                          safeMargin: {
                            top: prev.safeMargin?.top ?? 0,
                            bottom: Math.max(0, Math.min(600, Number(e.target.value) || 0)),
                          },
                        })
                      )
                    }
                  />
                </label>
              </div>
            </section>

            {/* 주사위 및 턴 제어 */}
            <section className={adminTab === "PLAY" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3" : "hidden"}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">주사위 굴리기 &amp; 연출</h2>
                {gameState.diceValue != null ? (
                  <span className="text-xs text-sky-300 font-semibold">
                    최근 주사위: {gameState.diceValue}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleRollDice()}
                  disabled={participatingCrew.length === 0}
                  className="w-full py-2.5 rounded-lg text-sm font-bold bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white transition cursor-pointer"
                >
                  🎲 랜덤 주사위 ({activeCrew?.name || "참여 크루 없음"})
                </button>
                <button
                  type="button"
                  onClick={() => handleRollDice(undefined, "GOLDEN")}
                  disabled={participatingCrew.length === 0}
                  className="w-full py-2.5 rounded-lg text-sm font-bold bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white transition cursor-pointer"
                >
                  ✨ 황금 주사위 (4~6)
                </button>
              </div>

              <div>
                <div className="text-[11px] text-neutral-400 mb-1.5">연출용 강제 눈 지정 (1~6)</div>
                <div className="grid grid-cols-6 gap-1.5">
                  {[1, 2, 3, 4, 5, 6].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => handleRollDice(num)}
                      disabled={gameState.crew.length === 0}
                      className="py-1.5 rounded-lg text-sm font-bold bg-neutral-800 hover:bg-neutral-700 border border-white/10 disabled:opacity-40 transition cursor-pointer"
                    >
                      {num}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* 미션 판정 및 타이머 제어 */}
            <section className={adminTab === "PLAY" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3" : "hidden"}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">미션 제어</h2>
                <div className="flex items-center gap-2">
                  {effectiveTimerSeconds === 0 &&
                  (gameState.phase === "CARD_POPUP" || gameState.phase === "ACTIVE_DOCKED") ? (
                    <span className="px-2 py-0.5 rounded bg-rose-900/80 border border-rose-400/50 text-[10px] font-bold text-rose-100">
                      시간 종료 · 수동 판정 대기
                    </span>
                  ) : null}
                  <span className="text-sm font-mono font-bold text-sky-300 tabular-nums">
                    {String(Math.floor(effectiveTimerSeconds / 60)).padStart(2, "0")}:
                    {String(effectiveTimerSeconds % 60).padStart(2, "0")}
                  </span>
                </div>
              </div>

              {/* 미션 수행 시간 조절 (전체 칸 기본값 즉시 적용) */}
              <div className="rounded-lg border border-white/10 bg-neutral-950/60 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-neutral-300">
                    미션 수행 시간 (전체 기본값)
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={5}
                      max={300}
                      className="w-16 rounded bg-neutral-900 border border-white/15 px-2 py-0.5 text-xs text-white text-right tabular-nums"
                      value={gameState.timerDurationSeconds || 30}
                      onChange={(e) => {
                        const sec = Math.max(5, Math.min(300, Number(e.target.value) || 30));
                        commitState((prev) =>
                          stampState(prev, {
                            timerDurationSeconds: sec,
                            timerSeconds: prev.timerRunning ? prev.timerSeconds : sec,
                            board: prev.board.map((t) => ({ ...t, defaultTimerSec: sec })),
                          })
                        );
                      }}
                    />
                    <span className="text-[11px] text-neutral-400">초</span>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[15, 30, 45, 60, 90].map((sec) => {
                    const isSelected = (gameState.timerDurationSeconds || 30) === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          commitState((prev) =>
                            stampState(prev, {
                              timerDurationSeconds: sec,
                              timerSeconds: sec,
                              timerLastTickAt: prev.timerRunning ? Date.now() : null,
                              board: prev.board.map((t) => ({ ...t, defaultTimerSec: sec })),
                            })
                          );
                          showToast(`미션 수행 시간을 ${sec}초로 설정했습니다.`);
                        }}
                        className={`py-1 rounded text-[11px] font-bold border transition cursor-pointer ${
                          isSelected
                            ? "bg-sky-600 border-sky-400 text-white"
                            : "bg-neutral-800 hover:bg-neutral-700 border-white/10 text-neutral-300"
                        }`}
                      >
                        {sec}초
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleStartMissionDock}
                  disabled={gameState.phase !== "CARD_POPUP"}
                  className="py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white transition cursor-pointer"
                >
                  미션 시작 (상단 도킹)
                </button>
                <button
                  type="button"
                  onClick={handleToggleTimer}
                  className={`py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    gameState.timerRunning
                      ? "bg-amber-600 hover:bg-amber-500 border-amber-400/30 text-white"
                      : "bg-neutral-800 hover:bg-neutral-700 border-white/10 text-neutral-200"
                  }`}
                >
                  {gameState.timerRunning ? "타이머 일시정지" : "타이머 시작"}
                </button>
                <button
                  type="button"
                  onClick={handleResetTimer}
                  disabled={gameState.phase !== "CARD_POPUP" && gameState.phase !== "ACTIVE_DOCKED"}
                  className="py-2 rounded-lg text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 transition cursor-pointer"
                >
                  타이머 초기화
                </button>
                <button
                  type="button"
                  onClick={handleForceClose}
                  disabled={gameState.phase === "IDLE"}
                  className="py-2 rounded-lg text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-neutral-300 transition cursor-pointer"
                >
                  강제 닫기 (IDLE)
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleResult("CLEAR")}
                  disabled={gameState.phase !== "CARD_POPUP" && gameState.phase !== "ACTIVE_DOCKED"}
                  className="py-2 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-white transition cursor-pointer"
                >
                  판매 성공
                </button>
                <button
                  type="button"
                  onClick={() => handleResult("FAIL")}
                  disabled={gameState.phase !== "CARD_POPUP" && gameState.phase !== "ACTIVE_DOCKED"}
                  className="py-2 rounded-lg text-xs font-bold bg-rose-700 hover:bg-rose-600 disabled:opacity-40 disabled:cursor-not-allowed text-white transition cursor-pointer"
                >
                  실패 (이전 자리 복귀)
                </button>
                <button
                  type="button"
                  onClick={() => handleResult("DEFENSE")}
                  disabled={gameState.phase !== "CARD_POPUP" && gameState.phase !== "ACTIVE_DOCKED"}
                  className="py-2 rounded-lg text-xs font-bold bg-amber-700 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white transition cursor-pointer"
                >
                  시그 방어
                </button>
              </div>

              {/* 찬스카드 효과 즉시 적용 바 */}
              {gameState.phase === "CARD_POPUP" && gameState.goldenKeyCard ? (
                <div className="mt-2 rounded-lg border border-amber-400/35 bg-amber-950/30 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-200">
                      🔑 {gameState.goldenKeyCard.title}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                      {gameState.goldenKeyCard.badge}
                    </span>
                  </div>
                  {gameState.goldenKeyCard.effect ? (
                    <div className="flex items-center gap-2">
                      {gameState.goldenKeyCard.effect.kind === "SWAP_CREW" ? (
                        <select
                          className="flex-1 rounded bg-neutral-950 border border-white/15 px-2 py-1 text-xs text-white"
                          value={swapTargetCrewId}
                          onChange={(e) => setSwapTargetCrewId(e.target.value)}
                        >
                          <option value="">위치 교환할 크루 선택...</option>
                          {participatingCrew
                            .filter((c) => c.id !== activeCrew?.id)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.position}번 칸)
                              </option>
                            ))}
                        </select>
                      ) : null}
                      <button
                        type="button"
                        disabled={
                          gameState.goldenKeyCard.effect.kind === "SWAP_CREW" && !swapTargetCrewId
                        }
                        onClick={() => {
                          commitState((prev) =>
                            applyGoldenKeyCardEffect(prev, { targetCrewId: swapTargetCrewId })
                          );
                          showToast(`찬스카드 효과 적용: ${gameState.goldenKeyCard?.title}`);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white cursor-pointer"
                      >
                        ⚡ 효과 적용
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* 크루원 관리 */}
            <section className={adminTab === "PLAY" ? "lg:col-span-2 rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3" : "hidden"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold">크루원 &amp; 순서 관리</h2>
                <button
                  type="button"
                  disabled={memberSyncLoading}
                  onClick={() => void syncBroadcastMembers()}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-200 disabled:opacity-50 transition cursor-pointer"
                  title="기존 엑셀 방송의 실제 멤버 명단(/api/state)을 불러옵니다"
                >
                  {memberSyncLoading ? "불러오는 중..." : "👥 방송 멤버 불러오기"}
                </button>
              </div>

              <div className="space-y-1.5">
                {gameState.crew.map((member, idx) => {
                  const isTurn = !member.excluded && activeCrew?.id === member.id;
                  return (
                    <div
                      key={member.id}
                      className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 border transition ${
                        member.excluded
                          ? "border-rose-500/25 bg-rose-950/20 opacity-60"
                          : isTurn
                          ? "border-sky-400/50 bg-sky-950/30"
                          : "border-white/10 bg-neutral-950/50"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {member.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={member.avatarUrl}
                            alt={member.name}
                            className="w-7 h-7 rounded-full object-cover object-top border shrink-0"
                            style={{ borderColor: member.color }}
                          />
                        ) : (
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: member.color }}
                          />
                        )}
                        <span
                          className={`text-xs font-semibold truncate ${
                            member.excluded ? "line-through text-neutral-400" : ""
                          }`}
                        >
                          {member.name}
                        </span>
                        <span className="text-[11px] text-neutral-400 shrink-0">
                          {member.excluded ? "참여 제외" : `${member.position}번 칸`}
                        </span>
                        {!member.excluded ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-200">
                            {member.laps || 0}바퀴
                          </span>
                        ) : null}
                        {(member.shields || 0) > 0 ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-200">
                            🛡️{member.shields}
                          </span>
                        ) : null}
                        {(member.goldenDiceCount || 0) > 0 ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-200">
                            ✨{member.goldenDiceCount}
                          </span>
                        ) : null}
                        {(member.escapeTickets || 0) > 0 ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/20 text-sky-200">
                            🏝️{member.escapeTickets}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {(member.shields || 0) > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              commitState((prev) =>
                                stampState(prev, {
                                  crew: prev.crew.map((c) =>
                                    c.id === member.id
                                      ? { ...c, shields: Math.max(0, (c.shields || 0) - 1) }
                                      : c
                                  ),
                                })
                              );
                              showToast(`${member.name}님의 방어권을 1회 사용했습니다.`);
                            }}
                            className="px-1.5 py-1 rounded text-[10px] font-bold bg-emerald-700 hover:bg-emerald-600 text-white"
                            title="보유 중인 방어권 1회 차감"
                          >
                            🛡️사용
                          </button>
                        ) : null}
                        {(member.goldenDiceCount || 0) > 0 && !member.excluded ? (
                          <button
                            type="button"
                            onClick={() => {
                              commitState((prev) =>
                                stampState(prev, {
                                  currentTurnIndex: idx,
                                  crew: prev.crew.map((c) =>
                                    c.id === member.id
                                      ? {
                                          ...c,
                                          goldenDiceCount: Math.max(0, (c.goldenDiceCount || 0) - 1),
                                        }
                                      : c
                                  ),
                                })
                              );
                              handleRollDice(undefined, "GOLDEN");
                            }}
                            className="px-1.5 py-1 rounded text-[10px] font-bold bg-amber-600 hover:bg-amber-500 text-white"
                            title="보유 중인 황금 주사위 즉시 굴리기"
                          >
                            ✨굴림
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            commitState((prev) => {
                              const nextCrew = prev.crew.map((c) =>
                                c.id === member.id ? { ...c, excluded: !c.excluded } : c
                              );
                              const nextTurn =
                                !member.excluded && prev.currentTurnIndex === idx
                                  ? getNextActiveTurnIndex(nextCrew, idx)
                                  : prev.currentTurnIndex;
                              return stampState(prev, {
                                crew: nextCrew,
                                currentTurnIndex: nextTurn,
                              });
                            });
                          }}
                          className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                            member.excluded
                              ? "bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-500/30"
                              : "bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/30"
                          }`}
                          title={member.excluded ? "클릭 시 부루마불 참여로 복귀" : "클릭 시 부루마불 참여 제외"}
                        >
                          {member.excluded ? "제외됨" : "참여중"}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(member.excluded)}
                          onClick={() => {
                            commitState((prev) => stampState(prev, { currentTurnIndex: idx }));
                            setSelectedCrewId(member.id);
                          }}
                          className={`px-2 py-1 rounded text-[11px] font-semibold disabled:opacity-30 ${
                            isTurn
                              ? "bg-sky-600 text-white"
                              : "bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                          }`}
                        >
                          {isTurn ? "현재 턴" : "턴 지정"}
                        </button>
                        <label
                          className="px-2 py-1 rounded text-[11px] font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-200 cursor-pointer shrink-0"
                          title="크루원 프로필 사진 파일 업로드"
                        >
                          📷 사진
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              void handleUpdateCrewAvatarFile(
                                member.id,
                                e.target.files?.[0] || null
                              );
                              e.target.value = "";
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleMoveCrewOrder(idx, -1)}
                          disabled={idx === 0}
                          className="px-1.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 text-[11px]"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveCrewOrder(idx, 1)}
                          disabled={idx === gameState.crew.length - 1}
                          className="px-1.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 text-[11px]"
                        >
                          ▼
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveCrew(member.id)}
                          className="px-1.5 py-1 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-200 text-[11px]"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    className="rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs"
                    placeholder="크루원 이름"
                    value={newCrewName}
                    onChange={(e) => setNewCrewName(e.target.value)}
                  />
                  <div className="flex items-center gap-2">
                    {newCrewAvatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={newCrewAvatar}
                        alt=""
                        className="w-8 h-8 rounded-full object-cover object-top border border-white/25 shrink-0"
                      />
                    ) : null}
                    <label className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 border border-dashed border-white/20 px-2.5 py-1.5 text-xs text-neutral-200 cursor-pointer transition">
                      <span>{newCrewAvatar ? "📷 사진 다시 선택" : "📷 프로필 사진 업로드 (선택)"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0] || null;
                          e.target.value = "";
                          if (!file) return;
                          try {
                            const dataUrl = await readAvatarFile(file);
                            setNewCrewAvatar(dataUrl);
                          } catch {
                            showToast("이미지 파일을 읽지 못했습니다.");
                          }
                        }}
                      />
                    </label>
                    {newCrewAvatar ? (
                      <button
                        type="button"
                        onClick={() => setNewCrewAvatar("")}
                        className="px-2 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-[11px] text-neutral-300 cursor-pointer"
                        title="사진 제거"
                      >
                        삭제
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {CREW_COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewCrewColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-5 h-5 rounded-full border-2 ${
                          newCrewColor === c ? "border-white scale-110" : "border-transparent opacity-70"
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCrew}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white"
                  >
                    + 크루원 추가
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* 우측 컬럼 (보드 편집 탭에서는 전체 너비) */}
          <div
            className={
              adminTab === "PLAY"
                ? "hidden"
                : adminTab === "BOARD"
                ? "lg:col-span-12 space-y-5"
                : "lg:col-span-7 space-y-5"
            }
          >
            {/* 주사위 대기열 & 웹훅 시그 매핑 */}
            <section className={adminTab === "SETTINGS" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3" : "hidden"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold">주사위 대기열 (Roll Queue)</h2>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-neutral-200">
                    {rollQueue.length}건 대기
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {sigRules.map((rule) => (
                    <button
                      key={rule.sigCode}
                      type="button"
                      onClick={async () => {
                        const res = await fetch("/api/marble/webhook/donation", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            donationId: `test_${Date.now()}`,
                            donorName: "테스트후원자",
                            sigCode: rule.sigCode,
                            amount: 10000,
                            timestamp: Date.now(),
                          }),
                        });
                        const data = await res.json();
                        showToast(`웹훅 테스트(${rule.sigCode}): ${data.status}${data.reason ? ` (${data.reason})` : ""}`);
                      }}
                      className="px-2 py-1 rounded text-[11px] font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-200"
                      title={`${rule.sigCode} 웹훅 시뮬레이션`}
                    >
                      테스트: {rule.label}
                    </button>
                  ))}
                </div>
              </div>

              {rollQueue.length === 0 ? (
                <div className="rounded-lg border border-dashed border-white/10 px-3 py-3 text-xs text-neutral-500 text-center">
                  대기 중인 주사위 후원이 없습니다. (미션 진행 중이거나 MANUAL 모드일 때 이곳에 쌓입니다)
                </div>
              ) : (
                <div className="space-y-1.5">
                  {rollQueue.map((item) => (
                    <div
                      key={item.donationId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-neutral-950/60 px-3 py-2"
                    >
                      <div className="flex items-center gap-2 text-xs min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/25 font-semibold shrink-0">
                          {item.action === "GOLDEN_DICE" ? "황금 주사위" : "주사위 1회"}
                        </span>
                        <span className="font-semibold text-white truncate">{item.donorName}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await consumeMarbleQueue(item.donationId);
                            showToast(`${item.donorName}님의 주사위를 실행했습니다.`);
                          }}
                          className="px-2.5 py-1 rounded text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white"
                        >
                          실행
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeMarbleQueue(item.donationId);
                          }}
                          className="px-2 py-1 rounded text-xs font-semibold bg-rose-950/70 hover:bg-rose-900 text-rose-200"
                        >
                          삭제
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-neutral-200">시그 트리거 매핑</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/5 text-neutral-400 border border-white/10">
                      {sigSource === "external" ? "외부 API" : "목 데이터"} ({sigs.length}개)
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={sigLoading}
                    onClick={() => void syncSigs(true)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-950/70 hover:bg-sky-900 border border-sky-400/30 text-sky-200 disabled:opacity-50"
                  >
                    {sigLoading ? "동기화 중..." : "🔄 시그 리스트 동기화"}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sigRules.map((rule, idx) => (
                    <div
                      key={`${rule.action}-${idx}`}
                      className="rounded-lg border border-white/10 bg-neutral-950/50 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-neutral-300">
                          {rule.label} ({rule.action})
                        </span>
                        {rule.price ? (
                          <span className="text-[10px] text-amber-300">{rule.price}개</span>
                        ) : null}
                      </div>
                      <select
                        className="w-full rounded bg-neutral-900 border border-white/10 px-2 py-1 text-xs text-white"
                        value={sigs.some((s) => s.sigCode === rule.sigCode) ? rule.sigCode : "__CUSTOM__"}
                        onChange={(e) => {
                          const code = e.target.value;
                          if (code === "__CUSTOM__") return;
                          const matched = sigs.find((s) => s.sigCode === code);
                          if (!matched) return;
                          const nextRules = sigRules.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  sigCode: matched.sigCode,
                                  label: matched.name,
                                  price: matched.price,
                                }
                              : r
                          );
                          setSigRules(nextRules);
                          void updateMarbleSettings({ sigRules: nextRules });
                        }}
                      >
                        <option value="__CUSTOM__">직접 입력 ({rule.sigCode})</option>
                        {sigs.map((s) => (
                          <option key={s.id} value={s.sigCode}>
                            {s.name} ({s.sigCode} · {s.price}개)
                          </option>
                        ))}
                      </select>
                      <input
                        className="w-full rounded bg-neutral-900 border border-white/10 px-2 py-1 text-[11px] text-neutral-300"
                        value={rule.sigCode}
                        onChange={(e) => {
                          const nextRules = sigRules.map((r, i) =>
                            i === idx ? { ...r, sigCode: e.target.value } : r
                          );
                          setSigRules(nextRules);
                          void updateMarbleSettings({ sigRules: nextRules });
                        }}
                        placeholder="시그 코드"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 게임 타이틀 / 완주 룰 / 하단 공지 설정 */}
            <section className={adminTab === "SETTINGS" ? "rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3" : "hidden"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold">게임 타이틀 · 완주 룰 · 공지 (실시간 반영)</h2>
                <span className="text-[11px] text-neutral-400">
                  비워두면 오버레이에서 숨겨집니다.
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="sm:col-span-2 text-xs text-neutral-400 space-y-1">
                  <span>게임 타이틀</span>
                  <input
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    placeholder="예: 🎲 부루마불 ✈️"
                    value={gameState.gameTitle ?? ""}
                    onChange={(e) =>
                      commitState((prev) => stampState(prev, { gameTitle: e.target.value }))
                    }
                  />
                </label>
                <label className="text-xs text-neutral-400 space-y-1">
                  <span>목표 바퀴 수</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    value={gameState.targetLaps ?? 2}
                    onChange={(e) =>
                      commitState((prev) => {
                        const nextLaps = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                        const prevLaps = prev.targetLaps ?? 2;
                        const curRule = prev.raceRuleText ?? "";
                        const nextRule = curRule.includes(`${prevLaps}바퀴`)
                          ? curRule.replace(`${prevLaps}바퀴`, `${nextLaps}바퀴`)
                          : curRule;
                        return stampState(prev, {
                          targetLaps: nextLaps,
                          raceRuleText: nextRule,
                        });
                      })
                    }
                  />
                </label>
                <label className="sm:col-span-3 text-xs text-neutral-400 space-y-1">
                  <span>메인 완주 룰 문구</span>
                  <input
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    placeholder="예: 2바퀴 완주하는 1등은 바로 퇴근?!"
                    value={gameState.raceRuleText ?? ""}
                    onChange={(e) =>
                      commitState((prev) => stampState(prev, { raceRuleText: e.target.value }))
                    }
                  />
                </label>
                <label className="sm:col-span-3 text-xs text-neutral-400 space-y-1">
                  <span>서브 룰 문구</span>
                  <input
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    placeholder="예: 2등은 기여도 +100"
                    value={gameState.subRuleText ?? ""}
                    onChange={(e) =>
                      commitState((prev) => stampState(prev, { subRuleText: e.target.value }))
                    }
                  />
                </label>
                <label className="sm:col-span-3 text-xs text-neutral-400 space-y-1">
                  <span>하단 NOTICE 공지 텍스트</span>
                  <input
                    className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                    placeholder="공지 문구 입력 (비우면 하단 바 숨김)"
                    value={gameState.noticeText ?? ""}
                    onChange={(e) =>
                      commitState((prev) => stampState(prev, { noticeText: e.target.value }))
                    }
                  />
                </label>
              </div>
            </section>

            {/* 보드 · 미션 편집: 좌측 22칸 보드 + 우측 고정 미션 편집기 */}
            <div className={adminTab === "BOARD" ? "grid grid-cols-1 lg:grid-cols-12 gap-5 items-start" : "hidden"}>
            {/* 칸 클릭 강제 이동 */}
            <section className="lg:col-span-7 rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">
                    22칸 보드 ({boardClickMode === "EDIT" ? "칸 클릭 시 바로 미션 편집" : "칸 클릭 시 말 강제 이동"})
                  </h2>
                  <p className="text-[11px] text-neutral-400">
                    {boardClickMode === "EDIT"
                      ? "수정하고 싶은 칸을 클릭하면 아래 편집창에서 바로 수정할 수 있습니다."
                      : "대상 크루원을 선택한 뒤 원하는 칸을 클릭하면 즉시 이동합니다."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-white/10 bg-neutral-950 p-0.5">
                    <button
                      type="button"
                      onClick={() => setBoardClickMode("EDIT")}
                      className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                        boardClickMode === "EDIT"
                          ? "bg-sky-600 text-white"
                          : "text-neutral-400 hover:text-white"
                      }`}
                    >
                      ✏️ 편집 모드
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardClickMode("MOVE")}
                      className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                        boardClickMode === "MOVE"
                          ? "bg-emerald-600 text-white"
                          : "text-neutral-400 hover:text-white"
                      }`}
                    >
                      🎯 이동 모드
                    </button>
                  </div>
                  {boardClickMode === "MOVE" ? (
                    <>
                      <select
                        className="rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs"
                        value={effectiveTargetCrewId}
                        onChange={(e) => setSelectedCrewId(e.target.value)}
                      >
                        {gameState.crew.map((c) => (
                          <option key={c.id} value={c.id}>
                            이동 대상: {c.name}
                          </option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1.5 text-xs text-neutral-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={openCardOnClick}
                          onChange={(e) => setOpenCardOnClick(e.target.checked)}
                        />
                        이동 시 카드 팝업
                      </label>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {gameState.board.map((tile) => {
                  const crewHere = gameState.crew.filter((c) => c.position === tile.id);
                  const isEditing = editingTileId === tile.id;
                  const isDragSource = dragTileId === tile.id;
                  const linkedSig = tile.linkedSigId ? sigs.find((s) => s.id === tile.linkedSigId) : undefined;
                  return (
                    <div
                      key={tile.id}
                      draggable={boardClickMode === "EDIT"}
                      onDragStart={() => {
                        if (boardClickMode === "EDIT") setDragTileId(tile.id);
                      }}
                      onDragOver={(e) => {
                        if (boardClickMode === "EDIT" && dragTileId !== null) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (boardClickMode === "EDIT" && dragTileId !== null && dragTileId !== tile.id) {
                          handleSwapTiles(dragTileId, tile.id);
                        }
                        setDragTileId(null);
                      }}
                      onDragEnd={() => setDragTileId(null)}
                      onClick={() =>
                        boardClickMode === "EDIT"
                          ? setEditingTileId(tile.id)
                          : handleForceMoveToTile(tile.id)
                      }
                      className={`rounded-lg p-2.5 border transition cursor-pointer flex flex-col justify-between min-h-[96px] ${
                        isDragSource
                          ? "opacity-50 border-amber-400"
                          : isEditing
                          ? "border-sky-400 bg-sky-950/35 ring-1 ring-sky-400/40"
                          : "border-white/10 bg-neutral-950/60 hover:border-white/30"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-mono text-neutral-400">
                          #{String(tile.id).padStart(2, "0")}
                        </span>
                        <div className="flex items-center gap-1">
                          {boardClickMode === "EDIT" ? (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const prevId = tile.id <= 0 ? gameState.board.length - 1 : tile.id - 1;
                                  handleSwapTiles(tile.id, prevId);
                                }}
                                className="text-[10px] px-1 rounded bg-white/5 hover:bg-white/15 text-neutral-300"
                                title="앞 칸과 위치 교체"
                              >
                                ◀
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextId = tile.id >= gameState.board.length - 1 ? 0 : tile.id + 1;
                                  handleSwapTiles(tile.id, nextId);
                                }}
                                className="text-[10px] px-1 rounded bg-white/5 hover:bg-white/15 text-neutral-300"
                                title="뒤 칸과 위치 교체"
                              >
                                ▶
                              </button>
                            </>
                          ) : null}
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-neutral-400 tabular-nums">
                            {tile.defaultTimerSec ?? 30}s
                          </span>
                        </div>
                      </div>
                      <div className="text-xs font-bold text-white truncate mt-1">
                        {tile.title}
                      </div>
                      <div className="text-[10px] text-neutral-400 truncate">
                        {linkedSig ? `🔗 ${linkedSig.name}` : tile.description}
                      </div>
                      <div className="flex items-center gap-1 flex-wrap min-h-[14px] mt-1">
                        {crewHere.map((c) => (
                          <span
                            key={c.id}
                            className="px-1.5 py-0.2 rounded text-[10px] font-bold text-neutral-950"
                            style={{ backgroundColor: c.color }}
                          >
                            {c.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 선택된 칸 실시간 수정 + 빠른 프리셋 + JSON 내보내기/불러오기 */}
            <section className="lg:col-span-5 lg:sticky lg:top-4 rounded-xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingTileId((prev) => (prev <= 0 ? gameState.board.length - 1 : prev - 1))
                    }
                    className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-xs font-bold cursor-pointer"
                    title="이전 칸"
                  >
                    ◀
                  </button>
                  <h2 className="text-sm font-bold">
                    칸 #{String(editingTile.id).padStart(2, "0")} 미션 편집
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingTileId((prev) => (prev >= gameState.board.length - 1 ? 0 : prev + 1))
                    }
                    className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-xs font-bold cursor-pointer"
                    title="다음 칸"
                  >
                    ▶
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="px-2 py-1 rounded text-[11px] font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10"
                  >
                    내보내기
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2 py-1 rounded text-[11px] font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10"
                  >
                    불러오기
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      void handleImportJson(e.target.files?.[0] || null);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      commitState((prev) => stampState(prev, { board: DEFAULT_BOARD }));
                      showToast("기본 22칸 보드로 복원했습니다.");
                    }}
                    className="px-2 py-1 rounded text-[11px] font-semibold bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-300"
                  >
                    기본 복원
                  </button>
                </div>
              </div>

              {/* 칸 위치 조정 바 */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-neutral-950/50 px-2.5 py-2">
                <span className="text-[11px] font-semibold text-neutral-400 mr-1">
                  📍 칸 위치 이동:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const prevId = editingTile.id <= 0 ? gameState.board.length - 1 : editingTile.id - 1;
                    handleSwapTiles(editingTile.id, prevId);
                  }}
                  className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-[11px] font-semibold cursor-pointer"
                >
                  ⬅ 앞 칸과 교체
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextId = editingTile.id >= gameState.board.length - 1 ? 0 : editingTile.id + 1;
                    handleSwapTiles(editingTile.id, nextId);
                  }}
                  className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-[11px] font-semibold cursor-pointer"
                >
                  ➡ 뒤 칸과 교체
                </button>
                <select
                  className="ml-auto rounded bg-neutral-900 border border-white/15 px-2 py-1 text-[11px] text-neutral-200"
                  value=""
                  onChange={(e) => {
                    const targetId = Number(e.target.value);
                    if (Number.isFinite(targetId)) {
                      handleSwapTiles(editingTile.id, targetId);
                    }
                  }}
                >
                  <option value="">다른 칸과 위치 바꾸기...</option>
                  {gameState.board
                    .filter((t) => t.id !== editingTile.id)
                    .map((t) => (
                      <option key={`swap-${t.id}`} value={t.id}>
                        #{String(t.id).padStart(2, "0")} ({t.title})
                      </option>
                    ))}
                </select>
              </div>

              {/* 원클릭 미션 / 칸 프리셋 */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-neutral-400">
                  ⚡ 원클릭 빠른 적용 (클릭 즉시 반영)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "🎲 랜덤 시그칸", patch: { type: "SIG_MYSTERY" as TileType, title: "시그칸", shortTitle: "시그칸", description: "오픈된 시그를 제한시간 내에 판매하세요!", linkedSigId: undefined, multiplier: undefined } },
                    { label: "⚡ 돌발 미션", patch: { type: "DOUBLE_OR_NOTHING" as TileType, title: "돌발 미션", shortTitle: "돌발 미션", description: "30초 안에 돌발 미션을 수행하세요! 실패 시 이전 자리로 복귀.", defaultTimerSec: 30, linkedSigId: undefined, multiplier: undefined } },
                    { label: "🔥 지옥칸", patch: { type: "HELL" as TileType, title: "지옥칸", shortTitle: "지옥칸", description: "해당 시그 판매 실패 시 #00 출발지로 강제 이동!", linkedSigId: undefined, multiplier: undefined } },
                    { label: "✨ 기여도 2배", patch: { type: "MULTIPLIER_2X" as TileType, title: "기여도 2배", shortTitle: "기여도 2배", multiplier: 2, description: "시그 판매 성공 시 해당 시그 기여도 2배 획득!", linkedSigId: undefined } },
                    { label: "✨ 기여도 3배", patch: { type: "MULTIPLIER_3X" as TileType, title: "기여도 3배", shortTitle: "기여도 3배", multiplier: 3, description: "시그 판매 성공 시 해당 시그 기여도 3배 획득!", linkedSigId: undefined } },
                    { label: "💃 제로투 15초", patch: { type: "DOUBLE_OR_NOTHING" as TileType, title: "제로투 15초", shortTitle: "제로투", description: "15초간 풀파워 제로투 댄스! 실패 시 이전 자리 복귀.", defaultTimerSec: 15 } },
                    { label: "🫶 애교 3종", patch: { type: "DOUBLE_OR_NOTHING" as TileType, title: "애교 3종", shortTitle: "애교 3종", description: "볼하트 · 윙크 · 뿌잉뿌잉 3종 세트! 실패 시 이전 자리 복귀.", defaultTimerSec: 20 } },
                    { label: "🏋️ 스쿼트 15회", patch: { type: "DOUBLE_OR_NOTHING" as TileType, title: "스쿼트 15회", shortTitle: "스쿼트", description: "30초 안에 스쿼트 15회 성공하기! 실패 시 이전 자리 복귀.", defaultTimerSec: 30 } },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        handleUpdateTile(editingTile.id, preset.patch, true);
                        showToast(`#${String(editingTile.id).padStart(2, "0")} → ${preset.label}`);
                      }}
                      className="px-2 py-1 rounded-md text-[11px] font-semibold bg-neutral-800/90 hover:bg-sky-900/60 border border-white/10 hover:border-sky-400/50 text-neutral-200 transition cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 깔끔한 3단 편집 폼 */}
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                <label className="sm:col-span-3 text-xs text-neutral-300 space-y-1">
                  <span className="font-semibold">칸 제목</span>
                  <input
                    className="w-full rounded-lg bg-neutral-950 border border-white/15 px-3 py-2 text-sm text-white"
                    value={editingTile.title}
                    onChange={(e) => handleUpdateTile(editingTile.id, { title: e.target.value })}
                  />
                </label>
                <label className="sm:col-span-2 text-xs text-neutral-300 space-y-1">
                  <span className="font-semibold">유형</span>
                  <select
                    className="w-full rounded-lg bg-neutral-950 border border-white/15 px-3 py-2 text-sm text-white"
                    value={editingTile.type}
                    onChange={(e) =>
                      applyTileTypeDefaults(editingTile.id, e.target.value as TileType)
                    }
                  >
                    {TILE_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-1 text-xs text-neutral-300 space-y-1">
                  <span className="font-semibold">타이머(초)</span>
                  <input
                    type="number"
                    min={5}
                    max={600}
                    className="w-full rounded-lg bg-neutral-950 border border-white/15 px-3 py-2 text-sm text-white text-right tabular-nums"
                    value={editingTile.defaultTimerSec ?? 30}
                    onChange={(e) =>
                      handleUpdateTile(editingTile.id, {
                        defaultTimerSec: Math.max(5, Number(e.target.value) || 30),
                      })
                    }
                  />
                </label>
              </div>

              <label className="block text-xs text-neutral-300 space-y-1">
                <span className="font-semibold">미션 / 벌칙 설명 (오버레이 카드에 표시되는 내용)</span>
                <textarea
                  rows={2}
                  className="w-full rounded-lg bg-neutral-950 border border-white/15 px-3 py-2 text-sm text-white"
                  value={editingTile.description}
                  onChange={(e) =>
                    handleUpdateTile(editingTile.id, { description: e.target.value })
                  }
                  placeholder="예: 30초 안에 미션을 수행하세요! 실패 시 이전 자리 복귀."
                />
              </label>

              <div className="space-y-2 rounded-lg border border-white/10 bg-neutral-950/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-neutral-300">
                    고정 시그 연결 ({sigs.length}개 중 검색)
                  </span>
                  {editingTile.linkedSigId ? (
                    <button
                      type="button"
                      onClick={() => handleUpdateTile(editingTile.id, { linkedSigId: undefined }, true)}
                      className="text-[11px] px-2 py-0.5 rounded bg-rose-950/70 border border-rose-500/40 text-rose-200 cursor-pointer"
                    >
                      연결 해제
                    </button>
                  ) : null}
                </div>
                <input
                  className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  placeholder="시그명 또는 코드로 빠른 검색..."
                  value={sigSearch}
                  onChange={(e) => setSigSearch(e.target.value)}
                />
                <select
                  className="w-full rounded-lg bg-neutral-950 border border-white/15 px-3 py-2 text-xs text-white"
                  value={editingTile.linkedSigId || ""}
                  onChange={(e) => {
                    const sigId = e.target.value;
                    if (!sigId) {
                      handleUpdateTile(editingTile.id, { linkedSigId: undefined }, true);
                      return;
                    }
                    const matched = sigs.find((s) => s.id === sigId);
                    if (!matched) return;
                    handleUpdateTile(
                      editingTile.id,
                      {
                        linkedSigId: matched.id,
                        title: matched.name,
                        shortTitle: matched.name.slice(0, 12),
                        imageUrl: matched.imageUrl || editingTile.imageUrl,
                      },
                      true
                    );
                  }}
                >
                  <option value="">연결 안 함 (랜덤 시그 또는 직접 입력)</option>
                  {sigs
                    .filter((s) => {
                      const q = sigSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        s.name.toLowerCase().includes(q) ||
                        s.sigCode.toLowerCase().includes(q)
                      );
                    })
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.sigCode} · {s.price}개)
                      </option>
                    ))}
                </select>
              </div>

              <label className="block text-xs text-neutral-300 space-y-1">
                <span className="font-semibold">방어 / 탈출 시그 안내</span>
                <input
                  className="w-full rounded-lg bg-neutral-950 border border-white/15 px-3 py-2 text-sm text-white"
                  value={editingTile.defenseSig || ""}
                  onChange={(e) =>
                    handleUpdateTile(editingTile.id, { defenseSig: e.target.value })
                  }
                  placeholder="예: 방어 시그 150개"
                />
              </label>

              <details className="rounded-lg border border-white/10 bg-neutral-950/40 px-3 py-2">
                <summary className="text-xs font-semibold text-neutral-400 cursor-pointer select-none">
                  고급 설정 (세로 칸 짧은 제목 · 칸 이미지 URL)
                </summary>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs text-neutral-400 space-y-1">
                    <span>세로 칸 짧은 제목</span>
                    <input
                      className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                      value={editingTile.shortTitle || ""}
                      onChange={(e) =>
                        handleUpdateTile(editingTile.id, { shortTitle: e.target.value })
                      }
                      placeholder="미입력 시 제목 사용"
                    />
                  </label>
                  <label className="text-xs text-neutral-400 space-y-1">
                    <span>칸 이미지 URL</span>
                    <div className="flex items-center gap-2">
                      <input
                        className="w-full rounded-lg bg-neutral-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                        value={editingTile.imageUrl || ""}
                        onChange={(e) =>
                          handleUpdateTile(editingTile.id, { imageUrl: e.target.value })
                        }
                        placeholder="/marble/tiles/..."
                      />
                      {editingTile.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={
                            editingTile.imageUrl &&
                            !editingTile.imageUrl.startsWith("/marble/tiles/")
                              ? editingTile.imageUrl
                              : DEFAULT_BOARD[editingTile.id]?.imageUrl || editingTile.imageUrl
                          }
                          alt=""
                          className="w-8 h-8 rounded object-cover border border-white/15 shrink-0"
                        />
                      ) : null}
                    </div>
                  </label>
                </div>
              </details>
            </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

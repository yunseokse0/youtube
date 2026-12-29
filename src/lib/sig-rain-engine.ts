import { ONE_SHOT_SIG_ID } from "@/lib/sig-roulette";
import type { SigItem } from "@/types/sig";
import type {
  SigRainConfig,
  SigRainEvent,
  SigRainItem,
  SigRainMultiplier,
  SigRainMultiplierWeights,
  SigRainPreset,
  SigRainRoomSnapshot,
  SigRainSfxItem,
  SigRainSoldLog,
} from "@/types/sig-rain";

export const DEFAULT_SIG_RAIN_WEIGHTS: SigRainMultiplierWeights = {
  x1: 50,
  x2: 25,
  x3: 15,
  x4: 5,
  x5: 5,
};

export const DEFAULT_SIG_RAIN_PRESETS: SigRainPreset[] = [
  {
    id: "preset-1",
    name: "1단계 · 워밍업",
    spawnCount: 5,
    minPrice: 0,
    maxPrice: 300,
    fallDurationSec: 12,
    spreadSec: 4,
    randomMultiplierEnabled: true,
  },
  {
    id: "preset-2",
    name: "2단계 · 중가 러시",
    spawnCount: 7,
    minPrice: 300,
    maxPrice: 1000,
    fallDurationSec: 10,
    spreadSec: 4,
    randomMultiplierEnabled: true,
  },
  {
    id: "preset-3",
    name: "3단계 · 고액 피버",
    spawnCount: 10,
    minPrice: 1000,
    maxPrice: 0,
    fallDurationSec: 8,
    spreadSec: 3,
    randomMultiplierEnabled: true,
  },
];

export const DEFAULT_SIG_RAIN_CONFIG: SigRainConfig = {
  autoSpawnEnabled: false,
  spawnIntervalSec: 4,
  speedPxPerSec: 140,
  spawnCount: 5,
  minPrice: 0,
  maxPrice: 0,
  fallDurationSec: 10,
  spreadSec: 4,
  cardScalePct: 100,
  soldSfxEnabled: true,
  soldSfxVolume: 0.8,
  expireSfxEnabled: true,
  expireSfxVolume: 0.8,
  expireSfxFiles: [],
  randomMultiplierEnabled: true,
  weights: { ...DEFAULT_SIG_RAIN_WEIGHTS },
  usePresetSequence: true,
  currentPresetIndex: 0,
  presets: DEFAULT_SIG_RAIN_PRESETS.map((p) => ({ ...p })),
};

const MAX_ACTIVE_ITEMS = 120;
const MAX_SOLD_LOGS = 50;
const MAX_EXPIRE_MS = 900_000;

export type OnSigRainSoldAdapter = (
  log: SigRainSoldLog,
  roomId: string
) => void | Promise<void>;

type RoomSubscriber = (event: SigRainEvent) => void;

interface SigRainRoomState {
  roomId: string;
  config: SigRainConfig;
  items: SigRainItem[];
  soldLogs: SigRainSoldLog[];
  catalog: SigItem[];
  subscribers: Set<RoomSubscriber>;
  autoTimer: ReturnType<typeof setInterval> | null;
  lastLaneX: number | null;
}

interface SigRainGlobalStore {
  rooms: Map<string, SigRainRoomState>;
  soldAdapter: OnSigRainSoldAdapter | null;
}

const GLOBAL_KEY = "__sig_rain_hub_store_v1__";

function getGlobalStore(): SigRainGlobalStore {
  const g = globalThis as unknown as Record<string, SigRainGlobalStore | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = {
      rooms: new Map<string, SigRainRoomState>(),
      soldAdapter: null,
    };
  }
  return g[GLOBAL_KEY]!;
}

export function normalizeRoomId(raw?: string | null): string {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
  return cleaned || "default";
}

export function registerSigRainSoldAdapter(adapter: OnSigRainSoldAdapter | null): void {
  getGlobalStore().soldAdapter = adapter;
}

export function sanitizeMultiplierWeights(
  input?: Partial<SigRainMultiplierWeights> | null
): SigRainMultiplierWeights {
  const x1 = Math.max(0, Number(input?.x1 ?? DEFAULT_SIG_RAIN_WEIGHTS.x1) || 0);
  const x2 = Math.max(0, Number(input?.x2 ?? DEFAULT_SIG_RAIN_WEIGHTS.x2) || 0);
  const x3 = Math.max(0, Number(input?.x3 ?? DEFAULT_SIG_RAIN_WEIGHTS.x3) || 0);
  const x4 = Math.max(0, Number(input?.x4 ?? DEFAULT_SIG_RAIN_WEIGHTS.x4) || 0);
  const x5 = Math.max(0, Number(input?.x5 ?? DEFAULT_SIG_RAIN_WEIGHTS.x5) || 0);
  const total = x1 + x2 + x3 + x4 + x5;
  if (total <= 0) {
    return { ...DEFAULT_SIG_RAIN_WEIGHTS };
  }
  return { x1, x2, x3, x4, x5 };
}

export function pickWeightedMultiplier(
  weights: SigRainMultiplierWeights,
  rand = Math.random()
): SigRainMultiplier {
  const safe = sanitizeMultiplierWeights(weights);
  const entries: Array<[SigRainMultiplier, number]> = [
    [1, safe.x1],
    [2, safe.x2],
    [3, safe.x3],
    [4, safe.x4 ?? 0],
    [5, safe.x5],
  ];
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return 1;
  let roll = Math.max(0, Math.min(0.999999, rand)) * total;
  for (const [mult, weight] of entries) {
    roll -= weight;
    if (roll < 0) return mult;
  }
  return 1;
}

function sanitizeSfxFiles(input?: SigRainSfxItem[] | null): SigRainSfxItem[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((f) => f && typeof f.url === "string" && f.url.trim().length > 0)
    .slice(0, 5)
    .map((f, idx) => ({
      id: String(f.id || `sfx-${idx + 1}`).slice(0, 64),
      url: String(f.url).trim().slice(0, 300),
      name: String(f.name || `폭파음 ${idx + 1}`).trim().slice(0, 80),
    }));
}

function sanitizePresets(input?: SigRainPreset[] | null): SigRainPreset[] {
  if (!Array.isArray(input) || input.length === 0) {
    return DEFAULT_SIG_RAIN_PRESETS.map((p) => ({ ...p }));
  }
  return input.slice(0, 20).map((p, idx) => ({
    id: String(p.id || `preset-${idx + 1}`),
    name: String(p.name || `${idx + 1}단계`).slice(0, 40),
    spawnCount: Math.max(1, Math.min(30, Math.round(Number(p.spawnCount) || 5))),
    minPrice: Math.max(0, Math.round(Number(p.minPrice) || 0)),
    maxPrice: Math.max(0, Math.round(Number(p.maxPrice) || 0)),
    fallDurationSec: Math.max(2, Math.min(600, Number(p.fallDurationSec) || 10)),
    spreadSec: Math.max(0, Math.min(300, Number(p.spreadSec) ?? 4)),
    randomMultiplierEnabled:
      typeof p.randomMultiplierEnabled === "boolean" ? p.randomMultiplierEnabled : true,
  }));
}

function isOneShotSig(sig: { id?: string; sigCode?: string; name?: string }): boolean {
  if (sig.id === ONE_SHOT_SIG_ID) return true;
  const label = String(sig.name || sig.sigCode || "").trim();
  return label === "한방 시그" || label === "한방구매" || /^한방\s*(시그|구매)/.test(label);
}

function getOrCreateRoom(roomIdRaw?: string | null): SigRainRoomState {
  const roomId = normalizeRoomId(roomIdRaw);
  const store = getGlobalStore();
  let room = store.rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      config: {
        ...DEFAULT_SIG_RAIN_CONFIG,
        weights: { ...DEFAULT_SIG_RAIN_WEIGHTS },
        presets: DEFAULT_SIG_RAIN_PRESETS.map((p) => ({ ...p })),
      },
      items: [],
      soldLogs: [],
      catalog: [],
      subscribers: new Set<RoomSubscriber>(),
      autoTimer: null,
      lastLaneX: null,
    };
    store.rooms.set(roomId, room);
  }
  return room;
}

function emitRoomEvent(room: SigRainRoomState, event: SigRainEvent) {
  for (const sub of room.subscribers) {
    try {
      sub(event);
    } catch {
      // ignore subscriber errors
    }
  }
}

function pruneOldItems(room: SigRainRoomState, now = Date.now()) {
  room.items = room.items.filter((item) => {
    if (item.status === "FALLING") {
      return now - item.startedAt < MAX_EXPIRE_MS;
    }
    if (item.status === "SOLD") {
      return now - (item.soldAt ?? item.startedAt) < 3_000;
    }
    return now - (item.expiredAt ?? item.startedAt) < 1_500;
  });
  if (room.items.length > MAX_ACTIVE_ITEMS) {
    // 현재 화면에 떨어지는 중(startedAt <= now)인 카드가 절대 잘리지 않도록
    // 가장 먼 미래에 예약된 카드부터 정리한다.
    const sortedByVisibility = [...room.items].sort((a, b) => {
      const aVisible = a.status === "SOLD" || (a.status === "FALLING" && a.startedAt <= now) ? 0 : 1;
      const bVisible = b.status === "SOLD" || (b.status === "FALLING" && b.startedAt <= now) ? 0 : 1;
      if (aVisible !== bVisible) return aVisible - bVisible;
      return a.startedAt - b.startedAt;
    });
    const keepIds = new Set(sortedByVisibility.slice(0, MAX_ACTIVE_ITEMS).map((it) => it.id));
    room.items = room.items.filter((it) => keepIds.has(it.id));
  }
}

const LANE_POSITIONS = [0, 1 / 3, 2 / 3, 1] as const;
const VERTICAL_CLEARANCE_PX = 250;
const REFERENCE_STAGE_H = 1080;

function pickNonOverlappingSlot(
  room: SigRainRoomState,
  desiredStartedAt: number,
  newSpeedPxPerSec: number
): { laneX: number; startedAt: number } {
  const activeFalling = room.items.filter((it) => it.status === "FALLING");
  const candidateOrder = [...LANE_POSITIONS].sort(() => Math.random() - 0.5);

  let bestLane = candidateOrder[0]!;
  let bestStartedAt = Infinity;

  for (const laneX of candidateOrder) {
    const inLane = activeFalling.filter((it) => Math.abs(it.laneX - laneX) < 0.12);
    let safeStart = desiredStartedAt;

    for (const prev of inLane) {
      const clearTopMs = (VERTICAL_CLEARANCE_PX / Math.max(10, prev.speedPxPerSec)) * 1000;
      let requiredStart = prev.startedAt + clearTopMs;

      if (newSpeedPxPerSec > prev.speedPxPerSec) {
        const prevBottomMs = (REFERENCE_STAGE_H / Math.max(10, prev.speedPxPerSec)) * 1000;
        const newTravelBeforeClearMs =
          ((REFERENCE_STAGE_H - VERTICAL_CLEARANCE_PX) / Math.max(10, newSpeedPxPerSec)) * 1000;
        const noOvertakeStart = prev.startedAt + (prevBottomMs - newTravelBeforeClearMs);
        if (noOvertakeStart > requiredStart) {
          requiredStart = noOvertakeStart;
        }
      }

      if (requiredStart > safeStart) {
        safeStart = requiredStart;
      }
    }

    if (safeStart <= desiredStartedAt) {
      room.lastLaneX = laneX;
      return { laneX: Math.round(laneX * 1000) / 1000, startedAt: desiredStartedAt };
    }

    if (safeStart < bestStartedAt) {
      bestStartedAt = safeStart;
      bestLane = laneX;
    }
  }

  room.lastLaneX = bestLane;
  return {
    laneX: Math.round(bestLane * 1000) / 1000,
    startedAt: Math.round(bestStartedAt),
  };
}

function restartAutoTimer(room: SigRainRoomState) {
  if (room.autoTimer) {
    clearInterval(room.autoTimer);
    room.autoTimer = null;
  }
  if (!room.config.autoSpawnEnabled) return;
  const intervalMs = Math.max(800, Math.min(30_000, Math.round(room.config.spawnIntervalSec * 1000)));
  room.autoTimer = setInterval(() => {
    if (room.catalog.length === 0) return;
    const chosen = room.catalog[Math.floor(Math.random() * room.catalog.length)];
    if (chosen) {
      spawnSigRainItem(room.roomId, chosen);
    }
  }, intervalMs);
}

export function getSigRainSnapshot(roomIdRaw?: string | null): SigRainRoomSnapshot {
  const room = getOrCreateRoom(roomIdRaw);
  const now = Date.now();
  pruneOldItems(room, now);
  return {
    roomId: room.roomId,
    serverNow: now,
    config: {
      ...room.config,
      weights: { ...room.config.weights },
      presets: (room.config.presets ?? DEFAULT_SIG_RAIN_PRESETS).map((p) => ({ ...p })),
      expireSfxFiles: (room.config.expireSfxFiles ?? []).map((f) => ({ ...f })),
    },
    items: room.items.map((it) => ({ ...it })),
    soldLogs: room.soldLogs.map((log) => ({ ...log })),
  };
}

export function hydrateSigRainRoom(
  roomIdRaw: string,
  persisted: Partial<Pick<SigRainRoomSnapshot, "config" | "items" | "soldLogs">> & {
    catalog?: SigItem[];
  }
): SigRainRoomSnapshot {
  const room = getOrCreateRoom(roomIdRaw);
  if (persisted.config) {
    const presets = sanitizePresets(persisted.config.presets);
    const rawIdx = Math.round(Number(persisted.config.currentPresetIndex) || 0);
    room.config = {
      autoSpawnEnabled: Boolean(persisted.config.autoSpawnEnabled),
      spawnIntervalSec: Math.max(0.8, Math.min(30, Number(persisted.config.spawnIntervalSec) || 4)),
      speedPxPerSec: Math.max(40, Math.min(600, Number(persisted.config.speedPxPerSec) || 140)),
      spawnCount: Math.max(1, Math.min(30, Math.round(Number(persisted.config.spawnCount) || 5))),
      minPrice: Math.max(0, Math.round(Number(persisted.config.minPrice) || 0)),
      maxPrice: Math.max(0, Math.round(Number(persisted.config.maxPrice) || 0)),
      fallDurationSec: Math.max(2, Math.min(600, Number(persisted.config.fallDurationSec) || 10)),
      spreadSec: Math.max(0, Math.min(300, Number(persisted.config.spreadSec) ?? 4)),
      cardScalePct: Math.max(50, Math.min(200, Math.round(Number(persisted.config.cardScalePct) || 100))),
      soldSfxEnabled:
        typeof persisted.config.soldSfxEnabled === "boolean"
          ? persisted.config.soldSfxEnabled
          : true,
      soldSfxVolume:
        persisted.config.soldSfxVolume !== undefined
          ? Math.max(0, Math.min(1, Number(persisted.config.soldSfxVolume) || 0.8))
          : 0.8,
      soldSfxUrl:
        typeof persisted.config.soldSfxUrl === "string"
          ? persisted.config.soldSfxUrl.trim().slice(0, 300)
          : undefined,
      soldSfxName:
        typeof persisted.config.soldSfxName === "string"
          ? persisted.config.soldSfxName.trim().slice(0, 80)
          : undefined,
      expireSfxEnabled:
        typeof persisted.config.expireSfxEnabled === "boolean"
          ? persisted.config.expireSfxEnabled
          : true,
      expireSfxVolume:
        persisted.config.expireSfxVolume !== undefined
          ? Math.max(0, Math.min(1, Number(persisted.config.expireSfxVolume) || 0.8))
          : 0.8,
      expireSfxFiles: sanitizeSfxFiles(persisted.config.expireSfxFiles),
      randomMultiplierEnabled:
        typeof persisted.config.randomMultiplierEnabled === "boolean"
          ? persisted.config.randomMultiplierEnabled
          : true,
      weights: sanitizeMultiplierWeights(persisted.config.weights),
      usePresetSequence:
        typeof persisted.config.usePresetSequence === "boolean"
          ? persisted.config.usePresetSequence
          : true,
      currentPresetIndex: Math.max(0, Math.min(presets.length - 1, rawIdx)),
      presets,
    };
  }
  if (Array.isArray(persisted.items)) {
    room.items = persisted.items.map((it) => ({ ...it }));
  }
  if (Array.isArray(persisted.soldLogs)) {
    room.soldLogs = persisted.soldLogs.slice(0, MAX_SOLD_LOGS).map((log) => ({ ...log }));
  }
  if (Array.isArray(persisted.catalog) && persisted.catalog.length > 0) {
    room.catalog = persisted.catalog;
  }
  restartAutoTimer(room);
  return getSigRainSnapshot(room.roomId);
}

export function setSigRainCatalog(roomIdRaw: string | null | undefined, catalog: SigItem[]): void {
  const room = getOrCreateRoom(roomIdRaw);
  if (Array.isArray(catalog) && catalog.length > 0) {
    room.catalog = catalog.filter((s) => !isOneShotSig(s));
  }
}

export function subscribeSigRainRoom(
  roomIdRaw: string | null | undefined,
  sub: RoomSubscriber
): () => void {
  const room = getOrCreateRoom(roomIdRaw);
  room.subscribers.add(sub);
  return () => {
    room.subscribers.delete(sub);
  };
}

function computeItemSpeed(config: SigRainConfig): number {
  const duration = Math.max(2, Math.min(600, Number(config.fallDurationSec) || 10));
  const baseSpeed = 1150 / duration;
  const variance = 0.78 + Math.random() * 0.44;
  return Math.max(1.5, Math.min(700, Math.round(baseSpeed * variance * 10) / 10));
}

export function spawnSigRainItem(
  roomIdRaw: string | null | undefined,
  sig: Pick<SigItem, "id" | "name" | "price" | "imageUrl"> & { sigCode?: string },
  options?: {
    delayMs?: number;
    fallDurationSec?: number;
    randomMultiplierEnabled?: boolean;
    laneX?: number;
  }
): { ok: true; item: SigRainItem; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  const now = Date.now();
  pruneOldItems(room, now);

  const delayMs = Math.max(0, Math.round(options?.delayMs ?? 0));
  const useRandomMult =
    options?.randomMultiplierEnabled ?? room.config.randomMultiplierEnabled;
  const effectiveConfig: SigRainConfig =
    options?.fallDurationSec !== undefined
      ? { ...room.config, fallDurationSec: options.fallDurationSec }
      : room.config;

  const speedPxPerSec = computeItemSpeed(effectiveConfig);
  const desiredStartedAt = now + delayMs;
  const slot =
    options?.laneX !== undefined
      ? {
          laneX: Math.max(0, Math.min(1, options.laneX)),
          startedAt: desiredStartedAt,
        }
      : pickNonOverlappingSlot(room, desiredStartedAt, speedPxPerSec);

  const item: SigRainItem = {
    id: `sr-${now}-${Math.random().toString(36).slice(2, 8)}`,
    sigId: String(sig.id || sig.sigCode || sig.name),
    name: String(sig.name || "시그"),
    price: Math.max(0, Math.round(Number(sig.price) || 0)),
    multiplier: useRandomMult ? pickWeightedMultiplier(room.config.weights) : 1,
    imageUrl: sig.imageUrl,
    laneX: slot.laneX,
    startedAt: slot.startedAt,
    speedPxPerSec,
    status: "FALLING",
  };

  room.items.push(item);
  if (room.items.length > MAX_ACTIVE_ITEMS) {
    // 현재 화면에 떨어지는 중(startedAt <= now)인 카드가 절대 잘리지 않도록
    // 가장 먼 미래에 예약된 카드부터 정리한다.
    const sortedByVisibility = [...room.items].sort((a, b) => {
      const aVisible = a.status === "SOLD" || (a.status === "FALLING" && a.startedAt <= now) ? 0 : 1;
      const bVisible = b.status === "SOLD" || (b.status === "FALLING" && b.startedAt <= now) ? 0 : 1;
      if (aVisible !== bVisible) return aVisible - bVisible;
      return a.startedAt - b.startedAt;
    });
    const keepIds = new Set(sortedByVisibility.slice(0, MAX_ACTIVE_ITEMS).map((it) => it.id));
    room.items = room.items.filter((it) => keepIds.has(it.id));
  }

  emitRoomEvent(room, {
    type: "sigRain:spawn",
    payload: { roomId: room.roomId, item: { ...item }, serverNow: now },
  });

  return {
    ok: true,
    item,
    snapshot: getSigRainSnapshot(room.roomId),
  };
}

export function playSigRainRound(
  roomIdRaw: string | null | undefined,
  catalogOverride?: SigItem[],
  options?: { presetIndex?: number }
):
  | {
      ok: true;
      items: SigRainItem[];
      playedPreset?: SigRainPreset;
      nextPresetIndex?: number;
      snapshot: SigRainRoomSnapshot;
    }
  | { ok: false; reason: "no_matching_sigs"; playedPreset?: SigRainPreset; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  if (Array.isArray(catalogOverride) && catalogOverride.length > 0) {
    room.catalog = catalogOverride;
  }
  const now = Date.now();
  pruneOldItems(room, now);

  const presets = room.config.presets ?? [];
  const usePreset = room.config.usePresetSequence !== false && presets.length > 0;
  const activeIdx = usePreset
    ? Math.max(
        0,
        Math.min(
          presets.length - 1,
          Math.round(options?.presetIndex ?? room.config.currentPresetIndex ?? 0)
        )
      )
    : -1;
  const activePreset = activeIdx >= 0 ? presets[activeIdx] : undefined;

  const minP = Math.max(0, activePreset ? activePreset.minPrice : room.config.minPrice || 0);
  const maxP = Math.max(0, activePreset ? activePreset.maxPrice : room.config.maxPrice || 0);
  const filtered = room.catalog.filter((s) => {
    if (isOneShotSig(s)) return false;
    if (minP > 0 && s.price < minP) return false;
    if (maxP > 0 && s.price > maxP) return false;
    return true;
  });

  if (filtered.length === 0) {
    return {
      ok: false,
      reason: "no_matching_sigs",
      playedPreset: activePreset,
      snapshot: getSigRainSnapshot(room.roomId),
    };
  }

  const count = Math.max(
    1,
    Math.min(30, Math.round(activePreset ? activePreset.spawnCount : room.config.spawnCount || 5))
  );
  const shuffled = [...filtered].sort(() => Math.random() - 0.5);
  const picked: SigItem[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(shuffled[i % shuffled.length]!);
  }

  const spreadSec = activePreset ? activePreset.spreadSec : room.config.spreadSec ?? 4;
  const fallDurationSec = activePreset
    ? activePreset.fallDurationSec
    : room.config.fallDurationSec ?? 10;
  const randomMultiplierEnabled = activePreset
    ? activePreset.randomMultiplierEnabled
    : room.config.randomMultiplierEnabled;

  const spreadMs = Math.max(0, Math.round(spreadSec * 1000));
  const spawned: SigRainItem[] = [];

  for (let i = 0; i < picked.length; i++) {
    const sig = picked[i]!;
    const delayMs = spreadMs > 0 ? Math.round(Math.random() * spreadMs) : 0;
    const res = spawnSigRainItem(room.roomId, sig, {
      delayMs,
      fallDurationSec,
      randomMultiplierEnabled,
    });
    spawned.push(res.item);
  }

  let nextPresetIndex: number | undefined;
  if (activePreset && presets.length > 0) {
    nextPresetIndex = (activeIdx + 1) % presets.length;
    room.config = {
      ...room.config,
      currentPresetIndex: nextPresetIndex,
    };
    emitRoomEvent(room, {
      type: "sigRain:config",
      payload: {
        roomId: room.roomId,
        config: {
          ...room.config,
          weights: { ...room.config.weights },
          presets: presets.map((p) => ({ ...p })),
        },
        serverNow: Date.now(),
      },
    });
  }

  return {
    ok: true,
    items: spawned,
    playedPreset: activePreset,
    nextPresetIndex,
    snapshot: getSigRainSnapshot(room.roomId),
  };
}

export function completeSigRainItem(
  roomIdRaw: string | null | undefined,
  itemId: string,
  soldBy?: string,
  soldMemberName?: string
):
  | { ok: true; item: SigRainItem; log: SigRainSoldLog; snapshot: SigRainRoomSnapshot }
  | { ok: false; reason: "not_found" | "already_completed" | "already_expired"; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  const now = Date.now();
  const target = room.items.find((it) => it.id === itemId);

  if (!target) {
    return { ok: false, reason: "not_found", snapshot: getSigRainSnapshot(room.roomId) };
  }
  if (target.status === "SOLD") {
    return { ok: false, reason: "already_completed", snapshot: getSigRainSnapshot(room.roomId) };
  }
  if (target.status === "EXPIRED") {
    return { ok: false, reason: "already_expired", snapshot: getSigRainSnapshot(room.roomId) };
  }

  target.status = "SOLD";
  target.soldAt = now;
  if (soldBy?.trim()) {
    target.soldBy = soldBy.trim().slice(0, 40);
  }
  if (soldMemberName?.trim()) {
    target.soldMemberName = soldMemberName.trim().slice(0, 40);
  }

  const log: SigRainSoldLog = {
    id: `sr-log-${now}-${Math.random().toString(36).slice(2, 7)}`,
    itemId: target.id,
    sigId: target.sigId,
    name: target.name,
    price: target.price,
    multiplier: target.multiplier,
    finalContribution: target.price * target.multiplier,
    soldAt: now,
    soldBy: target.soldBy,
    soldMemberName: target.soldMemberName,
  };

  room.soldLogs = [log, ...room.soldLogs].slice(0, MAX_SOLD_LOGS);

  emitRoomEvent(room, {
    type: "sigRain:sold",
    payload: {
      roomId: room.roomId,
      item: { ...target },
      log: { ...log },
      serverNow: now,
    },
  });

  const adapter = getGlobalStore().soldAdapter;
  if (adapter) {
    try {
      void Promise.resolve(adapter({ ...log }, room.roomId)).catch(() => {
        /* ignore adapter errors */
      });
    } catch {
      /* ignore adapter errors */
    }
  }

  return {
    ok: true,
    item: { ...target },
    log,
    snapshot: getSigRainSnapshot(room.roomId),
  };
}

export function expireSigRainItem(
  roomIdRaw: string | null | undefined,
  itemId: string
): { ok: boolean; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  const now = Date.now();
  const target = room.items.find((it) => it.id === itemId);
  if (!target || target.status !== "FALLING") {
    return { ok: false, snapshot: getSigRainSnapshot(room.roomId) };
  }
  target.status = "EXPIRED";
  target.expiredAt = now;

  emitRoomEvent(room, {
    type: "sigRain:expire",
    payload: { roomId: room.roomId, itemId: target.id, serverNow: now },
  });

  return { ok: true, snapshot: getSigRainSnapshot(room.roomId) };
}

export function updateSigRainConfig(
  roomIdRaw: string | null | undefined,
  patch: Partial<SigRainConfig> & { catalog?: SigItem[] }
): { ok: true; config: SigRainConfig; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  if (Array.isArray(patch.catalog) && patch.catalog.length > 0) {
    room.catalog = patch.catalog;
  }
  const nextPresets = patch.presets
    ? sanitizePresets(patch.presets)
    : room.config.presets ?? DEFAULT_SIG_RAIN_PRESETS.map((p) => ({ ...p }));
  const nextPresetIdx =
    patch.currentPresetIndex !== undefined
      ? Math.max(0, Math.min(nextPresets.length - 1, Math.round(Number(patch.currentPresetIndex) || 0)))
      : Math.max(0, Math.min(nextPresets.length - 1, room.config.currentPresetIndex ?? 0));

  room.config = {
    autoSpawnEnabled:
      typeof patch.autoSpawnEnabled === "boolean"
        ? patch.autoSpawnEnabled
        : room.config.autoSpawnEnabled,
    spawnIntervalSec:
      patch.spawnIntervalSec !== undefined
        ? Math.max(0.8, Math.min(30, Number(patch.spawnIntervalSec) || 4))
        : room.config.spawnIntervalSec,
    speedPxPerSec:
      patch.speedPxPerSec !== undefined
        ? Math.max(40, Math.min(600, Number(patch.speedPxPerSec) || 140))
        : room.config.speedPxPerSec,
    spawnCount:
      patch.spawnCount !== undefined
        ? Math.max(1, Math.min(30, Math.round(Number(patch.spawnCount) || 5)))
        : room.config.spawnCount,
    minPrice:
      patch.minPrice !== undefined
        ? Math.max(0, Math.round(Number(patch.minPrice) || 0))
        : room.config.minPrice,
    maxPrice:
      patch.maxPrice !== undefined
        ? Math.max(0, Math.round(Number(patch.maxPrice) || 0))
        : room.config.maxPrice,
    fallDurationSec:
      patch.fallDurationSec !== undefined
        ? Math.max(2, Math.min(600, Number(patch.fallDurationSec) || 10))
        : room.config.fallDurationSec,
    spreadSec:
      patch.spreadSec !== undefined
        ? Math.max(0, Math.min(300, Number(patch.spreadSec) ?? 4))
        : room.config.spreadSec,
    cardScalePct:
      patch.cardScalePct !== undefined
        ? Math.max(50, Math.min(200, Math.round(Number(patch.cardScalePct) || 100)))
        : room.config.cardScalePct ?? 100,
    soldSfxEnabled:
      typeof patch.soldSfxEnabled === "boolean"
        ? patch.soldSfxEnabled
        : room.config.soldSfxEnabled ?? true,
    soldSfxVolume:
      patch.soldSfxVolume !== undefined
        ? Math.max(0, Math.min(1, Number(patch.soldSfxVolume)))
        : room.config.soldSfxVolume ?? 0.8,
    soldSfxUrl:
      patch.soldSfxUrl !== undefined
        ? String(patch.soldSfxUrl || "").trim().slice(0, 300) || undefined
        : room.config.soldSfxUrl,
    soldSfxName:
      patch.soldSfxName !== undefined
        ? String(patch.soldSfxName || "").trim().slice(0, 80) || undefined
        : room.config.soldSfxName,
    expireSfxEnabled:
      typeof patch.expireSfxEnabled === "boolean"
        ? patch.expireSfxEnabled
        : room.config.expireSfxEnabled ?? true,
    expireSfxVolume:
      patch.expireSfxVolume !== undefined
        ? Math.max(0, Math.min(1, Number(patch.expireSfxVolume)))
        : room.config.expireSfxVolume ?? 0.8,
    expireSfxFiles:
      patch.expireSfxFiles !== undefined
        ? sanitizeSfxFiles(patch.expireSfxFiles)
        : room.config.expireSfxFiles ?? [],
    randomMultiplierEnabled:
      typeof patch.randomMultiplierEnabled === "boolean"
        ? patch.randomMultiplierEnabled
        : room.config.randomMultiplierEnabled,
    weights: patch.weights
      ? sanitizeMultiplierWeights(patch.weights)
      : room.config.weights,
    usePresetSequence:
      typeof patch.usePresetSequence === "boolean"
        ? patch.usePresetSequence
        : room.config.usePresetSequence ?? true,
    currentPresetIndex: nextPresetIdx,
    presets: nextPresets,
  };

  restartAutoTimer(room);

  emitRoomEvent(room, {
    type: "sigRain:config",
    payload: {
      roomId: room.roomId,
      config: {
        ...room.config,
        weights: { ...room.config.weights },
        presets: nextPresets.map((p) => ({ ...p })),
        expireSfxFiles: (room.config.expireSfxFiles ?? []).map((f) => ({ ...f })),
      },
      serverNow: Date.now(),
    },
  });

  return {
    ok: true,
    config: {
      ...room.config,
      weights: { ...room.config.weights },
      presets: nextPresets.map((p) => ({ ...p })),
      expireSfxFiles: (room.config.expireSfxFiles ?? []).map((f) => ({ ...f })),
    },
    snapshot: getSigRainSnapshot(room.roomId),
  };
}

export function clearSigRainItems(
  roomIdRaw: string | null | undefined
): { ok: true; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  room.items = [];
  emitRoomEvent(room, {
    type: "sigRain:clear",
    payload: { roomId: room.roomId, serverNow: Date.now() },
  });
  return { ok: true, snapshot: getSigRainSnapshot(room.roomId) };
}

export function deleteSigRainSoldLog(
  roomIdRaw: string | null | undefined,
  logId?: string
): { ok: true; soldLogs: SigRainSoldLog[]; snapshot: SigRainRoomSnapshot } {
  const room = getOrCreateRoom(roomIdRaw);
  if (!logId || logId === "ALL") {
    room.soldLogs = [];
  } else {
    room.soldLogs = room.soldLogs.filter((l) => l.id !== logId);
  }
  const soldLogs = room.soldLogs.map((l) => ({ ...l }));
  emitRoomEvent(room, {
    type: "sigRain:logs",
    payload: { roomId: room.roomId, soldLogs, serverNow: Date.now() },
  });
  return { ok: true, soldLogs, snapshot: getSigRainSnapshot(room.roomId) };
}

export function resetSigRainForTests(): void {
  const store = getGlobalStore();
  for (const room of store.rooms.values()) {
    if (room.autoTimer) clearInterval(room.autoTimer);
  }
  store.rooms.clear();
  store.soldAdapter = null;
}

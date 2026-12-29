export type SigRainMultiplier = 1 | 2 | 3 | 4 | 5;

export type SigRainItemStatus = "FALLING" | "SOLD" | "EXPIRED";

export interface SigRainSfxItem {
  id: string;
  url: string;
  name: string;
}

export interface SigRainMultiplierWeights {
  x1: number;
  x2: number;
  x3: number;
  x4?: number;
  x5: number;
}

export interface SigRainPreset {
  id: string;
  name: string;
  spawnCount: number;
  minPrice: number;
  maxPrice: number;
  fallDurationSec: number;
  spreadSec: number;
  cardScalePct?: number;
  soldSfxEnabled?: boolean;
  soldSfxVolume?: number;
  soldSfxUrl?: string;
  soldSfxName?: string;
  expireSfxEnabled?: boolean;
  expireSfxVolume?: number;
  expireSfxFiles?: SigRainSfxItem[];
  randomMultiplierEnabled: boolean;
}

export interface SigRainConfig {
  autoSpawnEnabled: boolean;
  spawnIntervalSec: number;
  speedPxPerSec: number;
  spawnCount: number;
  minPrice: number;
  maxPrice: number;
  fallDurationSec: number;
  spreadSec: number;
  cardScalePct?: number;
  soldSfxEnabled?: boolean;
  soldSfxVolume?: number;
  soldSfxUrl?: string;
  soldSfxName?: string;
  expireSfxEnabled?: boolean;
  expireSfxVolume?: number;
  expireSfxFiles?: SigRainSfxItem[];
  randomMultiplierEnabled: boolean;
  weights: SigRainMultiplierWeights;
  usePresetSequence?: boolean;
  currentPresetIndex?: number;
  presets?: SigRainPreset[];
}

export interface SigRainItem {
  id: string;
  sigId: string;
  name: string;
  price: number;
  multiplier: SigRainMultiplier;
  imageUrl?: string;
  /** 0 ~ 1 ratio across safe horizontal lanes */
  laneX: number;
  /** Server timestamp (ms) when item started falling */
  startedAt: number;
  speedPxPerSec: number;
  status: SigRainItemStatus;
  soldAt?: number;
  soldBy?: string;
  soldMemberName?: string;
  expiredAt?: number;
}

export interface SigRainSoldLog {
  id: string;
  itemId: string;
  sigId: string;
  name: string;
  price: number;
  multiplier: SigRainMultiplier;
  finalContribution: number;
  soldAt: number;
  soldBy?: string;
  soldMemberName?: string;
}

export interface SigRainRoomSnapshot {
  roomId: string;
  serverNow: number;
  config: SigRainConfig;
  items: SigRainItem[];
  soldLogs: SigRainSoldLog[];
}

export type SigRainEvent =
  | { type: "sigRain:sync"; payload: SigRainRoomSnapshot }
  | { type: "sigRain:spawn"; payload: { roomId: string; item: SigRainItem; serverNow: number } }
  | {
      type: "sigRain:sold";
      payload: { roomId: string; item: SigRainItem; log: SigRainSoldLog; serverNow: number };
    }
  | { type: "sigRain:expire"; payload: { roomId: string; itemId: string; serverNow: number } }
  | { type: "sigRain:config"; payload: { roomId: string; config: SigRainConfig; serverNow: number } }
  | { type: "sigRain:logs"; payload: { roomId: string; soldLogs: SigRainSoldLog[]; serverNow: number } }
  | { type: "sigRain:clear"; payload: { roomId: string; serverNow: number } };

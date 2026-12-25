export type TileType = "START" | "MISSION" | "PENALTY" | "GOLDEN_KEY" | "ISLAND" | "WARP" | "TARGET_MISSION";

export interface BoardTile {
  id: number; // 0..19
  title: string;
  shortTitle?: string;
  linkedSigId?: string;
  imageUrl?: string;
  type: TileType;
  description: string;
  defenseSig?: string;
  defaultTimerSec?: number;
}

export interface CrewMember {
  id: string;
  name: string;
  avatarUrl: string;
  color: string;
  position: number; // 0..19
  excluded?: boolean;
  shields?: number;
  goldenDiceCount?: number;
  escapeTickets?: number;
}

export type OverlayPhase =
  | "IDLE"
  | "ROLLING"
  | "MOVING"
  | "CARD_POPUP"
  | "ACTIVE_DOCKED"
  | "RESULT";

export type ResultType = "CLEAR" | "FAIL" | "DEFENSE";

export type MarbleBoardTheme =
  | "classicGlass"
  | "toonPop"
  | "royalGold"
  | "pastelCandy"
  | "cyberArcade";

export type GoldenKeyEffectKind =
  | "ADD_SHIELD"
  | "ADD_GOLDEN_DICE"
  | "ADD_ESCAPE"
  | "MOVE_DELTA"
  | "GOTO_TILE"
  | "ALL_FORWARD"
  | "SWAP_CREW"
  | "JACKPOT";

export interface GoldenKeyCard {
  badge: string;
  title: string;
  description: string;
  effect?: {
    kind: GoldenKeyEffectKind;
    value?: number;
  };
}

export interface FailPenaltyInfo {
  title: string;
  description: string;
  autoShieldUsed?: boolean;
}

export interface GameState {
  board: BoardTile[]; // 20 tiles (0..19)
  crew: CrewMember[];
  currentTurnIndex: number;
  phase: OverlayPhase;
  diceValue: number | null;
  diceMode?: "NORMAL" | "GOLDEN";
  movingPath: number[]; // tile IDs along the active move path
  activeTileIndex: number | null;
  goldenKeyCard?: GoldenKeyCard | null;
  timerSeconds: number;
  timerDurationSeconds: number;
  timerRunning: boolean;
  timerLastTickAt: number | null;
  resultType: ResultType | null;
  failPenalty?: FailPenaltyInfo | null;
  defenseDonorName?: string | null;
  safeMargin?: { top: number; bottom: number };
  boardTheme?: MarbleBoardTheme;
  sfxMuted?: boolean;
  sfxVolume?: number;
  /** Monotonic revision for sync deduplication */
  revision: number;
  updatedAt: number;
}

export interface GameSyncAdapter {
  subscribe: (onState: (state: GameState) => void) => () => void;
  publish: (state: GameState) => void;
  loadInitial: () => GameState | null;
}

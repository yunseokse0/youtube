import { NextRequest, NextResponse } from "next/server";
import {
  consumeRollQueueItem,
  getMarbleHubSnapshot,
  removeRollQueueItem,
  runServerDiceRoll,
  setMarbleGameState,
  setMarbleSettings,
} from "@/lib/marble-engine";
import { ensureMarbleHubLoaded, persistMarbleHubSnapshot } from "@/lib/marble-persist";
import type { GameState } from "@/types/game";
import type { SigItem } from "@/types/sig";
import type { SigRule } from "@/types/webhook";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureMarbleHubLoaded();
  return NextResponse.json(getMarbleHubSnapshot());
}

export async function POST(req: NextRequest) {
  await ensureMarbleHubLoaded();
  try {
    const body = (await req.json()) as {
      type?: "SET_STATE" | "SET_SETTINGS" | "CONSUME_QUEUE" | "REMOVE_QUEUE" | "ROLL_DICE";
      gameState?: GameState;
      autoTriggerEnabled?: boolean;
      sigRules?: SigRule[];
      donationId?: string;
      forcedRoll?: number;
      mode?: "NORMAL" | "GOLDEN";
      sigs?: SigItem[];
    };

    if (body.type === "ROLL_DICE") {
      return NextResponse.json(
        runServerDiceRoll({
          forcedRoll: body.forcedRoll,
          mode: body.mode,
          sigPool: body.sigs,
          baseState: body.gameState,
        })
      );
    }
    if (body.type === "CONSUME_QUEUE" && body.donationId) {
      return NextResponse.json(consumeRollQueueItem(body.donationId));
    }
    if (body.type === "REMOVE_QUEUE" && body.donationId) {
      return NextResponse.json(removeRollQueueItem(body.donationId));
    }
    if (body.type === "SET_SETTINGS") {
      const snap = setMarbleSettings({
        autoTriggerEnabled: body.autoTriggerEnabled,
        sigRules: body.sigRules,
      });
      await persistMarbleHubSnapshot();
      return NextResponse.json(snap);
    }
    if (body.gameState) {
      const snap = setMarbleGameState(body.gameState);
      await persistMarbleHubSnapshot();
      return NextResponse.json(snap);
    }

    return NextResponse.json(getMarbleHubSnapshot());
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
}

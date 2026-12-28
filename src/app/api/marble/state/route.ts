import { NextRequest, NextResponse } from "next/server";
import {
  consumeRollQueueItem,
  getMarbleHubSnapshot,
  removeRollQueueItem,
  runServerDiceRoll,
  setMarbleGameState,
  setMarbleSettings,
} from "@/lib/marble-engine";
import type { GameState } from "@/types/game";
import type { SigItem } from "@/types/sig";
import type { SigRule } from "@/types/webhook";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getMarbleHubSnapshot());
}

export async function POST(req: NextRequest) {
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
      return NextResponse.json(
        setMarbleSettings({
          autoTriggerEnabled: body.autoTriggerEnabled,
          sigRules: body.sigRules,
        })
      );
    }
    if (body.gameState) {
      return NextResponse.json(setMarbleGameState(body.gameState));
    }

    return NextResponse.json(getMarbleHubSnapshot());
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
}

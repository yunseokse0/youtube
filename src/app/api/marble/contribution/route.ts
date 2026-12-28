import { NextRequest, NextResponse } from "next/server";
import { getCookieUserIdFromRequest } from "@/app/api/_shared/user-id";
import { applyMultiplierBonusContribution } from "@/lib/bonus-contribution";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      userId?: string;
      memberId?: string;
      memberName?: string;
      baseSigPrice?: number;
      multiplier?: number;
      sigName?: string;
      donorName?: string;
      logId?: string;
    };

    const userId =
      String(body.userId || "").trim() ||
      req.nextUrl.searchParams.get("u")?.trim() ||
      getCookieUserIdFromRequest(req) ||
      "";

    const result = await applyMultiplierBonusContribution({
      userId,
      memberId: body.memberId,
      memberName: body.memberName,
      baseSigPrice: Number(body.baseSigPrice || 0),
      multiplier: Number(body.multiplier || 1),
      sigName: String(body.sigName || "시그"),
      sourceLabel: "부루마불",
      donorName: body.donorName,
      logId: String(body.logId || `marble_bonus_${Date.now()}`),
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ applied: false, error: "Invalid JSON" }, { status: 400 });
  }
}

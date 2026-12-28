import { NextRequest, NextResponse } from "next/server";
import { handleDonationWebhook } from "@/lib/marble-engine";
import { ensureMarbleHubLoaded } from "@/lib/marble-persist";
import type { DonationWebhookPayload } from "@/types/webhook";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const expectedSecret = process.env.MARBLE_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET;
  if (expectedSecret) {
    const provided = req.headers.get("x-webhook-secret") || "";
    if (provided !== expectedSecret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  let payload: DonationWebhookPayload;
  try {
    payload = (await req.json()) as DonationWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!payload || !payload.donationId || !payload.sigCode) {
    return NextResponse.json(
      { error: "donationId and sigCode are required" },
      { status: 400 }
    );
  }

  await ensureMarbleHubLoaded();
  const result = handleDonationWebhook(payload);
  return NextResponse.json({
    status: result.status,
    action: result.action,
    reason: result.reason,
    position: result.position,
  });
}

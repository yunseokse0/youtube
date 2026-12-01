import { loadAppStateForUserId } from "@/lib/app-state-server-load";
import { readManualSigBroadcastFromState } from "@/lib/manual-sig-broadcast-state";
import { matchSigByAmountAndMessage } from "@/lib/donation/toonation/parse-event";
import {
  extractDrawnSigNameFromRandomSig,
  isRandomSigDonation,
  RANDOM_SIG_DISPLAY_NAME,
  resolveSigPriceFromInventory,
} from "@/lib/donation/random-sig";
import type { DonationEvent, QueueSigItem } from "@/lib/donation/types";
import type { AppState } from "@/types";

export type PlayerDonationAlertPayload = {
  type: "player_donation_alert";
  userId: string;
  eventId: string;
  donorName: string;
  playerName?: string;
  amount: number;
  message: string;
  matchedSigName?: string;
  matchedSigImageUrl?: string;
  isAutoMatched?: boolean;
  isRandomSig?: boolean;
  actualSigName?: string;
  at: string;
};

function mapInventoryRowToQueueSig(x: {
  id?: string;
  name?: string;
  price?: number;
  isActive?: boolean;
  soldCount?: number;
  maxCount?: number;
  imageUrl?: string;
  isRandomSig?: boolean;
}): QueueSigItem | null {
  const id = String(x.id || "").trim();
  const name = String(x.name || "").trim();
  if (!id || !name) return null;
  const imageUrl = String(x.imageUrl || "").trim();
  return {
    id,
    name,
    price: Math.max(0, Math.round(Number(x.price || 0))),
    isActive: Boolean(x.isActive),
    soldCount: Number.isFinite(Number(x.soldCount)) ? Math.max(0, Math.floor(Number(x.soldCount))) : undefined,
    maxCount: Number.isFinite(Number(x.maxCount)) ? Math.max(0, Math.floor(Number(x.maxCount))) : undefined,
    ...(imageUrl ? { imageUrl } : {}),
    ...(x.isRandomSig === true ? { isRandomSig: true } : {}),
  };
}

function sigListSnapshotFromAppState(state: AppState | null | undefined): QueueSigItem[] {
  const inv = Array.isArray(state?.sigInventory) ? state.sigInventory : [];
  return inv
    .map((x) => mapInventoryRowToQueueSig(x))
    .filter((s): s is QueueSigItem => Boolean(s));
}

function resolveMatchedSigImageUrl(
  matchedSigName: string | undefined,
  sigList: QueueSigItem[],
  broadcastSelected: Array<{ name?: string; imageUrl?: string }>,
  actualSigName?: string
): string | undefined {
  for (const candidate of [actualSigName, matchedSigName]) {
    const name = String(candidate || "").trim();
    if (!name) continue;
    const fromSnap = sigList.find((s) => s.name === name);
    if (fromSnap?.imageUrl) return fromSnap.imageUrl;
    const fromRound = broadcastSelected.find((s) => String(s.name || "").trim() === name);
    const roundUrl = String(fromRound?.imageUrl || "").trim();
    if (roundUrl) return roundUrl;
  }
  return undefined;
}

/** 이미 로드된 AppState 기준 동기 시그·랜덤시그 매칭 */
export function enrichDonationEventWithSigMatchFromState(
  state: AppState | null | undefined,
  event: DonationEvent,
  snapshot?: QueueSigItem[]
): DonationEvent {
  const sigList = snapshot?.length ? snapshot : sigListSnapshotFromAppState(state);
  const message = String(event.message || "");
  const selected = readManualSigBroadcastFromState(state ?? undefined)?.selectedSigs || [];
  const existingSigName = String(event.matchedSigName || "").trim();

  const { sigName, isAutoMatched, isRandomSig: matchedIsRandom } = matchSigByAmountAndMessage(
    event.amount,
    message,
    sigList
  );

  const isRandom = Boolean(isRandomSigDonation(event) || matchedIsRandom);

  if (isRandom) {
    const actualSigName = extractDrawnSigNameFromRandomSig({
      rawSigName: existingSigName,
      explicitDrawnName: event.actualSigName,
      message,
    });
    const resolvedPrice =
      event.sigPrice && Number(event.sigPrice) > 0
        ? Math.floor(Number(event.sigPrice))
        : !event.hasExplicitZeroSigPrice && actualSigName
          ? resolveSigPriceFromInventory(actualSigName, sigList)
          : 0;
    const matchedSigImageUrl =
      event.matchedSigImageUrl ||
      resolveMatchedSigImageUrl(RANDOM_SIG_DISPLAY_NAME, sigList, selected, actualSigName);
    const isSigCredit = Boolean(event.isSigCredit || resolvedPrice > 0);
    return {
      ...event,
      matchedSigName: RANDOM_SIG_DISPLAY_NAME,
      isRandomSig: true,
      isSignature: true,
      isAutoMatched: true,
      ...(actualSigName ? { actualSigName } : {}),
      ...(resolvedPrice > 0 ? { sigPrice: resolvedPrice } : {}),
      ...(isSigCredit ? { isSigCredit: true } : {}),
      ...(matchedSigImageUrl ? { matchedSigImageUrl } : {}),
      sigListSnapshot: event.sigListSnapshot ?? sigList,
    };
  }

  let matchedSigName = sigName;
  let finalAutoMatched = isAutoMatched;

  // Toona 등에서 명시적 시그명이 이미 내려온 경우(isSigCredit 포함), 단가 1건 충돌로 덮어쓰지 않고 보존
  if (existingSigName && (event.isSigCredit || event.isSignature || !matchedSigName)) {
    matchedSigName = existingSigName;
    finalAutoMatched = Boolean(event.isAutoMatched || matchedSigName === sigName);
  }

  if (!finalAutoMatched && !matchedSigName) {
    const selectedSnapshot: QueueSigItem[] = selected
      .map((sig, index) => ({
        id: String(sig.id || `${index}:${sig.name || ""}`),
        name: String(sig.name || "").trim(),
        price: Math.max(0, Math.round(Number(sig.price || 0))),
        isActive: true,
        ...(sig.imageUrl ? { imageUrl: sig.imageUrl } : {}),
      }))
      .filter((sig) => sig.name.length > 0);
    const roundMatch = matchSigByAmountAndMessage(event.amount, message, selectedSnapshot);
    if (roundMatch.sigName) {
      matchedSigName = roundMatch.sigName;
      if (roundMatch.isRandomSig) {
        return {
          ...event,
          matchedSigName: RANDOM_SIG_DISPLAY_NAME,
          isRandomSig: true,
          isSignature: true,
          isAutoMatched: true,
          sigListSnapshot: event.sigListSnapshot ?? sigList,
        };
      }
    }
  }

  const matchedSigImageUrl =
    event.matchedSigImageUrl || resolveMatchedSigImageUrl(matchedSigName, sigList, selected);

  return {
    ...event,
    ...(matchedSigName ? { matchedSigName } : {}),
    ...(matchedSigImageUrl ? { matchedSigImageUrl } : {}),
    isAutoMatched: finalAutoMatched,
    sigListSnapshot: event.sigListSnapshot ?? sigList,
  };
}

/** 금액·메시지 매칭 + 수동 리롤판 백업 → DonationEvent 확장 */
export async function enrichDonationEventWithSigMatch(
  userId: string,
  event: DonationEvent,
  snapshot?: QueueSigItem[]
): Promise<DonationEvent> {
  const state = await loadAppStateForUserId(userId);
  return enrichDonationEventWithSigMatchFromState(state, event, snapshot);
}

export async function broadcastPlayerDonationAlert(
  userId: string,
  event: DonationEvent
): Promise<void> {
  const origin = process.env.INTERNAL_ORIGIN || `http://127.0.0.1:${process.env.PORT || 3000}`;
  const payload: PlayerDonationAlertPayload = {
    type: "player_donation_alert",
    userId,
    eventId: event.id,
    donorName: event.donorName,
    playerName: event.playerName,
    amount: event.amount,
    message: String(event.message || ""),
    matchedSigName: event.matchedSigName,
    matchedSigImageUrl: event.matchedSigImageUrl,
    isAutoMatched: event.isAutoMatched,
    ...(event.isRandomSig ? { isRandomSig: true } : {}),
    ...(event.actualSigName ? { actualSigName: event.actualSigName } : {}),
    at: event.at,
  };
  await fetch(`${origin}/api/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

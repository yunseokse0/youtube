import {
  applyDonationToAppState,
  isDuplicateDonationEvent,
} from "@/lib/donation/apply-donation-state";
import {
  isWeakToonationDonorId,
  normalizeDonationEventId,
} from "@/domain/dedupe/donation-dedupe.rules";
import { donationHubIdentity } from "@/domain/dedupe/donation-hub-identity";
import { RANDOM_SIG_DISPLAY_NAME, resolveSigPriceFromInventory } from "@/lib/donation/random-sig";
import type { DonationEvent, DonorAlias } from "@/lib/donation/types";
import type { AppState, Donor } from "@/types";

const RESET_DISCARD_BUFFER_MS = 500;

export function ingestEventTimeMs(event: DonationEvent): number {
  const t = Date.parse(String(event.at || ""));
  return Number.isFinite(t) && t > 0 ? t : 0;
}

export function shouldDiscardIngestEventForReset(
  event: DonationEvent,
  settlementResetAt: number,
  intentionalClearAt: number
): boolean {
  const cutoff = Math.max(Number(settlementResetAt) || 0, Number(intentionalClearAt) || 0);
  if (cutoff <= 0) return false;
  const at = ingestEventTimeMs(event);
  /** 리셋 이후에는 시각 없는 허브 건도 되살리지 않는다 */
  if (at <= 0) return true;
  return at < cutoff - RESET_DISCARD_BUFFER_MS;
}

type LedgerDonor = { id?: string; externalId?: string; amount?: number };

function canonicalDonorUid(id: string): string {
  let value = String(id || "").trim();
  for (let i = 0; i < 4 && value; i += 1) {
    const next = donationHubIdentity(value);
    if (next === value) break;
    value = next;
  }
  return normalizeDonationEventId(value).trim().toLowerCase();
}

/** 저장본 donors 에 이 이벤트의 UID(외부 ID)가 실제로 있는지. 금액이 달라도 UID가 같으면 있는 것으로 본다. */
export function eventMatchesDonorLedger(event: DonationEvent, donors: LedgerDonor[]): boolean {
  const eventId = String(event.id || "").trim();
  const core = canonicalDonorUid(eventId);
  const ext = String(event.externalId || "").trim().toLowerCase();
  if (!core && !ext) return false;
  const eventHasStrongId = Boolean(eventId) && !isWeakToonationDonorId(eventId);
  for (const donor of donors) {
    const id = String(donor.id || "").trim();
    const donorCore = canonicalDonorUid(id);
    const donorExt = String(donor.externalId || "").trim().toLowerCase();
    if (core && donorCore && core === donorCore) return true;
    const donorHasStrongId = Boolean(id) && !isWeakToonationDonorId(id);
    // Deterministic external IDs may collide across distinct donations; strong row IDs win.
    if (eventHasStrongId && donorHasStrongId) continue;
    if (ext && donorExt && ext === donorExt) return true;
    if (ext && donorCore === ext) return true;
    if (core && donorExt === core) return true;
  }
  return false;
}

export type FoldIngestResult = {
  state: AppState;
  applied: DonationEvent[];
  duplicates: number;
  enriched: number;
  discardedReset: number;
  unmatched: DonationEvent[];
};

/** 정산표(AppState.donors)에 올리기 전: 리셋 폐기 → 중복 제거 → 순차 반영. 저장은 호출측에서 1회. */
/** 기존 동일 ID 후원 행에 누락되어 있던 랜덤시그/당첨 시그 단가 메타 보완 */
function mergeSigMetadataOnDuplicateDonor(
  state: AppState,
  event: DonationEvent
): { state: AppState; enriched: boolean } {
  const donors = state.donors || [];
  if (donors.length === 0) return { state, enriched: false };
  const evAny = event as DonationEvent & {
    sigPrice?: number;
    isSigCredit?: boolean;
    isRandomSig?: boolean;
    actualSigName?: string;
    matchedSigName?: string;
  };
  const invPrice = evAny.actualSigName
    ? resolveSigPriceFromInventory(evAny.actualSigName, state.sigInventory)
    : 0;
  const incomingSigPrice = Math.max(
    0,
    Math.floor(Number(evAny.sigPrice) || 0) || invPrice
  );
  const hasNewSigMeta =
    incomingSigPrice > 0 ||
    Boolean(evAny.isRandomSig) ||
    Boolean(evAny.actualSigName) ||
    Boolean(evAny.matchedSigName);
  if (!hasNewSigMeta) return { state, enriched: false };

  const eventId = String(event.id || "").trim();
  const core = canonicalDonorUid(eventId);
  const ext = String(event.externalId || "").trim().toLowerCase();
  const eventHasStrongId = Boolean(eventId) && !isWeakToonationDonorId(eventId);

  let enriched = false;
  const nextDonors: Donor[] = donors.map((donor) => {
    const id = String(donor.id || "").trim();
    const donorCore = canonicalDonorUid(id);
    const donorExt = String(donor.externalId || "").trim().toLowerCase();
    const donorHasStrongId = Boolean(id) && !isWeakToonationDonorId(id);
    const matches =
      (core && donorCore && core === donorCore) ||
      (!(eventHasStrongId && donorHasStrongId) &&
        Boolean(
          (ext && donorExt && ext === donorExt) ||
            (ext && donorCore === ext) ||
            (core && donorExt === core)
        ));
    if (!matches) return donor;

    const existingSigPrice = Math.max(0, Math.floor(Number(donor.sigPrice) || 0));
    const shouldUpdatePrice = incomingSigPrice > 0 && existingSigPrice === 0;
    const shouldMarkRandom = Boolean(evAny.isRandomSig && !donor.isRandomSig);
    const shouldSetActual = Boolean(evAny.actualSigName && !donor.actualSigName);
    const shouldNormalizeMatched =
      Boolean(evAny.isRandomSig) && donor.matchedSigName !== RANDOM_SIG_DISPLAY_NAME;
    const shouldSetMatched = Boolean(evAny.matchedSigName && !donor.matchedSigName);

    if (
      !shouldUpdatePrice &&
      !shouldMarkRandom &&
      !shouldSetActual &&
      !shouldNormalizeMatched &&
      !shouldSetMatched
    ) {
      return donor;
    }

    enriched = true;
    const updated: Donor = { ...donor };
    if (shouldUpdatePrice) {
      updated.sigPrice = incomingSigPrice;
      updated.isSigCredit = true;
    } else if (evAny.isSigCredit && !updated.isSigCredit && existingSigPrice > 0) {
      updated.isSigCredit = true;
    }
    if (shouldMarkRandom) updated.isRandomSig = true;
    if (shouldSetActual && evAny.actualSigName) updated.actualSigName = evAny.actualSigName;
    if (evAny.isRandomSig) updated.matchedSigName = RANDOM_SIG_DISPLAY_NAME;
    else if (shouldSetMatched && evAny.matchedSigName) updated.matchedSigName = evAny.matchedSigName;
    return updated;
  });

  if (!enriched) return { state, enriched: false };
  return {
    state: {
      ...state,
      donors: nextDonors,
      updatedAt: Date.now(),
    },
    enriched: true,
  };
}

export function foldIngestEventsIntoState(
  currentState: AppState,
  events: DonationEvent[],
  aliases: DonorAlias[] = []
): FoldIngestResult {
  let state = currentState;
  const applied: DonationEvent[] = [];
  const unmatched: DonationEvent[] = [];
  let duplicates = 0;
  let enriched = 0;
  let discardedReset = 0;
  const resetAt = Number(state.settlementResetAt || 0);
  const clearAt = Number(
    (state as { intentionalDonationClearAt?: number }).intentionalDonationClearAt || 0
  );

  for (const event of events) {
    if (shouldDiscardIngestEventForReset(event, resetAt, clearAt)) {
      discardedReset += 1;
      continue;
    }
    if (isDuplicateDonationEvent(state, event)) {
      const mergedSig = mergeSigMetadataOnDuplicateDonor(state, event);
      state = mergedSig.state;
      if (mergedSig.enriched) enriched += 1;
      duplicates += 1;
      continue;
    }
    const result = applyDonationToAppState(state, event, aliases);
    if (!result.ok) {
      if (result.reason === "duplicate") {
        duplicates += 1;
        continue;
      }
      unmatched.push(result.event);
      continue;
    }
    state = result.state;
    applied.push(result.event);
  }

  return { state, applied, duplicates, enriched, discardedReset, unmatched };
}

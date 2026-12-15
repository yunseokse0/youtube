import { normalizeContributionFormula } from "@/lib/contribution-formula";
import { normalizeIncomingSigMetadata } from "@/lib/donation/random-sig";
import { parseKstLocalTimestampToMs } from "@/lib/state";
import type { DonationEvent } from "@/lib/donation/types";

export type ToonaHubDonationApiRow = {
  id?: string;
  nickname?: string;
  displayNickname?: string;
  amount?: number;
  playerName?: string;
  channel?: string;
  source?: string;
  message?: string;
  createdAt?: string;
  contributionPoints?: number;
  contribution_points?: number;
  sigPrice?: number;
  sig_price?: number;
  appearedSigPrice?: number;
  isSigCredit?: boolean;
  is_sig_credit?: boolean;
  sigName?: string;
  isRandomSig?: boolean;
  actualSigName?: string;
  accountWeightPct?: number;
  toonWeightPct?: number;
  rouletteLabel?: string | null;
  rouletteTierName?: string | null;
  rouletteContributionMultiplier?: number | null;
};

/** toona 후원 API 행 → youtube DonationEvent (시나리오 B ingest 와 동일 id 규칙) */
export function toonaHubDonationToEvent(
  row: ToonaHubDonationApiRow,
  linkedAt: number,
  opts?: { intentionalClearAtMs?: number; importFromMs?: number }
): DonationEvent | null {
  let atMs = parseKstLocalTimestampToMs(row.createdAt);
  /** 시각이 없으면 now 로 채우지 않는다. now 로 채우면 정산 리셋 직후 구 원장이 전부 리셋 이후처럼 다시 들어온다. */
  if (!Number.isFinite(atMs) || atMs <= 0) atMs = 0;
  /**
   * 수집은 시간창·연동 시각으로 자르지 않는다. 오래된 것부터 순차로 넣는다.
   * 리셋 이전 건은 fold/shouldDiscard 가 버린다. 이미 표에 있는 고유 ID는 apply 가 스킵한다.
   */
  void linkedAt;
  void opts;
  const FUTURE_BLOCK_MS = 1 * 24 * 60 * 60 * 1000;
  if (atMs > Date.now() + FUTURE_BLOCK_MS) return null;
  const externalId = String(row.id || "").trim();
  if (!externalId) return null;
  const rawDisplayName = String(row.displayNickname || row.nickname || "무명");
  const donorName = rawDisplayName.replace(/\s+/g, "") || "무명";
  const amount = Math.max(0, Math.round(Number(row.amount) || 0));
  if (amount <= 0) return null;
  const channel = String(row.channel || "").trim();
  const source = String(row.source || "").trim().toLowerCase();
  const chLower = channel.toLowerCase();
  const nickLower = rawDisplayName.toLowerCase();
  const playerLower = String(row.playerName || "").toLowerCase();
  const isVoiceDonation =
    nickLower.includes("boomsakalaka") ||
    nickLower.includes("boom shakalaka") ||
    nickLower.includes("붐사카라카") ||
    nickLower.includes("붐 사카라카") ||
    nickLower.includes("보이스") ||
    playerLower.includes("boomsakalaka") ||
    playerLower.includes("boom shakalaka") ||
    playerLower.includes("붐사카라카") ||
    playerLower.includes("붐 사카라카") ||
    playerLower.includes("보이스");
  const isToonationChannel =
    isVoiceDonation ||
    chLower === "toonation" ||
    chLower === "toon" ||
    channel === "투네이션" ||
    channel.includes("투네") ||
    source.includes("toonation") ||
    source.includes("toon") ||
    source.includes("투네");
  const isAccountChannel =
    chLower === "account" ||
    chLower === "bank" ||
    channel === "계좌" ||
    channel.includes("계좌") ||
    (source === "sms" || source === "push");
  const isAccount = !isToonationChannel && isAccountChannel;
  const provider = isAccount ? "bank" : "toonation";
  const rowAny = row as Record<string, unknown>;
  const sigMeta = normalizeIncomingSigMetadata(rowAny, {
    amount,
    message: row.message ? String(row.message) : undefined,
  });
  const sigPrice = sigMeta.sigPrice;
  const isSigCredit = Boolean(sigMeta.isSigCredit);

  const rouletteLabel = String(row.rouletteLabel || "").trim();
  const rouletteTierName = String(row.rouletteTierName || "").trim();
  const rouletteMultRaw = Number(row.rouletteContributionMultiplier);
  const rouletteContributionMultiplier =
    row.rouletteContributionMultiplier !== undefined &&
    row.rouletteContributionMultiplier !== null &&
    Number.isFinite(rouletteMultRaw) &&
    rouletteMultRaw >= 0
      ? Math.round(rouletteMultRaw * 100) / 100
      : undefined;
  const hasRouletteMult =
    rouletteContributionMultiplier !== undefined && rouletteContributionMultiplier !== 1;

  const rawCp = row.contributionPoints ?? rowAny.contribution_points;
  const contributionPointsRaw =
    rawCp !== undefined
      ? !hasRouletteMult && isSigCredit && Math.round(Number(rawCp)) === sigPrice
        ? undefined
        : Math.round(Number(rawCp))
      : undefined;
  const contributionPoints =
    typeof contributionPointsRaw === "number" && Number.isFinite(contributionPointsRaw) && contributionPointsRaw >= 0
      ? contributionPointsRaw
      : undefined;
  const hasWeights = row.accountWeightPct !== undefined || row.toonWeightPct !== undefined;
  return {
    id: `${provider}:din:${externalId}`,
    provider,
    externalId,
    donorName,
    amount,
    at: new Date(atMs).toISOString(),
    status: "queued",
    target: isAccount ? "account" : "toon",
    ...(row.playerName ? { playerName: String(row.playerName) } : {}),
    ...(row.message ? { message: String(row.message).slice(0, 500) } : {}),
    ...(contributionPoints !== undefined ? { contributionPoints } : {}),
    ...(sigPrice !== undefined ? { sigPrice } : {}),
    ...(sigMeta.hasExplicitZeroSigPrice ? { hasExplicitZeroSigPrice: true } : {}),
    ...(isSigCredit ? { isSigCredit: true } : {}),
    ...(sigMeta.matchedSigName ? { matchedSigName: sigMeta.matchedSigName } : {}),
    ...(sigMeta.isRandomSig ? { isRandomSig: true } : {}),
    ...(sigMeta.actualSigName ? { actualSigName: sigMeta.actualSigName } : {}),
    ...(sigMeta.isSignature ? { isSignature: true } : {}),
    ...(rouletteLabel ? { rouletteLabel } : {}),
    ...(rouletteTierName ? { rouletteTierName } : {}),
    ...(rouletteContributionMultiplier !== undefined ? { rouletteContributionMultiplier } : {}),
    ...(hasWeights
      ? {
          contributionFormula: normalizeContributionFormula({
            accountWeightPct: row.accountWeightPct,
            toonWeightPct: row.toonWeightPct,
          }),
        }
      : {}),
  };
}

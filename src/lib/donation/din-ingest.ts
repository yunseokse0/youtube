import {
  broadcastPlayerDonationAlert,
  enrichDonationEventWithSigMatch,
} from "@/lib/donation/player-donation-alert";
import {
  enqueueUnmatchedToonationDonation,
  tryAutoApplyToonationDonationOnServer,
} from "@/lib/donation/server-apply-donation";
import type { DonationEvent } from "@/lib/donation/types";
import { normalizeIncomingSigMetadata } from "@/lib/donation/random-sig";
import { normalizeContributionFormula } from "@/lib/contribution-formula";
import { appendToonaHubDonationLog, readToonaHubSession } from "@/lib/toona-hub-session";
import { parseKstLocalTimestampToMs } from "@/lib/state";
import { resolveScopedOverlayUserId } from "@/lib/overlay-params";

export function parseApplyExcelFromRequest(req: Request): boolean {
  try {
    const raw = new URL(req.url).searchParams.get("applyExcel");
    if (raw === "false" || raw === "0") return false;
    return true;
  } catch {
    return true;
  }
}

export function sanitizeDonationEventFromIngestBody(raw: unknown): DonationEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;

  const aggregatedCountRaw = Number(body.aggregatedCount);
  const aggregatedCount = Number.isFinite(aggregatedCountRaw) && aggregatedCountRaw > 1 ? Math.round(aggregatedCountRaw) : undefined;

  const aggregatedDonorsRaw = Array.isArray(body.aggregatedDonors)
    ? body.aggregatedDonors.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  const aggregatedEventIdsRaw = Array.isArray(body.aggregatedEventIds)
    ? body.aggregatedEventIds.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  const aggregatedMessagesRaw = Array.isArray(body.aggregatedMessages)
    ? body.aggregatedMessages.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  const aggregatedPlayersRaw = Array.isArray(body.aggregatedPlayers)
    ? body.aggregatedPlayers.map((x) => String(x || "").trim()).filter(Boolean)
    : [];

  const isSameDonorOnlyBucket =
    aggregatedCount !== undefined && aggregatedDonorsRaw.length === 1;

  let donorName = String(body.donorName || "").trim();

  if (isSameDonorOnlyBucket && aggregatedCount !== undefined) {
    const singleDonor = aggregatedDonorsRaw[0] || donorName;
    const bucketSum = Math.round(Number(body.amount) || 0);
    donorName = `${singleDonor} 후원 ${aggregatedCount}회 (총 ${bucketSum.toLocaleString()}원)`;
  }

  const externalId = String(body.externalId || "").trim();
  const amount = Math.round(Number(body.amount) || 0);
  if (!donorName || !externalId || amount <= 0) return null;

  const provider = body.provider === "toonation" ? "toonation" : "bank";
  const bodyIdRaw = String(body.id || "").trim();
  const id =
    bodyIdRaw &&
    (bodyIdRaw.startsWith("toonation:") ||
      bodyIdRaw.startsWith("bank:") ||
      bodyIdRaw.startsWith("account:"))
      ? bodyIdRaw
      : bodyIdRaw
        ? `${provider}:${bodyIdRaw}`
        : `${provider}:din:${externalId}`;
  const atRaw = body.at;
  let atIso = "";
  try {
    const ms = parseKstLocalTimestampToMs(atRaw);
    /**
     * 시각이 없으면 now 로 채우지 않는다.
     * hub pull 패치(9dcc5224)와 동일 — now 로 채우면 정산 리셋 직후 구 원장 push 가
     * shouldDiscardIngestEventForReset 을 통과해 표에 다시 쌓인다.
     */
    const finalMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
    atIso = new Date(finalMs > 0 ? finalMs : 0).toISOString();
  } catch {
    atIso = new Date(0).toISOString();
  }
  const at = atIso;

  let firstAt: string | undefined;
  const firstAtRaw = body.firstAt;
  try {
    const ms = parseKstLocalTimestampToMs(firstAtRaw);
    if (Number.isFinite(ms) && ms > 0) firstAt = new Date(ms).toISOString();
  } catch {}

  const target =
    body.target === "account" ? "account" : body.target === "toon" ? "toon" : provider === "toonation" ? "toon" : "account";

  const statusRaw = String(body.status || "queued");
  const status =
    statusRaw === "processed" ||
    statusRaw === "failed" ||
    statusRaw === "unmatched" ||
    statusRaw === "queued"
      ? statusRaw
      : "queued";

  const playerName = String(body.playerName || body.recipientName || "").trim();
  const message = String(body.message || "").trim();
  const memberId = String(body.memberId || "").trim();
  const manualAssignMemberId = String(body.manualAssignMemberId || "").trim();

  const sigMeta = normalizeIncomingSigMetadata(body, {
    amount,
    message: message || undefined,
  });
  const sigPrice = sigMeta.sigPrice;
  const isSigCredit = Boolean(sigMeta.isSigCredit);

  const rouletteLabel = String(body.rouletteLabel || "").trim();
  const rouletteTierName = String(body.rouletteTierName || "").trim();
  const rouletteMultRaw = Number(body.rouletteContributionMultiplier);
  const rouletteContributionMultiplier =
    body.rouletteContributionMultiplier !== undefined &&
    body.rouletteContributionMultiplier !== null &&
    Number.isFinite(rouletteMultRaw) &&
    rouletteMultRaw >= 0
      ? Math.min(100, Math.round(rouletteMultRaw * 100) / 100)
      : undefined;

  // 메인 엑셀표용 contributionPoints:
  // 시그 당첨 건(isSigCredit)인 경우 메인 엑셀표는 후원금(amount) 기준으로만 기여도를 계산해야 하므로,
  // 나온 시그 단가(sigPrice)가 메인 엑셀표의 contributionPoints로 오염되지 않도록 분리합니다.
  // 단, 룰렛 기여도 배수(rouletteContributionMultiplier != 1)가 적용된 경우엔 배수 결과를 그대로 보존합니다.
  const hasRouletteMult =
    rouletteContributionMultiplier !== undefined && rouletteContributionMultiplier !== 1;
  const rawCp = body.contributionPoints ?? body.contribution_points;
  const contributionPointsRaw =
    rawCp !== undefined
      ? !hasRouletteMult && isSigCredit && Math.round(Number(rawCp)) === sigPrice
        ? undefined
        : Math.round(Number(rawCp))
      : undefined;

  const matchedSigName = sigMeta.matchedSigName || "";
  const contributionPoints =
    typeof contributionPointsRaw === "number" && Number.isFinite(contributionPointsRaw) && contributionPointsRaw >= 0
      ? contributionPointsRaw
      : undefined;

  const hasWeightFields =
    body.accountWeightPct !== undefined ||
    body.toonWeightPct !== undefined ||
    body.accountWeight !== undefined ||
    body.toonWeight !== undefined ||
    body.contributionFormula !== undefined;
  const contributionFormula = hasWeightFields
    ? normalizeContributionFormula(
        body.contributionFormula ?? {
          accountWeightPct: body.accountWeightPct ?? body.accountWeight,
          toonWeightPct: body.toonWeightPct ?? body.toonWeight,
        }
      )
    : undefined;

  return {
    id,
    provider,
    externalId,
    donorName,
    amount,
    at,
    status,
    ...(playerName ? { playerName } : {}),
    ...(message ? { message } : {}),
    ...(target ? { target } : {}),
    ...(memberId ? { memberId } : {}),
    ...(manualAssignMemberId ? { manualAssignMemberId } : {}),
    ...(contributionPoints !== undefined ? { contributionPoints } : {}),
    ...(sigPrice !== undefined ? { sigPrice } : {}),
    ...(sigMeta.hasExplicitZeroSigPrice ? { hasExplicitZeroSigPrice: true } : {}),
    ...(isSigCredit ? { isSigCredit: true } : {}),
    ...(matchedSigName ? { matchedSigName } : {}),
    ...(sigMeta.isRandomSig ? { isRandomSig: true } : {}),
    ...(sigMeta.actualSigName ? { actualSigName: sigMeta.actualSigName } : {}),
    ...(sigMeta.isSignature ? { isSignature: true } : {}),
    ...(contributionFormula ? { contributionFormula } : {}),
    ...(rouletteLabel ? { rouletteLabel } : {}),
    ...(rouletteTierName ? { rouletteTierName } : {}),
    ...(rouletteContributionMultiplier !== undefined ? { rouletteContributionMultiplier } : {}),
    ...(aggregatedCount !== undefined ? { aggregatedCount } : {}),
    ...(aggregatedEventIdsRaw.length ? { aggregatedEventIds: aggregatedEventIdsRaw } : {}),
    ...(aggregatedDonorsRaw.length ? { aggregatedDonors: aggregatedDonorsRaw } : {}),
    ...(aggregatedMessagesRaw.length ? { aggregatedMessages: aggregatedMessagesRaw } : {}),
    ...(aggregatedPlayersRaw.length ? { aggregatedPlayers: aggregatedPlayersRaw } : {}),
    ...(firstAt ? { firstAt } : {}),
  };
}

export type DinIngestResult =
  | { ok: true; applied: false; alert: true; mode: "alert_only" }
  | { ok: true; applied: true; outcome: "applied" | "applied_needs_review"; mode: "excel" }
  | { ok: true; applied: false; queued: true; mode: "excel" };

async function logHubIngestIfLinked(
  userId: string,
  event: DonationEvent,
  result: DinIngestResult,
  opts?: { forceSource?: "ingest" | "toona"; idPrefix?: "ingest" | "toona" }
): Promise<void> {
  const session = await readToonaHubSession(userId);
  if (!session) return;
  const at = event.at ? new Date(event.at).getTime() : Date.now();
  if (Number.isFinite(at) && at < session.linkedAt - 5_000) return;
  const source: "ingest" | "toona" = opts?.forceSource || "ingest";
  const prefix = opts?.idPrefix || source;
  const idBase = source === "toona" && event.externalId ? event.externalId : event.id;
  await appendToonaHubDonationLog(userId, {
    id: `${prefix}:${idBase}`,
    at: Number.isFinite(at) ? at : Date.now(),
    donorName: event.donorName,
    amount: event.amount,
    playerName: event.playerName,
    target: event.target,
    mode: result.mode,
    applied: result.applied,
    source,
    message: event.message?.slice(0, 120),
  });
}

/** DIN ingest — applyExcel=false면 시그·player-alert만, true면 엑셀표 반영 */
export async function handleDinDonationIngest(
  userId: string,
  event: DonationEvent,
  applyExcel: boolean,
  opts?: { logSource?: "ingest" | "toona"; skipHubLog?: boolean }
): Promise<DinIngestResult> {
  /**
   * ✅ 2026-09-22 v17.4 핫픽스: userId (로그인 ID=din) 와 state 저장용 ID(finalent) 분리!
   *  - hubSessionUserId: DIN 허브 세션·로그 조회용 (원본 userId 그대로, din 과 1:1 매칭)
   *  - stateUserId: 후원 저장·시그 매치·알림 브로드캐스트 등 AppState 에 read/write 할 ID (무조건 finalent 로 스코프)
   *  → 이로써 관리자 페이지가 overlayUserId(finalent) 로 state 보는것과 인제스트가 저장하는 ID가 100% 일치!
   */
  const hubSessionUserId = userId;
  const stateUserId = resolveScopedOverlayUserId(userId, "finalent");

  const aggCount = event.aggregatedCount;
  const isBucketAggregated = aggCount !== undefined && aggCount > 1;

  let result: DinIngestResult;
  if (!applyExcel) {
    if (!isBucketAggregated) {
      const enriched = await enrichDonationEventWithSigMatch(stateUserId, event);
      await broadcastPlayerDonationAlert(stateUserId, enriched);
    }
    result = { ok: true, applied: false, alert: true, mode: "alert_only" };
  } else {
    const outcome = await tryAutoApplyToonationDonationOnServer(stateUserId, event);
    if (outcome === "applied" || outcome === "applied_needs_review") {
      result = { ok: true, applied: true, outcome, mode: "excel" };
    } else {
      await enqueueUnmatchedToonationDonation(stateUserId, event);
      result = { ok: true, applied: false, queued: true, mode: "excel" };
    }
  }

  if (!opts?.skipHubLog) {
    await logHubIngestIfLinked(hubSessionUserId, event, result, { forceSource: opts?.logSource }).catch(() => {});
  }

  if (isBucketAggregated) {
    const count = aggCount as number;
    const totalAmt = Math.max(0, Math.round(Number(event.amount) || 0));
    const baseAtMs = event.firstAt
      ? new Date(event.firstAt).getTime()
      : new Date(event.at).getTime();
    const donors = event.aggregatedDonors || [event.donorName];
    const messages = event.aggregatedMessages || (event.message ? [event.message] : []);
    const ids = event.aggregatedEventIds || [];

    const perAlerts: Array<Promise<void>> = [];
    const avgAmt = Math.floor(totalAmt / count);
    const remainder = totalAmt - avgAmt * count;

    for (let idx = 0; idx < count; idx++) {
      const donorIdx = idx % Math.max(1, donors.length);
      const msgIdx = Math.min(idx, Math.max(0, messages.length - 1));
      const idFallback = ids[idx] || `${event.id}:evt-${idx}`;
      const isLast = idx === count - 1;
      const perAmount = isLast ? avgAmt + remainder : avgAmt;

      const perAtMs = Math.max(baseAtMs + idx * 33, Date.now() - count * 100 + idx * 33);
      const perAt = new Date(perAtMs).toISOString();

      const rawPerEvent: DonationEvent = {
        id: idFallback,
        provider: event.provider,
        externalId: ids[idx] || `${event.externalId}:${idx}`,
        donorName: donors[donorIdx] || event.donorName,
        amount: Math.max(1, perAmount),
        at: perAt,
        status: event.status,
        ...(event.playerName ? { playerName: event.playerName } : {}),
        ...(messages[msgIdx] ? { message: messages[msgIdx] } : {}),
        ...(event.target ? { target: event.target } : {}),
        ...(event.memberId ? { memberId: event.memberId } : {}),
      };

      perAlerts.push(
        enrichDonationEventWithSigMatch(stateUserId, rawPerEvent)
          .then((enriched) => broadcastPlayerDonationAlert(stateUserId, enriched))
          .catch(() => {})
      );
    }

    if (perAlerts.length) {
      await Promise.allSettled(perAlerts);
    }
  }

  return result;
}

import {
  extractRandomTierSignatureRows,
  fetchToonaDefaultAlertImageUrl,
  mapToonaSignaturesToSigItems,
  normalizeToonaApiBaseUrl,
  resolveToonaAssetUrl,
  type ToonaSignatureRow,
} from "@/lib/toona-sig-import";
import { ingestErrorVisibleAfterLink } from "@/lib/toona-hub-ingest-error";
import {
  getToonaApiBaseUrl,
  getYoutubePublicBaseUrl,
  normalizePublicBaseUrl,
  readYoutubePublicBaseUrlFromEnv,
} from "@/lib/toona-link";
import { normalizeContributionFormula } from "@/lib/contribution-formula";
import { persistContributionFormulaForUser } from "@/lib/contribution-formula-persist";
import {
  clearToonaHubDonationLogs,
  isToonaHubUserLoginRequired,
  publicToonaHubSession,
  readToonaHubDonationLogs,
  readToonaHubPullCursor,
  readToonaHubSession,
  resolveToonaHubBearer,
  TOONA_HUB_S2S_TOKEN,
  toonaHubAuthHeaders,
  writeToonaHubPullCursor,
  writeToonaHubSession,
  type ToonaHubSession,
} from "@/lib/toona-hub-session";
import type { ContributionFormula, SigItem } from "@/types";
import { offerDinExcelIngest, drainDinIngestQueue } from "@/lib/din-ingest-batch-queue";
import { shouldDiscardIngestEventForReset } from "@/lib/din-ingest-batch-fold";
import { isDinIngestPending } from "@/lib/din-ingest-pending";
import {
  toonaHubDonationToEvent,
  type ToonaHubDonationApiRow,
} from "@/lib/toona-hub-donation-map";
import {
  buildToonaDonationsPullUrl,
  nextToonaDonationPullAfter,
  resolveHubPullCursorAgainstSettlement,
  resolveToonaDonationPullFromMs,
  TOONA_DONATION_PULL_MAX_PAGES,
  TOONA_DONATION_PULL_PAGE_SIZE,
} from "@/lib/toona-hub-pull";

export { toonaHubDonationToEvent, type ToonaHubDonationApiRow } from "@/lib/toona-hub-donation-map";
export {
  loginAndLinkToonaHub,
  type ToonaHubLoginInput,
} from "@/infra/http/toona-hub-login-link";

/** hub?refresh=1 동시 폭주 방지 (유저당 1개) */
const hubPollInflight = new Map<string, Promise<unknown>>();
const lastDonationPullAt = new Map<string, number>();
const lastBaseUrlRepairAt = new Map<string, number>();
const DONATION_PULL_MIN_INTERVAL_MS = 60_000;
const STATUS_FETCH_MS = 5_000;
const DONATION_FETCH_MS = 15_000;
const DONATION_PULL_CYCLE_BUDGET_MS = 25_000;
const BASEURL_REPAIR_COOLDOWN_MS = 5 * 60_000;

/** 스트림 키 연동은 JWT가 없어서, 401/403이면 ingest secret으로 한 번 더 읽는다. */
async function fetchToonaHubWithIngestRetry(
  url: string,
  session: { token?: string } | null,
  timeoutMs: number
): Promise<Response> {
  const sessionHeaders = toonaHubAuthHeaders(session);
  let res = await fetch(url, {
    method: "GET",
    headers: sessionHeaders,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const ingestHeaders = toonaHubAuthHeaders({ token: TOONA_HUB_S2S_TOKEN });
  if (
    !res.ok &&
    isToonaHubUserLoginRequired(res.status) &&
    ingestHeaders.Authorization &&
    ingestHeaders.Authorization !== sessionHeaders.Authorization
  ) {
    res = await fetch(url, {
      method: "GET",
      headers: ingestHeaders,
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
  return res;
}

function contributionFormulaFromYoutubegitJson(json: Record<string, unknown>): ContributionFormula | null {
  if (
    json.accountWeightPct === undefined &&
    json.toonWeightPct === undefined &&
    json.accountWeight === undefined &&
    json.toonWeight === undefined
  ) {
    return null;
  }
  return normalizeContributionFormula({
    accountWeightPct: json.accountWeightPct ?? json.accountWeight,
    toonWeightPct: json.toonWeightPct ?? json.toonWeight,
  });
}

/** 허브 연동 시 toona youtubegit에 저장된 기여도 가중치 조회 — 엑셀 apply 동기화용 */
export async function fetchToonaHubContributionFormula(
  youtubeUserId: string
): Promise<ContributionFormula | null> {
  const session = await readToonaHubSession(youtubeUserId);
  if (!resolveToonaHubBearer(session) || !session.streamKey || !session.baseUrl) return null;
  try {
    const res = await fetch(
      `${session.baseUrl}/api/youtubegit/${encodeURIComponent(session.streamKey)}`,
      {
        method: "GET",
        headers: toonaHubAuthHeaders(session),
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return contributionFormulaFromYoutubegitJson(json);
  } catch {
    return null;
  }
}

/** 기여도 계산식만 toona youtubegit에 동기화 — 도네 얼럿 점수용 (계좌/투네 합산과 무관) */
export async function syncContributionFormulaToToonaHub(
  youtubeUserId: string,
  formula: { accountWeightPct: number; toonWeightPct: number }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await readToonaHubSession(youtubeUserId);
  const baseUrl =
    normalizeToonaApiBaseUrl(String(session?.baseUrl || "").trim()) || getToonaApiBaseUrl();
  if (!baseUrl) return { ok: false, error: "toona_base_url_required" };

  const ingestSecret = String(process.env.TOONA_INGEST_SECRET || "").trim();
  const payload = {
    userId: youtubeUserId,
    streamKey: session?.streamKey,
    accountWeightPct: formula.accountWeightPct,
    toonWeightPct: formula.toonWeightPct,
  };

  if (ingestSecret) {
    try {
      const s2s = await fetch(`${baseUrl}/api/youtubegit/sync/contribution-formula`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${ingestSecret}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (s2s.ok) return { ok: true };
      if (s2s.status !== 404 && s2s.status !== 401) {
        const json = (await s2s.json().catch(() => ({}))) as { error?: string };
        return { ok: false, error: json.error || `s2s_sync_failed HTTP ${s2s.status}` };
      }
    } catch (err) {
      /* JWT 폴백 시도 */
      if (!resolveToonaHubBearer(session) || !session.streamKey) {
        return {
          ok: false,
          error: `toona_unreachable: ${err instanceof Error ? err.message : "fetch_failed"}`,
        };
      }
    }
  }

  if (!resolveToonaHubBearer(session) || !session.streamKey) {
    return { ok: false, error: "hub_not_linked" };
  }
  try {
    const res = await fetch(
      `${baseUrl}/api/youtubegit/${encodeURIComponent(session.streamKey)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...toonaHubAuthHeaders(session),
        },
        body: JSON.stringify({
          accountWeightPct: formula.accountWeightPct,
          toonWeightPct: formula.toonWeightPct,
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: json.error || `youtubegit_patch_failed HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: `toona_unreachable: ${err instanceof Error ? err.message : "fetch_failed"}`,
    };
  }
}

/** 허브 세션(JWT 또는 스트림 키 S2S)으로 toona 시그 목록 조회 — 비밀번호 재입력 없음 */
export async function fetchToonaSignaturesViaHubSession(
  youtubeUserId: string
): Promise<
  | {
      ok: true;
      items: SigItem[];
      streamKey: string;
      baseUrl: string;
      count: number;
      defaultAlertImageUrl: string;
      activePresetId?: string | null;
      activePresetName?: string | null;
      presets?: Array<{ id: string; name: string; count: number; isActive?: boolean }>;
    }
  | { ok: false; error: string }
> {
  const session = await readToonaHubSession(youtubeUserId);
  if (!resolveToonaHubBearer(session) || !session.streamKey || !session.baseUrl) {
    return { ok: false, error: "hub_not_linked" };
  }
  const baseUrl = normalizeToonaApiBaseUrl(session.baseUrl) || session.baseUrl;
  const streamKey = session.streamKey;
  try {
    const [sigRes, defaultAlertImageUrlRaw] = await Promise.all([
      fetchToonaHubWithIngestRetry(
        `${baseUrl}/api/signatures/${encodeURIComponent(streamKey)}`,
        session,
        25_000
      ),
      fetchToonaDefaultAlertImageUrl(baseUrl, streamKey),
    ]);
    const defaultAlertImageUrl = resolveToonaAssetUrl(defaultAlertImageUrlRaw, baseUrl);
    const sigJson = (await sigRes.json().catch(() => ({}))) as {
      signatures?: ToonaSignatureRow[];
      presets?: Array<{ id: string; name: string; count: number; isActive?: boolean; enabledSignatureIds?: string[] }>;
      activePresetId?: string | null;
      activePresetName?: string | null;
      activePresetEnabledSignatureIds?: string[] | null;
      randomSignatureEnabled?: boolean;
      randomSignatureTiers?: Array<{ id?: string; name?: string; amount?: number }>;
      error?: string;
    };
    if (!sigRes.ok) {
      return {
        ok: false,
        error: sigJson.error || `signatures_failed HTTP ${sigRes.status}`,
      };
    }

    const currentPreset = (sigJson.presets || []).find(
      (p: any) =>
        (sigJson.activePresetId && String(p.id) === String(sigJson.activePresetId)) ||
        ((sigJson as any).active_preset_id && String(p.id) === String((sigJson as any).active_preset_id)) ||
        Boolean(p.isActive || p.is_active || p.active) ||
        (session?.lastSigImport?.activePresetId && String(p.id) === String(session.lastSigImport.activePresetId)) ||
        (sigJson.activePresetName && String(p.name || "").trim() === String(sigJson.activePresetName).trim()) ||
        (session?.lastSigImport?.activePresetName && String(p.name || "").trim() === String(session.lastSigImport.activePresetName).trim())
    ) || ((sigJson.presets || []).length === 1 ? sigJson.presets![0] : undefined);

    const extractCountFromPreset = (p: any): number => {
      if (!p) return 0;
      const raw = p.count ?? p.signatureCount ?? p.signatures_count ?? p.totalCount;
      const parsedNum = typeof raw === "number" ? raw : (typeof raw === "string" ? parseInt(raw, 10) : NaN);
      if (Number.isFinite(parsedNum) && parsedNum > 0) return parsedNum;
      const fromName = parseInt(String(p.name || "").match(/(\d+)\s*개/)?.[1] || "", 10);
      if (Number.isFinite(fromName) && fromName > 0) return fromName;
      return 0;
    };
    let expectedPresetCount = extractCountFromPreset(currentPreset);
    if (expectedPresetCount === 0 && sigJson.activePresetName) {
      const fromActiveName = parseInt(String(sigJson.activePresetName).match(/(\d+)\s*개/)?.[1] || "", 10);
      if (Number.isFinite(fromActiveName) && fromActiveName > 0) {
        expectedPresetCount = fromActiveName;
      }
    }
    if (expectedPresetCount === 0 && session?.lastSigImport?.activePresetName) {
      const fromSessionName = parseInt(String(session.lastSigImport.activePresetName).match(/(\d+)\s*개/)?.[1] || "", 10);
      if (Number.isFinite(fromSessionName) && fromSessionName > 0) {
        expectedPresetCount = fromSessionName;
      }
    }

    const extractIdsFromPreset = (p: any): string[] | null => {
      if (!p) return null;
      if (Array.isArray(p.enabledSignatureIds) && p.enabledSignatureIds.length > 0) return p.enabledSignatureIds.map(String);
      if (Array.isArray(p.signatureIds) && p.signatureIds.length > 0) return p.signatureIds.map(String);
      if (Array.isArray(p.signature_ids) && p.signature_ids.length > 0) return p.signature_ids.map(String);
      if (Array.isArray(p.signatures) && p.signatures.length > 0) return p.signatures.map((s: any) => String(s?.id || s));
      return null;
    };

    // 활성 프리셋의 enabledSignatureIds가 있으면 해당 시그만 enabled: true로 보정
    const activeEnabledIds: string[] | null =
      (Array.isArray(sigJson.activePresetEnabledSignatureIds) && sigJson.activePresetEnabledSignatureIds.length > 0)
        ? sigJson.activePresetEnabledSignatureIds.map(String)
        : (Array.isArray((sigJson as any).active_preset_enabled_signature_ids) && (sigJson as any).active_preset_enabled_signature_ids.length > 0)
          ? (sigJson as any).active_preset_enabled_signature_ids.map(String)
          : (Array.isArray((sigJson as any).activePresetSignatureIds) && (sigJson as any).activePresetSignatureIds.length > 0)
            ? (sigJson as any).activePresetSignatureIds.map(String)
            : extractIdsFromPreset(currentPreset);

    if (activeEnabledIds && activeEnabledIds.length > 0) {
      const activeSet = new Set(activeEnabledIds.map(String));
      for (const row of sigJson.signatures || []) {
        if (row.id) {
          row.enabled = activeSet.has(String(row.id));
        }
      }
    }

    // ★ 전체 시그가 아닌 활성화된 프리셋에 속한 시그(enabled !== false)만 필터링하여 가져오기
    const targetSignatures = (sigJson.signatures || []).filter((row) => {
      if (activeEnabledIds && activeEnabledIds.length > 0) {
        const activeSet = new Set(activeEnabledIds.map(String));
        return row.id ? activeSet.has(String(row.id)) : row.enabled !== false;
      }
      return row.enabled !== false;
    });

    let finalTargetSignatures = targetSignatures;
    if (expectedPresetCount > 0 && finalTargetSignatures.length > expectedPresetCount) {
      const strictlyEnabled = finalTargetSignatures.filter((s) => s.enabled === true);
      if (strictlyEnabled.length === expectedPresetCount) {
        finalTargetSignatures = strictlyEnabled;
      } else if (strictlyEnabled.length > 0 && strictlyEnabled.length <= expectedPresetCount) {
        finalTargetSignatures = strictlyEnabled;
      } else {
        finalTargetSignatures = finalTargetSignatures.slice(0, expectedPresetCount);
      }
    }

    const items = mapToonaSignaturesToSigItems(
      [...finalTargetSignatures, ...extractRandomTierSignatureRows(sigJson)],
      baseUrl,
      defaultAlertImageUrl
    );
    return {
      ok: true,
      items,
      streamKey,
      baseUrl,
      count: items.length,
      defaultAlertImageUrl,
      activePresetId: sigJson.activePresetId ?? (sigJson as any).active_preset_id ?? currentPreset?.id ?? null,
      activePresetName: sigJson.activePresetName ?? (sigJson as any).active_preset_name ?? currentPreset?.name ?? null,
      presets: Array.isArray(sigJson.presets) ? sigJson.presets : [],
    };
  } catch (err) {
    return {
      ok: false,
      error: `signatures_unreachable: ${err instanceof Error ? err.message : "fetch_failed"}`,
    };
  }
}

/** toona 허브에서 특정 시그니처 프리셋 적용 */
export async function applyToonaSignaturePresetViaHubSession(
  youtubeUserId: string,
  presetId: string
): Promise<{ ok: boolean; error?: string }> {
  const session = await readToonaHubSession(youtubeUserId);
  if (!session?.streamKey || !session?.baseUrl) {
    return { ok: false, error: "hub_not_linked" };
  }
  const baseUrl = normalizeToonaApiBaseUrl(session.baseUrl) || session.baseUrl;
  const streamKey = session.streamKey;
  try {
    const res = await fetch(
      `${baseUrl}/api/signatures/${encodeURIComponent(streamKey)}/presets/${encodeURIComponent(presetId)}/apply`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...toonaHubAuthHeaders(session),
        },
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: errJson.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "apply_failed" };
  }
}

export async function refreshToonaHubStatus(youtubeUserId: string): Promise<{
  session: ReturnType<typeof publicToonaHubSession>;
  logs: Awaited<ReturnType<typeof readToonaHubDonationLogs>>;
}> {
  const session = await readToonaHubSession(youtubeUserId);
  if (!session) {
    return { session: null, logs: [] };
  }
  /** BUG FIX: DB에 / 끝나는 baseUrl 저장된 경우 // 중복 URL → 301/timeout 방지 */
  const normalizedBaseUrl =
    normalizeToonaApiBaseUrl(String(session.baseUrl || "").trim()) || session.baseUrl;
  if (normalizedBaseUrl && normalizedBaseUrl !== session.baseUrl) {
    session.baseUrl = normalizedBaseUrl;
    void writeToonaHubSession(session).catch(() => {});
  }
  const safeBase = normalizedBaseUrl || session.baseUrl;

  try {
    const res = await fetchToonaHubWithIngestRetry(
      `${safeBase}/api/youtubegit/${encodeURIComponent(session.streamKey)}`,
      session,
      STATUS_FETCH_MS
    );
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      enabled?: boolean;
      scenario?: string;
      lastIngestAt?: string | null;
      lastIngestOk?: boolean | null;
      lastIngestError?: string | null;
      userId?: string;
      accountWeightPct?: number;
      toonWeightPct?: number;
      accountWeight?: number;
      toonWeight?: number;
      baseUrl?: string | null;
    };

    if (!res.ok) {
      if (
        session.token === TOONA_HUB_S2S_TOKEN &&
        isToonaHubUserLoginRequired(res.status, json.error)
      ) {
        try {
          /**
           * 스트림 키 연동은 JWT/오버레이 read 토큰이 없다.
           * 허브 후원 GET은 읽기 토큰을 요구하므로 상태 확인에 쓰지 않는다.
           * ingest 푸시가 살아 있으면 /api/health 로 허브만 확인한다.
           */
          const ping = await fetch(`${safeBase}/api/health`, {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(STATUS_FETCH_MS),
          });
          session.lastStatusAt = Date.now();
          if (ping.ok) {
            session.lastStatusOk = true;
            session.lastStatusError = null;
          } else {
            session.lastStatusOk = false;
            session.lastStatusError = `HTTP ${ping.status}`;
          }
        } catch (err) {
          session.lastStatusAt = Date.now();
          session.lastStatusOk = false;
          session.lastStatusError = err instanceof Error ? err.message : "status_failed";
        }
      } else {
        session.lastStatusAt = Date.now();
        session.lastStatusOk = false;
        session.lastStatusError = json.error || `HTTP ${res.status}`;
      }
    } else {
      session.lastStatusAt = Date.now();
      session.lastStatusOk = true;
      session.lastStatusError = null;
      session.youtubegitEnabled = json.enabled !== false;
      session.lastIngestAt = json.lastIngestAt ?? null;
      session.lastIngestOk = json.lastIngestOk ?? null;
      session.lastIngestError = ingestErrorVisibleAfterLink({
        linkedAt: session.linkedAt,
        lastIngestAt: json.lastIngestAt,
        lastIngestOk: json.lastIngestOk,
        lastIngestError: json.lastIngestError,
      });
      if (json.userId) session.youtubeUserId = String(json.userId);

      const hubFormula = contributionFormulaFromYoutubegitJson(json as Record<string, unknown>);
      if (hubFormula) {
        void persistContributionFormulaForUser(youtubeUserId, hubFormula);
      }

      /** 기존 허브 연동이 A(알림만)면 B로 승격 — 폴링마다 PATCH 하지 않음 */
      const scenario = String(json.scenario || "").toUpperCase();
      const promoteCooldownMs = 10 * 60_000;
      const lastPromote = session.scenarioBPromoteAt || 0;
      if (scenario !== "B" && Date.now() - lastPromote > promoteCooldownMs) {
          session.scenarioBPromoteAt = Date.now();
          try {
            const patchRes = await fetch(
              `${safeBase}/api/youtubegit/${encodeURIComponent(session.streamKey)}`,
              {
                method: "PATCH",
                headers: {
                  "Content-Type": "application/json",
                  ...toonaHubAuthHeaders(session),
                },
                body: JSON.stringify({ scenario: "B" }),
                signal: AbortSignal.timeout(STATUS_FETCH_MS),
              }
            );
          if (!patchRes.ok) {
            const patchJson = (await patchRes.json().catch(() => ({}))) as { error?: string };
            session.lastStatusError =
              patchJson.error || `scenario_B_patch_failed HTTP ${patchRes.status}`;
          }
        } catch (err) {
          session.lastStatusError =
            err instanceof Error ? err.message : "scenario_B_patch_failed";
        }
      }

      /** toona에 저장된 youtube baseUrl 이 현재 env 값과 다르면 자가수복 (백틱/따옴포 오염 복구 등) */
      const desiredBaseUrl = readYoutubePublicBaseUrlFromEnv();
      if (desiredBaseUrl) {
        const storedRaw = String(json.baseUrl || "").trim().replace(/\/$/, "");
        const storedNormalized = normalizePublicBaseUrl(storedRaw);
        const mismatch =
          storedRaw !== desiredBaseUrl &&
          (!storedNormalized || storedNormalized !== desiredBaseUrl);
        const lastRepair = lastBaseUrlRepairAt.get(youtubeUserId) || 0;
        if (mismatch && Date.now() - lastRepair > BASEURL_REPAIR_COOLDOWN_MS) {
          lastBaseUrlRepairAt.set(youtubeUserId, Date.now());
          try {
            const ingestSecret = String(process.env.TOONA_INGEST_SECRET || "").trim();
            const repairRes = await fetch(
              `${safeBase}/api/youtubegit/${encodeURIComponent(session.streamKey)}`,
              {
                method: "PATCH",
                headers: {
                  "Content-Type": "application/json",
                  ...toonaHubAuthHeaders(session),
                },
                body: JSON.stringify({
                  baseUrl: desiredBaseUrl,
                  ...(ingestSecret ? { ingestSecret } : {}),
                }),
                signal: AbortSignal.timeout(STATUS_FETCH_MS),
              }
            );
            if (!repairRes.ok) {
              const repairJson = (await repairRes.json().catch(() => ({}))) as { error?: string };
              session.lastStatusError =
                repairJson.error || `baseurl_repair_failed HTTP ${repairRes.status}`;
            }
          } catch (err) {
            session.lastStatusError =
              err instanceof Error ? err.message : "baseurl_repair_failed";
          }
        }
      }
    }
    await writeToonaHubSession(session);
  } catch (err) {
    session.lastStatusAt = Date.now();
    session.lastStatusOk = false;
    session.lastStatusError = err instanceof Error ? err.message : "status_failed";
    await writeToonaHubSession(session);
  }

  const logs = await readToonaHubDonationLogs(youtubeUserId);
  return { session: publicToonaHubSession(session), logs };
}

export async function fetchToonaDonationsSinceLink(youtubeUserId: string, opts?: { ignoreMinInterval?: boolean }): Promise<
  | { ok: true; imported: number; applied: number; skipped?: boolean; skipReason?: string }
  | { ok: false; error: string }
> {
  const uid = String(youtubeUserId || "").trim();
  if (!uid) return { ok: false, error: "invalid_user" };

  /**
   * ✅ 2026-09-09 Hotfix ㉔-1 최전방 정책 가드:
   *  - 사용자 정책에 따라 A 모드 (투네 직접 WS) = DIN 허브 폴링은 절대 실행하면 안됨
   *  - A 모드인데 관리자 페이지에서 DIN 허브 로그인 하고 상태새로고침 버튼 누를때마다
   *    WS 1건 + 폴링 1건 = 2행 복제 Bug 가 재현되던 것을 최전방에서 원천 봉쇄
   *  - ignoreMinInterval=true / 관리자 강제 호출 여부와 무관하게 A 모드 = 100% skip
   */
  try {
    const { isDonationIntakeModeA } = await import("@/policies/donation-intake-mode");
    if (isDonationIntakeModeA()) {
      return { ok: true, imported: 0, applied: 0, skipped: true, skipReason: "A모드=투네직접전용·DIN허브폴링금지" };
    }
  } catch {}

  /** B모드 폴러(180s) + admin(pollToonaHubForAdmin) 중복 호출 방지 전역 가드 */
  const now = Date.now();
  const last = lastDonationPullAt.get(uid) || 0;
  if (!opts?.ignoreMinInterval && now - last < DONATION_PULL_MIN_INTERVAL_MS) {
    return { ok: true, imported: 0, applied: 0, skipped: true };
  }

  lastDonationPullAt.set(uid, now);

  const session = await readToonaHubSession(uid);
  if (!session) return { ok: false, error: "not_linked" };

  /** BUG FIX: DB 오염된 trailing slash → // 중복 URL 301/timeout 방지 */
  const safeSessionBase =
    normalizeToonaApiBaseUrl(String(session.baseUrl || "").trim()) || session.baseUrl;
  if (safeSessionBase && safeSessionBase !== session.baseUrl) {
    session.baseUrl = safeSessionBase;
    void writeToonaHubSession(session).catch(() => {});
  }

  /**
   * 시나리오 B: toona 후원 ↔ youtube 정산표 1:1.
   * 시간창 없이 오래된 것부터 sort=asc + after 커서로 전부 읽는다.
   * 한 주기가 길면 커서를 남기고 다음 주기가 이어서 읽는다. 이미 있는 ID는 apply 가 스킵한다.
   *
   * 정산 리셋 후: floor(settlementResetAt/intentionalClearAt)가 커서 floor보다 높으면 after를 버린다.
   * 허브 원장을 다시 읽되, fold 의 shouldDiscardIngestEventForReset 이 리셋 이전 건만 폐기한다.
   * (리셋 뒤 표는 비었는데 커서만 끝단에 남아 신규·리셋이후 후원을 영구 못 가져오던 구멍 봉쇄)
   */
  const savedCursor = await readToonaHubPullCursor(uid).catch(() => null);
  const fromMs = resolveToonaDonationPullFromMs();
  let settlementResetAt = 0;
  let intentionalDonationClearAt = 0;
  try {
    const { loadAppStateForUserId } = await import("@/lib/app-state-server-load");
    const { resolveScopedOverlayUserId } = await import("@/lib/overlay-params");
    const stateUserId = resolveScopedOverlayUserId(uid, "finalent") || uid;
    const st = await loadAppStateForUserId(stateUserId);
    settlementResetAt = Math.floor(Number(st?.settlementResetAt) || 0);
    intentionalDonationClearAt = Math.floor(
      Number((st as { intentionalDonationClearAt?: number } | null)?.intentionalDonationClearAt) || 0
    );
  } catch {
    /* state 로드 실패 시 커서 floor 0 유지 */
  }
  const { after: startAfter, cursorFloor } = resolveHubPullCursorAgainstSettlement({
    savedCursor,
    settlementResetAt,
    intentionalDonationClearAt,
  });
  let imported = 0;
  let applied = 0;
  let after = startAfter;
  const persistCursor = async (nextAfter: string) => {
    await writeToonaHubPullCursor(uid, {
      floorAt: cursorFloor,
      fromMs,
      after: nextAfter,
    }).catch(() => {});
  };
  const cycleStartedAt = Date.now();
  for (let page = 0; page < TOONA_DONATION_PULL_MAX_PAGES; page += 1) {
    const url = buildToonaDonationsPullUrl({
      baseUrl: safeSessionBase,
      streamKey: session.streamKey,
      fromMs,
      limit: TOONA_DONATION_PULL_PAGE_SIZE,
      after,
    });
    let res: Response;
    try {
      const sessionHeaders = toonaHubAuthHeaders(session);
      res = await fetch(url, {
        headers: sessionHeaders,
        signal: AbortSignal.timeout(DONATION_FETCH_MS),
      });
      const ingestHeaders = toonaHubAuthHeaders({ token: TOONA_HUB_S2S_TOKEN });
      if (
        !res.ok &&
        isToonaHubUserLoginRequired(res.status) &&
        ingestHeaders.Authorization &&
        ingestHeaders.Authorization !== sessionHeaders.Authorization
      ) {
        res = await fetch(url, {
          headers: ingestHeaders,
          signal: AbortSignal.timeout(DONATION_FETCH_MS),
        });
      }
    } catch (err) {
      await persistCursor(after);
      return {
        ok: false,
        error: err instanceof Error ? err.message : "donations_unreachable",
      };
    }

    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      donations?: ToonaHubDonationApiRow[];
    };

    if (!res.ok) {
      await persistCursor(after);
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }

    const rows = Array.isArray(json.donations) ? json.donations : [];
    const { resolveScopedOverlayUserId } = await import("@/lib/overlay-params");
    const stateUserId = resolveScopedOverlayUserId(uid, "finalent") || uid;
    const offered: Array<{ rowId: string; event: ReturnType<typeof toonaHubDonationToEvent> }> = [];
    for (const row of rows) {
      const event = toonaHubDonationToEvent(row, session.linkedAt, {
        intentionalClearAtMs: intentionalDonationClearAt,
        importFromMs: cursorFloor,
      });
      offered.push({ rowId: String(row?.id || "").trim(), event });
      if (!event) continue;
      if (
        shouldDiscardIngestEventForReset(
          event,
          settlementResetAt,
          intentionalDonationClearAt
        )
      ) {
        continue;
      }
      const enq = offerDinExcelIngest(stateUserId, event);
      if (!enq.duplicateQueued) imported += 1;
    }
    await drainDinIngestQueue(stateUserId);
    applied = imported;

    /**
     * 커서는 정산표(또는 관리자 대기열)에 확정된 줄까지만 옮긴다. 아직 처리 중인 후원을 지나치면
     * 그 사이 재시작될 때 푸시·수집 둘 다 다시 가져오지 않아 영구 누락된다.
     */
    let settledAll = true;
    for (const { rowId, event } of offered) {
      if (event && isDinIngestPending(stateUserId, event)) {
        settledAll = false;
        break;
      }
      if (rowId) after = rowId;
    }
    await persistCursor(after);
    if (!settledAll) break;
    const nextAfter = nextToonaDonationPullAfter(rows, TOONA_DONATION_PULL_PAGE_SIZE);
    if (!nextAfter) break;
    if (Date.now() - cycleStartedAt >= DONATION_PULL_CYCLE_BUDGET_MS) break;
  }

  return { ok: true, imported, applied };
}

const hubSigFillInflight = new Set<string>();

/**
 * 스트림 키 연동 후 엑셀 시그 인벤이 한방만 남으면 허브 시그를 병합한다.
 * 시그 판매 회전판/보드는 한방 시그를 빼므로, 인벤이 비면 화면이 비어 보인다.
 */
async function fillInventoryFromHubIfEmpty(youtubeUserId: string): Promise<void> {
  const uid = String(youtubeUserId || "").trim();
  if (!uid || hubSigFillInflight.has(uid)) return;
  hubSigFillInflight.add(uid);
  try {
    const [{ loadAppStateForUserId }, { defaultState, hasExpandedSigInventory }, { applyToonaSigItemsToInventory }, { saveAppStateForRoulette }, { publishSseEvent }] =
      await Promise.all([
        import("@/lib/app-state-server-load"),
        import("@/lib/state"),
        import("@/lib/toona-sig-import"),
        import("@/app/api/roulette/edge-state-store"),
        import("@/lib/sse-clients-hub"),
      ]);
    const state = (await loadAppStateForUserId(uid)) ?? defaultState();
    if (hasExpandedSigInventory(state.sigInventory)) return;
    const fetched = await fetchToonaSignaturesViaHubSession(uid);
    if (!fetched.ok || fetched.items.length === 0) return;
    const { nextInventory, added } = applyToonaSigItemsToInventory(
      state.sigInventory || [],
      fetched.items,
      "merge"
    );
    if (added <= 0 && nextInventory.length <= (state.sigInventory || []).length) return;
    const prevOs =
      state.overlaySettings && typeof state.overlaySettings === "object"
        ? (state.overlaySettings as Record<string, unknown>)
        : {};
    const { TOONA_DEFAULT_ALERT_IMAGE_KEY } = await import("@/lib/manual-sig-workbench");
    const next = {
      ...state,
      sigInventory: nextInventory,
      updatedAt: Date.now(),
      overlaySettings: {
        ...prevOs,
        ...(fetched.defaultAlertImageUrl
          ? { [TOONA_DEFAULT_ALERT_IMAGE_KEY]: fetched.defaultAlertImageUrl }
          : {}),
      } as typeof state.overlaySettings,
    };
    const saved = await saveAppStateForRoulette(uid, next, { donorsMode: "add" });
    if (saved.ok) {
      await publishSseEvent({ type: "state_updated", updatedAt: next.updatedAt });
    }
  } catch {
    /* 상태 폴링을 막지 않음 */
  } finally {
    hubSigFillInflight.delete(uid);
  }
}

/**
 * 관리자 hub 폴링용 — 상태 갱신 + (쓰로틀된) 후원 pull.
 * 동시 요청은 같은 Promise를 공유해 Node/MySQL을 막지 않음.
 */
export async function pollToonaHubForAdmin(youtubeUserId: string): Promise<{
  session: ReturnType<typeof publicToonaHubSession>;
  logs: Awaited<ReturnType<typeof readToonaHubDonationLogs>>;
}> {
  const uid = String(youtubeUserId || "").trim();
  const existing = hubPollInflight.get(uid);
  if (existing) {
    return existing as Promise<{
      session: ReturnType<typeof publicToonaHubSession>;
      logs: Awaited<ReturnType<typeof readToonaHubDonationLogs>>;
    }>;
  }

  const run = (async () => {
    /**
     * ✅ 2026-09-09 Hotfix ㉔-3 poll 최전방 가드:
     *  - A 모드 (투네 직접 WS) 는 사용자 정책상 DIN 허브 폴링 자체를 하면 안됨
     *  - fetchToonaDonationsSinceLink 앞단에서도 막지만, refreshToonaHubStatus 호출 전에
     *    여기서도 먼저 체크해서 상태 refresh조차 하지 않음 → 네트워크 콜 / 서버 리소스 절약 + 정책 준수
     *  - 👉 실제로는 /api/toona/hub route 레벨에서 A 모드시 503 + disabled 로 먼저 return 하므로
     *    이 분기는 이중 안전망 용도
     */
    try {
      const { isDonationIntakeModeA } = await import("@/policies/donation-intake-mode");
      if (isDonationIntakeModeA()) {
        const storedSession = await readToonaHubSession(uid).catch(() => null);
        const session = storedSession || {
          userId: uid,
        baseUrl: "",
        email: "",
        token: "",
        streamKey: "",
        linkedAt: 0,
        };
        const logs = await readToonaHubDonationLogs(uid).catch(() => []);
        return {
          session: publicToonaHubSession(session),
          logs,
        };
      }
    } catch {}

    const synced = await refreshToonaHubStatus(uid);
    void fillInventoryFromHubIfEmpty(uid);
    const last = lastDonationPullAt.get(uid) || 0;
    if (Date.now() - last >= DONATION_PULL_MIN_INTERVAL_MS) {
      lastDonationPullAt.set(uid, Date.now());
      /**
       * ✅ 2026-09-09 Hotfix ㉕-3 관리자 새로고침 폴링 쓰로틀 강화:
       *  - ignoreMinInterval=true → false 로 변경.
       *  - B모드 = DIN 허브 push webhook (/api/donations/ingest) 가 실시간으로 후원을 전송하므로,
       *    관리자 페이지 상태새로고침 버튼 연타로 폴링을 N번 강제 호출할 필요가 없음.
       *  - MIN_INTERVAL=60s 쓰로틀 적용으로 동일 후원 webhook 1건 + poll 1건 중복 append 소스 자체를 줄임.
       *  - (사용자가 정말로 과거 데이터 복구 poll 강제 실행 필요시: route.ts POST body.action="sync-donations&force=1 query param 으로 가능)
       */
      await fetchToonaDonationsSinceLink(uid, { ignoreMinInterval: false });
    }
    const logs = await readToonaHubDonationLogs(uid);
    return { session: synced.session, logs };
  })().finally(() => {
    hubPollInflight.delete(uid);
  });

  hubPollInflight.set(uid, run);
  return run;
}

export { getYoutubePublicBaseUrl };

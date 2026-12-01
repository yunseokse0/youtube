import type { SigItem } from "@/types";

/** 777데이 기준 후원금 */
export const DAY777_SHOT_AMOUNT = 777_000;

/** 777 샷(777,000원, 77,700원) 및 7770 샷(7,770,000원 등)을 포함한 777데이 랜덤 후원 금액 판별 */
export function isDay777ShotAmount(amount: number | null | undefined): boolean {
  const n = Math.abs(Math.floor(Number(amount) || 0));
  if (n <= 0) return false;
  return (
    n === DAY777_SHOT_AMOUNT ||
    n === 7_770_000 ||
    n === 77_700 ||
    n === 7_770 ||
    /^7{3,}0*$/.test(String(n))
  );
}

/** 랜덤시그 통일 표기명 (줍줍/시그 매칭/오버레이 공통) */
export const RANDOM_SIG_DISPLAY_NAME = "랜덤시그";

const RANDOM_SIG_TYPE_VALUES = new Set([
  "random",
  "random_sig",
  "randomsig",
  "랜덤",
  "랜덤시그",
  "랜덤 시그",
  "777랜덤",
  "777 랜덤",
]);

function isTruthyFlag(val: unknown): boolean {
  return val === true || val === 1 || val === "1" || val === "true";
}

const RANDOM_SIG_KEYWORD_RE = /(?:랜덤\s*시그|777\s*랜덤|랜덤\s*777)/i;

/** 텍스트에 '랜덤시그' / '랜덤 시그' / '777랜덤' 키워드가 포함되었는지 확인 */
export function hasRandomSigKeyword(text: unknown): boolean {
  const s = String(text ?? "").trim();
  if (!s) return false;
  return RANDOM_SIG_KEYWORD_RE.test(s);
}

/** 외부 페이로드(Toona Hub, Toonation 등)의 랜덤시그 명시 플래그 여부 */
export function isRandomSigPayloadFlag(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  if (
    isTruthyFlag(o.isRandomSig) ||
    isTruthyFlag(o.is_random_sig) ||
    isTruthyFlag(o.isRandomSignature) ||
    isTruthyFlag(o.is_random_signature) ||
    isTruthyFlag(o.randomSig) ||
    isTruthyFlag(o.random_sig) ||
    isTruthyFlag(o.isRandom) ||
    isTruthyFlag(o.is_random)
  ) {
    return true;
  }
  if (hasRandomSigKeyword(o.randomSignatureName) || hasRandomSigKeyword(o.random_signature_name)) {
    return true;
  }
  for (const key of ["sigType", "sig_type", "signatureType", "signature_type", "donationType", "donation_type", "sigCategory", "category"]) {
    const val = String(o[key] ?? "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (val && RANDOM_SIG_TYPE_VALUES.has(val)) return true;
  }
  return false;
}

/** '랜덤시그 (슈피 그럼요)' / '777랜덤 (춤시그)' / '랜덤시그 - 슈피 그럼요' 등에서 실제 당첨 시그명을 추출 */
export function extractDrawnSigNameFromRandomSig(options: {
  rawSigName?: unknown;
  explicitDrawnName?: unknown;
  message?: unknown;
}): string | undefined {
  const explicit = String(options.explicitDrawnName ?? "").trim();
  if (explicit && !hasRandomSigKeyword(explicit)) {
    return explicit;
  }

  const rawSig = String(options.rawSigName ?? "").trim();
  if (rawSig) {
    if (!hasRandomSigKeyword(rawSig)) {
      return rawSig;
    }
    const parenMatch = rawSig.match(/(?:랜덤\s*시그|777\s*랜덤|랜덤\s*777)\s*\(([^)]+)\)/i);
    if (parenMatch?.[1]) {
      const inner = parenMatch[1].trim();
      if (inner && !hasRandomSigKeyword(inner)) return inner;
    }
    const colonOrDashMatch = rawSig.match(/(?:랜덤\s*시그|777\s*랜덤|랜덤\s*777)\s*[:：\-·/]\s*(.+)$/i);
    if (colonOrDashMatch?.[1]) {
      const inner = colonOrDashMatch[1].trim();
      if (inner && !hasRandomSigKeyword(inner)) return inner;
    }
  }

  const msg = String(options.message ?? "").trim();
  if (msg) {
    const msgParen = msg.match(/(?:랜덤\s*시그|777\s*랜덤|랜덤\s*777)\s*\(([^)]+)\)/i);
    if (msgParen?.[1]) {
      const inner = msgParen[1].trim();
      if (inner && !hasRandomSigKeyword(inner)) return inner;
    }
  }

  return undefined;
}

export type RandomSigDetectionInput = {
  amount?: number | null;
  sigPrice?: number | null;
  isSigCredit?: boolean;
  isRandomSig?: boolean;
  matchedSigName?: unknown;
  sigName?: unknown;
  signatureName?: unknown;
  actualSigName?: unknown;
  drawnSigName?: unknown;
  message?: unknown;
};

/** 후원 이벤트가 랜덤시그 건인지 판정 */
export function isRandomSigDonation(input: RandomSigDetectionInput | null | undefined): boolean {
  if (!input || typeof input !== "object") return false;
  if (isRandomSigPayloadFlag(input)) return true;
  if (
    hasRandomSigKeyword(input.matchedSigName) ||
    hasRandomSigKeyword(input.sigName) ||
    hasRandomSigKeyword(input.signatureName) ||
    hasRandomSigKeyword(input.message)
  ) {
    return true;
  }
  const amount = Math.max(0, Math.round(Number(input.amount) || 0));
  const sigPrice = Math.max(0, Math.round(Number(input.sigPrice) || 0));
  // 777/77,700 랜덤 후원 금액이면서 별도의 실제 시그 단가(sigPrice)가 내려온 경우 랜덤시그로 간주
  if (input.isSigCredit === true && isDay777ShotAmount(amount) && sigPrice > 0 && sigPrice !== amount) {
    return true;
  }
  return false;
}

/** 시그 이름으로 인벤토리에서 단가를 조회 (랜덤시그 당첨 시그의 실제 금액 보완용) */
export function resolveSigPriceFromInventory(
  sigName: string | undefined,
  inventory: ReadonlyArray<Pick<SigItem, "name" | "price">> | null | undefined
): number {
  const target = String(sigName || "").trim();
  if (!target || hasRandomSigKeyword(target) || !Array.isArray(inventory) || inventory.length === 0) {
    return 0;
  }
  const exact = inventory.find((s) => String(s.name || "").trim() === target);
  if (exact && Number(exact.price) > 0) {
    return Math.max(0, Math.floor(Number(exact.price)));
  }
  const norm = target.toLowerCase().replace(/\s+/g, "");
  const normalizedMatch = inventory.find(
    (s) => String(s.name || "").trim().toLowerCase().replace(/\s+/g, "") === norm
  );
  if (normalizedMatch && Number(normalizedMatch.price) > 0) {
    return Math.max(0, Math.floor(Number(normalizedMatch.price)));
  }
  return 0;
}

export type NormalizedIncomingSigMetadata = {
  matchedSigName?: string;
  actualSigName?: string;
  sigPrice?: number;
  hasExplicitZeroSigPrice?: boolean;
  isSigCredit?: boolean;
  isRandomSig?: boolean;
  isSignature?: boolean;
};

/** Toona Hub / DIN ingest / Toonation WS 페이로드의 시그·랜덤시그 메타 정규화 */
export function normalizeIncomingSigMetadata(
  raw: unknown,
  opts: { amount: number; message?: string; isSignature?: boolean; rawSigName?: string }
): NormalizedIncomingSigMetadata {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawSigPrice =
    o.sigPrice ??
    o.sig_price ??
    o.appearedSigPrice ??
    o.appeared_sig_price ??
    o.actualSigPrice ??
    o.actual_sig_price ??
    o.wonSigPrice ??
    o.won_sig_price;
  const hasExplicitZeroSigPrice =
    rawSigPrice !== undefined &&
    rawSigPrice !== null &&
    rawSigPrice !== "" &&
    Number.isFinite(Number(rawSigPrice)) &&
    Number(rawSigPrice) === 0;
  const sigPrice =
    Number.isFinite(Number(rawSigPrice)) && Number(rawSigPrice) > 0
      ? Math.max(0, Math.floor(Number(rawSigPrice)))
      : undefined;
  const isSigCredit = Boolean(
    o.isSigCredit ??
    o.is_sig_credit ??
    (sigPrice !== undefined && sigPrice > 0)
  );
  const rawSigName = String(
    opts.rawSigName ??
    o.matchedSigName ??
    o.sigName ??
    o.sig_name ??
    o.signature_name ??
    o.signatureName ??
    o.signature ??
    ""
  ).trim();
  const explicitDrawnName = String(
    o.actualSigName ??
    o.actual_sig_name ??
    o.drawnSigName ??
    o.drawn_sig_name ??
    o.appearedSigName ??
    o.appeared_sig_name ??
    o.wonSigName ??
    o.won_sig_name ??
    o.selectedSigName ??
    o.selected_sig_name ??
    ""
  ).trim();

  const isRandomSig = isRandomSigDonation({
    ...o,
    amount: opts.amount,
    sigPrice,
    isSigCredit,
    matchedSigName: rawSigName,
    sigName: rawSigName,
    signatureName: rawSigName,
    actualSigName: explicitDrawnName,
    message: opts.message,
  });

  if (isRandomSig) {
    const actualSigName = extractDrawnSigNameFromRandomSig({
      rawSigName,
      explicitDrawnName,
      message: opts.message,
    });
    return {
      matchedSigName: RANDOM_SIG_DISPLAY_NAME,
      isRandomSig: true,
      isSignature: true,
      ...(actualSigName ? { actualSigName } : {}),
      ...(sigPrice !== undefined ? { sigPrice } : {}),
      ...(hasExplicitZeroSigPrice ? { hasExplicitZeroSigPrice: true } : {}),
      ...(isSigCredit ? { isSigCredit: true } : {}),
    };
  }

  return {
    ...(rawSigName ? { matchedSigName: rawSigName } : {}),
    ...(explicitDrawnName && explicitDrawnName !== rawSigName ? { actualSigName: explicitDrawnName } : {}),
    ...(sigPrice !== undefined ? { sigPrice } : {}),
    ...(hasExplicitZeroSigPrice ? { hasExplicitZeroSigPrice: true } : {}),
    ...(isSigCredit ? { isSigCredit: true } : {}),
    ...(opts.isSignature ? { isSignature: true } : {}),
  };
}


export type Member = {
  /** 멤버 고유 식별자 */
  id: string;
  /** 방송 표시용 닉네임 */
  name: string;
  /** 정산 문서 표기용 실명 */
  realName?: string;
  /** 계좌 후원 누적 금액 */
  account: number;
  /** 투네(플랫폼) 후원 누적 금액 */
  toon: number;
  /** 수동 관리 기여도 금액(계좌/투네와 별도 집계) */
  contribution?: number;
  /** 화장실 횟수(수동 기록·차감만, 후원 자동 반영 없음). -1 = 무제한(∞) */
  restroom?: number;
  /** 개인 목표 금액 */
  goal?: number;
  /** 운영비 멤버 여부(세금/비율 예외 처리) */
  operating?: boolean;
};

export type DonorTarget = "account" | "toon";

export type Donor = {
  /** 후원 건 식별자 */
  id: string;
  /** 후원자 표시명 (normalize 최종 결과) */
  name: string;
  /** 후원 금액 */
  amount: number;
  /** 연결된 멤버 ID */
  memberId: string;
  /** 후원 시각(epoch ms), 멀티탭 병합 기준값 */
  at: number;
  /** 후원 채널(계좌/투네) */
  target?: DonorTarget;
  /** 투네·계좌 후원 메시지(투네이션 comment 등) */
  message?: string;
  /** 투네 자동 배치 멤버 — 관리자 수동 재지정 대상 */
  memberAutoAssigned?: boolean;
  /** 단체짠 분배로 생성된 멤버별 행 */
  groupSplit?: boolean;
  /** 단체짠 나누기 원본 행 — 리스트 유지·합산 제외·삭제 불가 */
  groupSplitSource?: boolean;
  /** 단체짠 원본 등 — 리스트에는 표시하되 멤버·순위 합산에서 제외 */
  donationExcluded?: boolean;
  /** 상류사회 영토(레거시): 더 이상 field 해상에 사용하지 않음 — 영토는 기록부만 */
  hsTerritoryExcluded?: boolean;
  /**
   * 상류사회 영토 확장 방향 (B·C 좌석용).
   * left=왼쪽만 / right=오른쪽만 / split=양분. A·D는 무시(고정 방향).
   */
  hsPushDir?: "left" | "right" | "split";
  /** 적용 시점 기여도 점수(공식 변경 후에도 되돌리기용) */
  contributionPoints?: number;
  /** toona 등 외부 룰렛/오버레이에서 당첨되어 나온 시그 단가 */
  sigPrice?: number;
  /** 나온 시그 단가로 기여도를 적립하는 이벤트/후원 플래그 */
  isSigCredit?: boolean;
  /** 매칭된 시그명 (랜덤시그일 때는 "랜덤시그") */
  matchedSigName?: string;
  /** 랜덤시그 후원 여부 */
  isRandomSig?: boolean;
  /** 랜덤시그에서 실제로 당첨되어 나온 원본 시그명 */
  actualSigName?: string;
  /** 퐁당퐁당(777데이) 엑셀에서 해당 기여도 마이너스(-) 처리 여부 */
  pongdangMinus?: boolean;
  /** 후원자명을 유저가 직접 수정한 타임스탬프(ms). SSE/폴링 동기화시 신규 판별 기준값 */
  donorNameEditAt?: number;
  /** 후원자명 수정 주체 = "user" (관리자 직접 수정) 또는 미지정(자동 유입) */
  donorNameLastEditedBy?: "user";
  /** 후원 메시지를 유저가 직접 수정한 타임스탬프(ms). 타 PC/타 브라우저 동기화시 최신 수정본 판별 */
  donorMessageEditAt?: number;
  /** 담당 멤버를 유저가 직접 변경한 타임스탬프(ms). 타 PC/타 브라우저 동기화시 최신 배정 멤버 판별 */
  memberIdEditAt?: number;
  /** ✅ 2026-09-11 Hotfix P0: 원본 소스 후원자명 (name 은 displayName 에 의해 덮어씌워질 수 있으므로 원본 보존용) */
  donorName?: string;
  /** ✅ 2026-09-11 Hotfix P0: 익명 랜덤명 등 최종 표시용 displayName — name 필드 우선순위 조정용 */
  displayName?: string;
  /** ✅ 2026-09-11 Hotfix P0: 외부 소스 고유 ID (투네 payCode / DIN허브 eventId / 은행SMS 거래일련번호 등) */
  externalId?: string;
  /** ✅ 2026-09-11 Hotfix P0: 계좌/은행/SMS 소스 donor 건별 고유 키 — 동일인 동일금액 연속후원 dedupe 정확도 ↑ */
  donorKey?: string | number;
  /** ✅ 2026-09-11 Hotfix P0: DB 저장소 기본키 (MySQL auto_increment 등) — 저장 round-trip 후 unique 식별용 */
  primaryKey?: string | number;
  /** ✅ 2026-09-11 Hotfix P0: provider 소스 라벨 — toonation / bank / sms / din_hub / din_ingest 등 */
  provider?: string;
  /** ✅ 2026-09-11 Hotfix P0: 원본 rawId (소스에서 발급한 그대로의 id 정규화 전) */
  rawId?: string;
  /** ✅ 2026-09-11 Hotfix P0: 컨텐츠 기반 signature 해시 (정규화 at / 이름 / 금액 / 메시지 → sha1 조각) — dedupe 버킷 충돌 방지용 */
  rawHash?: string;
  /** 대표 시그 줍줍 보너스 원본 큐 ID */
  zubzubQueueId?: string;
  /** 해당 후원으로 획득한 대표 시그 줍줍 큐 ID */
  claimedZubzubQueueId?: string;
  /** 대표 시그 줍줍 보너스 여부 */
  isZubzubBonus?: boolean;
  /** 대표 시그 줍줍 배율 (기본 2배) */
  zubzubMultiplier?: number;
  /** 대표 시그 줍줍을 획득시킨 원본 후원 ID (보너스 Donor용) */
  claimedDonationId?: string;
  /** 룰렛 당첨 항목 라벨 */
  rouletteLabel?: string;
  /** 룰렛 금액대 이름 */
  rouletteTierName?: string;
  /** 룰렛 기여도 배수 (예: 2 = 2배) */
  rouletteContributionMultiplier?: number;
};

export type ZubZubQueueStatus = "WAITING" | "CLAIMED" | "CANCELED";

export type ZubZubQueueItem = {
  id: string;
  userId: string;
  triggerDonationId: string;
  sigName: string;
  sigImageUrl?: string;
  bonusAmount: number;
  /** 적재 시점의 줍줍 배율 (배수 변경 시 기존 대기 항목은 적재 시점 배율 유지) */
  multiplier?: number;
  status: ZubZubQueueStatus;
  claimedByMemberId?: string;
  claimedDonationId?: string;
  createdAt: number;
  /** 마지막 수정 시각(정산 내역 후원 수정·옵션 변경 시 갱신) */
  updatedAt?: number;
  /** true면 정산 내역에서 후원을 직접 수정함 (빈 배열 []이어도 dailyLog/원금으로 되살리지 않음) */
  donorsAdjusted?: boolean;
  claimedAt?: number;
};

export type ZubzubLayoutTheme =
  | "pill"
  | "card-neon"
  | "card-gold"
  | "card-minimal"
  | "banner-bar"
  | "high-visibility";

export type ZubZubSettings = {
  enabled: boolean;
  /** OFF 상태 동작: 'full_off' = 완전 OFF(적재/획득 모두 중단), 'queue_only' = 리스트만 쌓임(대표 시그 대기열 적재만 허용, 멤버 획득 중단) */
  offMode?: "full_off" | "queue_only";
  minSigPrice: number;
  priorityMode?: "fifo" | "highest";
  representativeMemberId?: string;
  autoExpireMinutes?: number;
  embedInMainOverlay?: boolean;
  /** 우측 엑셀표 하단 / 독립 줍줍 오버레이 레이아웃 테마 */
  layoutTheme?: ZubzubLayoutTheme;
  /** 대기 중인 시그가 없을 때도 '🎁 대표 줍줍 : 대기 없음' 뱃지를 항상 화면에 표시 (기본 true) */
  alwaysShowWaiting?: boolean;
  /** 독립 줍줍 오버레이 배너 크기 배율 (기본 1, 범위 0.5~4) */
  overlayScale?: number;
  /** 줍줍 오버레이에 한 번에 표시할 최대 대기 항목 수 (기본 3, 범위 1~10) */
  maxVisibleItems?: number;
  /** 퐁당퐁당(777데이) 엑셀표 기여도에도 줍줍 보너스 점수를 합산할지 여부 (기본 true). false면 퐁당퐁당 기여도에서 줍줍 보너스 제외 */
  applyContributionToPongdang?: boolean;
  /** 줍줍 성공 시 기여도 2배(두배) 적용 여부 (기본 true). false면 1배 */
  doubleContribution?: boolean;
  /** 줍줍 배율 설정 (기본 2배). 1배, 2배, 3배 등 자유 설정 가능 */
  multiplier?: number;
  /** 퐁당퐁당(777데이) 엑셀표에도 줍줍 배율 보너스를 적용할지 여부 (기본 true). false면 퐁당퐁당에서는 1배만 적용 */
  applyDoubleContributionToPongdang?: boolean;
  /** 줍줍 오버레이 정렬 위치 ('left' | 'center' | 'right', 기본 'left') */
  align?: "left" | "center" | "right";
  /** 10개 이상 대기 시 롤링 간격/속도 (초 단위, 기본 2.5초) */
  rollIntervalSec?: number;
};

export type TickerPreset = {
  id: string;
  name: string;
  badgeText: string;
  badgeBgColor?: string;
  text: string;
  speedSec?: number;
  fontSizePx?: number;
};

export type TickerSettings = {
  enabled: boolean;
  badgeText: string;
  badgeBgColor?: string;
  badgeTextColor?: string;
  text: string;
  speedSec?: number;
  fontSizePx?: number;
  textColor?: string;
  bgColor?: string;
  bgOpacity?: number;
  presets?: TickerPreset[];
  activePresetId?: string;
};

/** 기여도 계산식 — 저장 이후 후원부터 적용 (소급 없음) */
export type ContributionFormula = {
  /** 계좌 후원 가중치(%) 0~200, 기본 100 */
  accountWeightPct: number;
  /** 투네 후원 가중치(%) 0~200, 기본 100 */
  toonWeightPct: number;
};

export type ContributionLog = {
  id: string;
  memberId: string;
  amount: number;
  /** 1=추가, -1=차감 */
  delta: 1 | -1;
  note?: string;
  /** 후원자명 (기여도 기록용) */
  donorName?: string;
  at: number;
  /** 줍줍 시그 보너스는 후원 원장이 아닌 기여도에만 반영 */
  isZubzubBonus?: boolean;
  zubzubQueueId?: string;
  /** 해당 줍줍 보너스를 획득시킨 원본 후원 ID */
  claimedDonationId?: string;
  /** 퐁당퐁당 전용 마이너스 처리. 일반 기여도 합계는 양수로 유지 */
  pongdangMinus?: boolean;
  /** 줍줍 원본 시그 단가 (1배 기준 금액) */
  baseSigPrice?: number;
  /** 줍줍 적용 배율 (기본 2) */
  multiplier?: number;
  /** 관리자에 의한 수동 줍줍 지급 여부 (후원 이벤트 없이 직접 지급된 건) */
  isManualClaim?: boolean;
};

/** 화장실 수동 기록(구조는 기여도와 동일, amount=횟수) */
export type RestroomLog = ContributionLog;

export type MissionItem = {
  id: string;
  title: string;
  price: string;
  isHot?: boolean;
};

export type SigItem = {
  id: string;
  name: string;
  price: number;
  imageUrl: string;
  memberId?: string;
  maxCount: number;
  soldCount: number;
  /** 시그 보드(롤링) 노출 */
  isRolling: boolean;
  /** 시그 판매/회전판 오버레이 등 활성 판매 대상 */
  isActive: boolean;
  /** 랜덤시그 항목 여부 */
  isRandomSig?: boolean;
};

/** 서버가 저장하는 회전판 상태(당첨은 서버에서만 결정) */
export type RouletteState = {
  phase?: "IDLE" | "SPINNING" | "LANDED" | "CONFIRM_PENDING" | "CONFIRMED" | "CANCELLED";
  isRolling: boolean;
  /** 마지막(또는 단일) 스핀 당첨 — 오버레이 릴 정렬용 */
  result: SigItem | null;
  spinCount: number;
  /** 스핀 시작 시각(ms) — 오버레이 애니메이션 동기화 */
  startedAt: number;
  /** 회수>1일 때 회차별 당첨 목록(있으면 result는 보통 마지막 항목과 동일) */
  results?: SigItem[];
  /** 회차별 적용 금액대(null = 전체 풀) */
  spinPriceFilters?: (number | null)[];
  /** 회차별 적용 최소/최대 금액 범위(null = 전체 범위) */
  spinPriceRanges?: ({ min: number | null; max: number | null } | null)[];
  /** 시네마틱 플로우용 최종 선정 5개 */
  selectedSigs?: SigItem[];
  /** 시네마틱 플로우용 원샷 카드 정보 */
  oneShotResult?: {
    id: string;
    name: string;
    price: number;
  } | null;
  /** 배경 투명도(0.4~1.0) */
  overlayOpacity?: number;
  /** 회전판에 노출할 메뉴 수(5~20) */
  menuCount?: number;
  /** 확정 시그 카드 줄만 zoom 축소 비율(%). 관리자 슬라이더·저장. URL 미지정 시 사용 */
  sigResultScalePct?: number;
  /** 메뉴가 부족할 때 전체 활성 시그에서 자동 보충 */
  menuFillFromAllActive?: boolean;
  /** 관리자 옵션: 값을 올리면 시그 오버레이가 즉시 강제 새로고침됨(OBS 캐시 우회) */
  overlayReloadNonce?: number;
  /** 최근 세션 식별자 */
  sessionId?: string;
  /** 착지·확정된 시그 id — 다음 회전 추첨 후보에서 제외(회전판 초기화 시 유지, 수동 초기화 시만 비움) */
  sessionExcludedSigIds?: string[];
  /** 최근 확정 로그 */
  lastFinishedAt?: number;
  /** 최근 이력 스냅샷(최대 50) */
  historyLogs?: Array<{
    id: string;
    sessionId: string;
    phase: "LANDED" | "CONFIRMED" | "CANCELLED";
    selectedSigs: SigItem[];
    selectedSigIds: string[];
    oneShotPrice: number;
    totalPrice: number;
    timestamp: number;
    adminId?: string;
    reason?: string;
  }>;
};

export type LegacyOverlaySettings = {
  presets?: unknown[];
  [key: string]: unknown;
};

export type SigMatchState = Record<string, number>;
export type MealMatchState = Record<string, number>;
export type MealBattleParticipant = {
  memberId: string;
  name: string;
  score: number;
  /** 이 참가자 개인 목표(팀 게이지 비율·개인 채움 합산에 사용) */
  goal: number;
  color: string;
  /** true면 관리자 후원 입력 시 식대전 점수에 반영. 멤버 계좌/투네·엑셀 집계는 항상 반영. */
  donationLinkActive: boolean;
  /** 후원 연동 ON을 누른 시각(epoch ms). 이 시각 이후 후원부터 식대전 점수에 반영. */
  donationLinkStartedAt?: number;
};

/** 식사 대전 게이지 오버레이 연출 on/off */
export type MealGaugeEffects = {
  /** 90% 채움·타이머 임박 시 펄스·글로우·줄무늬 */
  critical: boolean;
  /** 점수 증가 시 +N 플로팅 */
  floatingScore: boolean;
  /** 1등 멤버(팀) 이름 옆 왕관 */
  rankUp: boolean;
  /** 타이머 10초/5초 긴장 연출 */
  timerTension: boolean;
  /** 점수 변동 시 막대 스프링·맥동·채움 끝 하이라이트 */
  gaugeMotion: boolean;
};

export type MealBattleState = {
  participants: MealBattleParticipant[];
  /** 참가 체크 전에도 멤버별 게이지 색 지정(참가 시 participant.color로 사용) */
  memberGaugeColors: Record<string, string>;
  /** 상단 큰 제목 */
  overlayTitle: string;
  /** 보라 말풍선(미션/서브 문구) */
  currentMission: string;
  /** 오버레이 우상단 규칙 박스(비우면 숨김). 말풍선과 별도 */
  overlayRulesText?: string;
  /** 규칙 박스 본문 글자 크기(px). 기본 16 */
  overlayRulesFontSize?: number;
  /** 하단 후원 표 열·총합 표시 옵션 */
  donationTableOptions?: DonationTableColumnsOptions;
  /** 신규 참가 시 기본 개인 목표·구버전 단일 목표 호환 */
  totalGoal: number;
  timerTheme: "default" | "neon" | "minimal" | "danger";
  timerSize: number;
  /** 말풍선 배경/글자 */
  missionBubbleBg: string;
  missionBubbleTextColor: string;
  /** 게이지 트랙(빈 영역) 배경·테두리 */
  gaugeTrackBg: string;
  gaugeTrackBorderColor: string;
  /** 식사 매치「개인」모드에서 목표 대비 채워지는 막대 색 */
  gaugeFillColor: string;
  /** 점수 숫자 색 */
  scoreTextColor: string;
  /** 이름 태그 */
  nameTagBg: string;
  nameTagTextColor: string;
  /** 메인 패널(게이지 영역) 외곽 테두리 표시 */
  showPanelBorder: boolean;
  /** 외곽 테두리 색(활성 시) */
  panelBorderColor: string;
  /** 게이지 트랙(빈 트랙) 외곽선 표시 */
  showGaugeTrackBorder: boolean;
  /** 팀대전: 막대를 팀 A/B 합산으로 표시(팀에 배정된 참가자만 합산). 식사 매치「팀」모드에서는 2분할 막대, 「개인」모드에서는 채움 막대 안을 팀 비율로 색 분할 */
  teamBattleEnabled: boolean;
  /** true(기본: 팀대전 ON): 후원 금액을 원 단위 그대로 점수에 반영. false: 만 원 단위 환산 */
  scoreUsesRawDonationAmount?: boolean;
  /** 대전 게이지 집계 기준: 'amount'(후원 금액, 기본) | 'contribution'(기여도) */
  scoreMetric?: "amount" | "contribution";
  /** 대전 게이지에 대표 시그 줍줍 보너스 점수 반영 여부 (기본 false) */
  includeZubzub?: boolean;
  /** 대전 게이지에 777(퐁당퐁당) 당첨 시그 단가 반영 여부 (기본 false) */
  includeDay777?: boolean;
  teamAName: string;
  teamBName: string;
  /** 팀 목표(0이면 참가자 개인 목표 합 자동 사용) */
  teamAGoal: number;
  /** 팀 목표(0이면 참가자 개인 목표 합 자동 사용) */
  teamBGoal: number;
  teamAMemberIds: string[];
  teamBMemberIds: string[];
  teamAColor: string;
  teamBColor: string;
  /** 게이지 애니메이션 연출 (미설정 시 전부 켜짐) */
  gaugeEffects?: MealGaugeEffects;
};

export type TimerState = {
  remainingTime: number;
  isActive: boolean;
  lastUpdated: number;
};

export type TimerDisplayStyle = {
  showHours: boolean;
  /** 타이머 외형 — pill(기본) | flip-countdown */
  design?: string;
  /** 타이머 글꼴 id (`src/lib/timer-font-style.ts`) — 기본 mono */
  fontFamily: string;
  fontColor: string;
  bgColor: string;
  borderColor: string;
  outlineColor: string;
  outlineWidth: number;
  bgOpacity: number;
  /** 타이머 표시 크기(%) */
  scalePercent: number;
};

/** 타이머 오버레이 사용 여부 */
export type MatchTimerEnabled = {
  /** 방송용 자유 타이머(`/overlay?timerType=general`) */
  general: boolean;
  /** 시그·식사 대전·상류사회 라운드용 타이머 */
  match: boolean;
};

/** 시그 n:n 규칙: 같은 풀에 속한 멤버는 시그 1건을 풀 인원 수로 나눠 동일 반영. 풀에 없는 멤버는 1:1(후원 건의 memberId만). */
export type SigMatchPool = {
  id: string;
  name?: string;
  memberIds: string[];
};

export type DonationTableColumnsOptions = {
  /** 순위 열 표시 (기본 true, false 시 #1, #2 등 순위 숨김) */
  showRankColumn?: boolean;
  /** 직급 열 표시 (기본 true, false 시 직급 숨김) */
  showRoleColumn?: boolean;
  /** 계좌 열 표시 (기본 true) */
  showAccountColumn?: boolean;
  /** 투네 열 표시 (기본 true) */
  showToonColumn?: boolean;
  /** 후원합계 열 표시 */
  showCombinedColumn?: boolean;
  /** 기여도 열 표시 */
  showContributionColumn?: boolean;
  /** 누적기여도 열 표시 (기본 false) */
  showCumulativeContributionColumn?: boolean;
  /** 기여도 표시 제외 멤버 ID 목록 (해당 인원은 기여도 열 표시 제외 및 '-' 대체) */
  contributionExcludedMemberIds?: string[] | string;
  /** 퐁당퐁당 엑셀표에서 기여도 제외 멤버(대표 등)의 기여도 표시 여부 (기본 true: 퐁당에서는 기여도 표시) */
  pongdangShowContributionExcluded?: boolean;
  /** 퐁당퐁당 엑셀표의 '기여도' 열 커스텀 헤더 텍스트 (미지정 시 '기여도') */
  pongdangContributionHeaderLabel?: string;
  /** 일반(비-퐁당) 엑셀표에서 기여도 제외 멤버(대표 등)의 기여도 표시·책정 여부 (기본 false: '-' 대체) */
  normalShowContributionExcluded?: boolean;
  /** 대표만 상단 고정하고 실장 등 기타 고정 직급은 순위 산정에 포함할지 여부 (기본 false: 대표·실장 모두 고정) */
  rankNonRepFixedMembers?: boolean;
  /** 화장실 열 표시 */
  showRestroomColumn?: boolean;
  /** 하단 총합 행 표시 */
  showTableSumRow?: boolean;
  /** 총합 행 기여도 칸 표시(기여도 열 ON일 때) */
  showContributionSum?: boolean;
  /** 순위 다음 커스텀 열(상벌금 등) 표시 — 기본 ON */
  showCustomColumn?: boolean;
  /** 6명 이상 시 좌우 2열 분할 표시 여부 (기본 false: 단일 1열 유지로 OBS 너비 2000+ 초과 방지) */
  tableSplit?: boolean;
  /** 엑셀표 행마다 둥근 알약(pill) 바 스타일 (모든 엑셀 테마 지원) */
  tablePill?: boolean;
  pillStyle?: boolean;
  /** 기여도 열 헤더 명칭 (기본 '기여도') */
  contributionHeaderLabel?: string;
  /** 커스텀 열 적용 기준: 'rank' (순위 1위~N위 고정) / 'member' (멤버별 고정) */
  customCellMode?: "rank" | "member";
  customCellLinkMode?: "global" | "preset";
  customHeaderLabel?: string;
  rankCustomCells?: string[];
  memberCustomCells?: Record<string, string>;
};

export type SigMatchSettings = {
  /** 시그 대전 활성화 여부 */
  isActive: boolean;
  /** 목표 점수(선택 UI/오버레이 표시용) */
  targetCount: number;
  /** 대전 제목 */
  title: string;
  /** 후원 메모/이름에 포함되면 시그로 인정할 키워드 */
  keyword: string;
  /** 시그니처 금액 목록 */
  signatureAmounts: number[];
  /** 점수 집계 방식: 건수 | 금액 | 기여도 */
  scoringMode: "count" | "amount" | "contribution";
  /** 시그 대전에 대표 시그 줍줍 보너스 반영 여부 (기본 false) */
  includeZubzub?: boolean;
  /** 시그 대전에 777(퐁당퐁당) 당첨 시그 단가 반영 여부 (기본 false) */
  includeDay777?: boolean;
  /**
   * 금액 모드·벌칙대전: true(기본)면 멤버 후원 전부 집계.
   * false면 시그 키워드/시그니처 금액 후원만 집계.
   */
  countAllDonations?: boolean;
  /** count 모드에서 포인트→정산 환산 단가 */
  incentivePerPoint: number;
  /** 멤버별 추가·차감 버튼 단위(건수/금액). 미설정 시 집계 방식 기본값 */
  manualAddStep?: number;
  manualDeductStep?: number;
  /**
   * n:n 풀 목록(멤버 1명 이상). 비어 있으면 후원은 멤버별 1:1 집계.
   * 한 멤버는 한 풀에만 속할 수 있음(먼저 정의된 풀 우선).
   * 풀 2개 → 오버레이 좌·우(1:2·2:1 등), 풀 3개 → 삼자(1:1:1) 표시에 사용.
   */
  sigMatchPools: SigMatchPool[];
  /**
   * 랭킹·오버레이에 표시·집계할 멤버 id 목록.
   * 비어 있고 participantFilterActive가 false면 전원.
   * participantFilterActive가 true면 participantMemberIds에 포함된 멤버만 표시(빈 배열이면 0명).
   */
  participantMemberIds: string[];
  participantFilterActive?: boolean;
  /**
   * 멤버별 후원 연동(엑셀 배정과 동일 donors 소스).
   * - 항목 없음: 하위호환으로 연동 ON·전체 기간 집계
   * - active=false: 해당 멤버 후원은 시그 점수에 미반영(엑셀/멤버 금액은 유지)
   * - active=true + startedAt: 그 시각 이후 후원만 집계
   */
  donationLinks?: Record<string, { active: boolean; startedAt?: number }>;
  /**
   * 관리자가「현재 시간으로 초기화」·「이 시각부터 집계」로 정한 집계 시작(epoch ms).
   * 설정되어 있으면 후원 행이 없는 멤버에 엑셀 합계를 대신 넣지 않는다.
   */
  donationCountFromAt?: number | null;
  /** 시그 대전 오버레이 카운트다운 총 시간(초). 0이면 타이머 숨김 */
  overlayTimerDurationSec?: number;
  /** 시그 대전 오버레이 타이머 종료 시각(epoch ms). null/0이면 정지 */
  overlayTimerEndAt?: number | null;
  /** 시그 대전 오버레이 타이머 크기 배율(%, 60~250, 기본 100) */
  overlayTimerScalePct?: number;
  /** 시그 대전 오버레이 타이머 글자 색상(hex, 기본 #ffffff) */
  overlayTimerColor?: string;
  /** 시그 대전 오버레이 타이머 배경 색상(hex 또는 'transparent', 미설정 시 기본 반투명 배경) */
  overlayTimerBgColor?: string;
  /** 오버레이 우상단 규칙 박스 문구(비우면 숨김) */
  rulesText?: string;
  /** 규칙 박스 본문 글자 크기(px). 기본 16 */
  rulesFontSize?: number;
  /** 하단 후원 표 열·총합 표시 옵션 */
  donationTableOptions?: DonationTableColumnsOptions;
  /** 게이지 중앙 VS 외형 — gradient | glow-gold | glow-blue | glow-copper */
  vsDesign?: string;
};

export type MealMatchSettings = {
  isActive: boolean;
  title: string;
  mode: "team" | "individual";
  targetScore: number;
  teamAName: string;
  teamBName: string;
  teamAMemberIds: string[];
  teamBMemberIds: string[];
};

export type DonorRankingsTheme = {
  top: number;
  /** 헤더에 표시할 제목 문구 */
  titleText: string;
  titleSize: number;
  rowSize: number;
  rankSize: number;
  /** 후원 랭킹 패널 전체 불투명도(0~100) */
  overlayOpacity: number;
  bg: string;
  panelBg: string;
  borderColor: string;
  headerAccountBg: string;
  headerToonBg: string;
  rowEvenBg: string;
  rowOddBg: string;
  rankColor: string;
  nameColor: string;
  amountColor: string;
  /** 「원」/「만」 등 금액 단위 접미사 색. 비어 있으면 amountColor 사용 */
  amountUnitColor: string;
  /** true면 순위·닉네임만 표시(금액 숨김). 미설정은 표시 */
  hideAmount?: boolean;
  /** 칼럼 제목(헤더) 글자색 */
  titleColor: string;
  outlineColor: string;
  /** 텍스트 외곽선 두께(px). 0이면 없음 */
  outlineWidth: number;
  /** OBS 확대(%) — URL이 아니라 관리자 저장값으로 반영 */
  zoomPct: number;
  /** 후원 순위 롤링(페이지 순환) 사용 여부 */
  rollingEnabled?: boolean;
  /** true면 롤링을 현재 페이지에서 일시정지(멈춤) */
  rollingPaused?: boolean;
  /** 롤링 전환 간격(초, 1~30) */
  rollingIntervalSec?: number;
  /** 롤링 1페이지당 표시 인원(1~10) */
  rollingPageSize?: number;
};

export type DonorRankingsPreset = {
  id: string;
  name: string;
  theme: DonorRankingsTheme;
};

/** 후원순위 패널 본문 이미지/GIF 위치 */
export type OverlayBodyImagePosition = "abovePanel" | "belowTitle" | "belowList";

/** 후원 랭킹 엑셀표 등 오버레이 전용 배경(GIF) 설정 */
export type OverlayConfig = {
  /** 배경 GIF 이미지 URL 또는 경로(예: /images/bg/foo.gif) */
  bgGifUrl: string;
  /** 배경 투명도 0~100 */
  bgOpacity: number;
  /** 배경 레이어 사용 여부 */
  isBgEnabled: boolean;
  /** 패널 본문에 표시할 이미지·GIF URL */
  bodyImageUrl: string;
  /** 본문 이미지 투명도 0~100 */
  bodyImageOpacity: number;
  /** 본문 이미지 사용 여부 */
  isBodyImageEnabled: boolean;
  /** 본문 이미지 배치 위치 */
  bodyImagePosition: OverlayBodyImagePosition;
  /** 패널 바깥 PNG 테두리 프레임 URL (중앙 투명) */
  frameUrl: string;
  /** 프레임 불투명도 0~100 */
  frameOpacity: number;
  /** 프레임 안쪽 여백(px) */
  frameInset: number;
  /** PNG 프레임 사용 여부 */
  isFrameEnabled: boolean;
};

/** 단체짠 후원 — 운영비·지정 멤버 제외 후 균등 분배 (기본 전원 분배, excludedMemberIds만 제외) */
export type GroupSplitDonationSettings = {
  /** 분배 대상에서 제외할 멤버 id — 운영비 멤버는 목록과 무관하게 항상 제외 */
  excludedMemberIds: string[];
  /** 후원자명·메시지에 「단체」·「단짠」 등 포함 시 자동 균등 분배 (기본 ON) */
  autoSplitOnKeyword?: boolean;
};

/** 상류사회 땅따먹기 — 총 길이 고정, 멤버 N등분 시작, 양끝만 단방향 */
export type HighSocietyPushDir = "left" | "right" | "split";

/** 상류사회 영토 수동 기록 — amount=cm, 후원·투네 자동 연동 없음 */
export type TerritoryLog = {
  id: string;
  memberId: string;
  /** 팀전 모드에서 팀 단위 기록시 설정 — applyTerritoryLogDirectTransfers 에서 소속 멤버 전체에 cm 분산 */
  teamId?: string;
  amount: number;
  delta: 1 | -1;
  pushDir?: HighSocietyPushDir;
  note?: string;
  at: number;
};

/** 상류사회 팀 — 팀전 모드 전용 */
export type HighSocietyTeam = {
  id: string;
  name: string;
  color?: string;
  seatOrderHint?: number;
};

/** 상류사회 오버레이 연출 토글 */
export type HighSocietyFxSettings = {
  /** 확장 방향 쪽 전선(경계 빛) */
  frontier: boolean;
  /** 영토가 늘 때 잠식 플래시 */
  growFlash: boolean;
  /** 평평 모드 분쟁 경계선 */
  contestedEdge: boolean;
  /** 화살표 모드 금색 칼날 팁 */
  arrowBlade: boolean;
  /** 강한 텍스트 외곽선 */
  strongOutline: boolean;
};

export type HighSocietySettings = {
  /** @deprecated 후원 연동 창구용. UI·영토 해상에서는 쓰지 않음 */
  enabled: boolean;
  /**
   * 좌→우 좌석 멤버 id (순서=전장 배치).
   * 비우면 운영비 제외 전원(로스터 순)이 참가 → N등분.
   */
  seatMemberIds: string[];
  /** true: seatMemberIds 그대로(빈 배열=좌석 없음). false/미설정+빈 배열=자동 전원 N등분 */
  seatMemberIdsManual?: boolean;
  /** 가운데 멤버 기본 확장 방향(영토 기록부에서 방향을 안 고른 경우) */
  defaultMiddlePush: HighSocietyPushDir;
  /** @deprecated defaultMiddlePush로 통합 — 하위 호환 */
  defaultBPush?: HighSocietyPushDir;
  /** @deprecated defaultMiddlePush로 통합 — 하위 호환 */
  defaultCPush?: HighSocietyPushDir;
  /** 오버레이 게이지 flat | arrow */
  barStyle?: "flat" | "arrow";
  /** 라운드 번호 표시용 */
  round?: number;
  /** 전장 총 가로(cm) — 멤버 수와 무관하게 고정 */
  fieldCm?: number;
  /** 1인 시작 cm — OFF·재시작 후에도 UI·미리보기에 유지 */
  startCmPerMember?: number;
  /**
   * 영토 게이지 갱신 시점. onRoundEnd 는 폐기(정규화 시 항상 realtime).
   * 게이지는 영토 기록부만 따른다.
   */
  territoryUpdateMode?: "realtime" | "onRoundEnd";
  /** 땅따먹기 연출 ON/OFF (기본 OFF — 명시 true 일 때만 켜짐) */
  fx?: HighSocietyFxSettings;
  /** @deprecated 하위 호환. 영토 집계에는 쓰지 않음 */
  donationLinks?: Record<string, { active: boolean; startedAt?: number }>;
  /**
   * 좌석 순서만 바뀐 직후 — 멤버 id별 widthCm 유지(슬롯 index cm 승계 방지).
   */
  memberWidthCm?: Record<string, number>;
  /** @deprecated 후원 연동 잔재. 영토 집계에는 쓰지 않음(항상 0으로 기록) */
  memberWidthDonationSnapshot?: Record<string, number>;
  /** reorder 스냅샷 — 멤버별 확장 압력(표시·연출용, index 무관) */
  memberTerritoryExpand?: Record<string, { expandLeftCm: number; expandRightCm: number }>;
  /**
   * 「영토만 초기화」 시각(ms). 이 시각보다 이전 기록부 행은 계산·표시에서 제외한다.
   */
  territoryLogsResetAt?: number;
  /**
   * 좌석을 넣거나 뺀 시각(ms). 이 시각 이전 기록은 다시 깔지 않고, 그 시점 cm 를 유지한다.
   */
  territorySnapshotEpochAt?: number;
  /**
   * 사용자가 영토를 초기화한 시각(ms).
   * 1인 시작 cm 변경·「영토만 초기화」만 올린다. 이 값이 오르기 전에는 균등 시작 cm로 되돌리지 않는다.
   */
  territoryBoardResetAt?: number;
  /**
   * 0cm였다가 땅이 생겼지만, 왼쪽/오른쪽 끝을 고르기 전에는 게이지에 나오지 않는 멤버.
   */
  pendingEndEntryMemberIds?: string[];
  /**
   * 끝 선택 전 좌석 폭. 고른 끝에 그 이후 기록만 다시 얹기 위한 기준.
   */
  pendingEndEntryBoardCm?: Record<string, number>;
  /** 이 시각(ms) 이후 기록은 끝 선택 때 기준 폭 위에 다시 적용한다. */
  pendingEndEntrySinceAt?: number;
  /**
   * 마지막 OFF 전환 시각(ms).
   * OFF 중·재ON 직후 baseline — 이 시각 이전 후원만 누적 영토에 포함(OFF 이후 후원 무시).
   */
  territoryCutoffAt?: number;
  /** 재ON 시각(ms) — 재ON 이후 들어온 후원만 영토에 추가 반영 */
  territoryReopenAt?: number;
  /**
   * 0cm 탈락 멤버의 게이지 표시
   * - hidden: 게이지에서 제외(기본)
   * - 0cm / 00cm: 좌석 순서 유지한 채 얇은 칸 + 라벨 표시
   */
  zeroCmGaugeDisplay?: "hidden" | "0cm" | "00cm";
  /** ON 유지 중 영토·후원 합산 동결 */
  territoryPaused?: boolean;
  /** territoryPaused=true 전환 시각(ms) — 이후 후원은 영토 게이지 미반영(합산·donors는 반영) */
  territoryPausedAt?: number;
  /**
   * 완료된 영토 일시정지 구간 — 재개 후에도 이 ms 구간 후원은 영토만 제외.
   * (합산·donors·멤버 금액은 유지)
   */
  territoryPauseExcludeWindows?: Array<{ from: number; to: number }>;
  /** @deprecated 일시정지는 영토만 동결 — donationSyncMode 변경 없음 */
  donationSyncModeBeforePause?: "none" | "mealBattle" | "sigMatch" | "sigSales" | "highSociety";
  /** 개인전 / 팀전 모드 — 미설정 시 "individual" 로 폴백 */
  matchMode?: "individual" | "team";
  /** 팀 리스트 — matchMode=team 일 때만 사용 */
  teams?: HighSocietyTeam[];
  /** memberId -> teamId 매핑. 미키 = 미배정 상태 */
  memberTeamAssignments?: Record<string, string>;
  /**
   * 게이지에 보일 이름. 비어 있으면 멤버 이름을 쓴다.
   * 멤버 명단 이름과 따로 둔다.
   */
  territoryLabelByMemberId?: Record<string, string>;
  /** 게이지 색. 좌석 순서가 아니라 이 멤버 칸에 붙는다. */
  territoryColorByMemberId?: Record<string, string>;
};

/** `/overlay/sig-rolling` — 이미지/GIF 순환 한 장 항목 */
export type SigRollingItem = {
  id: string;
  /** `/uploads/...` 등 공개 URL */
  url: string;
  /** 카드 하단 표시 텍스트 */
  label: string;
  /** 인벤 가격(원). 고액/저액 밴드 분류용(없으면 0) */
  price?: number;
};

export type SigRollingSettings = {
  items: SigRollingItem[];
  /** @deprecated 전환 연출 제거됨. 하위 호환용으로만 유지(무시됨) */
  fadeMs: number;
  /** GIF가 아닌 정지 이미지·파싱 실패 시 한 장당 표시 시간(ms) */
  staticHoldMs: number;
  /** 카드 하단 이름 글자 크기(px) */
  captionNamePx: number;
  /** 카드 하단 금액 글자 크기(px) */
  captionPricePx: number;
  /** 시그 롤링 테마 (default, gold, neon-pink, cyber-blue, violet, emerald, amber-warm, glass, clean-white) */
  theme?: string;
};

/** 시그 롤링 메타(판매 리스트 기반 통합): 라벨/정렬 순서 */
export type SigRollingMetaEntry = {
  label?: string;
  order?: number;
};

/** 후원·오버레이 금액 표시: full=천원 반올림+구분 / short=만원 축약 */
export type DonorsAmountFormat = "full" | "short";

/** 관리자 정산 탭 UI 옵션 — 서버 AppState 정본 */
export type SettlementUiOptions = {
  accountRatioInput: string;
  toonRatioInput: string;
  taxRateInput: string;
  vatIncluded: boolean;
  taxInvoiceIssued: boolean;
  useMemberRatioOverrides: boolean;
  memberRatioInputs: Record<string, { account: string; toon: string; taxInvoice?: boolean }>;
  omitTreasuryFromSettlement: boolean;
  includeTreasuryInFullStatement: boolean;
  /** 정산 시 회차 기여도 저장 여부 기본값 */
  saveRoundContribution?: boolean;
};

/** YouTube 채팅·시청자 도구 클라이언트 설정 — 서버 AppState 정본 */
export type YoutubeClientSettings = {
  apiKey?: string;
  liveChatId?: string;
  videoUrl?: string;
};

export type StatusKey = "restroom" | "eat" | "noEat" | "smoke" | "noSmoke";

export type InputPolicy = Record<StatusKey, boolean>;

export type PlayerStatusOverlayTheme =
  | "dark-glass"
  | "neon-arcade"
  | "minimal-pill"
  | "broadcast-board"
  | "light-clean";

export type PlayerStatusOverlayLayout = "vertical" | "horizontal" | "grid";

export type PlayerStatusOverlayStyle = {
  fontSize?: number;
  textColor?: string;
  outlineWidth?: number;
  outlineColor?: string;
  borderWidth?: number;
  borderColor?: string;
};

export type PlayerStatusState = {
  policy: InputPolicy;
  visible?: InputPolicy;
  /** 항목별 최대 횟수 제한 (미지정/null = 무제한, 0~999 = 해당 횟수 제한) */
  maxCounts?: Partial<Record<StatusKey, number | null>>;
  counts: Record<string, Record<StatusKey, number>>;
  theme?: PlayerStatusOverlayTheme;
  layout?: PlayerStatusOverlayLayout;
  style?: PlayerStatusOverlayStyle;
};

export type AppState = {
  /** 멤버 목록 */
  members: Member[];
  /** 멤버 직급(직급은 멤버 엔티티와 분리 저장) */
  memberPositions: Record<string, string>;
  /** 직급(대표 포함) 최종 수정/삭제 타임스탬프(ms) */
  memberPositionsUpdatedAt?: number;
  /** 직급 표시 방식: 멤버 고정(fixed) / 순위 연동(rankLinked) */
  memberPositionMode: "fixed" | "rankLinked";
  /**
   * 엑셀표·순위 연동 정렬 기준
   * - contribution: 누적 기여도 (동점 시 금액)
   * - sessionContribution: 이번 방송(세션) 기여도만 (저장·복원 누적값 제외)
   * - donation: 계좌+투네 금액
   * - account: 계좌(캐시) 금액만
   * - toon: 투네이션 금액만
   */
  memberRankingMetric?: "contribution" | "sessionContribution" | "donation" | "account" | "toon";
  /** 엑셀표 커스텀 열(상벌금 등) — 멤버 id → 자유 텍스트 */
  memberCustomCells?: Record<string, string>;
  rankCustomCells?: string[];
  /** 커스텀 열 적용 기준: "rank" (순위 1위~N위 고정) / "member" (멤버별 고정) */
  customCellMode?: "rank" | "member";
  /** 커스텀 열 헤더 (기본 상벌금) */
  memberCustomHeaderLabel?: string;
  /** 메인 엑셀표(기본 표/전체 통합)에서 커스텀 열 제외 여부 (기본 true) */
  excludeMainTableCustomCell?: boolean;
  /** 순위 연동 모드에서 사용할 직급 라벨(1위부터 순서대로) */
  rankPositionLabels: string[];
  /** 순위 연동 모드에서도 직급을 고정할 멤버 ID 목록 (대표 외 고정 멤버) */
  fixedPositionMemberIds?: string[];
  /** 엑셀표 순위(#1, #2 등) 열 표시 여부 (기본 true, false 시 순위 열 숨김) */
  showRankColumn?: boolean;
  /** 엑셀표 직급 열 표시 여부 (기본 true, false 시 직급 열 숨김) */
  showRoleColumn?: boolean;
  /** 기여도 표시 제외 멤버 ID 목록 (해당 인원은 기여도 열 표시에서 제외되고 '-' 로 대체) */
  contributionExcludedMemberIds?: string[];
  /** 계좌/투네 후원 순위 오버레이 테마 */
  donorRankingsTheme: DonorRankingsTheme;
  /** @deprecated 후원순위 전체(분홍) 제거 — 저장 호환용 */
  donorRankingsFullTheme: DonorRankingsTheme;
  /** 후원 순위 오버레이 테마 프리셋 목록 */
  donorRankingsPresets: DonorRankingsPreset[];
  /** 현재 선택된 후원 순위 프리셋 ID */
  donorRankingsPresetId?: string;
  /** 후원 원장(멀티탭 병합 대상) */
  donors: Donor[];
  /** 관리자 후원 입력·리스트·오버레이 기본 금액 표기 */
  donorsFormat?: DonorsAmountFormat;
  /** 기여도 계산식(계좌/투네 가중치) — 저장 이후 후원부터 적용 */
  contributionFormula?: ContributionFormula;
  /** 기여도 수동 조정 로그 */
  contributionLogs: ContributionLog[];
  /** overlay API pick에만 전달하는 최소 줍줍 기여도 로그 */
  zubzubContributionLogs?: ContributionLog[];
  /** 화장실 수동 기록 로그 */
  restroomLogs: RestroomLog[];
  /** 상류사회 영토 수동 기록 로그 (후원 리스트 ON 과 별개) */
  territoryLogs?: TerritoryLog[];
  /** 사용자가 삭제한 영토 기록 id — 병합이 짧은 목록으로 나머지를 지우지 않게 */
  deletedTerritoryLogIds?: string[];
  /** 사용자가 삭제한 기여도 로그 id — 병합 시 복구되지 않도록 영구 제외 */
  deletedContributionLogIds?: string[];
  forbiddenWords: string[];
  missions?: MissionItem[];
  sigInventory: SigItem[];
  /** 시그 판매/보드 완판 시 이미지 오버레이 URL (gif/png/jpg 등) */
  sigSoldOutStampUrl: string;
  /** 멤버별 시그 판매 프리셋(활성화할 시그 id 목록) */
  sigSalesMemberPresets: Record<string, string[]>;
  /** 시그 회전판(서버 랜덤 결과 + 오버레이 애니메이션) */
  rouletteState: RouletteState;
  overlayPresets?: unknown[];
  /** 퐁당퐁당 기여도 수동 보정 반영 모드 (true: 자동 수집값 + 수동 보정값 실시간 합산, false: 순수 자동 집계만 반영 / 자동 수집은 상시 지속) */
  pongdangManualMode?: boolean;
  /** 멤버별 수동 퐁당퐁당 기여도 가감/보정 금액 (memberId -> 보정 금액, 자동 수집값에 실시간 합산됨) */
  pongdangManualContributions?: Record<string, number>;
  /** 퐁당퐁당(777데이) 기여도 리셋 시각(epoch ms) — 이 시각 이전의 룰렛/시그 자동 집계 제외 */
  pongdangResetAt?: number;
  /** 퐁당퐁당 엑셀표에서 제외할 멤버 ID 목록 */
  pongdangExcludedMemberIds?: string[];
  /** 퐁당퐁당 엑셀표에 줍줍 기여도 반영 여부 (활성화 시 퐁당퐁당 엑셀표 및 순위 집계에 줍줍 기여도 합산) */
  pongdangIncludeZubzub?: boolean;
  /** 퐁당퐁당 엑셀표·관리창에 일반 계좌/투네 후원(777샷/랜덤시그 제외)도 포함할지 여부 */
  pongdangIncludeNormalDonations?: boolean;
  /** 퐁당퐁당 엑셀표에서 기여도 제외 멤버(대표 등)의 기여도 표시 여부 (기본 true: 퐁당에서는 기여도 표시) */
  pongdangShowContributionExcluded?: boolean;
  /** 퐁당퐁당 엑셀표의 '기여도' 열 커스텀 헤더 텍스트 (미지정 시 '기여도') */
  pongdangContributionHeaderLabel?: string;
  /** 일반(비-퐁당) 엑셀표에서 기여도 제외 멤버(대표 등)의 기여도 표시·책정 여부 (기본 false: '-' 대체) */
  normalShowContributionExcluded?: boolean;
  /** 대표만 상단 고정하고 실장 등 기타 고정 직급은 순위 산정에 포함할지 여부 (기본 false: 대표·실장 모두 고정) */
  rankNonRepFixedMembers?: boolean;
  overlaySettings?: LegacyOverlaySettings;
  /** 멤버별 시그 매치 점수 */
  sigMatch: SigMatchState;
  /** 시그 매치 운영 설정 */
  sigMatchSettings: SigMatchSettings;
  mealBattle: MealBattleState;
  mealMatch: MealMatchState;
  mealMatchSettings: MealMatchSettings;
  /** 방송용 자유 타이머 — `/overlay?timerType=general` 전용 */
  generalTimer: TimerState;
  /** 시그·식사 대전·상류사회 라운드용 타이머 — generalTimer 와 독립 */
  matchTimer: TimerState;
  /** 타이머 오버레이 사용 여부 */
  matchTimerEnabled: MatchTimerEnabled;
  /** 일반 타이머 표시 스타일(글자/배경/테두리/형식) */
  timerDisplayStyles: Record<"general", TimerDisplayStyle>;
  /** `/overlay/donor-rankings` 배경 GIF·투명도 */
  donorRankingsOverlayConfig: OverlayConfig;
  /** @deprecated 후원순위 전체(분홍) 제거 — 저장 호환용 */
  donorRankingsFullOverlayConfig: OverlayConfig;
  /** `/overlay/donation-lists` 배경 GIF·투명도(상태 저장 시 Redis와 동기화) */
  donationListsOverlayConfig: OverlayConfig;
  /** 단체짠 후원 분배 — 제외 멤버 등 */
  groupSplitDonationSettings?: GroupSplitDonationSettings;
  /**
   * 메시지·별명으로 멤버를 못 찾을 때 후원을 넣을 멤버.
   * 비어 있으면 기존 자동 배치(순위·운영비)를 쓴다.
   */
  donationAutoAssignMemberId?: string;
  /** 상류사회(땅따먹기) — 후원 목록·오버레이 연동 */
  highSocietySettings?: HighSocietySettings;
  /** 시그 판매/회전판에서 제외할 시그 ID 목록 */
  sigSalesExcludedIds: string[];
  /** 후원 동기화 라우팅(중복 반영 방지): none | mealBattle | sigMatch | sigSales */
  donationSyncMode?: "none" | "mealBattle" | "sigMatch" | "sigSales" | "highSociety";
  /** 시그 롤링 오버레이 (`/overlay/sig-rolling`) 이미지 목록·전환 설정 */
  sigRolling: SigRollingSettings;
  /** 시그 롤링 전용 메타(라벨/정렬). 실제 항목 소스는 sigInventory(isRolling=true) 우선 */
  sigRollingMeta?: Record<string, SigRollingMetaEntry>;
  /** 마지막 저장 시각(epoch ms), 원격-로컬 최신성 비교 기준 */
  updatedAt: number;
  /** 후원 순위 오버레이 전용 revision — donors·순위 테마 변경 시만 증가(회전판만 바뀌면 증가 안 함) */
  donorRankingsUpdatedAt?: number;
  /** 멤버 추가·삭제(membersAuthoritative) 저장 시각 — OBS 로스터 shrink 신뢰 */
  membersRosterUpdatedAt?: number;
  /**
   * GET pick=donor-rankings 전용 — cap 300 행과 무관하게 전체 donors 로 서버 집계한 순위.
   * Redis 저장·POST body에는 넣지 않음.
   */
  donorRankingsWire?: {
    unifiedTop: Array<{ name: string; amount: number }>;
    accountTop: Array<{ name: string; amount: number }>;
    toonTop: Array<{ name: string; amount: number }>;
  };
  /** 정산 리셋 시각(epoch ms) — 이후 구 탭·다른 PC 저장으로 후원·금액 되살림 방지 */
  settlementResetAt?: number;
  /**
   * 의도적 정산 리셋(멤버 유지·초기화)으로 후원을 비운 epoch.
   * 세션이 비어 있는 동안만 유효 — 백업/일일로그 자동 복구 억제.
   * 첫 실후원 반영 시 제거. 사고성 빈 상태에는 설정되지 않음.
   */
  intentionalDonationClearAt?: number;
  /**
   * 멤버 목록(로스터) 의도적 변경 버전 — monotonic counter.
   * UI에서 멤버 추가/삭제/개명/정산 리셋시 +1. 자동 폴링/병합/복구는 bump 안함.
   * 빈 placeholder 로스터가 실 로스터를 덮는지 O(1) 판별 가드용 (기존 O(N) shouldBlockAccidentalEmptyOverwrite 경량화)
   */
  rosterVersion?: number;
  /**
   * 후원 원장 의도적 변경 버전 — monotonic counter.
   * UI에서 후원 삭제/재배치/단체짠/replace 저장/정산 리셋시 +1. 자동 폴링/병합/복구는 bump 안함.
   * isIntentionalDonorListShrink O(N²) 부분집합 검사 → O(1) 버전 비교 경량화용
   */
  donorListVersion?: number;
  /** 관리자 정산 탭 비율·세금 UI — 계정별 서버 저장 */
  settlementUiOptions?: SettlementUiOptions;
  /** YouTube API·라이브챗·영상 URL — 계정별 서버 저장 */
  youtubeClientSettings?: YoutubeClientSettings;
  /** 대표 시그 줍줍(복제형·무제한 타이머) 설정 */
  zubzubSettings?: ZubZubSettings;
  /** 현재 활성 줍줍 대기 큐 스냅샷 */
  zubzubWaitingItems?: ZubZubQueueItem[];
  /** 화면 하단 횡스크롤 티커(전광판) 설정 */
  tickerSettings?: TickerSettings;
  /** 난사데이 (총알 모으기·익명 발사·상벌금·TTS) */
  nansaDay?: NansaDayState;
  /** 실시간 플레이어 상태 카운터 (화장실 / 먹어 / 먹지마 / 흡연) */
  playerStatus?: PlayerStatusState;
  /** 오버레이 테이블 분할 설정 */
  tableSplit?: any;
  /** 오버레이 커스텀 열 이름 */
  customColumnName?: string;
};

export type NansaDaySettings = {
  enabled: boolean;
  /** 누적 금액당 1발 장전 기준 (기본 300,000원) */
  accumulateUnitWon: number;
  /** 발사 시 쏜 사람 상금/발 (기본 20,000원) */
  prizePerBulletWon: number;
  /** 피격 시 맞은 사람 벌금/발 (기본 20,000원) */
  penaltyPerBulletWon: number;
  /** 멤버 개인 발사 페이지 입력 허용 여부 (기본 true) */
  memberInputEnabled?: boolean;
  /** true면 오버레이 연출 재생을 기다리지 않고 발사 즉시 상금·벌금 적립 */
  instantRewardOnFire?: boolean;
  /** true면 멤버 발사 즉시 오버레이에 자동 송출 (기본 false: 어드민 🔊 송출 클릭 시에만 송출) */
  autoPlayOnFire?: boolean;
  /** 전체 전자녀(TTS) 마스터 스위치 */
  ttsEnabled: boolean;
  /** 오버레이 일시정지 (true면 오버레이 발현 및 TTS 출력 안됨) */
  overlayPaused?: boolean;
  /** Typecast TTS 기본 보이스 ID */
  ttsVoiceId?: string;
  /** Typecast TTS 기본 보이스 이름 */
  ttsVoiceName?: string;
  /** Typecast TTS 볼륨 (0~200, 기본 80) */
  ttsVolume?: number;
  /** 멤버별 연출·TTS 개별 ON/OFF (미지정 시 true) */
  memberTtsEnabled?: Record<string, boolean>;
  /** 멤버별 Typecast 보이스 ID 개별 지정 */
  memberTtsVoices?: Record<string, string>;
  /** 오버레이에 커스텀 메시지 표시 여부 */
  overlayShowMessage?: boolean;
  /** 공용 연출 오버레이 디자인 테마 */
  overlayTheme?: NansaDayOverlayTheme;
  /** 총알 효과음 ON/OFF (기본 true) */
  sfxEnabled?: boolean;
  /** 업로드된 커스텀 총알 효과음 URL (미설정 시 내장 Web Audio 총성 사용) */
  sfxUrl?: string;
  /** 업로드된 커스텀 효과음 파일명 */
  sfxName?: string;
  /** 총알 효과음 볼륨 (0~200, 기본 80) */
  sfxVolume?: number;
  /** 난사데이 활성화 시각 (이 시각 이후 신규 후원부터 자동 적립) */
  enabledAt?: number;
  resetAt?: number;
};

export type NansaDayOverlayTheme =
  | "broadcast"
  | "studio"
  | "gold"
  | "violet"
  | "neon"
  | "military"
  | "arcade"
  | "sakura";

export type NansaDayMemberLedger = {
  /** 현재 보유 총알 수 */
  bullets: number;
  /** 30만원 누적 계산용 잔여 금액 (0 ~ accumulateUnitWon - 1) */
  accumulatedCarryWon: number;
  /** 누적 획득 총알 수 (표시/참고용) */
  totalEarnedBullets: number;
  /** 룰렛으로 획득한 총알 수 */
  rouletteBullets: number;
  /** 수동으로 추가/차감한 총알 순합 */
  manualBullets: number;
  /** 발사한 총알 수 */
  firedBullets: number;
  /** 피격당한 총알 수 */
  hitBullets: number;
  /** 총 상금 (원, 양수) */
  prizeWon: number;
  /** 총 벌금 (원, 양수로 저장하고 표에서 마이너스(-)로 표시) */
  penaltyWon: number;
  /** 현재 라운드에서 플레이(발사)한 횟수 (1 이상이면 1회 플레이 완료 체크) */
  roundFiredCount?: number;
  /** 마지막 플레이(발사) 시각 */
  lastFiredAt?: number;
};

export type NansaDayShotEvent = {
  id: string;
  at: number;
  /** 내부 정산용 발사자 ID (오버레이·피격자 뷰에서는 익명 처리) */
  shooterMemberId: string;
  targetMemberId: string;
  targetMemberName: string;
  bulletCount: number;
  prizeWon: number;
  penaltyWon: number;
  message: string;
  ttsText: string;
  ttsEnabledForTarget: boolean;
  ttsVoiceId?: string;
  /** 오버레이 연출이 실제로 재생되어 상벌금이 반영되었는지 여부 */
  effectPlayed?: boolean;
  effectPlayedAt?: number;
  /** 상벌금이 이미 멤버 통계에 적립되었는지 여부 (즉시 적립 또는 ack_play 중복 방지) */
  rewardApplied?: boolean;
  /** 소속 라운드 번호 */
  roundNumber?: number;
};

export type NansaDayRoundLog = {
  id: string;
  roundNumber: number;
  completedAt: number;
  memberIds: string[];
  memberNames: string[];
  totalShots: number;
  totalBullets: number;
  shotIds: string[];
};

export type NansaDayBulletGrantLog = {
  id: string;
  at: number;
  memberId: string;
  memberName: string;
  count: number;
  source: "accumulate" | "roulette" | "manual";
  note?: string;
};

export type NansaDayState = {
  settings: NansaDaySettings;
  memberStats: Record<string, NansaDayMemberLedger>;
  logs: NansaDayShotEvent[];
  bulletGrants?: NansaDayBulletGrantLog[];
  processedDonationIds?: string[];
  processedRouletteIds?: string[];
  currentRound?: number;
  roundLogs?: NansaDayRoundLog[];
  updatedAt?: number;
};

export type SettlementMemberRatioOverrides = Record<
  string,
  {
    accountRatio?: number;
    toonRatio?: number;
    /** 멤버별 세금계산서 발행. 미지정이면 정산 공통 taxInvoiceIssued */
    taxInvoiceIssued?: boolean;
  }
>;

export type SettlementMemberResult = {
  memberId: string;
  name: string;
  realName?: string;
  /** 정산 시점 운영비 행 여부(체크박스·이름·직급 중 하나로 판정). 엑셀/가독 텍스트와 계산식 정렬에 사용 */
  operating?: boolean;
  bankName?: string;
  bankAccount?: string;
  accountHolder?: string;
  account: number;
  toon: number;
  /** 정산 시점 해당 멤버의 기여도 스냅샷 (회차 기여도 저장 시) */
  contribution?: number;
  /** 부가세 포함 원금(공급가 환산 전). 정산 기록·가독 텍스트용 */
  accountSource?: number;
  toonSource?: number;
  accountRatio: number;
  toonRatio: number;
  accountApplied: number;
  toonApplied: number;
  gross: number;
  fee: number;
  net: number;
  /** 멤버별 세금계산서. 있으면 공통 설정보다 우선 */
  taxInvoiceIssued?: boolean;
};

export type SettlementRecord = {
  id: string;
  title: string;
  createdAt: number;
  /** 마지막 수정 시각(정산 내역 후원 수정·옵션 변경 시 갱신) */
  updatedAt?: number;
  /** true면 정산 내역에서 후원을 직접 수정함 (빈 배열 []이어도 dailyLog/원금으로 되살리지 않음) */
  donorsAdjusted?: boolean;
  accountRatio: number;
  toonRatio: number;
  /** 기존 필드명 유지(실제 의미는 taxRate) */
  feeRate: number;
  /** true면 원금을 부가세 포함 금액으로 보고 공급가(÷(1+vatRate))로 환산 후 수익배분 */
  vatIncluded?: boolean;
  /** 부가세율(기본 10%). vatIncluded일 때만 사용 */
  vatRate?: number;
  members: SettlementMemberResult[];
  totalGross: number;
  totalFee: number;
  totalNet: number;
  /** 정산 시점 멤버별 직급 맵(스냅샷). 직급에「운영비」만 켜 둔 경우 엑셀·요약에서도 운영비 행으로 인식 */
  memberPositionsAtSettlement?: Record<string, string>;
  /** 정산 당시 후원 스냅샷 */
  donors?: Donor[];
  /** true면 국고 멤버를 정산 합계·지급 대상에서 제외(별도 표시) */
  omitTreasuryFromSettlement?: boolean;
  /** true면 전체 정산서 PDF에 국고 50% 행 반영 */
  includeTreasuryInFullStatement?: boolean;
  /** true면 원천세 없이 지급액에 부가세(기본 10%)를 가산 — 세금계산서 발행 */
  taxInvoiceIssued?: boolean;
  /** 세금계산서 부가세율(기본 10%). taxInvoiceIssued일 때만 사용 */
  taxInvoiceVatRate?: number;
  /** 정산 시점 기여도 저장 여부 플래그 (true면 당시 기여도 스냅샷 보존) */
  saveRoundContribution?: boolean;
  /** 정산 시점 멤버별 기여도 스냅샷 (memberId -> contribution) */
  roundContributionSnapshot?: Record<string, number>;
};

export type SettlementDeleteLog = {
  recordId: string;
  title: string;
  createdAt: number;
  /** 마지막 수정 시각(정산 내역 후원 수정·옵션 변경 시 갱신) */
  updatedAt?: number;
  /** true면 정산 내역에서 후원을 직접 수정함 (빈 배열 []이어도 dailyLog/원금으로 되살리지 않음) */
  donorsAdjusted?: boolean;
  deletedAt: number;
  totalNet: number;
  reason?: string;
  /** 삭제 당시 정산 레코드 전체 스냅샷 (원클릭 복원용) */
  recordSnapshot?: SettlementRecord;
};


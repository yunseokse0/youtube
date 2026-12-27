import type { BoardTile, CrewMember, GameState, GoldenKeyCard } from "@/types/game";

export const GOLDEN_KEY_CARDS: GoldenKeyCard[] = [
  {
    badge: "ANGEL SHIELD",
    title: "천사 방어권 1회",
    description: "다음 판매 실패 시 원위치 복귀를 1회 면제받습니다!",
    effect: { kind: "ADD_SHIELD", value: 1 },
  },
  {
    badge: "FREE PASS",
    title: "즉시 벌칙 면제권",
    description: "현재 턴 또는 다음 실패 페널티 1회를 조건 없이 패스합니다.",
    effect: { kind: "ADD_SHIELD", value: 1 },
  },
  {
    badge: "DOUBLE DICE",
    title: "다음 턴 황금 주사위",
    description: "다음 차례에 높은 눈이 나오는 황금 주사위 찬스를 얻습니다!",
    effect: { kind: "ADD_GOLDEN_DICE", value: 1 },
  },
  {
    badge: "ESCAPE",
    title: "감옥 무료 탈출권",
    description: "감옥에 갇혀도 시그 없이 즉시 탈출할 수 있는 티켓입니다.",
    effect: { kind: "ADD_ESCAPE", value: 1 },
  },
  {
    badge: "HALF SHIELD",
    title: "방어 시그 50% 할인권",
    description: "이번 또는 다음 1회에 한해 방어 시그 요구 개수가 절반으로 줄어듭니다!",
  },
  {
    badge: "RETRY",
    title: "주사위 다시 굴리기",
    description: "방금 나온 칸이 마음에 들지 않으면 주사위를 1회 다시 굴릴 수 있습니다.",
  },
  {
    badge: "TEAM SHIELD",
    title: "원하는 1명 방어 선물",
    description: "다른 크루원 1명에게 1회용 방어권을 선물할 수 있습니다.",
  },
  {
    badge: "IMMUNITY",
    title: "지목 미션 1회 면역",
    description: "다른 멤버가 나를 지목 미션 상대로 지목해도 1회 거절할 수 있습니다.",
  },
  {
    badge: "SWAP",
    title: "지정 멤버 위치 교환",
    description: "원하는 다른 크루원 1명과 현재 보드판 위치를 서로 바꿉니다!",
    effect: { kind: "SWAP_CREW" },
  },
  {
    badge: "TELEPORT",
    title: "원하는 칸 직행 워프",
    description: "지금 즉시 보드판의 원하는 칸 1곳을 골라 이동합니다!",
  },
  {
    badge: "GO START",
    title: "출발지 즉시 복귀",
    description: "안전지대인 #00 출발지로 즉시 이동하고 이번 턴 휴식!",
    effect: { kind: "GOTO_TILE", value: 0 },
  },
  {
    badge: "FORWARD +2",
    title: "앞으로 2칸 점프",
    description: "현재 위치에서 시계 방향으로 2칸 앞으로 이동합니다.",
    effect: { kind: "MOVE_DELTA", value: 2 },
  },
  {
    badge: "BACK -2",
    title: "뒤로 2칸 후진",
    description: "현재 위치에서 반시계 방향으로 2칸 뒤로 이동합니다.",
    effect: { kind: "MOVE_DELTA", value: -2 },
  },
  {
    badge: "PRISON",
    title: "감옥 1턴 휴양",
    description: "#07 감옥으로 이동! (단, 탈출권이 있으면 바로 면제)",
    effect: { kind: "GOTO_TILE", value: 7 },
  },
  {
    badge: "WORLD TOUR",
    title: "월드투어 직행",
    description: "#18 월드투어 칸으로 이동해 원하는 곳으로 날아갑니다!",
    effect: { kind: "GOTO_TILE", value: 18 },
  },
  {
    badge: "ALL SHUFFLE",
    title: "전원 한 칸씩 전진",
    description: "보드판 위의 모든 참여 크루원이 다 같이 1칸씩 앞으로 이동합니다!",
    effect: { kind: "ALL_FORWARD", value: 1 },
  },
  {
    badge: "BONUS",
    title: "시청자 소통 보너스 타임",
    description: "15초간 카메라 단독 원샷 멘트 & 리액션 보너스 타임!",
  },
  {
    badge: "ENDING FAIRY",
    title: "10초 엔딩요정 원샷",
    description: "음악에 맞춰 카메라 정면 응시 10초 엔딩요정 포즈 취하기!",
  },
  {
    badge: "HEART COMBO",
    title: "하트 5종 릴레이",
    description: "손하트·볼하트·머리위하트 등 서로 다른 하트 5종 연속 발사!",
  },
  {
    badge: "MORNING CALL",
    title: "심쿵 모닝콜 멘트",
    description: "시청자 닉네임 한 명을 호명하며 달콤한 모닝콜 10초 녹음 멘트!",
  },
  {
    badge: "WINK SHOT",
    title: "카메라 윙크 3연발",
    description: "클로즈업 원샷 상태에서 좌·우·양쪽 윙크 3연발 성공하기!",
  },
  {
    badge: "DANCE 10S",
    title: "즉석 포인트 안무 10초",
    description: "랜덤 재생되는 음악에 맞춰 즉석 10초 포인트 안무 선보이기!",
  },
  {
    badge: "ACROSTIC",
    title: "시청자 닉네임 삼행시",
    description: "채팅창에서 가장 먼저 보인 시청자 닉네임으로 즉석 삼행시 짓기!",
  },
  {
    badge: "PRAISE",
    title: "옆 멤버 칭찬 3가지",
    description: "가장 가까이 있는 크루원 눈을 보며 진심 칭찬 3가지 말해주기!",
  },
  {
    badge: "DUO POSE",
    title: "지목 1인과 커플 포즈",
    description: "원하는 크루원 1명을 지목해 카메라 앞에서 5초간 커플 포즈!",
  },
  {
    badge: "STARING DUEL",
    title: "1:1 눈싸움 대결",
    description: "지목한 크루원과 눈싸움! 먼저 깜빡이는 사람이 10초 애교 수행.",
  },
  {
    badge: "RPS DUEL",
    title: "MC와 가위바위보 단판",
    description: "MC를 이기면 즉시 방어권 획득, 지면 손등 딱밤 1대!",
  },
  {
    badge: "COPYCAT",
    title: "10초 거울 모드",
    description: "지목한 크루원 1명의 표정과 동작을 10초 동안 똑같이 따라하기!",
  },
  {
    badge: "CHAT PICK",
    title: "채팅창 소원 1개 들어주기",
    description: "MC가 골라주는 건전한 채팅창 시청자 소원 1가지 즉석 수행!",
  },
  {
    badge: "SILENT 20S",
    title: "20초 묵언 리액션",
    description: "20초 동안 말 한마디 없이 표정과 몸짓으로만 리액션하기!",
  },
  {
    badge: "VOICE CHANGE",
    title: "하이톤/저음 15초 토크",
    description: "15초 동안 평소와 정반대 목소리 톤으로 자연스럽게 진행하기!",
  },
  {
    badge: "JACKPOT",
    title: "황금열쇠 대박 (방어권+점프)",
    description: "축하합니다! 천사 방어권 1회 획득 + 앞으로 1칸 추가 전진!",
    effect: { kind: "JACKPOT", value: 1 },
  },
];

export const SUDDEN_MISSIONS: Array<{ title: string; description: string }> = [
  { title: "제로투 댄스 15초", description: "카메라 정면에서 15초간 풀파워 제로투 댄스!" },
  { title: "애교 3종 세트", description: "볼하트 · 윙크 · 뿌잉뿌잉 3종 세트 연속 발사!" },
  { title: "스쿼트 15회", description: "제한시간 내에 깔끔한 자세로 스쿼트 15회!" },
  { title: "하이톤 자기소개 10초", description: "최대한 높은 하이톤으로 10초간 본인 어필하기!" },
  { title: "MC 지정 즉석 개인기", description: "MC가 정해주는 즉석 성대모사/개인기 1회!" },
  { title: "카메라 아이컨택 20초", description: "웃음 참고 카메라 정면 응시 20초 버티기!" },
  { title: "랜덤 댄스 15초", description: "BGM에 맞춰 15초간 즉흥 댄스 리액션!" },
  { title: "시그니처 포즈 5연발", description: "5초 간격으로 멋짐/큐티 포즈 5가지 연속 취하기!" },
];

export const STUDIO_FAIL_PENALTIES: Array<{ title: string; description: string }> = [
  { title: "손등 딱밤 1대", description: "MC 또는 옆 크루원에게 손등 딱밤 1대 깔끔하게 맞기!" },
  { title: "엉덩이 이름쓰기", description: "카메라 앞에서 본인 이름 3글자 엉덩이로 힘차게 쓰기!" },
  { title: "볼 꼬집고 애교 사과", description: "양볼 꼬집은 채로 카메라 보며 10초 애교 사과 멘트!" },
  { title: "코끼리코 5바퀴", description: "제자리에서 코끼리코 5바퀴 돌고 카메라 정면 포즈!" },
  { title: "15초 얼음 챌린지", description: "15초 동안 웃거나 움직이지 않고 카메라 정면 무표정 유지!" },
  { title: "MC 지정 즉석 벌칙", description: "MC가 정해주는 스튜디오 즉석 리액션 벌칙 1회 수행!" },
  { title: "10초 카메라 윙크 릴레이", description: "클로즈업 원샷에서 좌·우 윙크 연속 5회 성공하기!" },
  { title: "하이톤 반성 멘트 10초", description: "최대한 높은 하이톤 목소리로 10초간 반성 멘트하기!" },
];

/**
 * 22칸 부루마불 보드 (좌하단 #00 출발 → 시계 방향)
 * - 하단 5칸: #00(출발) · #21 · #20 · #19 · #18(월드투어)
 * - 좌측 6칸: #01 ~ #06 (아래→위)
 * - 상단 5칸: #07(감옥) · #08 · #09 · #10 · #11(행운의 찬스카드)
 * - 우측 6칸: #12 ~ #17 (위→아래)
 */
export const DEFAULT_BOARD: BoardTile[] = [
  { id: 0, title: "출발", type: "START", imageUrl: "/marble/tiles/start.svg", description: "완주 체크포인트! 통과 시 1바퀴가 추가됩니다.", defaultTimerSec: 30 },
  { id: 1, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 2, title: "돌발 미션", type: "DOUBLE_OR_NOTHING", imageUrl: "/marble/tiles/double.svg", description: "30초 안에 돌발 미션을 수행하세요! 실패 시 이전 자리로 복귀.", defenseSig: "방어 시그 1회 (PD 확인)", defaultTimerSec: 30 },
  { id: 3, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 4, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 5, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 6, title: "기여도 3배", type: "MULTIPLIER_3X", multiplier: 3, imageUrl: "/marble/tiles/mult_3x.svg", description: "시그 판매 성공 시 해당 시그 기여도 3배 획득!", defaultTimerSec: 30 },
  { id: 7, title: "감옥", type: "PRISON", imageUrl: "/marble/tiles/prison.svg", description: "감옥 수감! 탈출 시그 판매 또는 1턴 휴식 후 탈출.", defenseSig: "탈출 시그 200개", defaultTimerSec: 30 },
  { id: 8, title: "돌발 미션", type: "DOUBLE_OR_NOTHING", imageUrl: "/marble/tiles/double.svg", description: "30초 안에 돌발 미션을 수행하세요! 실패 시 이전 자리로 복귀.", defenseSig: "방어 시그 1회 (PD 확인)", defaultTimerSec: 30 },
  { id: 9, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 10, title: "기여도 2배", type: "MULTIPLIER_2X", multiplier: 2, imageUrl: "/marble/tiles/mult_2x.svg", description: "시그 판매 성공 시 해당 시그 기여도 2배 획득!", defaultTimerSec: 30 },
  { id: 11, title: "행운의 찬스카드", shortTitle: "행운의 찬스카드", type: "CHANCE", imageUrl: "/marble/tiles/chance.svg", description: "랜덤 행운의 찬스카드를 오픈합니다!", defaultTimerSec: 30 },
  { id: 12, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 13, title: "기여도 3배", type: "MULTIPLIER_3X", multiplier: 3, imageUrl: "/marble/tiles/mult_3x.svg", description: "시그 판매 성공 시 해당 시그 기여도 3배 획득!", defaultTimerSec: 30 },
  { id: 14, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 15, title: "지옥칸", type: "HELL", imageUrl: "/marble/tiles/hell.svg", description: "해당 시그 판매 실패 시 #00 출발지로 강제 이동!", defaultTimerSec: 30 },
  { id: 16, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 17, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
  { id: 18, title: "월드투어", type: "WORLD_TOUR", imageUrl: "/marble/tiles/world_tour.svg", description: "원하는 칸으로 즉시 날아갑니다!", defaultTimerSec: 30 },
  { id: 19, title: "지옥칸", type: "HELL", imageUrl: "/marble/tiles/hell.svg", description: "해당 시그 판매 실패 시 #00 출발지로 강제 이동!", defaultTimerSec: 30 },
  { id: 20, title: "기여도 2배", type: "MULTIPLIER_2X", multiplier: 2, imageUrl: "/marble/tiles/mult_2x.svg", description: "시그 판매 성공 시 해당 시그 기여도 2배 획득!", defaultTimerSec: 30 },
  { id: 21, title: "시그칸", type: "SIG_MYSTERY", description: "오픈된 시그를 제한시간 내에 판매하세요!", defaultTimerSec: 30 },
];

export const DEFAULT_CREW: CrewMember[] = [
  { id: "crew-1", name: "크루 A", avatarUrl: "", color: "#38bdf8", position: 0, laps: 0 },
  { id: "crew-2", name: "크루 B", avatarUrl: "", color: "#f472b6", position: 0, laps: 0 },
  { id: "crew-3", name: "크루 C", avatarUrl: "", color: "#a78bfa", position: 0, laps: 0 },
];

export const INITIAL_GAME_STATE: GameState = {
  board: DEFAULT_BOARD,
  crew: DEFAULT_CREW,
  currentTurnIndex: 0,
  phase: "IDLE",
  diceValue: null,
  dicePair: null,
  movingPath: [],
  previousPosition: 0,
  activeTileIndex: null,
  openedSig: null,
  statusBanner: null,
  timerSeconds: 30,
  timerDurationSeconds: 30,
  timerRunning: false,
  timerLastTickAt: null,
  resultType: null,
  gameTitle: "🎲 부루마불 ✈️",
  raceRuleText: "2바퀴 완주하는 1등은 바로 퇴근?!",
  subRuleText: "2등은 기여도 +100",
  targetLaps: 2,
  noticeText: "",
  safeMargin: { top: 0, bottom: 0 },
  boardTheme: "classicGlass",
  sfxMuted: false,
  sfxVolume: 0.8,
  revision: 1,
  updatedAt: Date.now(),
};

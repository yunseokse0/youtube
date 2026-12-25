export interface DonationWebhookPayload {
  donationId: string; // 중복 방지용 고유 ID (필수)
  donorName: string; // 후원자 닉네임 (오버레이 연출용)
  targetPlayerId?: string; // 특정 크루원 지정 후원 시 (선택)
  sigCode: string; // 시그 코드 또는 시그명 (예: "SIG_1004", "SIG_DICE")
  amount: number; // 후원 금액/개수
  timestamp: number;
}

export type TriggerAction = "ROLL_DICE" | "GOLDEN_DICE" | "DEFENSE" | "ESCAPE_ISLAND";

export interface SigRule {
  sigCode: string; // 매칭할 시그 코드
  action: TriggerAction;
  label: string; // 어드민 표시명 (예: "1004 방어 시그")
  price?: number; // 방어/시그 개수
}

export interface QueuedRoll {
  donationId: string;
  donorName: string;
  targetPlayerId?: string;
  action: "ROLL_DICE" | "GOLDEN_DICE";
  createdAt: number;
}

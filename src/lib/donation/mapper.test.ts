import { describe, expect, it } from "vitest";
import {
  extractSeparatedDonorAndMember,
  mapToMember,
  pickDefaultToonationMember,
  pickTopRankedDonationMember,
} from "./mapper";
import type { DonationEvent } from "./types";
import type { Member } from "@/types";

const members: Member[] = [
  { id: "m1", name: "피자", account: 0, toon: 0, contribution: 0 },
  { id: "m2", name: "문형배", account: 0, toon: 0, contribution: 0 },
];

const operatingMember: Member = {
  id: "op",
  name: "운영비",
  account: 0,
  toon: 0,
  contribution: 0,
  operating: true,
};

describe("mapToMember", () => {
  it("matches member by playerName from message", () => {
    const event: DonationEvent = {
      id: "t1",
      provider: "toonation",
      externalId: "e1",
      donorName: "배지은",
      playerName: "피자",
      amount: 1000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, members);
    expect(mapped.memberId).toBe("m1");
    expect(mapped.donorName).toBe("배지은");
  });

  it("auto-assigns the representative (not rank-1) when the donor has no member hint", () => {
    const event: DonationEvent = {
      id: "t2",
      provider: "toonation",
      externalId: "e2",
      donorName: "배지은",
      amount: 2000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(
      event,
      [
        { id: "rep", name: "대표님", account: 0, toon: 0, contribution: 0 },
        { id: "m1", name: "피자", account: 1000, toon: 0, contribution: 1000 },
        { id: "m2", name: "문형배", account: 9000, toon: 0, contribution: 9000 },
      ],
      [],
      { autoAssignToonPlayer: true, memberPositions: { rep: "대표" } }
    );
    expect(mapped.memberId).toBe("rep");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it.each(["준이_문형배", "준이 _ 문형배", "준이-문형배", "준이/문형배"])(
    "matches the member after a separator in the depositor name (%s) before the auto-assign member",
    (donorName) => {
      const event: DonationEvent = {
        id: `bank:sms:${donorName}`,
        provider: "bank",
        externalId: donorName,
        donorName,
        amount: 11_900,
        at: new Date().toISOString(),
        status: "queued",
        target: "account",
      };
      const mapped = mapToMember(event, [operatingMember, ...members], [], {
        autoAssignToonPlayer: true,
        preferredAutoAssignMemberId: "m1",
      });
      expect(mapped.memberId).toBe("m2");
      expect(mapped.memberAutoAssigned).toBeUndefined();
    }
  );

  it("prefers the representative over the operating member when both exist", () => {
    const event: DonationEvent = {
      id: "t-rep-over-op",
      provider: "toonation",
      externalId: "e-rep-over-op",
      donorName: "익명",
      amount: 3000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(
      event,
      [
        operatingMember,
        { id: "rep", name: "대표님", account: 0, toon: 0, contribution: 0 },
        { id: "m1", name: "피자", account: 9000, toon: 0, contribution: 9000 },
      ],
      [],
      { autoAssignToonPlayer: true, memberPositions: { rep: "대표" } }
    );
    expect(mapped.memberId).toBe("rep");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("auto-assigns operating (not rank-1) when account has no player hint", () => {
    const event: DonationEvent = {
      id: "t3",
      provider: "toonation",
      externalId: "e3",
      donorName: "햇님",
      amount: 3000,
      at: new Date().toISOString(),
      status: "queued",
      target: "account",
    };
    const mapped = mapToMember(
      event,
      [
        operatingMember,
        { id: "m1", name: "피자", account: 5000, toon: 0, contribution: 5000 },
        { id: "m2", name: "문형배", account: 1000, toon: 0, contribution: 1000 },
      ],
      [],
      { autoAssignToonPlayer: true }
    );
    expect(mapped.memberId).toBe("op");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("falls back to treasury when no representative or operating member", () => {
    const treasury: Member = {
      id: "tr",
      name: "국고",
      account: 0,
      toon: 0,
      contribution: 0,
    };
    const team: Member[] = [
      treasury,
      { id: "m1", name: "피자", account: 1000, toon: 0, contribution: 1000 },
      { id: "m2", name: "문형배", account: 5000, toon: 0, contribution: 5000 },
    ];
    const event: DonationEvent = {
      id: "t13",
      provider: "toonation",
      externalId: "e13",
      donorName: "익명",
      amount: 4000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team, [], { autoAssignToonPlayer: true });
    expect(mapped.memberId).toBe("tr");
    expect(mapped.memberAutoAssigned).toBe(true);
    expect(mapped.status).toBe("processed");
  });

  it("uses the chosen member when the message does not name anyone", () => {
    const event: DonationEvent = {
      id: "t13b",
      provider: "toonation",
      externalId: "e13b",
      donorName: "익명",
      message: "그냥 응원합니다",
      amount: 4000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const team: Member[] = [
      { id: "m1", name: "피자", account: 1000, toon: 0, contribution: 1000 },
      { id: "m2", name: "문형배", account: 5000, toon: 0, contribution: 5000 },
    ];
    const mapped = mapToMember(event, team, [], {
      autoAssignToonPlayer: true,
      preferredAutoAssignMemberId: "m1",
    });
    expect(mapped.memberId).toBe("m1");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("keeps a message name match ahead of the chosen auto member", () => {
    const event: DonationEvent = {
      id: "t13c",
      provider: "toonation",
      externalId: "e13c",
      donorName: "익명",
      message: "문형배 화이팅",
      amount: 4000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const team: Member[] = [
      { id: "m1", name: "피자", account: 1000, toon: 0, contribution: 1000 },
      { id: "m2", name: "문형배", account: 5000, toon: 0, contribution: 5000 },
    ];
    const mapped = mapToMember(event, team, [], {
      autoAssignToonPlayer: true,
      preferredAutoAssignMemberId: "m1",
    });
    expect(mapped.memberId).toBe("m2");
    expect(mapped.memberAutoAssigned).toBeUndefined();
  });

  it("falls back to operating when player hint does not match any member", () => {
    const event: DonationEvent = {
      id: "t4",
      provider: "toonation",
      externalId: "e4",
      donorName: "햇님",
      playerName: "없는이름",
      amount: 4000,
      at: new Date().toISOString(),
      status: "queued",
      target: "account",
    };
    const mapped = mapToMember(
      event,
      [
        operatingMember,
        { id: "m1", name: "피자", account: 1000, toon: 0, contribution: 1000 },
        { id: "m2", name: "문형배", account: 8000, toon: 0, contribution: 8000 },
      ],
      [],
      { autoAssignToonPlayer: true }
    );
    expect(mapped.status).toBe("processed");
    expect(mapped.memberId).toBe("op");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("falls back to operating when toon player hint does not match any member", () => {
    const event: DonationEvent = {
      id: "t4b",
      provider: "toonation",
      externalId: "e4b",
      donorName: "후원자",
      playerName: "없는이름",
      amount: 4000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(
      event,
      [
        operatingMember,
        { id: "m1", name: "피자", account: 2000, toon: 0, contribution: 2000 },
        { id: "m2", name: "문형배", account: 500, toon: 0, contribution: 500 },
      ],
      [],
      { autoAssignToonPlayer: true }
    );
    expect(mapped.status).toBe("processed");
    expect(mapped.memberId).toBe("op");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("falls back to operating when only operating member exists", () => {
    const event: DonationEvent = {
      id: "t-op-only",
      provider: "toonation",
      externalId: "e-op",
      donorName: "익명",
      amount: 1000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, [operatingMember], [], { autoAssignToonPlayer: true });
    expect(mapped.memberId).toBe("op");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("stays unmatched (no rank-1 auto-assign) when no representative/operating/treasury exists", () => {
    const event: DonationEvent = {
      id: "t4c",
      provider: "toonation",
      externalId: "e4c",
      donorName: "햇님",
      playerName: "없는이름",
      amount: 4000,
      at: new Date().toISOString(),
      status: "queued",
      target: "account",
    };
    const mapped = mapToMember(event, members, [], { autoAssignToonPlayer: true });
    expect(mapped.status).toBe("unmatched");
    expect(mapped.memberId).toBeUndefined();
  });

  it("returns unmatched when roster is empty", () => {
    const event: DonationEvent = {
      id: "t4d",
      provider: "toonation",
      externalId: "e4d",
      donorName: "햇님",
      amount: 1000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, [], [], { autoAssignToonPlayer: true });
    expect(mapped.status).toBe("unmatched");
    expect(mapped.memberId).toBeUndefined();
  });

  it("fuzzy-matches honorific playerName (피자님 → 피자)", () => {
    const event: DonationEvent = {
      id: "t5",
      provider: "toonation",
      externalId: "e5",
      donorName: "배지은",
      playerName: "피자님",
      amount: 5000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, members);
    expect(mapped.memberId).toBe("m1");
    expect(mapped.memberAutoAssigned).toBeUndefined();
  });

  it("matches short suffix playerName (태호 → BT태호)", () => {
    const team: Member[] = [
      { id: "m1", name: "BT태호", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "홍쓰", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t9",
      provider: "toonation",
      externalId: "e9",
      donorName: "익명",
      playerName: "태호",
      amount: 10000,
      at: new Date().toISOString(),
      status: "queued",
      target: "account",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m1");
  });

  it("fuzzy-matches near playerName", () => {
    const team: Member[] = [
      { id: "m1", name: "피자", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "문형배배", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t6",
      provider: "toonation",
      externalId: "e6",
      donorName: "후원자",
      playerName: "문형배현",
      amount: 6000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m2");
  });

  it("matches member name from later message token", () => {
    const event: DonationEvent = {
      id: "t7",
      provider: "toonation",
      externalId: "e7",
      donorName: "배지은",
      playerName: "",
      message: "시그 문형배",
      amount: 7000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, members);
    expect(mapped.memberId).toBe("m2");
  });

  it("matches member when message contains attached name pattern", () => {
    const event: DonationEvent = {
      id: "t7b",
      provider: "toonation",
      externalId: "e7b",
      donorName: "배지은",
      playerName: "",
      message: "오늘은BT태호(응원)갑니다",
      amount: 7100,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const team: Member[] = [
      { id: "m1", name: "피자", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "BT태호", account: 0, toon: 0, contribution: 0 },
    ];
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m2");
  });

  it("matches realName when display name differs", () => {
    const withReal: Member[] = [
      ...members,
      { id: "m3", name: "별명", realName: "홍길동", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t8",
      provider: "toonation",
      externalId: "e8",
      donorName: "후원",
      playerName: "홍길동",
      amount: 8000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, withReal);
    expect(mapped.memberId).toBe("m3");
  });

  it("matches member by donorName when player and message are empty", () => {
    const event: DonationEvent = {
      id: "t10",
      provider: "toonation",
      externalId: "e10",
      donorName: "피자님",
      amount: 10000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, members);
    expect(mapped.memberId).toBe("m1");
    expect(mapped.status).toBe("processed");
  });

  it("fuzzy-matches hangul similar playerName (지히 → 자하)", () => {
    const team: Member[] = [
      { id: "m-jaha", name: "자하", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "피자", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t-jahi",
      provider: "toonation",
      externalId: "e-jahi",
      donorName: "Y 철수",
      playerName: "지히",
      message: "익명 지히",
      amount: 10000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m-jaha");
    expect(mapped.status).toBe("processed");
  });

  it("auto-applies relaxed fuzzy match when strict match fails", () => {
    const team: Member[] = [
      { id: "m-long", name: "abcdfg", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t11",
      provider: "toonation",
      externalId: "e11",
      donorName: "익명",
      playerName: "abcdef",
      amount: 11000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m-long");
    expect(mapped.memberFuzzyMatched).toBe(true);
    expect(mapped.status).toBe("processed");
  });

  it("fuzzy-matches donor alias on relaxed auto-apply", () => {
    const event: DonationEvent = {
      id: "t12",
      provider: "toonation",
      externalId: "e12",
      donorName: "익명",
      playerName: "abcdef",
      amount: 12000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, members, [{ alias: "abcdfg", memberId: "m1" }]);
    expect(mapped.memberId).toBe("m1");
    expect(mapped.memberFuzzyMatched).toBe(true);
  });

  it("fuzzy-matches one-char typo playerName (홍스 → 홍쓰)", () => {
    const team: Member[] = [
      { id: "m-hong", name: "홍쓰", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "BT태호", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t-typo",
      provider: "toonation",
      externalId: "e-typo",
      donorName: "Y 철수",
      playerName: "홍스",
      message: "익명 홍스",
      amount: 10000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m-hong");
    expect(mapped.memberFuzzyMatched).toBe(true);
    expect(mapped.status).toBe("processed");
  });

  it("fuzzy-matches typo in compact message without spaces", () => {
    const team: Member[] = [
      { id: "m-hong", name: "홍쓰", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t-compact",
      provider: "toonation",
      externalId: "e-compact",
      donorName: "시청자",
      playerName: "",
      message: "응원홍스화이팅",
      amount: 5000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m-hong");
    expect(mapped.memberFuzzyMatched).toBe(true);
  });

  it("partial-matches short suffix in message (비서 → 연비서)", () => {
    const team: Member[] = [
      { id: "m-yeon", name: "연비서", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "BT태호", account: 0, toon: 0, contribution: 0 },
    ];
    const event: DonationEvent = {
      id: "t-biseo",
      provider: "toonation",
      externalId: "e-biseo",
      donorName: "Y 철수",
      playerName: "비서",
      message: "익명 비서",
      amount: 100000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(event, team);
    expect(mapped.memberId).toBe("m-yeon");
    expect(mapped.status).toBe("processed");
  });
  it("auto-assigns operating for 1000won when donor/member names are empty-ish", () => {
    const event: DonationEvent = {
      id: "t-empty-1k",
      provider: "toonation",
      externalId: "e-empty-1k",
      donorName: "Unknown",
      amount: 1000,
      message: "후원 테스트 입니다.",
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(
      event,
      [
        { id: "op", name: "운영비", account: 0, toon: 0, contribution: 0, operating: true },
        { id: "m1", name: "지키", account: 200000, toon: 0, contribution: 200000 },
        { id: "m2", name: "333", account: 0, toon: 0, contribution: 0 },
        { id: "m3", name: "444", account: 150000, toon: 0, contribution: 150000 },
      ],
      [],
      { autoAssignToonPlayer: true }
    );
    expect(mapped.memberId).toBe("op");
    expect(mapped.memberAutoAssigned).toBe(true);
  });

  it("stays unmatched for 1000won when no representative/operating/treasury member", () => {
    const event: DonationEvent = {
      id: "t-empty-1k-no-op",
      provider: "toonation",
      externalId: "e-empty-1k-no-op",
      donorName: "Unknown",
      amount: 1000,
      message: "후원 테스트 입니다.",
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
    };
    const mapped = mapToMember(
      event,
      [
        { id: "m1", name: "지키", account: 200000, toon: 0, contribution: 200000 },
        { id: "m2", name: "333", account: 0, toon: 0, contribution: 0 },
        { id: "m3", name: "444", account: 150000, toon: 0, contribution: 150000 },
      ],
      [],
      { autoAssignToonPlayer: true }
    );
    expect(mapped.status).toBe("unmatched");
    expect(mapped.memberId).toBeUndefined();
  });
});

describe("pickTopRankedDonationMember", () => {
  it("picks highest donation member excluding operating and representative", () => {
    const picked = pickTopRankedDonationMember(
      [
        operatingMember,
        { id: "rep", name: "대표님", account: 0, toon: 0, contribution: 0 },
        { id: "m1", name: "피자", account: 1000, toon: 0, contribution: 1000 },
        { id: "m2", name: "문형배", account: 9000, toon: 0, contribution: 9000 },
      ],
      { rep: "대표" }
    );
    expect(picked?.id).toBe("m2");
  });
});

describe("pickDefaultToonationMember", () => {
  it("prefers operating member", () => {
    const picked = pickDefaultToonationMember([
      { id: "m1", name: "피자", account: 0, toon: 0, contribution: 0 },
      operatingMember,
    ]);
    expect(picked?.id).toBe("op");
  });

  it("falls back to representative when no operating member", () => {
    const picked = pickDefaultToonationMember(members, {
      memberPositions: { m2: "대표" },
    });
    expect(picked?.id).toBe("m2");
  });

  it("falls back to national treasury when no operating or representative", () => {
    const picked = pickDefaultToonationMember([
      { id: "m1", name: "피자", account: 0, toon: 0, contribution: 0 },
      { id: "treasury", name: "국고", account: 0, toon: 0, contribution: 0 },
    ]);
    expect(picked?.id).toBe("treasury");
  });

  it("returns undefined when no operating, representative, or treasury", () => {
    expect(pickDefaultToonationMember(members)).toBeUndefined();
  });
});

describe("extractSeparatedDonorAndMember & mapToMember automatic donor/member separation", () => {
  const broadcastMembers: Member[] = [
    { id: "m1", name: "자키", account: 0, toon: 0, contribution: 0 },
    { id: "m2", name: "열음", account: 0, toon: 0, contribution: 0 },
    { id: "m3", name: "수린", account: 0, toon: 0, contribution: 0 },
  ];

  it("extracts member and cleans donor name from space delimiter: '댕기 수린'", () => {
    const res = extractSeparatedDonorAndMember("댕기 수린", broadcastMembers);
    expect(res).not.toBeNull();
    expect(res?.cleanDonorName).toBe("댕기");
    expect(res?.member.id).toBe("m3");
    expect(res?.member.name).toBe("수린");
  });

  it("extracts member and cleans donor name from multi-word prefix: '대구 댕기 수린'", () => {
    const res = extractSeparatedDonorAndMember("대구 댕기 수린", broadcastMembers);
    expect(res).not.toBeNull();
    expect(res?.cleanDonorName).toBe("대구 댕기");
    expect(res?.member.name).toBe("수린");
  });

  it("extracts member from symbols delimiter: '댕기_수린', '댕기-수린', '댕기/수린'", () => {
    expect(extractSeparatedDonorAndMember("댕기_수린", broadcastMembers)?.cleanDonorName).toBe("댕기");
    expect(extractSeparatedDonorAndMember("댕기_수린", broadcastMembers)?.member.name).toBe("수린");
    expect(extractSeparatedDonorAndMember("댕기-수린", broadcastMembers)?.cleanDonorName).toBe("댕기");
    expect(extractSeparatedDonorAndMember("댕기/수린", broadcastMembers)?.cleanDonorName).toBe("댕기");
    expect(extractSeparatedDonorAndMember("댕기->수린", broadcastMembers)?.cleanDonorName).toBe("댕기");
    expect(extractSeparatedDonorAndMember("댕기@수린", broadcastMembers)?.cleanDonorName).toBe("댕기");
  });

  it("extracts member from bracket formats: '댕기(수린)', '[수린] 댕기'", () => {
    expect(extractSeparatedDonorAndMember("댕기(수린)", broadcastMembers)?.cleanDonorName).toBe("댕기");
    expect(extractSeparatedDonorAndMember("댕기(수린)", broadcastMembers)?.member.name).toBe("수린");
    expect(extractSeparatedDonorAndMember("[수린] 댕기", broadcastMembers)?.cleanDonorName).toBe("댕기");
    expect(extractSeparatedDonorAndMember("[수린] 댕기", broadcastMembers)?.member.name).toBe("수린");
  });

  it("does not split single word without delimiters: '수린바라기', '수린'", () => {
    expect(extractSeparatedDonorAndMember("수린바라기", broadcastMembers)).toBeNull();
    expect(extractSeparatedDonorAndMember("수린", broadcastMembers)).toBeNull();
  });

  it("mapToMember: '댕기 수린' with empty message sets donorName='댕기', memberId='m3', and message='수린'", () => {
    const event: DonationEvent = {
      id: "toon-1",
      provider: "toonation",
      externalId: "ext-1",
      donorName: "댕기 수린",
      amount: 160000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
      message: "",
    };

    const mapped = mapToMember(event, broadcastMembers);
    expect(mapped.memberId).toBe("m3");
    expect(mapped.donorName).toBe("댕기");
    expect(mapped.displayName).toBe("댕기");
    expect(mapped.playerName).toBe("수린");
    expect(mapped.message).toBe("수린");
    expect(mapped.status).toBe("processed");
  });

  it("mapToMember: '댕기 수린' with existing message preserves user message", () => {
    const event: DonationEvent = {
      id: "toon-2",
      provider: "toonation",
      externalId: "ext-2",
      donorName: "댕기 수린",
      amount: 170000,
      at: new Date().toISOString(),
      status: "queued",
      target: "toon",
      message: "수린이 힘내라!",
    };

    const mapped = mapToMember(event, broadcastMembers);
    expect(mapped.memberId).toBe("m3");
    expect(mapped.donorName).toBe("댕기");
    expect(mapped.displayName).toBe("댕기");
    expect(mapped.message).toBe("수린이 힘내라!");
    expect(mapped.status).toBe("processed");
  });

  it("12-member roster: general cheering messages fall back to preferred auto-assign instead of 2-char substring false matches", () => {
    const twelveMembers: Member[] = [
      { id: "m1", name: "자키", account: 0, toon: 0, contribution: 0 },
      { id: "m2", name: "제킹", account: 0, toon: 0, contribution: 0 },
      { id: "m3", name: "수린", account: 0, toon: 0, contribution: 0 },
      { id: "m4", name: "지나", account: 0, toon: 0, contribution: 0 },
      { id: "m5", name: "태호", account: 0, toon: 0, contribution: 0 },
      { id: "m6", name: "연비서", account: 0, toon: 0, contribution: 0 },
      { id: "m7", name: "홍쓰", account: 0, toon: 0, contribution: 0 },
      { id: "m8", name: "하린", account: 0, toon: 0, contribution: 0 },
      { id: "m9", name: "유나", account: 0, toon: 0, contribution: 0 },
      { id: "m10", name: "채원", account: 0, toon: 0, contribution: 0 },
      { id: "m11", name: "서아", account: 0, toon: 0, contribution: 0 },
      { id: "op", name: "운영비", account: 0, toon: 0, contribution: 0, operating: true },
    ];
    const cheeringMessages = ["아자아자 화이팅", "오늘도 화이팅", "오늘도 좋은 방송 감사합니다"];
    for (const message of cheeringMessages) {
      const mapped = mapToMember(
        {
          id: `t-${message}`,
          provider: "toonation",
          externalId: `e-${message}`,
          donorName: "열혈팬",
          amount: 50_000,
          message,
          at: new Date().toISOString(),
          target: "toon",
          status: "queued",
        },
        twelveMembers,
        [],
        {
          autoAssignToonPlayer: true,
          memberPositions: { m1: "대표" },
          preferredAutoAssignMemberId: "m11",
        }
      );
      expect(mapped.memberId).toBe("m11");
      expect(mapped.memberAutoAssigned).toBe(true);
    }

    // 공백 없는 오타("응원홍스화이팅")는 여전히 정상 매칭
    const compactTypo = mapToMember(
      {
        id: "t-compact-12",
        provider: "toonation",
        externalId: "e-compact-12",
        donorName: "시청자",
        amount: 10_000,
        message: "응원홍스화이팅",
        at: new Date().toISOString(),
        target: "toon",
        status: "queued",
      },
      twelveMembers,
      [],
      { autoAssignToonPlayer: true, preferredAutoAssignMemberId: "m11" }
    );
    expect(compactTypo.memberId).toBe("m7");
    expect(compactTypo.memberFuzzyMatched).toBe(true);
    expect(compactTypo.memberAutoAssigned).toBeUndefined();
  });

  it("3글자 멤버명('서유하')의 성을 뺀 2글자('유하')가 로스터에서 유일하면 '스킹유하'와 메시지 '유하야'를 서유하로 매칭한다", () => {
    const roster: Member[] = [
      { id: "m_jaki", name: "자키", account: 0, toon: 0, contribution: 0 },
      { id: "m_jina", name: "진아", account: 0, toon: 0, contribution: 0 },
      { id: "m_surin", name: "수린", account: 0, toon: 0, contribution: 0 },
      { id: "m_yuha", name: "서유하", account: 0, toon: 0, contribution: 0 },
    ];

    const mappedDonor = mapToMember(
      {
        id: "bank:din:yuha-1",
        provider: "bank",
        externalId: "yuha-1",
        donorName: "스킹유하",
        amount: 74_000,
        message: "",
        at: new Date().toISOString(),
        target: "account",
        status: "queued",
      },
      roster,
      [],
      { autoAssignToonPlayer: true, preferredAutoAssignMemberId: "m_jaki" }
    );
    expect(mappedDonor.memberId).toBe("m_yuha");
    expect(mappedDonor.memberAutoAssigned).toBeUndefined();

    const mappedMsg = mapToMember(
      {
        id: "toon:yuha-2",
        provider: "toonation",
        externalId: "yuha-2",
        donorName: "시청자",
        amount: 10_000,
        message: "유하야 화이팅",
        at: new Date().toISOString(),
        target: "toon",
        status: "queued",
      },
      roster,
      [],
      { autoAssignToonPlayer: true, preferredAutoAssignMemberId: "m_jaki" }
    );
    expect(mappedMsg.memberId).toBe("m_yuha");
    expect(mappedMsg.memberAutoAssigned).toBeUndefined();

    // 동명 2글자 접미사('서유하', '김유하')가 겹치면 임의 매칭하지 않는다
    const ambiguousRoster: Member[] = [
      ...roster,
      { id: "m_yuha2", name: "김유하", account: 0, toon: 0, contribution: 0 },
    ];
    const ambiguous = mapToMember(
      {
        id: "bank:din:yuha-3",
        provider: "bank",
        externalId: "yuha-3",
        donorName: "스킹유하",
        amount: 54_000,
        message: "",
        at: new Date().toISOString(),
        target: "account",
        status: "queued",
      },
      ambiguousRoster,
      [],
      { autoAssignToonPlayer: true, preferredAutoAssignMemberId: "m_jaki" }
    );
    expect(ambiguous.memberId).toBe("m_jaki");
    expect(ambiguous.memberAutoAssigned).toBe(true);
  });
});

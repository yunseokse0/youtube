# DESIGN.md — DIN Studio 엑셀 방송 시스템 (Linear Dark Craft)

> Based on **`linear.app/DESIGN.md`** from [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md), adapted for **DIN Studio** (live broadcast control room + transparent OBS overlays).

---

## 1. Visual Philosophy & Surface Split

이 프로젝트는 **두 가지 완전히 다른 실행 환경**을 가집니다. 스타일 수정 시 두 영역을 반드시 분리합니다.

| 영역 | 경로 | 원칙 |
| :--- | :--- | :--- |
| **어드민 / 백오피스 / 멤버 입력** | `/admin/*`, `/nansa-day/*` | **Linear Dark Craft** — 차분한 다크 차콜 캔버스, 정밀한 1px hairline 보더, 절제된 인디고-라벤더(`#5e6ad2`) 포커스/액션 |
| **OBS 투명 오버레이** | `/overlay/*` | `bg-transparent`, `pointer-events-none`, `select-none`, 고대비 텍스트 외곽선(`text-shadow`) 필수 |

---

## 2. Linear Color Tokens

### Canvas & Surfaces
- `--linear-bg-deep`: `#010102` (최심층 배경)
- `--linear-bg-canvas`: `#08090a` (기본 앱 캔버스)
- `--linear-bg-surface`: `#0f1011` (기본 패널 / 사이드바)
- `--linear-bg-elevated`: `#141516` (카드 / 팝업 / 툴바)
- `--linear-bg-hover`: `#191a1b` (호버 / 선택 보조 표면)

### Hairlines & Borders
- `--linear-border-subtle`: `#23252a` (기본 패널/테이블 구분선)
- `--linear-border-default`: `#34343a` (입력창/버튼 보더)
- `--linear-border-strong`: `#3e3e44` (호버/활성 경계선)

### Ink / Text Hierarchy
- `--linear-text-primary`: `#f7f8f8` (제목, 핵심 숫자, 활성 메뉴)
- `--linear-text-secondary`: `#d0d6e0` (본문, 데이터 행)
- `--linear-text-muted`: `#8a8f98` (보조 설명, 라벨)
- `--linear-text-tertiary`: `#62666d` (비활성/힌트)

### Brand Accent (Functional Only)
- `--linear-accent`: `#5e6ad2` (주요 CTA, 활성 상태)
- `--linear-accent-hover`: `#828fff` (호버 / 포커스 링)
- `--linear-accent-active`: `#5e69d1` (클릭 / 눌림 상태)
- **원칙**: 인디고-라벤더 포인트는 장식이 아니라 **포커스·선택·주요 액션**에만 절제해서 사용합니다.

### Broadcast Semantic Accents (Preserved)
- **상금 / ON / 완료**: Emerald `#34d399`
- **벌금 / 삭제 / 경고**: Rose `#fb7185`
- **주의 / 대기 / 강조**: Amber `#fbbf24`
- **시그대전 팀**: `A팀` Blue `#60a5fa` · `B팀` Rose `#fb7185` · `C팀` Amber `#fbbf24`

---

## 3. Typography & Numeric Rules

- **Language**: 한국어 UI 기준 (`lang="ko"`). 짧은 버튼·탭·배지는 `whitespace-nowrap shrink-0`으로 세로 줄바꿈을 방지하고 `word-break: keep-all`을 적용합니다.
- **Numbers**: 금액, 총알 갯수, 순위, 점수, 타이머는 반드시 `tabular-nums`를 사용해 실시간 갱신 시 열 폭 흔들림을 방지합니다.
- **Overlay Readability**: OBS 투명 오버레이 텍스트에는 `-webkit-text-stroke` 대신 `buildBroadcastTextOutlineShadowCss`(blur 없는 섀도우 링)를 사용합니다.
- **Bullet Count Contrast**: 난사데이 상황표의 `총알갯수`는 배경 테마와 무관하게 흰색(`#ffffff`)으로 고정합니다.

---

## 4. Component & Layout Rules

- **Panels / Cards**: 무거운 드롭 섀도우 대신 `#0f1011`/`#141516` 배경과 `1px solid #23252a` hairline 보더로 계층을 구분합니다.
- **Sub-tabs / Navigation**: `overflow-x-auto` 잘림 대신 `flex-wrap` + `whitespace-nowrap shrink-0`으로 `1280×800` 및 모바일에서도 모든 탭이 온전히 보이도록 합니다.
- **Forms / Inputs**: 어두운 표면 + `1px solid #34343a` + `:focus-visible` 시 `#828fff` 선명한 2px 링.
- **Scrollable Popups**: 길이가 긴 백오피스 팝업 패널은 `md:h-full md:overflow-y-auto`로 내부 스크롤을 보장합니다.
- **Data Tables**: 고밀도 제브라 스트라이프 + 선택 행 좌측 2px 인디케이터 + `tabular-nums`.

---

## 5. Do / Don't Checklist

- ✅ **Do**: 새 어드민 UI는 위 Linear 토큰(`#08090a` / `#0f1011` / `#23252a` / `#f7f8f8` / `#5e6ad2`)을 사용할 것
- ✅ **Do**: 전역 CSS 보강은 반드시 `main.admin-page-root` 범위로 한정할 것
- ❌ **Don't**: `/overlay/*` 페이지에 불투명 배경, 어드민 스크롤바, 포커스 링을 전역으로 적용하지 말 것
- ❌ **Don't**: 디자인 작업 중 기존 정산·후원·난사데이·시그대전 로직과 API 계약을 변경하지 말 것

# DESIGN.md — DIN Studio 엑셀 방송 시스템

> Inspired by [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) conventions.  
> 이 문서는 AI 에이전트와 개발자가 UI를 추가·수정할 때 **일관된 시각 언어·가독성·사용성**을 유지하고, **기존 방송 오버레이 및 핵심 로직에 영향을 주지 않도록** 정의한 디자인 기준서입니다.

---

## 1. Visual Philosophy & Surface Split

이 프로젝트는 **두 가지 완전히 다른 실행 환경**을 가집니다. 스타일 수정 시 두 영역을 반드시 분리합니다.

| 영역 | 경로 | 원칙 |
| :--- | :--- | :--- |
| **어드민 / 백오피스 / 멤버 입력** | `/admin/*`, `/nansa-day/*` | 다크 스튜디오 컨트롤룸(낮은 눈 피로, 높은 정보 밀도, 명확한 포커스·스크롤·상태 구분) |
| **OBS 투명 오버레이** | `/overlay/*` | `bg-transparent`, `pointer-events-none`, `select-none`, 고대비 텍스트 외곽선(`text-shadow`) 필수 |

---

## 2. Color Tokens (Dark Studio Control)

### Canvas & Surfaces
- `--studio-bg-canvas`: `#09090b` (최하위 배경)
- `--studio-bg-surface`: `rgba(15, 20, 30, 0.72)` (기본 패널 / Glass Panel)
- `--studio-bg-elevated`: `rgba(24, 24, 27, 0.90)` (팝업 / 카드 / 모달)
- `--studio-bg-input`: `rgba(13, 17, 29, 0.78)` (입력 필드 / 셀렉트)

### Hairline Borders
- `--studio-border-subtle`: `rgba(255, 255, 255, 0.10)`
- `--studio-border-strong`: `rgba(255, 255, 255, 0.18)`
- `--studio-border-focus`: `#8b5cf6` (키보드 포커스 링 / 활성 입력)

### Brand & Semantic Accents
- **Primary Accent (Violet / Indigo)**: `#7c3aed` → `#2563eb` (주요 액션, 활성 탭, 포커스)
- **Positive / Prize (`상금`, `ON`, `완료`)**: Emerald `#34d399` (`text-emerald-300` / `bg-emerald-950/60`)
- **Danger / Penalty (`벌금`, `삭제`, `중단`)**: Rose `#fb7185` (`text-rose-400` / `bg-rose-950/60`)
- **Warning / Attention (`알림`, `대기`, `강조`)**: Amber `#fbbf24` (`text-amber-300` / `bg-amber-950/60`)
- **Info / Team A**: Blue `#60a5fa` / **Team B**: Rose `#fb7185` / **Team C**: Amber `#fbbf24`

### Text Hierarchy
- Primary: `#f8fafc` (`text-slate-50` / `#ffffff`)
- Secondary: `#cbd5e1` (`text-slate-300`)
- Muted / Helper: `#94a3b8` (`text-slate-400`) — 배경 대비 최소 `4.5:1` 유지

---

## 3. Typography & Numeric Rules

- **Language**: 한국어 UI 기준 (`lang="ko"`). 버튼·배지·탭 등 짧은 라벨은 `whitespace-nowrap shrink-0`으로 세로 줄바꿈을 방지합니다.
- **Numbers**: 금액, 총알 갯수, 순위, 점수, 타이머는 반드시 `tabular-nums`를 적용해 실시간 갱신 시 폭이 흔들리지 않게 합니다.
- **Overlay Readability**: OBS 투명 오버레이 텍스트에는 `-webkit-text-stroke` 대신 `buildBroadcastTextOutlineShadowCss`(blur 없는 섀도우 링)를 사용해 CEF 환경 뭉개짐을 방지합니다.
- **Bullet Count Contrast**: 난사데이 상황표의 `총알갯수`는 테마 배경과 무관하게 흰색(`#ffffff`)으로 고대비 출력합니다.

---

## 4. Component & Layout Rules

### Buttons
- 최소 클릭 영역 보장, 상태 변화(`hover`, `active`, `disabled`, `focus-visible`) 명확히 표현
- 위험 액션(`초기화`, `삭제`, `전체 리셋`)은 `rose/red` 계열 + 확인 모달/confirm 필수

### Forms & Popups
- 입력 요소는 다크 배경(`--studio-bg-input`) + 1px hairline border + 명확한 `focus-visible` 링
- 길이가 긴 백오피스 팝업 패널은 반드시 `md:h-full md:overflow-y-auto`로 내부 스크롤이 동작해야 합니다.

### Responsive / Mobile (`< md`)
- 헤더·하단 내비게이션 메뉴는 `flex-wrap` + `whitespace-nowrap shrink-0` 조합으로 세로 깨짐 방지
- 후원자 리스트 등 폭이 넓은 테이블은 모바일(`md:hidden`)에서 카드형 스택 레이아웃으로 전체 내용을 노출합니다.

### Data Tables (Dense Mode)
- 짝수 행 제브라 스트라이프 + 선택 행 좌측 2px 블루 인디케이터 유지
- 금액 컬럼은 `tabular-nums` + 중앙/우측 정렬로 시각적 비교가 즉시 가능하게 배치

---

## 5. Accessibility & Safety Guardrails

- **Keyboard Navigation**: `main.admin-page-root` 내 버튼·링크·입력창에 일관된 `:focus-visible` 아웃라인 제공
- **Reduced Motion**: `prefers-reduced-motion: reduce` 환경에서 불필요한 UI 전환 효과를 축소 (데이터 갱신 및 상태 반영에는 영향 없음)
- **Scroll Affordance**: 긴 어드민/팝업 영역은 어두운 톤의 커스텀 스크롤바로 스크롤 가능 여부를 시각적으로 표시

---

## 6. Do / Don't Checklist

- ✅ **Do**: 새 UI 컴포넌트는 `DESIGN.md` 토큰(표면·보더·시맨틱 색상·`tabular-nums`)을 따를 것
- ✅ **Do**: 어드민 전역 스타일 추가 시 `main.admin-page-root` 범위로 한정할 것
- ❌ **Don't**: `/overlay/*` 페이지에 불투명 배경이나 `pointer-events`를 전역으로 강제하지 말 것
- ❌ **Don't**: 기존 정산·후원·난사데이·시그대전 상태 구조나 API 계약을 디자인 작업 중 변경하지 말 것

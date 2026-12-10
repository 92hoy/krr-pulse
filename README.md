<div align="center">

# 📡 KRR Pulse

**Kafka · Redis Streams · RabbitMQ 실시간 비교 레이스 & 장애·복구 플레이그라운드**

[![Live Demo](https://img.shields.io/badge/Live_Demo-krr--pulse.hoy9209.workers.dev-10B981?style=for-the-badge&logo=cloudflareworkers&logoColor=white)](https://krr-pulse.hoy9209.workers.dev/)

![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring_Boot_4-6DB33F?logo=springboot&logoColor=white)
![Apache Kafka](https://img.shields.io/badge/Apache_Kafka-231F20?logo=apachekafka&logoColor=white)
![Redis](https://img.shields.io/badge/Redis_Streams-DC382D?logo=redis&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-FF6600?logo=rabbitmq&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?logo=cloudflareworkers&logoColor=white)

<img src="docs/race.gif" alt="KRR Pulse race demo" width="820" />

</div>

> **"동시 주문 2,000건이 몰리면, 세 메시지 브로커는 각각 어떻게 동작할까?"**
>
> 같은 부하에서 처리량(TPS) · 대기열(Lag / Pending / Queue) · 완주 시간을 한 화면에서 비교하고,
> 속도만으로는 보이지 않는 각 브로커의 설계상 강점(로그 재처리 · 초저지연 · DLQ 격리/복구)을 직접 실행해 보는 관제 대시보드입니다.

## 🎯 목적

- **같은 조건, 다른 설계** — 동일한 주문 2,000건을 세 브로커에 동시에 흘려 보내 처리 특성 차이를 눈으로 비교합니다.
- **"왜 이 브로커를 쓰는가"에 답하기** — 재처리 · 트래픽 스파이크 · 장애 격리를 세 브로커에 똑같이 걸어, 각자 어떻게 대응하는지(또는 못 하는지)를 나란히 보여 줍니다.
- **언제 열어도 동작하는 포트폴리오** — 백엔드가 꺼져 있어도 브라우저 내장 DEMO 엔진이 모든 인터랙션을 동일하게 재현합니다.

## ✨ 주요 기능

| | 기능 | 설명 |
| :-: | --- | --- |
| ⚡ | **2,000건 동시 레이스** | 세 브로커의 진행률 · 실시간 TPS · 백로그를 레인으로 비교하고, 완주 순위와 p95 지연을 집계 |
| 🐢 | **컨슈머 지연 +50ms** | 컨슈머에 처리 지연을 걸어 백로그가 쌓이고 순위가 바뀌는 과정을 관찰 |
| 📰 | **마일스톤 피드** | 2,000건 로그를 모두 그리지 않고 25 · 50 · 75% · 완주만 기록 (최대 8건, 호버 시 일시정지) |
| ⏪ | **재처리 비교** | 소비가 끝난 2,000건을 다시 요청 — Kafka는 `seek`로 전부, Redis는 보존 윈도우(MAXLEN 1,500)만큼, RabbitMQ는 ACK 후 삭제되어 0건 |
| ⚡ | **트래픽 스파이크 비교** | 10,000건 버스트의 평균 / p99 지연과, 버스트 뒤 남는 데이터(Kafka 전체 로그 · Redis MAXLEN 5,000 · RabbitMQ 0건) |
| 🛡️ | **장애 격리 & 복구 비교** | 불량 주문 50건을 RabbitMQ DLX · Kafka 재시도 토픽/DLT · Redis PEL/XCLAIM으로 격리하고, 슬라이드 패널에서 페이로드를 검사한 뒤 일괄 복구 |
| 📱 | **실험별 페이지 · 반응형** | `개요 · 실험 · 코드` 3단 내비, 실험 안에 레이스/재처리/스파이크/격리 하위 탭. 데스크톱 상단 내비 · 모바일 하단 탭바, 실행 중인 실험 표시 |
| 🧑‍💻 | **브로커별 시연 코드** | 실험에 쓰인 핵심 API를 백엔드 코드에서 추려 드롭다운으로 펼쳐 보고, 항목마다 "이럴 땐 이렇게" 실무 상황 예시 2~3개 |
| 💬 | **용어 툴팁** | TPS · p95/p99 · Lag/PEL · offset · MAXLEN · DLQ/DLX/DLT · ISOLATED 같은 용어를 누르면(데스크톱은 호버) 쉬운 설명 표시 |

<details>
<summary>📸 스크린샷</summary>

| 개요 | 모바일 |
| :-: | :-: |
| <img src="docs/overview.png" width="560" /> | <img src="docs/mobile.png" width="200" /> |

**레이스** · **재처리** · **스파이크** · **장애 격리**

![Race](docs/screenshot.png)
![Replay](docs/replay.png)
![Spike](docs/spike.png)
![Isolation](docs/isolation.png)
![DLQ drawer](docs/dlq-drawer.png)

</details>

## 🧩 동작 방식

```
            ┌──────────────── useBrokerArena (runId 필터 · 상태 집계) ────────────────┐
UI 컴포넌트 ─┤                                                                          │
            └── ArenaTransport ─┬─ LIVE : REST 명령 + SSE(/api/events) ── Spring Boot ── Kafka / Redis / RabbitMQ
                                └─ DEMO : demoSimulationEngine (브라우저 내장, 동일 이벤트 스키마)
```

- **LIVE / DEMO 듀얼 엔진** — 시작 시 `/api/health`를 확인해 백엔드가 있으면 LIVE, 없으면 DEMO로 자동 전환합니다. LIVE 스트림이 끊기면 지수 백오프로 재연결하고, 계속 실패하면 DEMO로 넘어갑니다.
- **단일 이벤트 스키마** — SSE와 DEMO 엔진이 같은 envelope(`eventId · eventType · runId · elapsedMs · payload`)를 사용합니다. → [`brokerArena.ts`](frontend/src/types/brokerArena.ts)
- **runId 필터링** — 실행마다 고유 `runId`를 발급하고 이전 실행의 잔류 이벤트를 버립니다. 재연결 시 중복 이벤트는 `eventId`로 제거합니다.

## 🛡️ 공개 배포 보안 (Cloudflare Workers Edge)

공개 사이트(`workers.dev`)는 정적 자산 응답 전에 Worker 미들웨어([`worker/index.ts`](worker/index.ts), [`worker/security.ts`](worker/security.ts))가 모든 요청을 먼저 검사합니다.

- **WAF 5개 규칙** — 허용 메서드(`GET · HEAD · OPTIONS`, AI 엔드포인트 2곳만 `POST`) 외 차단(`405`), 민감/스캔 경로(`/.env`, `/.git`, `/wp-admin`, `.php`, `.sql` 등) 차단(`403`), 빈 UA·보안 스캐너(`sqlmap`, `nikto`, `nuclei` 등) 차단(`403`), 경로 탐색·XSS·SQLi·명령어 인젝션 패턴 차단(`403`), 과도한 URL 길이(`414`)·`HTTP/1.0`·비정상 `X-Forwarded-Host` 차단
- **Rate Limiting 1개 규칙** — Workers Rate Limiting Binding(`RATE_LIMITER`)으로 클라이언트 IP당 **60초 120회** 초과 시 `429 Too Many Requests` (`Retry-After: 60`) 반환
- **보안 응답 헤더 & 관측성** — `CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` 자동 부여 및 차단 이벤트 JSON 로깅

## 🤖 AI 아키텍처 어드바이저 (Gemini)

상단 두 번째 탭(`#/ai`)에서 Cloudflare Worker가 Gemini(`@google/genai`)를 호출합니다.

| 엔드포인트 | 내용 |
|---|---|
| `POST /api/ai/recommend` | TPS · 순서 보장 · 유실 허용치 · 운영 여력 → Kafka / Redis Streams / RabbitMQ 중 1개 추천. `responseJsonSchema`로 형식 강제, 서버에서 Zod 검증, 입력 SHA-256 해시로 `caches.default`에 24시간 캐시 |
| `POST /api/ai/diagnose` | 브로커별 처리량 · P99 · Payload → 병목 진단 리포트를 SSE(`text/event-stream`)로 스트리밍 |
| `GET /api/ai/quota` | 남은 분석 횟수 |

- 모델: `PRIMARY_MODEL` 실패(429 포함) 시 `FALLBACK_MODEL`로 자동 재시도 (`worker/ai.ts` 상단 상수)
- IP당 하루 15회(LLM 호출 기준, 캐시 응답은 차감 없음), 모든 응답에 `X-RateLimit-Remaining`
- 실시간 벤치마크 결과 하단의 **현재 지표로 AI 병목 진단받기 →** 버튼이 화면 수치를 AI 탭으로 넘깁니다.

배포 전 1회: `npx wrangler secret put GEMINI_API_KEY`

## 📊 벤치마크

k6로 2,000건 주문을 50 VU가 HTTP로 인가한 실측값입니다 (2026-12-03, 4 vCPU Linux 컨테이너, 로컬 Docker 브로커).
원본 출력과 해석, 재현 방법은 [load-test/RESULTS.md](load-test/RESULTS.md)를 참고하세요.
측정 환경에 따라 수치가 달라질 수 있으며, `./load-test/run-all.sh`로 동일 조건을 재현할 수 있습니다.
DEMO 화면의 수치는 브로커별 특성을 표현한 **시뮬레이션 프로파일이며 실측값이 아닙니다.**

| 브로커 | 평균 TPS | p95 지연 (E2E) | 완주 시간 | +50ms 지연 시 |
| --- | :-: | :-: | :-: | :-: |
| Redis Streams | 1,800 | 29.4 ms | 1.11 초 | 3.35 초 |
| Apache Kafka | 1,788 | 40.9 ms | 1.12 초 | 3.46 초 |
| RabbitMQ | 1,744 | 513.2 ms | 1.15 초 | 3.73 초 |

> 이 조건에서는 HTTP 인입(지연 없음)과 컨슈머 처리량(+50ms)이 병목이라 완주 시간은 비슷하고, 브로커 차이는 주로 지연 시간에서 드러납니다.

## 🚀 로컬 실행

### 1. 프론트엔드 (DEMO 모드 — 브로커 불필요)

```bash
git clone https://github.com/92hoy/krr-pulse.git
cd krr-pulse
npm --prefix frontend ci
npm run dev            # http://localhost:5173
```

### 2. 백엔드 + 브로커 스택 (LIVE 모드)

```bash
# 루트에서 Kafka(KRaft) · Redis · RabbitMQ 실행
docker compose -f docker/docker-compose.yml up -d

# Spring Boot 4 백엔드 실행 (http://localhost:8080)
cd backend && ./gradlew bootRun
```

백엔드를 띄운 뒤 프론트엔드에 `VITE_API_BASE_URL=http://localhost:8080`을 설정하거나, 공개 사이트 주소창에 `?api=http://localhost:8080`을 붙이면 LIVE 모드로 전환됩니다. `?mode=demo`는 항상 DEMO로 고정합니다.
자세한 API 명세와 테스트 방법은 [backend/README.md](backend/README.md) · [load-test/README.md](load-test/README.md)를 참고하세요.

### 3. Worker 보안 규칙 · AI API 테스트

```bash
npm ci && npm run typecheck:worker && npm run test:worker
```

## 🗂️ 프로젝트 구조

```
krr-pulse/
├── frontend/src/
│   ├── types/brokerArena.ts            # 공통 SSE 이벤트 스키마 · UI 상태 타입
│   ├── engine/                         # DEMO 시뮬레이터 · SSE 클라이언트 · LIVE REST 명령
│   ├── hooks/useBrokerArena.ts         # 모드 감지 · runId 관리 · 이벤트 → 상태 리듀서
│   ├── pages/                          # 개요 · 실험 4종 · 코드 (해시 라우팅 #/lab/*, #/code)
│   ├── content/                        # 시연 코드 스니펫 · 상황별 예시 · 용어 사전
│   └── components/                     # 레이아웃 · 툴팁 · 레이스/재처리/스파이크/격리 UI · DLQ 드로어
├── backend/                            # Spring Boot 4 (Java 21) 프로듀서/컨슈머 · SSE 중계 → backend/README.md
├── docker/docker-compose.yml           # Kafka KRaft · Redis · RabbitMQ 로컬 스택
├── load-test/                          # k6 부하 테스트 스크립트 · 실측 결과 → load-test/RESULTS.md
├── worker/                             # Cloudflare Workers 엣지 WAF(5) · Rate Limiting(1) · 테스트
└── wrangler.jsonc                      # Cloudflare Workers 배포 · Assets · Rate Limiting 설정
```

## 🛣️ 로드맵

- [x] **Step 1** — 프론트엔드 · 공통 이벤트 스키마 · DEMO 시뮬레이션 엔진 · Cloudflare Workers 배포
- [x] **Step 2** — Docker 브로커 스택(Kafka KRaft · Redis · RabbitMQ) + Spring Boot 4 프로듀서/컨슈머 · SSE 중계
- [x] **Step 3** — k6 실측 벤치마크 및 결과 기재
- [x] **Step 4** — Cloudflare Workers 엣지 WAF 5개 규칙 · IP Rate Limiting 1개 규칙 · 보안 헤더 적용

<sub>공개 사이트는 Cloudflare Workers(무료)에서 DEMO 모드로 동작하고, 실제 브로커 스택은 비용 없이 로컬 Docker에서만 실행합니다.</sub>


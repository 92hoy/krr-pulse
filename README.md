<div align="center">

# 📡 KRR Pulse

**Kafka · Redis Streams · RabbitMQ 실시간 비교 대시보드 + 근거 검증형 LLM 아키텍처 어드바이저**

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
![Gemini](https://img.shields.io/badge/Gemini_API-8E75B2?logo=googlegemini&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?logo=zod&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![k6](https://img.shields.io/badge/k6-7D64FF?logo=k6&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?logo=githubactions&logoColor=white)

<img src="docs/race.gif" alt="KRR Pulse race demo" width="820" />

</div>

> **"동시 주문 2,000건이 몰리면, 세 메시지 브로커는 각각 어떻게 동작할까? 그리고 내 서비스엔 무엇이 맞을까?"**
>
> 같은 부하에서 처리량(TPS) · 대기열(Lag / Pending / Queue) · 완주 시간을 한 화면에서 비교하고,
> 속도만으로는 보이지 않는 각 브로커의 설계상 강점(로그 재처리 · 초저지연 · DLQ 격리/복구)을 직접 실행해 보는 관제 대시보드입니다.
> 여기에 **실측 벤치마크를 근거로만 답하도록 서버에서 검증하는 LLM 어드바이저**를 붙여, 워크로드 조건에 맞는 브로커 추천과 병목 진단을 받을 수 있습니다.

| 🔗 바로가기 | |
| --- | --- |
| 포트폴리오 소개 | **https://krr-pulse.hoy9209.workers.dev** (첫 화면 `#/` — 아키텍처 · 기술 스택 · 접속 포털) |
| 대시보드 개요 | https://krr-pulse.hoy9209.workers.dev/#/overview (백엔드 없이도 브라우저 내장 DEMO 엔진으로 모든 실험 동작) |
| AI 어드바이저 | https://krr-pulse.hoy9209.workers.dev/#/ai |
| 실측 결과 | [load-test/RESULTS.md](load-test/RESULTS.md) |

## 🎯 목적

- **같은 조건, 다른 설계** — 동일한 주문 2,000건을 세 브로커에 동시에 흘려 보내 처리 특성 차이를 눈으로 비교합니다.
- **"왜 이 브로커를 쓰는가"에 답하기** — 재처리 · 트래픽 스파이크 · 장애 격리를 세 브로커에 똑같이 걸어, 각자 어떻게 대응하는지(또는 못 하는지)를 나란히 보여 줍니다.
- **LLM을 "믿을 수 있게" 쓰기** — 모델이 그럴듯한 숫자를 지어내지 못하도록 근거 인용을 스키마로 강제하고, 서버가 수치를 데이터와 대조하며, 평가셋으로 품질을 측정합니다.
- **언제 열어도 동작하는 포트폴리오** — 백엔드가 꺼져 있어도 브라우저 내장 DEMO 엔진이 모든 인터랙션을 동일하게 재현합니다.

## ✨ 주요 기능

| | 기능 | 설명 |
| :-: | --- | --- |
| 🏠 | **포트폴리오 소개 커버 (`#/`)** | 첫 접속 시 핵심 기능 · 아키텍처 · 브랜드 아이콘 기반 기술 스택 · k6 실측 스냅샷과 `접속하기` 포털 제공 |
| 💡 | **쉽게 보기(Easy Guide) & 실무 가이드** | 전문 용어 설명을 유지하면서 상단 토글로 초급자용 비유·해설 제공, 개요 탭 전환으로 브로커별 실무 사용처 · 장단점 정리 |
| ⚡ | **2,000건 동시 레이스** | 세 브로커의 진행률 · 실시간 TPS · 백로그를 레인으로 비교하고, 완주 순위와 p95 지연을 집계 |
| 🐢 | **컨슈머 지연 +50ms** | 컨슈머에 처리 지연을 걸어 백로그가 쌓이고 순위가 바뀌는 과정을 관찰 |
| 📰 | **마일스톤 피드** | 2,000건 로그를 모두 그리지 않고 25 · 50 · 75% · 완주만 기록 (최대 8건, 호버 시 일시정지) |
| ⏪ | **재처리 비교** | 소비가 끝난 2,000건을 다시 요청 — Kafka는 `seek`로 전부, Redis는 보존 윈도우(MAXLEN 1,500)만큼, RabbitMQ는 ACK 후 삭제되어 0건 |
| ⚡ | **트래픽 스파이크 비교** | 10,000건 버스트의 평균 / p99 지연과, 버스트 뒤 남는 데이터(Kafka 전체 로그 · Redis MAXLEN 5,000 · RabbitMQ 0건) |
| 🛡️ | **장애 격리 & 복구 비교** | 불량 주문 50건을 RabbitMQ DLX · Kafka 재시도 토픽/DLT · Redis PEL/XCLAIM으로 격리하고, 슬라이드 패널에서 페이로드를 검사한 뒤 일괄 복구 |
| 📱 | **실험별 페이지 · 반응형** | `실시간 벤치마크 · AI 어드바이저` 상단 탭과 `개요 · 실험 · 코드` 내비, 실험 하위 탭. 데스크톱 상단 내비 · 모바일 하단 탭바, 실행 중인 실험 표시, 접을 수 있는 소개 영역 |
| 🧑‍💻 | **브로커별 시연 코드** | 실험에 쓰인 핵심 API를 백엔드 코드에서 추려 드롭다운으로 펼쳐 보고, 항목마다 "이럴 땐 이렇게" 실무 상황 예시 2~3개 |
| 🤖 | **AI 브로커 추천 · 자연어 상담** | 조건 폼(`POST /api/ai/recommend`: TPS · 순서 · 유실 허용치 · 운영 여력)과 대화형 상담(`POST /api/ai/consult`: 5종 시나리오 프리셋 · 추가 질문 · 0토큰 오프토픽 가드레일 · 일일 쿼터 표시)을 모두 지원. 근거 수치는 서버가 실측 표에서 채움 |
| 🩺 | **AI 병목 진단 (스트리밍)** | 레이스 · 스파이크 결과를 그대로 넘겨 SSE로 진단 리포트를 받고, 끝나면 수치 근거 검증 결과 표시 |
| 📈 | **LLM 관측성 · 평가** | 응답마다 지연 · 첫 토큰 · 토큰 수 · 캐시 · 모델 표시, Workers Logs 기록, 10문항 평가셋으로 품질 측정 |
| 🧭 | **한눈에 길찾기** | 첫 방문 시 1분 둘러보기(사이트 지도 · 화면 읽는 법 · 3분 추천 코스), AI 페이지 스크롤 스파이 섹션 내비, 실험 간 이전/다음 이동 |
| 💬 | **용어 툴팁** | TPS · p95/p99 · Lag/PEL · offset · MAXLEN · DLQ/DLX/DLT 같은 용어와 긴 설명은 ⓘ 툴팁으로(호버 · 키보드 포커스 · 탭 모두 지원) 화면은 간결하게 |

<details>
<summary>📸 스크린샷</summary>

**포트폴리오 소개 첫 화면** (`#/`)

![Intro](docs/intro.png)

| 개요 | 모바일 |
| :-: | :-: |
| <img src="docs/overview.png" width="560" /> | <img src="docs/mobile.png" width="200" /> |

**AI 아키텍처 어드바이저** (실측 근거 카드 · 근거 검증 배지 · 요청 상세, 화면 예시)

![AI advisor](docs/ai-advisor.png)

**대화형 AI 상담** (시나리오 프리셋 · 메시지 큐와 무관한 질문은 LLM 호출 없이 차단)

![AI consult](docs/ai-consult.png)
![Off-topic guard](docs/ai-consult-guard.png)

**1분 둘러보기** (사이트 지도 · 화면 읽는 법 · 추천 코스)

![Site guide](docs/site-guide.png)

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

AI 탭 ── POST /api/ai/* ── Cloudflare Worker ─ WAF · Rate Limit · IP당/전체 일일 한도 · 캐시
                                  │
                                  ├─ 프롬프트 + 실측 벤치마크 표(id 포함) ──▶ Gemini (주 모델 → 실패/근거 미달 시 재시도 → 보조 모델)
                                  ├─ JSON 스키마 + Zod 검증 · 인용 id → 실측 수치 치환
                                  ├─ 근거 검증 (숫자+단위 ↔ 실측 표 · 입력값)
                                  └─ telemetry (지연 · TTFT · 토큰 · 캐시 · 모델) → 응답 · Server-Timing · Workers Logs
```

- **LIVE / DEMO 듀얼 엔진** — 시작 시 `/api/health`를 확인해 백엔드가 있으면 LIVE, 없으면 DEMO로 자동 전환합니다. LIVE 스트림이 끊기면 지수 백오프로 재연결하고, 계속 실패하면 DEMO로 넘어갑니다.
- **단일 이벤트 스키마** — SSE와 DEMO 엔진이 같은 envelope(`eventId · eventType · runId · elapsedMs · payload`)를 사용합니다. → [`brokerArena.ts`](frontend/src/types/brokerArena.ts)
- **runId 필터링** — 실행마다 고유 `runId`를 발급하고 이전 실행의 잔류 이벤트를 버립니다. 재연결 시 중복 이벤트는 `eventId`로 제거합니다.

## 🛡️ 공개 배포 보안 (Cloudflare Workers Edge)

공개 사이트(`workers.dev`)는 정적 자산 응답 전에 Worker 미들웨어([`worker/index.ts`](worker/index.ts), [`worker/security.ts`](worker/security.ts))가 모든 요청을 먼저 검사합니다.

- **WAF 5개 규칙** — 허용 메서드(`GET · HEAD · OPTIONS`, AI 엔드포인트 3곳(`/api/ai/recommend · /api/ai/diagnose · /api/ai/consult`)만 `POST`) 외 차단(`405`), 민감/스캔 경로(`/.env`, `/.git`, `/wp-admin`, `.php`, `.sql` 등) 차단(`403`), 빈 UA·보안 스캐너(`sqlmap`, `nikto`, `nuclei` 등) 차단(`403`), 경로 탐색·XSS·SQLi·명령어 인젝션 패턴 차단(`403`), 과도한 URL 길이(`414`)·`HTTP/1.0`·비정상 `X-Forwarded-Host` 차단
- **Rate Limiting 1개 규칙** — Workers Rate Limiting Binding(`RATE_LIMITER`)으로 클라이언트 IP당 **60초 120회** 초과 시 `429 Too Many Requests` (`Retry-After: 60`) 반환
- **보안 응답 헤더 & 관측성** — `CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` 자동 부여 및 차단 이벤트 JSON 로깅

## 🤖 AI 아키텍처 어드바이저 (Gemini)

상단 두 번째 탭(`#/ai`)에서 Cloudflare Worker가 Gemini(`@google/genai`)를 호출합니다.

| 엔드포인트 | 내용 |
|---|---|
| `POST /api/ai/consult` | 자연어 워크로드 상담(대화형). [`worker/consultGuard.ts`](worker/consultGuard.ts)의 0토큰 오프토픽 사전 가드레일로 메시지큐 무관 질문을 LLM 호출 없이 차단하고, 정보가 부족하면 추가 질문(`need_info`), 충분하면 브로커 추천 + 실측 근거 카드 반환 |
| `POST /api/ai/recommend` | TPS · 순서 보장 · 유실 허용치 · 운영 여력 → Kafka / Redis Streams / RabbitMQ 중 1개 추천. `responseJsonSchema`로 형식 강제, 서버에서 Zod 검증, 입력 SHA-256 해시로 `caches.default`에 24시간 캐시 |
| `POST /api/ai/diagnose` | 브로커별 처리량 · P99 · Payload → 병목 진단 리포트를 SSE(`text/event-stream`)로 스트리밍, 같은 수치는 24시간 캐시를 같은 SSE로 재생 |
| `GET /api/ai/quota` | 남은 분석 횟수 |

**환각 방지 (근거 강제 + 검증)**

- **근거 인용 강제** — 추천 응답은 `evidence[]`에 실측 벤치마크 표([`shared/benchmarkFacts.ts`](shared/benchmarkFacts.ts), 출처 `load-test/RESULTS.md`)의 항목 id를 2개 이상 인용해야 합니다. id는 JSON 스키마 `enum` + Zod로 강제되고, **화면의 숫자는 서버가 표에서 채우므로 모델이 지어낼 수 없습니다.**
- **수치 검증** — [`worker/grounding.ts`](worker/grounding.ts)가 답변 속 "숫자 + 단위"(TPS · ms · 초 · 건 · %)를 모두 뽑아 모델에 준 데이터(실측 표 · 사용자 입력 · 그 차이)와 대조합니다. 코드 표기(`` `acks=all` ``)는 제안값이라 제외합니다.
- **거부 · 재생성** — 근거 없는 수치가 나오면 한 번 재생성하고, 그래도 남으면 경고 배지와 함께 보여 주되 캐시에 넣지 않습니다. 진단 스트림은 끝난 뒤 `grounding` 이벤트로 검증 결과를 보냅니다.

**관측성** — 요청마다 `telemetry`(Worker 총 지연 · LLM 대기 · 첫 토큰 TTFT · 입력/출력 토큰 · 캐시 HIT/MISS · 모델 · 폴백 시도)를 응답과 `Server-Timing` 헤더로 돌려주고, UI 결과 하단에 한 줄로 표시하며, Workers Logs에 `ai_call` JSON 한 줄로 남깁니다.

**평가셋** — [`eval/cases.ts`](eval/cases.ts)의 10문항(추천 6 · 진단 4, 대화형 상담은 미포함)을 속성 기반으로 채점합니다: 기대 브로커, 실측 근거 2개+, 근거 검증 통과, 브로커에 맞는 설정 키, 한국어, 측정 범위 한계 언급, 이상치 브로커 지목, 4단 구성, 입력 수치 인용, 비정상 수치 지적.

```bash
npm run eval:ai -- --target https://krr-pulse.hoy9209.workers.dev   # 배포된 Worker 대상 (키 불필요)
GEMINI_API_KEY=... npm run eval:ai -- --local                       # 로컬 Worker + 실제 Gemini
```

GitHub Actions의 **AI advisor eval** 워크플로(수동 실행)로도 돌릴 수 있습니다.

<!-- eval-result -->
배포된 Worker를 대상으로 GitHub Actions에서 실행한 결과입니다 (2026-12-11, 캐시 미스 상태).

| 실행 | 결과 | 무엇을 바꿨나 |
| :-: | :-: | --- |
| 1 | 6/10 | 근거 인용 강제 · 수치 검증 첫 배포. 진단이 입력 수치를 충분히 인용하지 않음 |
| 2 | 7/10 | 진단 인용 규칙, 모델 호출 시간 제한 · 일시 오류 재시도, 평가 호출 간격 |
| 3 | 8/10 | 수치를 백틱으로 감싸 검증을 피하던 경로 차단, 캐시 키에 프롬프트 버전 (캐시 응답 다수라 참고치) |
| 4 | 4/10 | 캐시를 비우자 드러난 문제: 주 모델 20초 제한이 너무 짧아 약한 보조 모델이 대부분 응답 |
| 5 | 9/10 | 주 모델 예산 50초, 추천 판단 기준(루브릭), 진단 이상치를 서버가 먼저 계산해 전달 |
| 6 | **10/10** | 판단 기준에서 규모를 가장 먼저 보도록 수정 (100만 TPS가 Redis로 가던 문제) |
| 7 | **10/10** | 2026-12-28, 10문항 모두 `gemini-3.5-flash-lite`가 답함. 이 결과로 이 모델을 주 모델로 변경 (6문항과 4문항으로 나눠 로컬에서 실행) |

> LLM 응답은 실행마다 달라질 수 있어 한 번의 점수보다 추세로 봐 주세요. 판단 기준은 평가 실패를 보고 다듬었기 때문에, 평가셋에 과적합되지 않도록 문항이 아닌 일반 원칙(규모 → 내구성 · 순서 → 운영 여력 → 지연) 형태로만 넣었습니다.
<!-- /eval-result -->

- 모델: `PRIMARY_MODEL`(`gemini-3.5-flash-lite`)이 먼저 답합니다. 과부하 · 시간 초과 · 검증 실패면 같은 모델로 한 번 더 시도하고, 그래도 답이 없을 때만 `FALLBACK_MODEL`(`gemini-helium`, 사고 수준 `LOW`)을 부릅니다. 무료 등급에서 상위 모델을 먼저 불러 보니 실사이트 요청 15건 중 상위 모델이 답한 것은 없었고, 과부하(503)나 시간 초과를 기다리는 시간만 늘었기 때문입니다 (2026-12-28, `worker/ai.ts`의 `ATTEMPT_PLAN`)
- **비용 상한** ([`worker/aiBudget.ts`](worker/aiBudget.ts)): IP당 하루 15회 분석 + 사이트 전체 하루 50회 Gemini 호출(보조 모델 · 재시도 포함). Durable Object 한 곳에서 세므로 재시작이나 동시 요청으로 우회할 수 없고, 카운터에 접근할 수 없으면 Gemini를 호출하지 않습니다. 호출당 출력 토큰도 제한합니다
- 캐시 응답은 한도 차감 없음, 모든 응답에 `X-RateLimit-Remaining`, AI 페이지 상단에 남은 일일 쿼터(`GET /api/ai/quota`) 표시
- 실시간 벤치마크 결과 하단의 **현재 지표로 AI 병목 진단받기 →** 버튼이 화면 수치를 AI 탭으로 넘깁니다.
- 추천은 검증이 끝난 뒤에만 보여 주려고 스트리밍하지 않고, 긴 리포트인 진단만 스트리밍합니다.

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

### 3. Worker 보안 규칙 · AI API 테스트 · AI 평가

```bash
npm ci && npm run typecheck:worker && npm run test:worker   # Gemini는 mock, 근거 검증 · 캐시 · 한도 테스트 포함
npm run eval:ai -- --target https://krr-pulse.hoy9209.workers.dev
```

## 🗂️ 프로젝트 구조

```
krr-pulse/
├── frontend/src/
│   ├── types/brokerArena.ts            # 공통 SSE 이벤트 스키마 · UI 상태 타입
│   ├── engine/                         # DEMO 시뮬레이터 · SSE 클라이언트 · LIVE REST 명령
│   ├── hooks/useBrokerArena.ts         # 모드 감지 · runId 관리 · 이벤트 → 상태 리듀서
│   ├── pages/                          # IntroPage.tsx(#/) · OverviewPage.tsx(#/overview) · 실험 4종(#/lab/*) · 코드(#/code) · AI(#/ai)
│   ├── content/                        # 시연 코드 스니펫 · 상황별 예시 · 용어 사전 · 상담 프리셋(consultPresets.ts)
│   └── components/                     # 레이아웃 · 툴팁 · EasyCallout · ConsultChatPanel · 레이스/재처리/스파이크/격리 UI · DLQ 드로어
├── backend/                            # Spring Boot 4 (Java 21) 프로듀서/컨슈머 · SSE 중계 → backend/README.md
├── docker/docker-compose.yml           # Kafka KRaft · Redis · RabbitMQ 로컬 스택
├── load-test/                          # k6 부하 테스트 스크립트 · 실측 결과 → load-test/RESULTS.md
├── worker/                             # Cloudflare Workers 엣지 WAF(5) · Rate Limiting(1) · AI API · 근거 검증 · 0토큰 오프토픽 가드레일(consultGuard.ts) · 일일 한도 카운터(aiBudget.ts · aiBudgetObject.ts, Durable Object) · 테스트
├── shared/benchmarkFacts.ts            # AI가 인용할 수 있는 실측 벤치마크 표 (Worker · 프론트 공용)
├── eval/                               # AI 어드바이저 평가셋 10문항 · 채점 스크립트
└── wrangler.jsonc                      # Cloudflare Workers 배포 · Assets · Rate Limiting · Durable Object 설정
```

## 🛣️ 로드맵

- [x] **Step 1** — 프론트엔드 · 공통 이벤트 스키마 · DEMO 시뮬레이션 엔진 · Cloudflare Workers 배포
- [x] **Step 2** — Docker 브로커 스택(Kafka KRaft · Redis · RabbitMQ) + Spring Boot 4 프로듀서/컨슈머 · SSE 중계
- [x] **Step 3** — k6 실측 벤치마크 및 결과 기재
- [x] **Step 4** — Cloudflare Workers 엣지 WAF 5개 규칙 · IP Rate Limiting 1개 규칙 · 보안 헤더 적용
- [x] **Step 5** — Gemini AI 아키텍처 어드바이저 (구조화 출력 · 모델 폴백 · IP당 일일 한도 · 캐시 · SSE 스트리밍)
- [x] **Step 6** — LLM 품질: 실측 근거 인용 강제 · 수치 근거 검증/재생성 · 관측성 · 10문항 평가셋
- [x] **Step 7** — 입문자용 '쉽게 보기(Easy Guide)' · 탭형 개요/실무 가이드 · 대화형 AI 상담(`POST /api/ai/consult`) & 일일 쿼터 표시 · 포트폴리오 소개 첫 화면(`IntroPage`)
- [x] **Step 8** — AI 비용 상한을 Durable Object로 이전: IP당 하루 15회 · 사이트 전체 하루 50회 호출 · 카운터 장애 시 호출 차단

## 💡 만들면서 고민한 것

- **LLM이 숫자를 지어내는 문제** — 프롬프트로 "지어내지 마"라고만 하면 막을 수 없었습니다. 그래서 모델은 근거 *id*만 고르고 숫자는 서버가 채우게 했고, 자유 문장 속 수치는 정규식으로 뽑아 데이터와 대조합니다. 설정값(`linger.ms=5`)은 측정치가 아니므로 코드 표기로 쓰게 해서 검증 대상에서 뺐습니다.
- **스트리밍 vs 검증** — 추천은 검증을 통과한 뒤에만 보여 주려고 스트리밍하지 않고, 긴 진단 리포트만 SSE로 흘린 뒤 마지막에 검증 결과를 붙였습니다. 캐시 응답도 같은 SSE 프로토콜로 재생해 클라이언트 코드를 하나로 유지했습니다.
- **무료 인프라에서의 비용 통제** — 캐시는 `caches.default` + 인-isolate 메모리로 충분했지만, 한도까지 거기에 두니 isolate가 바뀌면 횟수가 초기화되고 전체 상한도 없었습니다. 그래서 한도는 무료 플랜에서도 쓸 수 있는 SQLite Durable Object로 옮겨 IP당 한도와 사이트 전체 상한을 한 번에 원자적으로 차감합니다.
- **벤치마크 해석** — HTTP 50 VU 조건에서는 인입이 병목이라 처리량은 비슷하고 차이는 지연에서 드러났습니다. 화면과 AI 모두 이 실측값만 근거로 쓰도록 표를 한 곳([`shared/benchmarkFacts.ts`](shared/benchmarkFacts.ts))에 모았습니다.

<sub>공개 사이트는 Cloudflare Workers(무료)에서 DEMO 모드로 동작하고, 실제 브로커 스택은 비용 없이 로컬 Docker에서만 실행합니다. AI 기능은 Gemini API 키를 Worker 시크릿으로만 보관합니다.</sub>


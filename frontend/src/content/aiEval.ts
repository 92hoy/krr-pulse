/**
 * Latest result of the AI advisor eval set (eval/cases.ts) against the deployed Worker.
 * Updated by hand from the "AI advisor eval" GitHub Actions run; history shows how changes moved it.
 */
export const AI_EVAL = {
  latest: { passed: 10, total: 10, date: '2026-12-11' },
  history: [
    { run: 1, score: 6, note: '근거 강제 첫 배포: 진단 인용 부족' },
    { run: 2, score: 7, note: '진단 인용 규칙 · 재시도, 연속 호출 502' },
    { run: 3, score: 8, note: '백틱 우회 차단 (캐시 응답 다수)' },
    { run: 4, score: 4, note: '캐시 초기화, 주 모델 20초 제한이 품질 저하' },
    { run: 5, score: 9, note: '시간 예산 · 판단 기준 · 이상치 사전 계산' },
    { run: 6, score: 10, note: '규모 우선 판단 기준 (100만 TPS → Kafka)' },
  ],
  properties: ['기대 브로커', '실측 근거 2개+', '근거 검증 통과', '설정 키 적합', '한국어', '측정 한계 언급', '이상치 지목', '입력 수치 인용', '비정상 수치 지적'],
} as const;

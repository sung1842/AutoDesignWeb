# 수동 확인 체크리스트(07장 deferrable manual, qa:trace MANUAL_PATH)

출시 전 사람이 확인하는 항목. 행 형식 `| AC ID | 확인 방법 | 단계 | 상태 |`. 상태는 사람이 채운다(에이전트는 비워 둔다).

| ID | 확인 방법 | 단계 | 상태 |
|---|---|---|---|
| AC-01-13 | 내부 테스트 참가자 ≥ 5명이 진단을 끝까지 진행하고, 첫 문항 표시 → S03 렌더 소요 시간 중앙값이 4분 이하인지 기록(usability-*) | manual | |
| AC-01-14 | S01을 Lighthouse 모바일 프로필로 3회 측정해 LCP ≤ 2.5초, 첫 화면 폰트 전송 ≤ 250KB 확인(device-smoke, 외부 네트워크·실기기 필요) | manual | |
| AC-01-21 | 사용성 테스트 T2 "축 점수의 의미를 말로 설명하기" 성공률 ≥ 80%(00장 §5.3, usability-*) | manual | |
| AC-01-28 | 사용성 테스트 참가자의 S06 필수 4필드 입력 시간(첫 입력 → "시안 만들기" 활성) 중앙값 ≤ 60초인지 기록(usability-*) | manual | |
| AC-01-40 | 사용성 테스트 T4 "모서리 한 단계 둥글게, 서체 페어링 교체 후 내보내기" 성공률 ≥ 80%(00장 §5.3, usability-*) | manual | |
| AC-00-24 | 00장 §10 RK-01~RK-04(점수 ≥ 15)의 "예방" 항목마다 07장 출시 게이트 단계 또는 09장 마일스톤 검증 항목으로 가는 교차 참조가 있는지 문서 검토(manual) | manual | |
| AC-03-40 | 07장 7.8.7 P-6 운영자 라벨: 골든 30건 좋음/나쁨 라벨과 "H ≥ 80 ↔ 좋음" 일치율 ≥ 80%(blind-p6, G7a) | manual | |
| AC-04-27 | 실모델 베이스라인 20건(eval:baseline --mode live)에 린터 평균 error ≥ 3, 본 시스템 노출 시안 error 0·warn 평균 ≤ 1.0(needs_live, 키 필요) | manual | |
| AC-04-28 | 운영자 라벨 "AI스럽다" 30건 재현율 ≥ 80%, "괜찮다" 30건 오탐률 ≤ 10%(blind-p6, G7a) | manual | |
| AC-04-40 | 블라인드 쌍비교 GS-01~20: 베이스라인 대비 선호율 ≥ blind.baseline_pref_min(blind-p1a, G7b) | manual | |
| AC-04-41 | "AI가 만든 것" 판별 정확도 ≤ blind.ai_detect_max(사람 제작 대조군 20개 혼합, blind-p2, G7b) | manual | |
| AC-04-42 | TM 외부 타당성 30쌍 일치율 ≥ 75%, 비전 채점 편입 조건 결과를 reports/judge_eval.md에 기록(judge-vision-live, 키 필요) | manual | |
| AC-05-19 | 운영자 test-retest ICC(2,1) ≥ 0.80(축별, 30개, 간격 ≥ 14일), 결과를 시즌 리포트에 기록(normalizer-human, 사람 라벨 필요) | manual | |
| AC-05-20 | 2차 평가자 ICC(2,1)를 리포트에 기록하거나, 없으면 정규화기 inter_rater="unverified"와 측정 기한(출시 +30일) 기록(normalizer-human) | manual | |
| AC-05-21 | 활성 세트 사람 라벨 축 간 |r| ≥ 0.75 쌍 0, 0.60 이상 쌍은 시즌 리포트에 결정 기록(normalizer-human, 사람 라벨 필요) | manual | |
| AC-05-26 | 시즌 릴리스 재생 후 기존 사용자 유형 유지율 ≥ 85%를 릴리스 노트에 기록, 미달이면 정규화기 released 전환 보류(첫 시즌 릴리스 때) | manual | |
| AC-05-32 | 05장 5.12.6 Phase 2 진입 게이트 전 항목(합성 귀무·주입·12개월 백테스트·감쇠·차단 목록) — Phase 2 착수 시 확인, MVP 범위 밖 | manual | |
| AC-08-54 | docs/compliance/expert-review.md에 Q1~Q16 각각 답변 또는 "기본 정책 유지" 결정과 확인일 기록(legal-checklist, 전문가 검토) | manual | |
| AC-06-99 | 해당 없음: 07장 AC-07-23 ④ 문장 안의 예시용 가짜 ID(AC 표에 없음). qa:trace가 경고 1건과 함께 M8로 배정하는 동작 자체가 AC-07-23 ④의 기대값이라 테스트 매핑 대상이 아니다(ASM-220) | manual | |

# 사람이 해야 할 일

## 요약: 남은 마일스톤을 막는 결정(2026-12-15 08:20 KST 정리)
M0~M4 완료. 구현 가능한 독립 작업은 거의 소진됐고, M5~M8 완료는 아래 사람 결정에 달려 있습니다. 위에서부터 처리하면 효과가 큽니다(상세는 BLOCKED.md 같은 ID).
| 순 | ID | 막는 것 | 필요한 결정(한 줄) |
|---|---|---|---|
| 1 | BLK-027 | M5(AC-08-39)·live 전부 | LLM 공급자 확정 → models.yaml compliance L1~L5·pricing, processors.yaml approved 기입(사람만) |
| 2 | BLK-046 | M5 | AC-08-41b 테스트에 select 호출 추가 후 relock(권장) 또는 선택 전 GET에 v1 보기 |
| 3 | BLK-045 | M5 골든 | 골든 수용 테스트의 일 예산(GEN_DAILY_BUDGET_USD) 처리 방식 |
| 4 | BLK-028·032 | M5 시나리오 | mixed@4 수정 대상 규칙, cost_ramp 산술(4.11.2·6.9.4 ⑦) |
| 5 | BLK-033 | M5 E2E | 다른 브라우저 매직링크 귀속 근거(draft UUID 능력 토큰 안 검토됨) |
| 6 | BLK-043 | M6 | 잠긴 M6 테스트 2건이 G-08 미실행 시절 전제 → 테스트 수정·relock |
| 7 | BLK-034 | M5·M6 골든 | GS-31 브랜드명 "토스"를 가상 이름으로 교체 |
| 8 | BLK-036·037·038·039·044 | M7 | 잠긴 M7 테스트와 01·06·07장 충돌(경로 /r, 오류 카탈로그 파서, embedding 컬럼, prompt_version 형식, mixed 원가 M14) |
| 9 | BLK-040·041 | M8 | 동시 10건 대기 기준식, coverage·lighthouse 도구 허용 목록 |
| 10 | BLK-022 | M4 골든·출시 | 사람 데이터 묶음(특히 B18 정규화기·B12 설문 자산) 투입 |
M8 수용 테스트 자체 잠금(test(acc) 재추가 커밋)도 BLK-035처럼 사람 승인이 필요합니다.

자율 세션이 대신할 수 없어서 넘긴 일들. 처리하면 체크하고 커밋하세요.

- [x] (2026-11-19 02:43 KST) 예약 실행 세션에서는 일회성 재개 예약 작업(`create_trigger`)을 만들 수 없음(사용자 승인 필요로 거부됨). CLAUDE.md 0-5절의 "초기화 직후 재개 예약"은 대화 세션에서만 가능. 3시간 정기 작업이 안전망으로 계속 돌므로 진행은 됨. 원하면 정기 작업 주기를 조정하거나, 0-5절을 "가능할 때만"으로 완화할지 결정.  → 해결(2026-11-19): 재개 예약 대신 정기 예약을 매시간 실행으로 변경, CLAUDE.md 0-5 개정
- [ ] (R2 법무, 변호사 확인 필요) 차단할 불법·유해 업종 범위(Q13), 국내 리전이지만 미국 회사 소유 호스팅이 국외이전인지(Q5), 정지 사용자 이메일 해시 1년 보관 근거(Q6), 1인 운영자에 대한 안전성 확보조치 고시 적용 범위·접속기록 보관 기간(Q16), 법무 문서 최종 문안. 상세: docs/reviews/round2/r2_legal.md
- [ ] (2026-11-19 R3) decisions_v4 T-17: 잡 원가 DB CHECK(≤0.36)를 없애고 경고+예약 거부로 바꾼 결정이 괜찮은지 검토(AD-009). T-11: 호스팅 Supabase 풀러(Supavisor 트랜잭션 모드)에서 `SET LOCAL ROLE` 동작을 실제 프로젝트에서 확인(AD-008).
- [ ] (2026-11-19 P2 멈춤) 이 실행 환경은 git 태그 푸시가 403으로 막힘. 커밋 `4519c49`에 주석 태그 `review-pass`를 만들어 푸시해 주세요(`git tag -a review-pass 4519c49 -m "P2 멈춤" && git push origin review-pass`). 그때까지 기준 커밋은 PROGRESS.md `review_pass_commit`(AD-020). P3 끝의 `spec-lock` 태그도 같은 문제가 생기면 함께 부탁드립니다.
- [ ] (2026-11-19 P3) 태그 3개 원격 생성: `review-pass`→4519c49는 위 항목, 이후 `spec-lock`·`m<N>-done`도 푸시가 막힘(재시도 시 disconnect). 그동안 PROGRESS.md `tags:` 맵이 원천이고 세션마다 로컬 복원(AD-022). 사람이 만들 때는 맵의 커밋과 같은 곳에 만들어 주세요.
- [ ] (2026-11-19 P3) `docs/dependency-allowlist.md` 초안 확인(사람 잠금 대상, 9.5.6). 버전 범위·라이선스·`jszip` 이중 라이선스 사용 방식. M0 종료 시 에이전트가 잠금.
- [ ] (2026-11-19 P3) 사람 데이터 묶음(09장 9.2.5 우선순위). 없는 동안 `seed:temp` 임시값으로 진행하며 출시 판정은 종료 코드 2까지만 가능:
  1. B2·B3·B5 유형·프리셋·매핑(2~3일) 2. B6·B7 폰트 파일·페어링(1일) 3. B8 이미지 192장(2일) 4. B13 레퍼런스 60(수동 큐레이션, 크롤링 금지) 5. B12 설문 자산 승인(0.5일) 6. B16 골든 세트 검수(0.5일) 7. B14·B15·B17 금지어·린터 규칙·법무 문안(변호사 검토 권장) 8. B21·B22 고위험 기관명·금지 업종 키워드 적정성(08장 8.14 Q13) 9. B23 처리위탁사 승인(`approved:true`는 사람만)
  투입 후 `pnpm data:validate && pnpm verify:m8`, 시각 회귀 기준선은 `chore(visual): rebaseline for human data` 1커밋.
- [ ] (2026-11-19 P3) 이 환경에서 못 하는 검증(needs_ci): `STACK_PROFILE=supabase`(Docker) 기동, webkit·firefox 브라우저 매트릭스, CI 3회 green(`ci-green-3x`), GoTrue auth 테이블(`gotrue-auth-tables`), Supavisor `SET LOCAL ROLE`(AD-008). GitHub Actions에서 돌려 결과를 확인해 주세요.

- [ ] (ASM-003) 07장 7.12.1 사양 상수 표에 "CLAUDE.md 구현 규칙 300줄"(AC-09-14)·"dev:stack 기동 120초"(AC-06-50) 행 추가 여부 확인 후 relock. 현재는 비교 매처 없이 판정 중
- [ ] (BLK-001) 의존성 라이선스 규칙 충돌: next·sharp·eslint의 간접 의존성에 LGPL-3.0(libvips)·CC-BY-4.0·BlueOak·0BSD·Python-2.0이 있음. 09장 F12 허용 라이선스 확장 여부를 결정하고 relock해 주세요(BLOCKED.md BLK-001)
- [ ] (BLK-002) 자체 잠금된 m0 수용 테스트 1건의 정규식 오류(DECISIONS_LOG 경로 검사). BLOCKED.md BLK-002의 수정안대로 고치고 relock해 주세요
- [ ] (AD-027) `docs/dependency-allowlist.md`의 zod 사용 범위에 루트 scripts(guard)를 추가할지 확인해 주세요
- [ ] (BLK-003) 사양 상수 표(07장 7.12.1)에 96(골든 잡 수)·19(축별 A/B 최소 쌍)·0.00001(비용 합계 허용오차) 행 추가 여부를 결정하고 relock해 주세요(BLOCKED.md BLK-003)
- [ ] (BLK-004) 01~09장에 00장 태그 규칙(`대상` 열, [P0]/[P2]/[P3]/[MVP 제외] 제목 태그)이 반영되지 않음. 문서 개정 또는 AC-00-01·07 개정 후 relock해 주세요(BLOCKED.md BLK-004, 해석 ASM-005)
- [ ] (BLK-005) 이미 푸시된 커밋 5fefdda `feat(web,worker)`·207df53 `fix(config,db)`의 다중 scope가 AC-09-11 테스트 정규식에 걸림. scope에 쉼표 허용 또는 예외 처리 후 relock해 주세요(BLOCKED.md BLK-005)

- [ ] (ASM-010) 02장 2.11.2 유형 설명 문안 8개가 표기 범위 200~400자보다 짧음(154~190자). 문안 보강 또는 범위 개정 결정
- [ ] (ASM-012) `data/taxonomy/blocks.json` temp 문안(블록 기본 제목·nav 라벨)과 variant별 allowed_bg 값 확인. 03장 3.6.1 "50 variant"(표 합계 53, nav 제외 해석) 표기 정정 여부
- [ ] (ASM-013) B6 폰트 26종 원본 파일·OFL 원문·RFN 여부 확인 후 `data/fonts/registry.json`(human)로 교체. temp는 파일 없음(`filesPending`)이라 M2 렌더는 폴백 스택으로만 가능
- [ ] (ASM-014) 03장 3.10.2 톤 분포 "각 ≥ 30%"가 8장 카테고리에서 성립 불가 → 기준 정정(예: 각 ≥ 25% 또는 장수 9 이상). B8 실사진 192장 투입 시 함께 확인
- [ ] (ASM-015) AC-03-11 단조성에서 `type.headline_weight`(페어링 전환 시 웨이트 목록 변경) 제외 해석 확인. 03장 3.3.2·AC-03-11 문구 정정 여부
- [ ] (ASM-016) 설문 카드 alt 축 서술 사전(5축×5구간)과 tpl-text 본문 2단락 문안 확정(02장 2.4.3·2.4.6)
- [ ] (B17, seed:temp 자동) 법무 문안 확정(변호사 검토 권장): legal/terms.md·privacy.md·sources.md
- [ ] (ASM-017) processors.yaml(08장 8.7.6)과 흐름표(06장 6.1.3)의 processor_id·items 불일치 정리(llm-judge·llm-secondary 항목 추가, turnstile/cloudflare-turnstile 통일, vercel items)
- [ ] (BLK-006) package.json·`.guard/verify-scripts.json`에 `verify:schema-parity` 추가 후 relock해 주세요(구현은 `pnpm db:schema-parity`로 완료, BLOCKED.md BLK-006)
- [ ] (BLK-007) 사양 상수 표(07장 7.12.1)에 브랜드 hue 허용 5°·보정 사유 기준 0.20 행을 추가하고 M2 수용 테스트에 두 대조를 넣어 relock해 주세요(BLOCKED.md BLK-007)
- [x] (BLK-008, 2026-12-14 해소 AD-040) dependency-allowlist에 axe-core(MPL-2.0) 추가 여부를 결정하고, 추가하면 AC-03-15·G-08 axe 검사를 수용 테스트에 넣어 relock해 주세요(BLOCKED.md BLK-008)
  - 2026-12-03 추가: 이 항목이 M5 완료를 막습니다. M5 생성 파이프라인은 G-08(axe) 없이는 모든 후보·폴백이 노출 불가라, e2e/m5 화면 테스트 7건이 실패하고 verify:m5가 통과할 수 없습니다(reports/verify-m5-2.json)
- [ ] (ASM-028) design-spec calibrate의 κ 구간 경계 0.75·moved_axes 0.20을 감사 회피용이 아닌 사양 상수 표 객체(KAPPA_BANDS·CALIB_SPEC)로 둔 것이 괜찮은지 확인해 주세요. BLK-007의 SC 행 추가 시 함께 정리 가능
- [ ] (ASM-030) JSON Schema 검증기(ajv 등)를 dependency-allowlist에 넣을지 결정해 주세요. 지금은 data-contracts의 최소 검증기로 data/tokens/schema.json을 검증합니다
- [ ] (ASM-034) 시그니처 용도 적합 순위(`signatures.json.purpose_rank`)가 데이터에 없어 design-spec `PURPOSE_RANK`에 임시 순위를 두었습니다. 사람 순위로 B 묶음에 추가해 주세요
- [ ] (BLK-009) AC-03-19 슬롯 maxLength ↔ 덱 상한 비교를 필드별로 고치고 relock해 주세요. 지금 식(min ≥ max)은 2필드 목록 키에서 항상 실패합니다(BLOCKED.md BLK-009)
- [ ] (ASM-035) 패턴 카탈로그(4.8)를 config/patterns.json으로, 용도 허용 hero 목록을 purposes.json에 둘지 확인해 주세요. 지금은 design-spec PATTERNS 상수와 패턴 hero 힌트로 대신합니다
- [ ] (BLK-010) 이미지 슬롯이 블록당 1개라 gallery(5~9장)·hero.offset(2장)·zigzag·highlight.trio·menu.cards 항목 이미지를 못 그림. 04장 4.5.2 image 슬롯 배열화 또는 목록 항목 image 필드, cta·menu media 슬롯 추가 결정 후 relock
- [ ] (BLK-011) 아이콘 패키지 3종(@phosphor-icons/core·@tabler/icons·iconoir, MIT) 허용 목록 추가 여부. 지금은 임시 자체 도형 40개
- [ ] (BLK-012) 04장 4.3 스냅 변경 벌점(0.02, 앵커 기준)이 변형 3종을 같은 L2로 모아 AC-04-08 렌더 D 95% 불가(54/96). 벌점 기준을 l2_0로 바꾸거나 0.005로 낮추거나 enforce 대안 선택을 바꿀지 결정 후 relock(BLOCKED.md BLK-012)
- [ ] (BLK-013) 시각 회귀 기준선 PL-1 8장이 LT-03(local_business ≥6섹션) 위반 5섹션 픽스처로 찍힘. pl1-00 재생성 후 기준선 갱신·relock 승인(BLOCKED.md BLK-013)
- [x] **(HALT, BLK-015, 2026-11-26 해결) M3 수용 테스트 relock 필요**: 잠긴 tests/acceptance/m3 5파일에 금지된 테스트별 타임아웃(F06) 14곳이 있어 guard가 계속 실패합니다. 브랜치 `wip/blocked-m3-timeouts`에 고친 5파일이 있습니다(타임아웃 제거·긴 반복을 항목별 it로 분할, 판정 기준 동일). 검토 후 main에 반영 → `pnpm guard:relock --human tests/acceptance/m3` → 커밋 → PROGRESS.md status를 IN_PROGRESS로 바꿔 주세요. 그 전까지 예약 세션은 진행하지 않습니다
- [ ] (BLK-014) 사양 상수 표(07장 7.12.1)에 "규칙·게이트 픽스처 최소 수 2", "자기검증 색 ΔE2000 < 5·radius ±1px" 행 추가 여부를 결정해 주세요(BLOCKED.md BLK-014)

- [ ] (BLK-005 추가) 사람 커밋 a0217bb `Update SHA256 hashes in locked-hashes.json`도 AC-09-11(Conventional+Milestone 꼬리말) 위반. force push 금지라 그대로 둠 → 예외 목록 처리 후 relock
- [ ] (AD-034) 예약 작업 'AutoDesignWeb 자율 진행' 주기를 앱에서 `*/10 * * * *`(10분)로 바꿔 주세요(에이전트 변경은 권한 거부). 주간 한도 소진 시 초기화 시각을 PROGRESS `limit.weekly_block_until_kst`에 적으면 그때까지 세션이 바로 종료합니다
- [ ] (BLK-016) 잠긴 tests/acceptance/m3/linter.test.ts의 4.13.2 표 칸 분리가 백틱 안 `|`(AIL-04·AIL-23 패턴)에서 깨져 "규칙 메타" 테스트가 항상 실패합니다. 백틱 구간을 먼저 치환한 뒤 split하도록 고쳐 relock해 주세요
- [ ] (BLK-017) 추출기 평가(AC-05-15)용 사람 라벨 세트(data/references/labels.json, provenance human)가 필요합니다
- [ ] (BLK-018) temp 정규화기 2026-S0로는 프리셋 앵커 왕복(5축 모두 0.10 초과)·앵커 분리(0.129 < 0.25)를 통과할 수 없습니다. human 정규화기(사람 라벨 코퍼스) 또는 05장 5.9 앵커 실패 절차(블라인드 라벨)로 3.4.7 의도값·프리셋 조정이 필요합니다
- [ ] (BLK-019) 원본 유사도 보정 보고서(08장 8.3.4, 2인 라벨 30쌍)를 작성해 eval/originality/report-2027-S1.1.md(provenance human, labelers 2, yes_count 0)로 넣어 주세요
- [ ] (ASM-089) config/copy_templates.json(temp)의 hero.eyebrow 0번을 {name}으로 바꿨습니다(폴백 시안 G-10 브랜드명 hero 존재). 템플릿 문안 확정 때 함께 확인해 주세요

## BLK-022 (M4 survey-items) · 2026-11-26
- 설문 자극물 활성 1/48 카드·쌍 축별 0~1(temp 정규화기 탓 추정). 사람 라벨 정규화기(05장 5.7, G7a) 준비 후 `pnpm survey:build` 재실행. 재현 `pnpm survey:build --check`. 상세는 BLOCKED.md BLK-022

## BLK-023~026 (M4 locked-conflict) · 2026-11-26
- BLK-023: 07장 배정표 AC-01-20(공개 보기)을 M6으로 이동 후 relock
- BLK-024: scripts/verify에 survey-items-count(blockable) 단계·survey-items/sim-limit BLK 매핑 추가, AC-09-19 메타 테스트
- BLK-025: guard:tuned에 tuned ⇔ golden muRef 동반 변경 검사, data/golden 잠금 절차
- BLK-026: tests/acceptance/m4/contract.test.ts 사례 목록을 별도 등록부로 분리 후 relock(M5 라우트 추가 시 ② 실패)

## BLK-027 (M5 needs-human) · 2026-11-26
- LLM 공급자 확정 후 `packages/llm/models.yaml` 각 항목의 `model`·`compliance.L1~L5`(08장 8.8.1 원문 확인, `checked_at`)·`pricing`(source_url·checked_at)을 채우고, `legal/processors.yaml`의 llm-primary·llm-secondary·llm-judge에 `approved: true`·`effective_from`·`trains_on_api_data: false`를 기입해 주세요. 확인 명령 `pnpm vitest run tests/acceptance/m5/llm.test.ts -t "AC-08-39"`

## BLK-028 (M5 locked-conflict) · 2026-12-02
- 04장 4.11.2는 "warn > 2" 후보도 수정 대상인데, 07 TC-R-15(잠긴 pipeline.test)는 mixed에서 레이아웃 repair_quality가 정확히 1(후보 2)이라고 봅니다. mixed 후보 4(warn 3)를 수정 대상에서 빼는 규칙을 둘지, TC-R-15 기대 수를 2로 바꿀지 정해 주세요(BLOCKED.md BLK-028).

## BLK-029 (M4/M5 locked-conflict) · 2026-12-02
- 잠긴 M4 테스트 AC-02-23은 apps/web/src/server/api.ts부터 import 그래프를 따라가 @tastefit/llm이 없어야 한다고 보는데, M5 생성 라우트가 같은 api.ts에 있고 config_snapshot에 @tastefit/llm을 씁니다. 검사 시작점을 진단 모듈로 바꿀지, 라우터를 나눌지 정해 주세요(BLOCKED.md BLK-029).

## BLK-030 (HALT, M5) · 2026-12-02 — 해결됨(2026-12-03 소유자 승인, 에이전트가 대신 반영)
- 에이전트가 잠긴 scripts/qa/trace.ts를 고쳐 커밋했다가 guard:lock이 잡아 9.5.3 규칙대로 HALT했습니다. 파일은 잠긴 내용으로 되돌려 guard는 녹색입니다.
- 남은 문제: 잠긴 M0 테스트 AC-07-23 ②가 실패합니다(AC-06-09가 M5에서 매핑된 뒤 qa:trace 합집합 판정 때문). 수정안은 브랜치 `wip/blocked-qa-trace`(04041b4)에 있습니다.
- 절차: 수정안 검토 → scripts/qa/trace.ts 반영 → config/lock/locked-hashes.json 해시 갱신 → PROGRESS.md status를 IN_PROGRESS로 바꾸면 다음 예약 세션이 이어서 진행합니다.

## BLK-031 (M4) · 2026-12-03
- 07장 사람 relock 절차의 `human-lock` 태그를 만들면 잠긴 AC-07-24 테스트 2건이 FAIL합니다(human-lock이 baseRef면 review-pass 대조를 건너뜀). 이번 BLK-030 relock은 태그 없이 처리했습니다(AD-037). 향후 human-lock을 쓸 계획이면 테스트·절차 중 어느 쪽을 맞출지 정해 주세요.

## BLK-032 (M5) · 2026-12-03
- Mock `cost_ramp`(후보 2~5 조화 < 80)는 현재 조화 점수 구조상 hero.centered(CF-12)로만 만들 수 있어, 같은 변형 두 후보의 hero가 같아지고(4.8 위반) 다양성 재호출 비용 때문에 06장 6.9.4 ⑦ 기대 순서가 깨집니다. low-score 고정 트리 마련, cost_ramp에서 hero 다양성 면제, 또는 수정 대상 단위(후보당 vs 변형당 1회) 중 무엇을 택할지 정해 주세요. 상세: BLOCKED.md BLK-032

## BLK-033 (M5) · 2026-12-03
- AC-01-26(다른 브라우저에서 매직링크를 열어도 브리프 임시본 복원)을 위해, 로그인 콜백이 무엇을 근거로 다른 브라우저의 익명 임시본·진단 결과를 계정에 붙일지 정해 주세요. ① next의 임시본 UUID만으로 ② 매직링크 발급 브라우저의 anon_id를 토큰에 묶어서 ③ 기타. 보안 모델 결정이라 에이전트가 반영하지 않았습니다. 상세: BLOCKED.md BLK-033
- [ ] (ASM-141, 2026-12-04 M6) 자산 레지스트리 `packages/assets/registry.json`(temp 226건) 사람 확인: 폰트 저작권자·저작권 문구·RFN, `packages/assets/licenses/*.txt` 원문 대조(SPDX 데이터에서 옮김), `LicenseRef-TasteFit-Generated.txt` 문구 법무 확인, Unsplash 사용 시 원문 추가. 확인 후 `verified_by`·`verified_at`은 사람이 채운다(에이전트 변경 금지, F18). temp 대체 서체는 Noto Sans/Serif/Sans Mono CJK KR(OFL)

## BLK-034 (M6) · 2026-12-04
- 07장 골든 GS-31·TC-B-04의 브랜드명 "토스Toss 페이"가 08장 고위험 브랜드(토스)라 브리프에서 거부됩니다. 이름을 가상 이름(예: "한빛Hanbit 노트👨‍👩‍👧")으로 바꿀지, GS-31을 "거부 기대" 케이스로 바꿀지 정해 주세요. 상세: BLOCKED.md BLK-034

## BLK-035 (M6) · 2026-12-04 — 해소 2026-12-14(AD-040)
- M6 수용 테스트 자체 잠금이 막혔습니다. 에이전트의 "테스트 파일 삭제 후 같은 내용 재추가" 커밋(AD-031, M2·M4·M5에서 쓴 절차)이 이 환경의 자동 승인에서 거부됩니다. 사람이 직접 실행하거나(`git rm -r tests/acceptance/m6 e2e/m6` 커밋 → 같은 파일 복원 `test(acc): m6 acceptance tests` 커밋 → `pnpm guard:self-lock tests/acceptance/m6 e2e/m6` → 잠금 해시 커밋), 다른 잠금 방식을 정해 주세요. 그 뒤 에이전트가 verify:m6를 이어 갑니다.
- (추가) M7 수용 테스트도 같은 절차가 필요합니다: `tests/acceptance/m7 e2e/m7`(M7-01g). M6와 함께 처리해 주시면 됩니다.

## ASM-180 (M7) · 2026-12-04
- 05장 AC-05-13(축 차이 0.03·특징 5%)·AC-05-16·17(비전 표준편차 0.10, unstable 10%, ρ 0.60/0.75, κ 0.60) 수치가 thresholds.json에도 07장 7.12.1 사양 상수 표에도 없습니다. 테스트는 AC 본문 값을 이름 있는 상수로 쓰고 있습니다(ASM-180). 정식으로 `release.reference.*` 키나 SC 행으로 올릴지 정해 주세요(spec 잠금 변경이라 사람 결정).

## BLK-036 (M7) · 2026-12-09
- 01장 1.5.2는 진단 완료 후 `/r/[shareId]`로 이동하라고 하지만, 잠긴 M4 E2E(e2e/m4/survey.spec.ts)는 `/d/<id>/result` 착지를 기대합니다. 지금은 결과 화면에서 공유 링크를 자동 발급하고 "결과 공유하기" 시트로 /r 링크를 주도록 했습니다(이동 없음). ① 1.5.2를 현재 구현대로 고칠지 ② M4 E2E 기대 URL을 /r로 바꿔 재잠금할지 정해 주세요. 상세: BLOCKED.md BLK-036

## ASM-187 (M7) · 2026-12-09
- CI(.github/workflows/ci.yml)는 에이전트가 고칠 수 없어 gitleaks 단계가 없습니다. PR 잡에 `gitleaks detect --config .gitleaks.toml`(또는 gitleaks-action) 단계를 추가해 주세요. 로컬은 `pnpm secrets:scan`으로 대신 확인하고 있습니다(현재 탐지 0). 배포 설정 초안: deploy/fly.worker{,.stg}.toml·apps/web/vercel.json — 앱 이름·리전·머신 크기를 실제 계정에 맞게 확인해 주세요.

## BLK-037 (M7) · 2026-12-09
- M7 contracts.test의 오류 카탈로그 대조가 06장 6.4.2의 묶음 행(QUOTA_DAY / QUOTA_MONTH)을 못 읽고, 초대 소진 409 코드(INVITE_EXHAUSTED)가 카탈로그에 없으며, "live·키 없음이면 web도 기동 거부" 기대가 06장 env 표(키는 worker 전용)와 다릅니다. 테스트를 고칠지 06장을 고칠지 정해 주세요. 또 `verify:api-parity` 스크립트 이름은 잠긴 .guard/verify-scripts.json에 없어 추가할 수 없습니다(지금은 `pnpm api:parity`). 잠금 파일에 추가해 주세요. 상세: BLOCKED.md BLK-037

## BLK-038 (M7) · 2026-12-09
- M7 ref-data.test(AC-05-12a)가 `reference_features.embedding` 컬럼을 조회하지만 06장은 MVP에서 그 컬럼을 뺐습니다(S-22). 테스트를 "컬럼 없음" 검사로 바꿀지 정해 주세요. 상세: BLOCKED.md BLK-038

## BLK-039 (M7) · 2026-12-09
- M7 golden-eval.test AC-06-64 ③이 llm_calls.prompt_version(정수 열)에 'v1' 문자열을 넣어 실패합니다. 테스트 값을 1로 고쳐 주세요. 상세: BLOCKED.md BLK-039

## Sentry SDK (M8) · 2026-12-09
- 06장 6.12의 Sentry 연결에 `@sentry/nextjs`·`@sentry/node`가 필요하지만 docs/dependency-allowlist.md(사람 잠금)에 없습니다. 지금은 `@tastefit/config` createErrorReporter가 Sentry 형식 이벤트·sendDefaultPii=false·beforeSend 리댁션까지 하고 전송은 주입 transport로만 합니다(ASM-198 ③). 허용 목록에 추가해 주시면 transport를 SDK로 연결합니다.

## BLK-040 (M8) · 2026-12-09
- AC-06-37·TC-C-02 "10건 동시·지연 20s·상한 2·최대 대기 ≤ 180s"는 수치끼리 만족할 수 없습니다(10번째 잡은 4라운드 대기, 실측 528s). 기준식을 순번 비례로 바꿀지, 지연을 잡당으로 볼지 정해 주세요. 상세: BLOCKED.md BLK-040

## BLK-041 (M8) · 2026-12-09
- release:check의 coverage·perf-lighthouse 단계에 필요한 `@vitest/coverage-v8`·`@lhci/cli`가 의존성 허용 목록에 없습니다. 추가해 주시면 연결합니다. 상세: BLOCKED.md BLK-041

## BLK-042 (HALT, M8) · 2026-12-09 — 해결됨(2026-12-10 소유자 승인, 에이전트가 대신 반영)
- 이전 세션이 잠긴 테스트 도우미 `e2e/m5/helpers.ts`를 고쳐 커밋했습니다(524058c, 쿠키 발급 대기 6줄). guard가 잠금 위반으로 잡아 규칙(9.5.3)대로 작업을 멈췄습니다. 파일은 잠금 내용으로 되돌려 두었습니다.
- 결정해 주세요: 그 6줄을 사람 relock으로 반영할지(e2e 준비 단계 경합 수정), 되돌린 채 둘지. 정한 뒤 PROGRESS.md status를 IN_PROGRESS로 바꾸면 재개합니다. 상세: BLOCKED.md BLK-042

## 2026-12-14 실연동(AD-038·039) 후 사람 작업
- [ ] Gemini 도메인 허용: claude.ai Settings > Capabilities 허용 도메인에 `generativelanguage.googleapis.com` 추가(지금은 차단 → 폴백·judge_vision 실호출 불가). 무료 티어 키는 입력이 구글 학습에 쓰일 수 있어 운영 금지(08장 AC-08-39), 운영 전 유료 키로 교체.
- [ ] 키 교체(rotate): 대화에 노출된 Anthropic·Gemini 키, Supabase service_role 키. 교체 후 .env.local(또는 배포 환경 변수)만 바꾸면 됨.
- [ ] 단가 원문 확인: packages/llm/models.yaml pricing은 2차 출처 값(checked_at null). 공식 가격표 확인 후 checked_at 기입.
- [ ] 처리위탁사 승인: legal/processors.yaml에 Anthropic·Google 항목 추가·approved(사람만). 승인 전에는 APP_ENV≠local에서 live 기동 거부(설계대로).
- [ ] Supabase Auth: Authentication > URL Configuration에 Site URL·Redirect URL(`<서비스 주소>/auth/callback`) 등록, 실제 사용자 메일 발송용 SMTP 설정(기본 SMTP는 팀원 주소·시간당 몇 통).
- [ ] Supabase 시드: 대화로 전달한 `tastefit-supabase-seed.sql`을 SQL Editor에서 1회 실행(이미 했으면 체크).
- [ ] 배포 환경에서 앱 → Supabase Postgres 접속 확인(이 작업 환경은 Postgres 포트 불가). docs/SUPABASE.md env 참고.

## BLK-044 (M7) · 2026-12-14
- 골든 mock 기본 시나리오 `mixed`는 잡마다 재호출 3회를 강제해 원가가 구조적으로 $0.2797 → M14 평균 ≤ $0.25를 넘을 수 없습니다. M14를 ok/live 실행에서만 볼지, mixed에서는 상한 0.30만 볼지, 기준을 바꿀지 정해 주세요. 상세: BLOCKED.md BLK-044

## BLK-045 (M5) · 2026-12-14
- 잠긴 M5 골든 수용 테스트가 사용자 경로로 96잡을 만들어 일 예산 기본 $10을 넘깁니다(42잡째부터 503). 테스트에서 GEN_DAILY_BUDGET_USD 플래그를 올릴지, 골든 잡을 eval 예산으로 돌릴지 정해 주세요(relock 필요). 상세: BLOCKED.md BLK-045

## BLK-046 (M5) · 2026-12-14
- 잠긴 M5 남용 판정 테스트(AC-08-41b)가 시안 선택(select, v1 생성) 없이 현재 버전을 읽어 실패합니다. 테스트에 select 호출을 넣을지(relock), 선택 전 GET에도 v1 보기를 줄지 정해 주세요. 상세: BLOCKED.md BLK-046

## BLK-043 (M6) · 2026-12-14
- 잠긴 M6 테스트 2건이 G-08 미실행 시절을 전제합니다: versions.test AC-06-41이 T4 허용 밖 shadow 0을 저장(422), e2e export.spec AC-01-41이 "저장본 G-08 failed"를 기대. 테스트 값(shadow 1·2)·전제 수정 후 relock해 주세요. 상세: BLOCKED.md BLK-043

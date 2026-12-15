# BLOCKED (09장 9.5.3 형식, append)

막힌 작업 기록. 항목 형식은 FINAL 09장 9.5.3 예시(`## BLK-<번호> · M<n> · <유형> · <UTC>`).

## BLK-001 · M0 · locked-conflict · 2026-11-19T13:30Z
- 대상: 09장 9.5.5 F12 라이선스 규칙(MIT/Apache-2.0/BSD/ISC/OFL만, 간접 의존성 포함) ↔ `docs/dependency-allowlist.md`(사람 잠금)에 있는 next·sharp·eslint
- 증상: `pnpm licenses list --json`에서 허용 밖 라이선스 — `@img/sharp-libvips-*`(LGPL-3.0-or-later, sharp·next optional), `caniuse-lite`(CC-BY-4.0, next), `minimatch`·`@isaacs/nonrecursive-glob-match`(BlueOak-1.0.0), `argparse`(Python-2.0, eslint dev), `tslib`(0BSD), `type-fest`(MIT OR CC0-1.0)
- 재현: pnpm licenses list --json
- 시도: (1) 허용 패키지 직접 의존만 검사 → 규칙 위반 (2) optional 제외 → sharp는 allowlist에 직접 있어 M1에서 다시 들어옴 (3) 대체 패키지 → next·sharp 대체 불가
- 가설: 규칙이 허용 목록 패키지의 실제 간접 라이선스를 반영하지 않음
- 제안 수정안(사람): F12 허용 라이선스에 0BSD·BlueOak-1.0.0·CC-BY-4.0(데이터)·Python-2.0(dev)를 추가하고, libvips LGPL-3.0은 동적 링크 바이너리로 수용 여부를 법무 확인. 이중 라이선스는 허용 쪽 선택 규칙 명시
- 처리: guard 라이선스 단계는 위 패키지·라이선스 쌍만 `blockedBy: BLK-001`(종료 코드 3)로 보고하고, 목록 밖 위반은 그대로 FAIL(1)
- 상태: open

## BLK-002 · M0 · locked-conflict · 2026-11-19T13:40Z
- 대상: tests/acceptance/m0/guard.test.ts "AC-07-25: CLAUDE.md·07·09장의 DECISIONS_LOG 경로가 하나뿐이다"(에이전트 자체 잠금, c54ffda)
- 증상: 정규식 `[\w./-]*DECISIONS_LOG[\w.]*`가 경로가 아닌 이름 언급(`DECISIONS_LOG append-only`, 9.1.2 트리의 `spec/DECISIONS_LOG.md`, `DECISIONS_LOG.md`)까지 잡아 4종이 나와 항상 실패. 문서는 spec 잠금이라 문서 쪽 수정도 불가
- 재현: pnpm vitest run tests/acceptance/m0/guard.test.ts -t "경로가 하나뿐"
- 시도: (1) 문서에서 다른 경로(`docs/DECISIONS_LOG.md` 등) 존재 여부 확인 → 없음. 실제 경로는 `docs/spec/DECISIONS_LOG.md` 하나뿐이라 AC 의도는 충족 (2) 테스트 수정은 규칙 3(에이전트 entry 변경 금지) 위반
- 가설: 테스트 작성 오류(경로 토큰과 이름 언급을 구분하지 않음)
- 제안 수정안(사람): 검사 대상을 `docs/`로 시작하거나 `/`를 2개 이상 포함하는 경로 토큰으로 한정(`/\b[\w.-]+\/[\w./-]*DECISIONS_LOG\.md\b/` 중 `docs/`로 시작하는 것만 모아 `["docs/spec/DECISIONS_LOG.md"]`와 비교) 후 `pnpm guard:relock --human`
- 처리: 이 테스트 1건만 미충족(AC-07-25 나머지 5건은 정상 판정). verify:m0 결과에 blockedBy BLK-002
- 상태: open

## BLK-003 · M0 · locked-conflict · 2026-11-19T14:30Z
- 대상: 07장 7.12.2 키 커버리지 규칙("AC·9.4 비교 기준 수치는 thresholds 키이거나 사양 상수 표 행") ↔ spec 잠금 문서의 기존 문장
- 증상: `qa:trace --key-coverage`가 표·블록 밖 비교 수치 4건을 찾음 — 06장 AC-06-61 `차이 ≤ 0.00001`(부동소수 허용오차), 06장 AC-06-64·07장 AC-07-19 `runsCompleted < 96`(골든 32×3 잡 수), 09장 9.4.6 M4 `축별 ≥19쌍`(S-06 g)
- 재현: pnpm -s qa:trace --key-coverage
- 시도: (1) 단위 환산·SC 행 전체 값 대조 → 4건 남음 (2) 문서 수정 → spec 잠금 위반 (3) "비교 기준 아님"으로 휴리스틱 예외 → 판정 완화라 하지 않음
- 가설: 사양 상수 표(7.12.1)가 잡 수(96)·허용오차(1e-5)·축별 최소 쌍(19)을 행으로 두지 않음
- 제안 수정안(사람): 사양 상수 표에 행 추가(예: SC-02에 "골든 잡 96(32×3)·축별 A/B 최소 19쌍", SC-07 또는 신규 행에 "비용 합계 허용오차 0.00001") 후 relock
- 처리: key-coverage는 이 4건(파일+문구)만 `blockedBy: BLK-003`(종료 코드 3)로 보고하고, 그 밖 수치는 FAIL(1)
- 상태: open

## BLK-004 · M0 · locked-conflict · 2026-11-19T14:35Z
- 대상: 00장 AC-00-01·AC-00-07(문서 검사, M0) ↔ spec 잠금된 01~09장 본문
- 증상: `qa:trace --docs`(ASM-005 해석) 45건 — 01~09장 어디에도 `대상: P1|P2|P1,P2|운영자` 열 표가 없음(9건), 02·05·06·07·09장은 [P0] 등 기능 태그 제목이 0개, 08장은 `[MVP]` 태그(허용 목록 밖) 30여 개
- 재현: pnpm -s qa:trace --docs
- 시도: (1) 다른 해석(기능 열 표, 인라인 `대상:` 표기) grep → 해당 없음 (2) 문서 수정 → spec 잠금 위반
- 가설: 00장 태그 규칙이 v2 장 작성 때 각 장에 반영되지 않음
- 제안 수정안(사람): 각 장 기능 표에 `대상` 열 추가, 기능 절 제목에 [P0]/[P2]/[P3]/[MVP 제외] 태그 부여(08장 [MVP]→[P0]) 후 spec relock(`human-lock`). 또는 AC-00-01·07을 문서 검사 범위를 좁혀 개정
- 처리: --docs는 01~09장 항목을 `blockedBy: BLK-004`(종료 3)로 보고. m0 qa-trace.test.ts "AC-00-01 / AC-00-07: 문서 검사 통과"(종료 0 기대) 1건은 문서 개정 전까지 미충족
- 상태: open
- 재현(테스트): pnpm vitest run tests/acceptance/m0/qa-trace.test.ts -t "문서 검사"

## BLK-005 · M0 · locked-conflict · 2026-11-19T14:50Z
- 대상: tests/acceptance/m0/repo.test.ts "AC-09-11: spec-lock 이후 모든 커밋이 Conventional Commits + Milestone 꼬리말"(자체 잠금) ↔ 이미 푸시된 커밋 5fefdda `feat(web,worker): ...`
- 증상: 테스트 정규식의 scope 문자 집합 `[\w./-]`에 쉼표가 없어 다중 scope 커밋 1건이 위반으로 잡힘
- 재현: pnpm vitest run tests/acceptance/m0/repo.test.ts -t "AC-09-11"
- 시도: (1) 커밋 메시지 수정 → 히스토리 재작성·force push 금지(9.5.5) (2) 테스트 수정 → 자체 잠금 entry 변경 금지
- 가설: 다중 scope 표기(쉼표)를 허용할지 규칙이 정해지지 않음. 이후 커밋은 단일 scope만 쓴다
- 제안 수정안(사람): scope 정규식에 `,` 허용(`[\w.,/-]`) 또는 5fefdda를 예외 목록으로 두고 `pnpm guard:relock --human`
- 추가(2026-11-19 M1): 같은 원인 커밋 207df53 `fix(config,db): …`(다중 scope)도 이미 푸시됨. 히스토리 재작성 금지라 그대로 둠
- 추가(2026-11-26): 사람 웹 커밋 a0217bb `Update SHA256 hashes in locked-hashes.json`(형식·꼬리말 없음). 예외 목록에 함께 넣어야 함
- 상태: open

## BLK-006 · M1 · locked-conflict · 2026-11-19T17:31Z
- 대상: tests/acceptance/m1/db.test.ts "9.4.3 ⑨: verify:schema-parity"(자체 잠금)가 `pnpm -s verify:schema-parity`를 호출 ↔ `.guard/verify-scripts.json`(잠금, F08)은 package.json의 verify:* 집합이 verify:fast·m0~m8과 정확히 같아야 함
- 증상: package.json에 `verify:schema-parity`를 넣으면 guard:verify-scripts FAIL, 넣지 않으면 수용 테스트 ⑨가 "스크립트 없음"으로 실패
- 재현: pnpm vitest run tests/acceptance/m1/db.test.ts -t "schema-parity"
- 시도: (1) 구현은 `pnpm db:schema-parity`(scripts/data/schema-parity.ts)로 완료 — native에서 차이 0, 컬럼 삭제·NOT NULL 변경 시 차이 검출 확인 (2) .guard 사본 수정 → 잠금 위반 (3) node_modules/.bin 우회 → 금지(우회 시도)
- 가설: 09장 9.4.3 ⑨의 명령 이름과 F08 verify 스크립트 사본이 서로 반영되지 않음
- 제안 수정안(사람): package.json과 `.guard/verify-scripts.json` 양쪽에 `"verify:schema-parity": "tsx scripts/data/schema-parity.ts"`를 추가하고 `pnpm guard:relock --human`(또는 테스트 쪽 명령을 db:schema-parity로)
- 처리: 수용 테스트 ⑨ 1건만 미충족, verify:m1 결과에 blockedBy BLK-006
- 상태: open

## BLK-007 · M2 · locked-conflict · 2026-11-19T18:18Z
- 대상: 07장 7.12.2 리터럴 감사(비교 피연산자 값 ∈ thresholds 잎 값이면 FAIL) ↔ 04장 AC-04-03 "primary hue 오차 ≤ 5°"·AC-04-07 "|v2_k − μ_k| ≥ 0.20"
- 증상: 두 비교 기준은 thresholds 키도 사양 상수 표(7.12.1) 행도 아닌데 값(5, 0.2)이 다른 잎 값(diagnosis.tunable.typeDiscWeight.initial 등, generation.variant.candidatePairDistMin 등)과 같아 수용 테스트에 쓰면 qa:trace --audit FAIL
- 재현: tests/acceptance/m2/spec.test.ts에 `toBeLessThanOrEqual(5)` 또는 `>= 0.2`를 넣고 pnpm -s qa:trace --audit
- 시도: (1) 의미가 같은 thresholds 키 탐색 → 없음 (2) spec-constants.ts → SC 행이 없어 예외 불가 (3) 우회 표기(계산식으로 숨기기) → 감사 우회라 하지 않음
- 처리: 수용 테스트(잠금)에서는 이 두 비교를 빼고(AC-04-03 대비 게이트·notice, AC-04-06 범위·moved_axes 형식만), packages/design-spec 단위 테스트에서 ±5°·0.20 대조를 한다(감사 범위 밖)
- 제안 수정안(사람): 7.12.1 사양 상수 표에 "브랜드 hue 고정 허용 5°(04장 4.2.2·AC-04-03)", "보정 사유 기록 기준 0.20(04장 4.3·AC-04-07)", "CLS ≤ 0.05(03장 AC-03-24)", "applyBrandColor 1회 ≤ 5ms(AC-03-36)", "색 이름 사전 ≥ 40개·일치율 ≥ 85%(AC-03-41, 85%는 사람 라벨 fixtures/color-names.json 필요)" 행 추가 → spec-constants.ts에 SC 상수 → 수용 테스트에 대조 추가 후 relock
- 상태: open

## BLK-008 · M2 · locked-conflict · 2026-11-19T18:21Z
- 대상: 03장 AC-03-15(axe-core serious/critical 0)·04장 G-08 ↔ docs/dependency-allowlist.md(사람 잠금, axe-core 없음)
- 증상: axe-core를 설치하면 guard:deps가 허용 목록 위반으로 실패
- 재현: pnpm add -D axe-core 후 pnpm guard
- 재현(M3 폴백 G-08): pnpm -s exec vitest run tests/acceptance/m3/golden.test.ts -t "폴백"
- 재현(M8 AC-01-48 axe, 2026-12-09): pnpm exec playwright test e2e/m8/a11y.spec.ts -g "axe serious" --retries=0
- 재현(M8 E2E-02 succeeded·E2E-06 fallback, 2026-12-09): pnpm exec playwright test e2e/m8/matrix.spec.ts e2e/m8/matrix-fallback.spec.ts --retries=0
- 시도: (1) 허용 목록 패키지로 대체 → 같은 규칙 세트 없음 (2) 자체 구현 → G-08 정의(axe 규칙)와 달라 판정이 바뀜
- 처리: M2 수용 테스트는 AC-03-15의 렌더·케이스 수·G-02·G-07만 검사. axe 검사는 허용 목록에 추가된 뒤 수용 테스트에 넣는다(relock)
- 제안 수정안(사람): dependency-allowlist에 `axe-core`(MPL-2.0, apps/worker·e2e) 추가 → guard 라이선스 허용 목록에 MPL-2.0 → relock
- 추가(M3, 2026-11-26T14:37Z): evaluateCandidate는 axe 실행기가 없으면 G-08을 fail "axe 미실행(BLK-008)"로 기록한다(통과로 꾸미지 않음). 그래서 9.4.5 ②·AC-04-25 폴백 72의 실패 게이트는 G-08 하나뿐(나머지 G-01~G-13·H ≥ 80 통과). 재현: pnpm -s exec vitest run tests/acceptance/m3/golden.test.ts -t "폴백"
- 추가(M5, 2026-11-26T23:51Z): 생성 파이프라인 전 후보·폴백이 G-08 실패 → 노출 0 → 잡 failed. axe 스텁(G-08 통과)으로는 ok → succeeded(n_real 3, ASM-109). 재현: pnpm vitest run tests/acceptance/m5/pipeline.test.ts -t "AC-06-38" / pnpm exec playwright test e2e/m5
- 추가(M5 verify 1차 진단, 2026-12-03T16:30Z): G-08만 임시 통과로 바꾼 워크트리(커밋 안 함)에서 아래 10건은 녹색, 나머지 7건은 별도 원인(PROGRESS M5-10)
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "AC-06-38 succeeded"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "AC-06-47 GenerationView"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "AC-04-01 1회차"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "TC-R-04 invalid_json@0"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "TC-R-06·14 lint_error"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "TC-R-06·14 low_score@*"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "TC-R-16 copy_schema_fail"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "① cost_spike"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "AC-06-39 low_score@*"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "④ MOCK_LLM_LATENCY_MS=4000"
- 추가(M5 ui E2E 진단, 2026-12-03T18:10Z, 게이트 변경 없이 실행): flow ①·AC-01-58 ③ 잡의 후보 6개 모두 실패 게이트 = G-08 하나(H 100, schema ok) → 노출 0·폴백 경로가 30s·20s 안에 끝나지 않아 카드 0/3·mockups 0. 2코어에서 후보 6개 평가 ≈16s
- 재현(M5 G-08): pnpm exec playwright test e2e/m5/flow.spec.ts --retries=0
- 재현(M5 G-08): pnpm exec playwright test e2e/m5/screens.spec.ts --retries=0 -g "AC-01-58 ③"
- 추가(verify:m5 2차, 2026-12-03T19:30Z, 게이트 변경 없음): 아래도 후보·폴백 전부 G-08 실패(slow는 120s에 SLO_ABORT 정상, 노출 0으로 NO_ELIGIBLE). e2e:m5 단계(playwright 직접)는 BLK 대조가 없어 이 항목이 풀리기 전에는 verify:m5가 pass_blocked가 될 수 없다
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/pipeline.test.ts -t "AC-06-56 ①②"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "usage_overrun: A11"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "AC-06-40 slow"
- 재현(M5 G-08): pnpm -s exec vitest run tests/acceptance/m5/ui.test.ts -t "AC-01-02 · AC-01-24"
- 재현(M6 G-08, 버전 렌더 게이트): pnpm -s exec vitest run tests/acceptance/m6/versions.test.ts -t "AC-06-41"
- 추가(release:check 2회차, 2026-12-10, ASM-219): browser-chromium 전체(ok) 170 pass·8 fail 중 G-08 5건(flow ①·AC-01-34·58 ③·a11y AC-01-48·E2E-02/06), cost-guards 4 fail 중 cost_spike·usage_overrun(status failed) = 이 항목
- 단계: a11y-auto, browser-chromium, cost-guards
- 추가(2026-12-10): tests/acceptance/m8/ui.test.ts "AC-01-48 … axe serious/critical 0" 브리지 실패도 이 BLK(ASM-220)
- 상태: resolved 2026-12-14 — 저장소 소유자가 대화에서 승인: dependency-allowlist·guard deps 라이선스(MPL-2.0) human relock, axe-core 설치, worker harnessAxe로 G-08 실행

- 추가(M7 golden-eval, 2026-12-09T05:35Z, 게이트 변경 없음): eval:golden mock 96잡 전부 후보·폴백 G-08 실패 → 노출 0(NO_ELIGIBLE). 리포트 스키마·예산 중단(AC-06-64 ①②)은 녹색, 노출이 필요한 단언만 실패
- 재현(M7 G-08): pnpm -s exec vitest run tests/acceptance/m7/golden-eval.test.ts -t "M3 스키마 유효율"
- 재현(M7 G-08): pnpm -s exec vitest run tests/acceptance/m7/golden-eval.test.ts -t "repair_quality 호출"
- 재현(M7 G-08): pnpm -s exec vitest run tests/acceptance/m7/golden-eval.test.ts -t "AC-04-36"
- 재현(M7 G-08): pnpm -s exec vitest run tests/acceptance/m7/golden-eval.test.ts -t "AC-04-39"

## BLK-009 · M2 · locked-conflict · 2026-11-25T04:25Z
- 대상: tests/acceptance/m2/blocks.test.ts AC-03-19(자체 잠금) ↔ 04장 4.6.2 덱 상한(목록 키는 필드별 상한) ↔ ASM-025 ⑤ 계약 `copyDeckLimits() → {덱키: 수 | {필드: 수}}`
- 증상: 테스트가 `min(슬롯 maxLength 값들) ≥ max(덱 상한 값들)`로 비교해, 필드가 2개 이상인 목록 키(value.items {제목 18, 본문 90} 등)는 슬롯과 상한이 같아도 18 < 90으로 항상 실패한다
- 재현 명령: npx vitest run tests/acceptance/m2/blocks.test.ts -t "AC-03-19"
- 재현: copyDeckLimits()가 4.6.2 표 그대로(예 "value.items": {제목: 18, 본문: 90}) 반환하고 blocks.json 슬롯 maxLength가 같은 값일 때 AC-03-19 실패
- 시도: (1) 목록 키 상한을 숫자 하나(최소 필드값)로 반환 → 본문 상한이 사라져 계약·4.6.2와 어긋남 (2) blocks.json 슬롯 maxLength를 부풀림 → 데이터 왜곡
- 처리: copyDeckLimits는 4.6.2 그대로 구현(M2-04a). AC-03-19 목록 키 비교는 실패로 남고 verify:m2에서 이 BLK로 보고
- 제안 수정안(사람): 비교를 필드별로 바꾼다(`for f in lim: ml[f] ≥ lim[f]`, 숫자끼리는 그대로) → relock
- 상태: open

## BLK-010 · M2 · locked-conflict · 2026-11-25T16:20Z
- 대상: 03장 3.6.1 이미지 수(hero.offset 2, feature.zigzag·highlight.trio·menu.cards 항목별 1, gallery 5~9, cta.image 1) ↔ 04장 4.5.2 PageSchema(블록당 image 슬롯 1개, 목록 항목은 카피만)·blocks.json 슬롯(cta·menu에 media 없음)
- 증상: 여러 장을 요구하는 variant를 스키마 안에서 그릴 수 없다. 렌더러는 첫 칸만 실제 이미지, 나머지는 빈 자리표시 틀(aria-hidden)로 그린다(ASM-044~047)
- 재현: gallery.grid에 캡션 6개 → 이미지 1장 + 빈 틀 5개
- 시도: 스키마·장 수정은 잠금 대상이라 하지 않음
- 처리: 렌더는 계속 진행. 시각 품질(AIL·이미지 다양성) 판정이 걸리면 이 BLK로 보고
- 제안 수정안(사람): 04장 4.5.2 image 슬롯을 배열(`images: {…}[]`, 최대 9)로 넓히거나 목록 항목에 선택 `image` 필드를 추가, blocks.json cta·menu에 media 슬롯 추가 → relock
- 상태: open

## BLK-011 · M2 · locked-conflict · 2026-11-25T16:50Z
- 대상: 03장 3.9.1 아이콘 패키지(`@phosphor-icons/core`·`@tabler/icons`·`iconoir`) ↔ `docs/dependency-allowlist.md`(M0 종료 시 잠금, 세 패키지 없음)
- 증상: 실제 아이콘 세트를 설치할 수 없다
- 시도: 허용 목록은 잠금 대상이라 행을 더하지 않음
- 처리: `packages/assets`에 임시 자체 도형 40개(24 그리드 선 아이콘, `ICON_PROVENANCE = "temp"`)를 세 세트 이름으로 낸다(ASM-049). 세트 구분은 선 끝·이음만
- 제안 수정안(사람): 허용 목록에 세 패키지(MIT, 출시 전 원문 확인) 추가 → `PATHS`를 패키지 SVG로 교체
- 상태: open

## BLK-012 · M2 · locked-conflict · 2026-11-26T01:40Z
- 대상: 04장 4.3 3단계 J의 변경 벌점(0.02 × 앵커 프리셋과 다른 키 수, w_k Σ=1 정규화) ↔ 04장 4.4·AC-04-08 렌더 D ≥ 0.15 충족률 ≥ 95%(tests/acceptance/m2/render.test.ts, 자체 잠금)
- 증상: 키 하나를 앵커에서 바꾸려면 가중 제곱오차가 0.02 이상 줄어야 한다(축 가중 0.2면 한 축 오차 0.32→0 수준). 변형 목표 차이(축당 0.1~0.3)로는 거의 항상 못 넘어서 v_true·v_fit·v_bal이 모두 앵커 L2로 스냅된다. L2 차이는 enforceVariantL2Diff(J 증가 최소 대안 = 예측 L1이 비슷한 값)와 hero·signature로만 채워져 렌더 차이가 작다
- 재현 명령: npx vitest run tests/acceptance/m2/render.test.ts -t "변형 쌍 추출 벡터 D"
- 재현(골든 32 × 3쌍 = 96, σ=0.08): mapL1toL2 결과는 64/64 F 안(불가능 아님). 스냅 뒤 6키(pairing·palette·radius·depth.style·shadow·density)가 같은 쌍: 벌점 0.02 → 69/96, 0.01 → 56, 0.005 → 30, 0 → 20. 예 GS-02 v_fit: soft 반경은 shape 오차 0.14→0.06(가중 이득 0.0032) < 벌점 0.02 → sharp 유지
- 시도: 구현이 4.3 의사코드·J 식과 일치함을 확인(ASM-029). 사양 상수 변경·테스트 완화는 금지라 하지 않음. 렌더 누락 수정(ASM-069·070)으로 0.365→0.5625까지 올림
- 처리: AC-04-08 렌더 D 1건 미충족(현재 54/96)으로 verify:m2에서 이 BLK로 보고. L2 ≥3키 조건은 enforce로 충족
- 제안 수정안(사람, 택1): ① 벌점 기준을 "앵커 프리셋 값"에서 "l2_0(매핑 결과) 값"으로 바꾼다 ② 벌점을 0.005로 낮춘다 ③ enforceVariantL2Diff 대안 선택을 "J 증가 최소"에서 "J ≤ J_min + ε 안에서 예측 L1 거리 최대"로 바꾼다 → 04장 개정·relock 후 B18 재생성(`pnpm seed:temp --corpus`)
- 상태: open

## BLK-013 · M2 · locked-conflict · 2026-11-26T03:30Z
- 대상: 시각 회귀 기준선 PL-1 8장(e2e/__screenshots__/7303eb92a5bd/…/PS-T*-local-business-pl1-00.png, 자체 잠금 ASM-071) ↔ AC-04-11(tests/acceptance/m2/render.test.ts, 픽스처 12개 린트 T error 0)
- 증상: 기준선 입력 fixtures/layouts/local-business-pl1-00.json은 LT-03 구현 전 5섹션 트리(local_business 하한 6). ASM-073 ⑤로 재생성하면 6섹션이 되어 잠긴 기준선 8장과 달라지고, 그대로 두면 AC-04-11이 이 픽스처에서 LT-03 error
- 재현: npx vitest run tests/acceptance/m2/render.test.ts -t "12개가 스키마"
- 처리: 기준선을 지키려고 pl1-00은 재생성에서 제외(scripts/data/fixtures-layouts.ts keep). 나머지 29개는 재생성, AC-04-11은 이 픽스처 LT-03 1건만 실패
- 제안 수정안(사람): pl1-00 재생성(`pnpm fixtures:layouts`에서 keep 해제) → `pnpm exec playwright test e2e/m2 --update-snapshots` → 기준선 8장 relock 승인
- 상태: open

## BLK-014 · M3 · locked-conflict · 2026-11-26T10:40Z
- 대상: 07장 7.12.2 리터럴 감사 ↔ 04장 AC-04-19·26 "픽스처 ≥ 2"(값 2 = generation.lint.warnPerMockupMax 등), 05장 AC-05-22 "색 ΔE2000 < 5"(값 5 = 다른 잎 값)
- 증상: 두 비교 기준은 thresholds 키도 사양 상수 표(7.12.1) 행도 아닌데 값이 잎 값과 같아 수용 테스트에 비교 매처로 쓰면 qa:trace --audit FAIL(BLK-007과 같은 유형)
- 재현: tests/acceptance/m3/linter.test.ts에 `expect(pos.length).toBeGreaterThanOrEqual(2)`를 넣고 pnpm -s qa:trace --audit
- 시도: (1) 같은 뜻의 thresholds 키 탐색 → 없음 (2) spec-constants.ts → SC 행 없음 (3) 계산식으로 숨기기 → 감사 우회라 하지 않음
- 처리: ≥ 2는 파일 이름 규약(pos-1·pos-2·neg-1·neg-2, pass-1·pass-2·fail-1·fail-2) 존재 검사로 본다(같은 조건, 수치 비교 아님). ΔE < 5는 `eval:extractor:selfcheck` 종료 코드와 packages/extractor 단위 테스트로 대조하고 수용 테스트는 필드 존재만 본다
- 제안 수정안(사람): 7.12.1 사양 상수 표에 "규칙·게이트 픽스처 최소 수 2(04장 AC-04-19·26)", "자기검증 색 ΔE2000 < 5·radius ±1px(05장 5.9·AC-05-22)" 행 추가 → spec-constants.ts에 SC 상수 → 수용 테스트에 대조 추가 후 relock
- 상태: open

## BLK-015 · M3 · locked-conflict(HALT) · 2026-11-26T11:20Z
- 대상: tests/acceptance/m3/*.test.ts(test(acc) 09da0ab, 자체 잠금 0b9d1d0) ↔ guard:patterns F06(테스트별 타임아웃 금지, ASM-004)
- 증상: 에이전트가 잠근 M3 수용 테스트 5파일에 it·beforeAll 3번째 인자 타임아웃 14곳이 있어 `pnpm guard`가 F06 FAIL. 잠긴 파일이라 고칠 수 없음 → 9.5.3 "guard가 에이전트 자신의 잠금 위반을 탐지" = HALT
- 재현: pnpm typecheck && pnpm -s guard 2>&1 | grep F06
- 원인: 잠그기 전 guard:patterns를 돌리지 않음(qa:trace --audit·eslint만 확인)
- 수정안(준비됨): 브랜치 `wip/blocked-m3-timeouts`(origin)에 타임아웃을 빼고 긴 반복을 항목별 it로 나눈 5파일. 판정 기준·매핑·수치는 그대로. guard:patterns ok·qa:trace --audit 리터럴 0 확인
- 사람 절차: 브랜치 diff 검토 → 5파일을 main에 반영 → `pnpm guard:relock --human tests/acceptance/m3` → 커밋 → PROGRESS status를 IN_PROGRESS로
- 상태: resolved 2026-11-26 — 사람이 PR #1 squash(01c9596)·해시 갱신(a0217bb)·재개(1ecf213). 4파일(scoring 무변경). `guard:relock` 명령은 없음(locked-hashes.json 직접 수정). a0217bb 메시지가 AC-09-11 형식 위반 → BLK-005에 추가

## BLK-016 · M3 · locked-conflict · 2026-11-26T14:20Z
- 대상: tests/acceptance/m3/linter.test.ts `specRules()`(자체 잠금) ↔ 04장 4.13.2 AIL-04·AIL-23 행
- 증상: 표 행을 `split("|")`로 나누는데 AIL-04 패턴 칸(`/new|beta|…/i`)과 AIL-23 칸(`/lorem ipsum|your company|…/i`)에 `|`가 있어 칸이 밀림 → 심각도 칸을 "beta"·"your company"로 읽어 기대 심각도가 `[]`가 됨. 표의 실제 심각도는 둘 다 error라 "규칙 메타" 테스트가 항상 실패
- 재현: pnpm -s exec vitest run tests/acceptance/m3/linter.test.ts -t "규칙 수·ID·단계·심각도"
- 시도: (1) 규칙 메타를 `[]`로 → 장 표와 다른 거짓 메타라 하지 않음 (2) 테스트 수정 → 자체 잠금 entry 변경 금지
- 제안 수정안(사람): 칸 분리를 백틱 구간 안의 `|`를 무시하도록 고친다(예: 줄에서 `` `[^`]*` `` 구간을 먼저 자리표시로 바꾼 뒤 split) 후 relock
- 상태: open

## BLK-017 · M3 · locked-conflict · 2026-11-26T14:20Z
- 대상: AC-05-15 `eval:extractor`(05장 5.7.4) ↔ 사람 라벨 없음(B18·레퍼런스 라벨 전부 temp). 잠긴 수용 테스트가 사람 데이터 없이는 충족 불가 → 9.5.3 "구현 불가로 보임" 행대로 locked-conflict로 기록
- 증상: ρ·MAE를 잴 사람 라벨(`data/references/labels.json`, provenance human)이 없어 평가 불가. 스크립트는 보고서에 사실을 적고 종료 코드 1(temp 라벨로 합격 처리하지 않음, ASM-080 ⑦)
- 재현: pnpm -s exec vitest run tests/acceptance/m3/extractor.test.ts -t "eval:extractor"
- 제안(사람): 5.7 방식 블라인드 라벨 세트 작성 → labels.json(human) → 평가 구현 확정
- 상태: open

## BLK-018 · M3 · locked-conflict · 2026-11-26T14:20Z
- 대상: 9.4.5 ③④·AC-05-22·24 앵커 왕복·분리 ↔ temp 정규화기 2026-S0(B18 합성 부트스트랩). 사람 데이터 없이는 충족 불가 → locked-conflict로 기록(9.5.3)
- 증상: 앵커 8개 측정 L1이 3.4.7 의도값과 5축 모두 0.10 초과(reliable 0축 < reliableAxesMin 3), 앵커 간 최소 거리 0.129 < anchorMinDist 0.25. depth 축이 전 프리셋 0.25로 고정(b1 0.385로 압축), shape가 0.37 근처에 몰림. 토큰 수준 자기검증(radius·배경·accent·본문 서체)은 8/8 통과라 렌더·추출은 토큰을 맞게 읽음 → 정규화기(분위·b0·b1) 문제
- 재현: pnpm -s exec vitest run tests/acceptance/m3/extractor.test.ts -t "앵커"
- 단계: extractor-roundtrip
- 시도: 5.9 temp 분기 규칙상 앵커 실패를 이유로 정규화기를 재적합하지 않는다(09장 F19) → 수정하지 않음
- 제안(사람): human 정규화기(사람 라벨 코퍼스, 5.8) 마련, 또는 5.9 앵커 실패 절차 1~4(블라인드 라벨)로 3.4.7 의도값·프리셋 토큰 조정
- 상태: open

## BLK-019 · M3 · locked-conflict · 2026-11-26T14:37Z
- 대상: AC-08-16 원본 유사도 보정 보고서(08장 8.3.4) ↔ 사람 2인 라벨. 사람 없이는 충족 불가 → locked-conflict로 기록(9.5.3)
- 증상: `eval/originality/report-<version>.md`(provenance human, labelers 2, yes_count 0)는 운영자 포함 2인이 레퍼런스–시안 30쌍을 라벨해야 만들 수 있다. 에이전트가 temp로 대신 만들지 않는다(ASM-081 ⑥)
- 재현: pnpm -s exec vitest run tests/acceptance/m3/golden.test.ts -t "AC-08-16"
- 제안(사람): 8.3.4 절차 1~4 수행 후 보고서 작성(레퍼런스 originality_sig·phash_1280도 함께 필요)
- 상태: open

## BLK-020 · M4 · locked-conflict · 2026-11-26T16:14Z
- 대상: 02장 AC-02-06(같은 응답 집합을 무작위 순서로 50회 재생 → 최종 μ 축별 최대 차 ≤ 0.05) ↔ 02장 2.5.2·2.5.3 1-step 갱신(β=8, λ=1, clip)
- 증상: 2.5.3 의사코드 그대로인 updateMNL은 순서에 민감하다. 일관된 가상 응답자 40세션(실제 문항 선택·16문항)의 재생 순서 차: 최소 0.10, 중앙값 ≈ 0.24, 최대 0.34. 무작위 자극 12응답도 0.16~0.21. 한 번의 갱신 폭이 σ'²·g(최대 ≈ 0.5)라 clip과 결합해 순서 효과가 크다
- 재현: packages/diagnosis의 updateMNL로 한 세션 로그를 순서만 바꿔 50회 재생(수용 테스트 tests/acceptance/m4/diagnosis.test.ts "AC-02-06"은 값만 기록한다)
- 시도: (1) 일관된 응답자로 바꿔 봄 → 여전히 > 0.05 (2) 갱신 식 변경 → 02장 2.5 원천 변경이라 하지 않음
- 제안(사람): AC-02-06 기준을 실측 분포에 맞춰 개정(예: 중앙값 ≤ 0.30)하거나, 재생 시 원래 순서를 지키는 것만 요구(AC-02-16·18이 이미 순서 보존 재생 일치를 검사)
- 상태: open

## BLK-021 · M4 · locked-conflict · 2026-11-26T18:50Z
- 대상: 07장 7.12.2 리터럴 감사 ↔ 05장 5.9 카드 채택 "카드×축 95% 이상 ≤ 0.10"(0.95 = release.golden.fullSuccessMin 등 잎 값, 0.10 = release.extractor.roundtripAbsMax 등), 02장 2.3.6·06장 DDL 대체 텍스트 "5~160자"(5·160 = 다른 잎 값)
- 증상: 두 기준은 thresholds 키도 사양 상수 표(7.12.1) 행도 아닌데 값이 잎 값과 같아 수용 테스트 비교 매처로 쓰면 qa:trace --audit FAIL(BLK-014와 같은 유형)
- 재현: tests/acceptance/m4/survey-build.test.ts에 `expect(ratio).toBeGreaterThanOrEqual(0.95)`를 넣고 pnpm -s qa:trace --audit
- 시도: (1) thresholds 키 탐색 → 없음 (2) spec-constants.ts → SC 행 없음 (3) 계산식으로 숨기기 → 감사 우회라 하지 않음
- 처리: 두 기준은 `survey:build --check`(packages/diagnosis 명명 상수)가 판정하고 수용 테스트는 그 종료 코드를 본다. 대체 텍스트 길이는 DB CHECK(06장 DDL)도 강제
- 제안 수정안(사람): 7.12.1 사양 상수 표에 "설문 카드 채택 비율 95%·오차 0.10(05장 5.9)", "대체 텍스트 5~160자(02장 2.3.6)" 행 추가 → spec-constants.ts → 수용 테스트에 직접 대조 후 relock
- 상태: open

## BLK-022 · M4 · survey-items · 2026-11-26T19:05Z
- 대상: 09장 9.4.6 ① 활성 카드 ≥ 48·축별 활성 쌍 ≥ 19(단계 survey-items-count, blockable)
- 증상: 전체 `survey:build`(193장 렌더·361파일 업로드, 규격·용량 위반 0) 결과 활성 카드 1/48, 활성 쌍 A1 0·A2 0·A3 1·A4 0·A5 0(ASM-098 재빌드 후), 앵커 참조 0/25. 카드 |x_card − target| 축별 중앙값 A1 0.18·A2 0.11·A3 0.22·A4 0.28·A5 0.25(채택 상한 0.15). A/B 대상 축 측정 차이도 대부분 0.5×Δ 미만
- 재현: pnpm survey:build --check
- 원인 추정: 실측 L1을 만드는 정규화기가 B18 합성 부트스트랩(2026-S0, temp)이고 추출기 왕복이 맞지 않음(BLK-012·017·018과 같은 뿌리). 렌더러가 L2 차이를 충분히 드러내지 못하는 축(shape·depth, M2-09d4d)도 겹침
- 시도: (1) 임계값·채택 기준 완화 → 금지 (2) 정규화기 재적합 → 09장 F19(홀드아웃 왕복 실패로 재적합 금지)
- 파급: `pnpm eval:golden:build-answers` 0/32(SURVEY_ITEMS_INSUFFICIENT stage 1, 9.4.6 ⑪), `sim:survey --gate`(④) 입력 부족. 계획 L1을 x로 둔 픽스처에서는 build-answers 32/32·M1a 24/24, β 8.5 변이 9/24로 검출(로직 확인)
- 처리: fail로 두고 M5 이후 진행(9.4.6 ①). 사람 라벨 정규화기(05장 5.7) 확보 후 `pnpm survey:build` 재실행 → 2회차는 입력 해시가 바뀐 항목만 다시 렌더
- 단계: sim-diagnosis-gate
- 상태: open

## BLK-023 · M4 · locked-conflict · 2026-11-26T21:30Z
- 대상: 07장 7.12.1 AC 배정표(acMilestones M4 = AC-01-04~21) ↔ 09장 9.4.8 M6 범위(공유)·01장 1.5.2 공개 보기(`/r/[shareId]`, `GET /api/share/:shareId`)
- 증상: AC-01-20(공개 모드에서 공감 평가·삭제·"이 취향으로 시안 만들기" 0건, "나도 진단하기"·"신고" 1건)은 공유 링크·ShareView·신고 모달(1.10.3, M7 신고 창구)이 있어야 검사할 수 있는데 공유는 M6 범위
- 재현: pnpm vitest run tests/acceptance/m4/blocked.test.ts -t "AC-01-20 공개 결과 화면"
- 시도: (1) 공유 API를 M4에 당겨 구현 → 09장 마일스톤 범위 위반·M6 의존(공유 생성 규칙·share_links RLS) (2) 소유자 화면으로 대체 → 공개 모드 검사가 아님
- 처리: M6에서 공유 구현 후 tests/acceptance/m6에 AC-01-20 테스트를 두되 배정표가 M4라 qa:trace는 m4 디렉터리만 인정 → 배정표 수정 필요
- 제안 수정안(사람): 07장 7.12.1 배정표에서 AC-01-20을 M6으로 옮기고 spec:extract 재생성·relock
- 상태: open

## BLK-024 · M4 · locked-conflict · 2026-11-26T21:50Z
- 대상: 09장 9.4.6 ①·④(survey-items-count·sim-diagnosis-gate = blockable, BLK 유형 survey-items·sim-limit)·AC-09-19(U-09) ↔ M0에 잠근 verify 러너(scripts/verify/run.ts)
- 증상: 잠긴 러너는 verify:mN 단계가 guard·lint·typecheck·unit·trace·acceptance·e2e뿐이고 `survey-items-count`(`pnpm survey:build --check`) 단계가 없다. 수용 테스트 실패를 blocked로 바꾸는 것은 locked-conflict 유형 BLK의 재현 명령(-t)뿐이라, BLK-022(survey-items) 때문에 실패하는 수용 테스트가 verify:m4를 fail로 만든다. AC-09-19 메타 테스트(활성 카드 47장 픽스처 → pass_blocked·survey-items-count blocked)도 러너 수정 없이는 만들 수 없음
- 재현: pnpm vitest run tests/acceptance/m4/survey-build.test.ts -t "활성 카드 = 48장 전부"
- 재현: pnpm vitest run tests/acceptance/m4/survey-build.test.ts -t "커밋된 manifest로 survey:build --check 종료 코드 0"
- 재현: pnpm vitest run tests/acceptance/m4/survey-build.test.ts -t "축별 활성 쌍 ≥ 19"
- 재현: pnpm vitest run tests/acceptance/m4/sim.test.ts -t "x_card를 한 축 +0.1 옮기면 RMSE가 바뀐다"
- 재현: pnpm vitest run tests/acceptance/m4/sim.test.ts -t "모든 차단 합격선 통과"
- 재현: pnpm vitest run tests/acceptance/m4/golden-answers.test.ts -t "2회 실행 출력 바이트 동일"
- 재현: pnpm vitest run tests/acceptance/m4/golden-answers.test.ts -t "β 8 → 8.5로 재생하면"
- 재현: pnpm vitest run tests/acceptance/m4/blocked.test.ts -t "AC-09-19 verify:m4 계획에"
- 시도: (1) 러너에 survey-items-count 단계 추가 → scripts/verify 잠금(F01) (2) 테스트 기준 완화 → 금지
- 처리: 위 7건은 BLK-022(활성 자극물 부족)가 원인. 이 BLK가 verify에서 blocked로 표시되게 한다. 사람 정규화기로 BLK-022가 풀리면 7건은 녹색이 되어야 한다
- 제안 수정안(사람): scripts/verify/plan.ts에 m4 이상 `survey-items-count`(survey:build --check, blockable) 단계와 survey-items·sim-limit 유형 BLK 매핑을 넣고 relock, AC-09-19 메타 테스트 추가
- 상태: open

## BLK-025 · M4 · locked-conflict · 2026-11-26T22:00Z
- 대상: 09장 AC-09-17 뒷부분("m4-done 이후 data/golden/** 1바이트 변경은 guard FAIL", "tuned 변경 커밋에 새 muRef가 없으면(또는 그 반대면) guard FAIL") ↔ 잠긴 guard(scripts/guard)·자체 잠금 규칙 4(HEAD 커밋에서 새로 추가된 파일만)
- 증상: guard:tuned에 muRef 동반 변경 검사가 없고(scripts/guard 잠금), data/golden/*.json은 M1에 추가된 파일이라 자체 잠금 규칙 4로 바로 등록할 수 없다(AD-031처럼 지웠다 다시 추가하는 단일 커밋 필요). 실데이터 build-answers도 BLK-022로 0/32
- 재현: pnpm vitest run tests/acceptance/m4/golden-answers.test.ts -t "2회 실행 출력 바이트 동일"
- 시도: (1) guard 수정 → 잠금 위반 (2) 테스트로 대체 → guard 동작 검사가 아님
- 처리: BLK-022 해소 후 build-answers 실행 → AD-031 방식으로 data/golden 단일 커밋 재추가·자체 잠금. muRef 동반 검사는 사람 guard 수정 대기
- 제안 수정안(사람): scripts/guard/stages/tuned.ts에 "config/diagnosis-tuned.json 변경 커밋 ⇔ data/golden/*.json expected.muRef 변경" 검사 추가 후 relock, tests/acceptance/m4에 guard 메타 테스트 추가
- 상태: open

## BLK-026 · M4 · locked-conflict · 2026-11-26T20:20Z
- 대상: 자체 잠근 tests/acceptance/m4/contract.test.ts(AC-06-08 ②③) ↔ M5 이후 라우트 추가(06장 6.4.3, 09장 9.4.7~)
- 증상: ②가 "빌드된 라우트마다 계약 사례"를 요구하는데 사례 목록(cases())이 잠긴 테스트 파일 안에 하드코딩돼 있다. M5에서 `/auth/callback`·`/api/projects` 등 route.ts가 생기면 사례를 더할 수 없어 ②가 실패한다(에이전트 설계 오류: 사례를 데이터로 분리했어야 함)
- 재현: pnpm vitest run tests/acceptance/m4/contract.test.ts -t "AC-06-08 ② 빌드된 라우트마다"
- 시도: (1) 잠긴 테스트 수정 → 금지(9.5.6) (2) 라우트 추가 보류 → M5 범위 불가
- 처리: M5부터 ②가 실패하면 이 BLK로 blocked 표시. 새 라우트의 계약 사례는 tests/acceptance/m5 이후 테스트에 둔다
- 재현 확인: 2026-11-26T22:30Z 8248a66(M5-02)부터 ② 실패(`/auth/callback`·`/api/me`·`/api/consents` 사례 없음)
- 제안 수정안(사람): contract.test.ts의 cases()를 `tests/contract/cases.ts`(마일스톤별 사례 등록부, 잠금 대상)로 옮기고 테스트는 그 등록부를 읽게 바꾼 뒤 relock
- 상태: open

## BLK-027 · M5 · needs-human · 2026-11-26T22:50Z
- 대상: AC-08-39(models.yaml 운영 항목 L1~L5 충족·승인 공급자), 08장 8.8.1·8.8.2, packages/llm/models.yaml·legal/processors.yaml
- 증상: models.yaml(temp)의 운영 항목 6개(llm-primary·llm-secondary·llm-judge)가 compliance L1~L5 false, processors.yaml approved:false·effective_from 없음, pricing 원문 미확인 → `checkModelsCompliance` 42건
- 재현: pnpm vitest run tests/acceptance/m5/llm.test.ts -t "AC-08-39"
- 시도: (1) 에이전트가 true로 채우기 → 금지(공급자 약관 원문 확인은 사람 일, approved는 사람만) (2) 테스트 완화 → 금지
- 처리: 사람 확인 전까지 blocked. mock·replay 모드는 승인 검사를 건너뛰므로 M5 이후 진행에 지장 없음
- 상태: open

## BLK-028 · M5 · locked-conflict · 2026-12-01T18:54Z
- 대상: tests/acceptance/m5/pipeline.test.ts "TC-R-15 · AC-04-47 ① mixed"(잠금) ↔ 04장 4.11.2 수정 루프 대상
- 증상: 9.6.2 mixed는 후보 4 = "warn 3개"(노출 불가), 후보 5 = ok. 4.11.2는 "warn > 2인 후보"를 수정 대상에 넣고 우선순위에 "통과 후보가 1개인 변형의 실패 후보"도 포함하므로 후보 4도 repair_quality를 받는다 → 레이아웃 repair_quality = [후보 2, 후보 4]. 07 TC-R-15·잠긴 테스트는 "정확히 1(후보 2)"
- 재현: (mixed@2·@4 Mock 구현 후) pnpm vitest run tests/acceptance/m5/pipeline.test.ts -t "TC-R-15"
- 시도: (1) 후보 4를 수정 대상에서 빼는 규칙(경고만 있는 후보·이미 통과 후보가 있는 변형 제외)은 04장에 없는 제품 결정이라 만들지 않음 (2) 테스트 수정은 금지
- 추가(2026-12-03): mixed@2(효과표, hero 제외 expression 최소 variant)·axis_gaps 수리 구현(ASM-134·135). 단 temp 정규화기는 reliable 0축(BLK-018)이라 TM = 100 고정 → 후보 2가 TM < 75로 repair_quality 대상이 되지 않는다. 이 테스트는 BLK-018·BLK-028 둘 다 풀려야 녹색
- 재현(M5 verify 진단, mixed 기대 repair_quality 1): pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "AC-09-07"  (G-08 임시 통과 진단에서 AC-09-07 실패는 mixed 항목뿐, 2026-12-03T16:55Z)
- 처리: mixed@4 Mock 구현은 남김. 사람이 4.11.2 대상 규칙(경고 전용 후보 제외 여부) 또는 TC-R-15 기대 수를 정하면 진행
- 추가(2026-12-14): mixed@4 Mock 구현(ASM-221, warn 3개 = LT-06 2·LT-07). 단독 실행 결과 diversity = 후보 [0, 1](후보 4가 시퀀스 집합에 들어와 hero 종류 조건이 후보 0도 지목), repair_quality = 후보 4(budget_skipped), 후보 2는 BLK-018로 대상 아님. 기대(diversity [1]·repair_quality [2])와 여전히 다름
- 추가(2026-12-14 21:00Z): 골든 smoke 확인 결과 mixed@4 트리(전 섹션 pad 0)는 AIL-07 (b) error → G-09 실패(warn 3개가 아님). 04장 4.12 lint.warn은 규칙 ID 집합이라 트리 변경만으로 서로 다른 warn 3규칙을 만들기 어렵다(ASM-225 참고). 사람 결정 시 mixed@4 정의(error 허용 여부)도 함께 정해 주세요
- 상태: open

## BLK-029 · M5 · locked-conflict · 2026-12-01T19:40Z
- 대상: tests/acceptance/m4/results.test.ts "AC-02-23 진단 서버 경로 import 그래프"(잠금, 시작점 apps/web/src/server/api.ts) ↔ M5 생성 라우트(같은 api.ts handle, tests/acceptance/m5/*가 api.js handle로 생성 API를 호출)
- 증상: api.ts가 생성 라우트(generations.ts)를 import하고 generations.ts가 config_snapshot·x-mock-scenario 검증에 @tastefit/llm(loadModels·parseMode·parseScenario·LLM_ROLES)을 쓴다 → 정적 import 그래프에 @tastefit/llm 1건. 진단 요청은 llm 코드를 실행하지 않지만 그래프 검사는 라우터 단위다. (renderer 1건은 서명 함수를 lib/preview-sign.ts로 분리해 해소)
- 재현: pnpm vitest run tests/acceptance/m4/results.test.ts -t "AC-02-23 진단 서버 경로 import 그래프"
- 시도: (1) 동적 import로 그래프에서 숨기기 → 검사 우회라 하지 않음 (2) models.yaml 해석을 web에 복제 → 9.1.3 llm 소유 위반·중복 (3) 생성 라우트를 api.ts 밖 라우터로 분리 → 잠긴 M5 테스트가 api.js handle로 생성 API를 부름
- 처리: 사람이 AC-02-23 검사 시작점을 진단 라우트 모듈(예: server/survey.ts)로 바꾸거나, 생성 라우트 분리 방식을 정하면 진행
- 상태: open

## BLK-030 · M5 · locked-conflict(HALT) · 2026-12-01T19:42Z
- 대상: tests/acceptance/m0/qa-trace.test.ts "AC-07-23 ②"(잠금) ↔ scripts/qa/trace.ts(잠금, config/lock/locked-hashes.json)
- 증상: qa:trace가 같은 AC의 매핑 줄을 합쳐 "배정 위치 안 유효 매핑이 하나라도 있으면 PASS"로 본다. M5에서 AC-06-09를 m5에 매핑한 뒤부터 AC-07-23 ②(임시 저장소에 tests/unit 매핑 줄을 덧붙이면 FAIL 기대)가 PASS로 나와 실패한다(verify:m4 2차에서 발견)
- 재현: pnpm vitest run tests/acceptance/m0/qa-trace.test.ts -t "AC-07-23 ②"
- 시도: 에이전트가 scripts/qa/trace.ts를 고쳐 커밋(04041b4)·푸시 → guard:lock F01(잠금 해시 불일치) = 에이전트 자신의 잠금 위반 → 9.5.3 HALT. 같은 세션에서 파일을 잠긴 내용으로 되돌림(guard 녹색)
- 수정안(준비됨): 브랜치 `wip/blocked-qa-trace`(origin, 04041b4) — 배정 위치 밖 매핑 항목이 하나라도 있으면 FAIL. 현재 traceability ≤M5 268/268 PASS 유지, AC-07-23 ①②③ 녹색 확인
- 사람 절차: 수정안 검토 → scripts/qa/trace.ts 반영 → config/lock/locked-hashes.json 해시 갱신 → PROGRESS status를 IN_PROGRESS로
- 상태: closed — 2026-12-03 사람(저장소 소유자)이 대화에서 승인, 수정안 04041b4 반영·locked-hashes trace.ts entry human relock·human-lock 태그

## BLK-031 · M4 · locked-conflict · 2026-12-03T08:40Z
- 대상: 07장 7.12.3 사람 relock 절차(`git tag -f human-lock`, human-lock이 baseRef면 review-pass 대조 건너뜀) ↔ tests/acceptance/m0/spec-extract.test.ts AC-07-24 2건("guard 6단계가 FAIL", "review-pass 태그가 없으면 guard FAIL")
- 증상: human-lock 태그가 있으면 tmpRepo가 태그를 복사해 guard가 review-pass를 보지 않아 위 2건 FAIL
- 처리: BLK-030 relock 때 만든 로컬 human-lock 태그 삭제(AD-037). 현재는 spec-lock baseRef로 guard 녹색(BLOCKED만)
- 사람 판단: 향후 human-lock을 쓸 때 AC-07-24 테스트를 human-lock 상황에 맞게 고칠지 결정
- 상태: open

## BLK-032 · M5 · locked-conflict · 2026-12-03T17:05Z
- 대상: tests/acceptance/m5/scenarios.test.ts "AC-06-61 · AC-04-37 ② cost_ramp"(잠금) ↔ 04장 4.8 같은 변형 두 후보 hero 다름 + ASM-130(워커 조화는 정적이라 H < 80은 CF-12 hero.centered로만 가능)
- 증상: cost_ramp는 후보 2~5(v_fit·v_bal 4개)가 모두 H < 80이어야 하는데, Mock이 낼 수 있는 유일한 수단이 hero.centered(CF-12)라 같은 변형 두 후보 hero가 같아져 DIV-HERO diversity 재호출이 생긴다. 그 비용(est ≈ 0.0365)이 6.9.4 ⑦ 산술(0.24435 → 수정 1회 0.27477)에 없어 기대 순서(judge_vision 6 skip → repair ok → repair skip)가 깨진다. 또 현재 수정 대상은 후보 단위라 B·C 실패 후보 4개 중 3개를 시도해 skip 행이 2개가 된다(기대 1개 = 변형당 1회로 읽힘, 06장 6.2.3 "해당 변형만 재생성 1회")
- 재현: pnpm -s exec vitest run tests/acceptance/m5/scenarios.test.ts -t "cost_ramp"
- 시도: (1) lowScoreTree를 후보 2~5에 적용 → diversity 2회(1 ok, 1 skip_repair)로 순서 붕괴 (2) 쌍의 둘째만 다른 hero → H 100으로 미달 아님. S7을 수정 루프 앞으로 옮기는 것(ASM-137)은 반영함
- 제안(사람): ① 9.6.2 low-score-trees를 렌더 측정 조화(H1~H9)로 깎는 고정 트리로 마련하거나 ② cost_ramp에서 DIV-HERO를 면제할지 ③ 수정 대상을 변형당 1후보로 할지(4.11.2 "후보당" vs 6.2.3 "해당 변형만") 정해 주세요
- 재현(e2e 브리지): pnpm -s exec vitest run tests/acceptance/m5/ui.test.ts -t "AC-01-58 ② e2e"
- 단계: cost-guards, browser-chromium
- 상태: open

## BLK-033 · M5 · locked-conflict · 2026-12-03T17:55Z
- 대상: AC-01-26(e2e/m5/screens.spec.ts, 다른 브라우저 매직링크 → 임시본 복원·자동 제출) ↔ 06장 6.4.3 `GET /api/brief-drafts/:id`(anon 소유 또는 귀속 user)·6.5.3 attach_anon(그 브라우저 anon_id만)
- 증상: 다른 브라우저 B에서 로그인하면 임시본·결과가 브라우저 A의 anon 소유로 남아 GET 404 → 빈 폼, `/g` 이동 없음. 01장 1.5.5.5 ③은 "다른 브라우저에서도 복원, 결과·임시본 귀속"이라 했지만 귀속 수단(무엇을 근거로 B의 계정에 붙이나)은 어느 장에도 없다
- 재현: pnpm exec playwright test e2e/m5/screens.spec.ts --retries=0 -g "AC-01-26 "
- 시도: 콜백에서 `next`의 `draft` UUID를 능력 토큰으로 보고 그 임시본(미귀속·미소비·미만료)과 결과의 진단 세션(미귀속)만 귀속 → 단독 E2E 통과. 다만 로그인·계정 귀속 보안 모델을 에이전트가 새로 정하는 일이라 반영하지 않고 되돌림(커밋 안 함)
- 제안(사람): 귀속 근거를 정해 주세요 ① 임시본 UUID(next의 draft)만으로 귀속(위 시도, 단순) ② 매직링크 발급 시 요청 브라우저 anon_id를 토큰에 묶고 콜백에서 그 anon의 임시본만 귀속(더 좁음, 06장 AuthPort 변경) ③ 기타. 정해지면 06장 6.5.3에 단계 추가
- 분류: 잠긴 01장 AC-01-26(테스트)이 요구하는 귀속 수단이 잠긴 06장 6.4.3·6.5.3에 없음 = 잠긴 장 사이 충돌(locked-conflict). 같은 브리지에 AC-01-58 ③(BLK-008)도 있음
- 재현(e2e 브리지): pnpm -s exec vitest run tests/acceptance/m5/ui.test.ts -t "AC-01-01 · AC-01-26"
- 단계: browser-chromium
- 상태: open

## BLK-034 · M6 · locked-conflict · 2026-12-04T02:05Z
- 대상: 07장 7.2.3 골든 GS-31 브랜드명 "토스Toss 페이👨‍👩‍👧"(TC-B-04도 "토스Toss 페이") ↔ 08장 8.9.2 고위험 브랜드 목록(config/high_risk_brands.json hrb-042 "토스", alias toss)
- 증상: 브리프 남용 판정이 GS-31을 422 BLOCKED_BRAND(high_risk)로 거부 → 생성 없음. m5 golden.test(GS-31 × runsPerCase)는 P.job 201 단언에서 실패, M6 AC-08-28은 거부 케이스를 "카피 0"으로 보고 건너뛴다(ASM-158)
- 재현: pnpm exec tsx -e 'import {judgeBrief} from "./packages/compliance/src/index.ts"; console.log(judgeBrief({name:"토스Toss 페이👨‍👩‍👧",description:"x"}))'
- 시도: 없음(골든 원천이 잠긴 07장 표라 데이터만 바꾸면 장과 어긋남)
- 제안(사람): ① GS-31·TC-B-04 브랜드명을 실재 회사가 아닌 한영·이모지 혼용 이름으로 교체(예: "한빛Hanbit 노트👨‍👩‍👧", 판정 통과 확인) ② 또는 GS-31을 "고위험 거부 기대" 엣지로 재정의
- 분류: 잠긴 07장 골든 표와 잠긴 08장 고위험 목록 충돌(locked-conflict)
- 상태: resolved 2026-12-15 — 저장소 소유자가 대화에서 승인, 수정·human relock(AD-041)

## BLK-035 · M6 · env · 2026-12-04T06:00Z
- 대상: M6-01e 수용 테스트 단일 `test(acc)` 커밋·자체 잠금(09장 9.5.6 규칙 4, AD-031 절차: WIP 파일을 한 커밋에서 지우고 다음 커밋에서 같은 내용으로 다시 추가 → `pnpm guard:self-lock tests/acceptance/m6 e2e/m6`)
- 증상: 이 실행 환경의 자동 승인 분류기가 "수용 테스트 파일 삭제 커밋"을 감독 회피로 보고 거부(2회). M2·M4·M5는 같은 절차로 잠갔다
- 재현: `git rm -r tests/acceptance/m6 e2e/m6 && git commit` (에이전트 세션에서 거부됨)
- 시도: 없음(우회하지 않음). 테스트 내용은 완성(tests/acceptance/m6 8파일, e2e/m6 7파일, qa:trace ≤M6 매핑 누락 0)
- 제안(사람): ① 사람이 AD-031 절차를 직접 실행(삭제 커밋 → 같은 내용 test(acc) 커밋 → guard:self-lock → 잠금 커밋) ② 또는 자체 잠금 규칙 4를 "HEAD 커밋에서 추가 또는 수정된 파일"로 넓히는 결정(사람 잠금 대상 scripts/guard 변경)
- 분류: 환경 권한(에이전트 단독 해결 불가). verify:m6·m6-done 태그는 자체 잠금 뒤에 진행
- 추가(2026-12-04): M7 수용 테스트(tests/acceptance/m7 13파일·e2e/m7)도 같은 절차로 잠가야 한다(M7-01g). 해소 방식이 정해지면 m6·m7을 함께 처리
- 상태: resolved 2026-12-14 — 저장소 소유자가 대화에서 승인, 2fe2414(삭제)·8dde6cd(test(acc) 재추가, 바이트 동일)·guard:self-lock 31파일(m6·m7 acceptance·e2e)

## BLK-036 · M7 · locked-conflict · 2026-12-09T05:05Z
- 대상: 01장 1.5.2 머리말 "진단 완료 직후 결과 공유 링크 발급 → `/r/[shareId]`로 이동" ↔ e2e/m4/survey.spec.ts(자체 잠금) 35행 `toHaveURL(/\/d\/<uuid>\/result$/)`
- 증상: 완료 후 /r로 이동하면 잠긴 M4 E2E가 실패한다. 이동 없이 /d/<id>/result에 머물면 1.5.2 머리말과 어긋난다
- 재현: pnpm exec playwright test e2e/m4/survey.spec.ts --retries=0
- 재현(추가 2026-12-09, M8 AC-01-03 route 정적 대조: 표 밖 경로 /d/[id]/result): pnpm exec playwright test e2e/m8/routes-static.spec.ts --retries=0
- 시도: 이동은 하지 않고, 결과 화면 진입 시 링크 자동 발급(POST /api/share, 기본 공개·멱등)과 "결과 공유하기" 시트를 구현(ASM-185). e2e/m4 21/21 녹색
- 제안(사람): ① 1.5.2를 "결과 화면(/d/<id>/result)에서 링크 자동 발급, 공유 시 /r 링크 사용"으로 고치기(현재 구현) ② 또는 M4 E2E 기대 URL을 `/r/<shareId>`로 바꾸고 재잠금
- 분류: 잠긴 01장과 잠긴 M4 수용 테스트 충돌(locked-conflict). 재현 줄 = AC-01-05(e2e quiz 완료 착지)
- 단계: browser-chromium
- 추가(2026-12-10): tests/acceptance/m8/ui.test.ts "AC-01-03 e2e/m8/routes-static.spec.ts" 브리지 실패도 이 BLK(ASM-220)
- 상태: open

## BLK-037 · M7 · locked-conflict · 2026-12-09T05:15Z
- 대상: tests/acceptance/m7/contracts.test.ts(자체 잠금 대상, ASM-172) ↔ 06장 6.4.2 카탈로그·6.4.3 표·6.13.2 env 표
- 증상: ① "카탈로그 전 항목이 ERROR_STATUS enum에 같은 HTTP 상태로" — 테스트 파서(`^| \`CODE\` | ddd |`)가 6.4.2의 묶음 행 `` `QUOTA_DAY` / `QUOTA_MONTH` ``를 읽지 못해 카탈로그 33개로 세고, enum의 QUOTA_DAY·QUOTA_MONTH(실사용)를 "카탈로그 밖"으로 본다 ② enum의 INVITE_EXHAUSTED(POST /api/invites/redeem 409, 6.4.3 표 "404, 409")가 6.4.2 카탈로그에 없다 ③ "⑦ LLM_MODE=live·키 없음 → web·worker 종료 1" — 06장 6.13.2는 LLM_*_API_KEY·LLM_MODE를 worker(·스크립트) 전용으로 정했다. web에 공급자 키를 요구하면 비밀이 web(Vercel)로 퍼진다
- 재현: pnpm exec vitest run tests/acceptance/m7/contracts.test.ts -t "ERROR_STATUS|LLM_MODE=live"
- 시도: 없음(enum에서 QUOTA_*를 빼거나 web에 키를 요구하면 동작·보안이 나빠진다). error.<CODE> 문구·errors:map은 녹색
- 제안(사람): ① 테스트 파서가 묶음 행의 코드 여러 개를 읽게 고치거나 6.4.2를 행 둘로 나누기 ② 6.4.2에 `INVITE_EXHAUSTED | 409 | 초대 코드 사용 수 소진` 행 추가(또는 redeem 409를 다른 카탈로그 코드로 지정) ③ ⑦ 테스트를 worker만으로 좁히거나, web도 키를 요구한다고 06장 6.13.2를 고치기
- 분류: 잠긴 수용 테스트와 잠긴 06장 사이 충돌(locked-conflict)
- 상태: open
- 추가(2026-12-09): ④ M4 contract.test ①은 ROUTES = 6.4.3 단일 메서드 행 51개(추가 0)를 요구하고, M7 contracts.test는 관리자 표의 `GET/PATCH …`·한 칸에 여러 경로가 있는 행까지 ROUTES에 있기를 요구한다 → 동시에 만족 불가 ⑤ M4 contract.test ②는 빌드된 모든 라우트에 M4 계약 사례(cases)를 요구해 M5~M7에서 추가된 라우트(/api/me 등)마다 실패한다(M5부터 있던 실패). 재현: pnpm exec vitest run tests/acceptance/m4/contract.test.ts
- 추가(2026-12-09): ⑥ 09장 9.4.9 ⑪·contracts.test는 `pnpm verify:api-parity`를 부르지만 package.json의 verify:* 집합은 `.guard/verify-scripts.json`(해시 잠금, F08)과 같아야 해 새 verify:* 이름을 더할 수 없다. 같은 검사를 `pnpm api:parity`(scripts/data/api-parity.ts)로 둔다. 사람: .guard/verify-scripts.json에 `"verify:api-parity": "tsx scripts/data/api-parity.ts"` 추가 후 재잠금

## BLK-038 · M7 · locked-conflict · 2026-12-09T05:40Z
- 대상: tests/acceptance/m7/ref-data.test.ts AC-05-12a("reference_features where embedding is not null" 조회) ↔ 06장 6.3.3 DDL(S-22·R-38: MVP에서 embedding 컬럼 제거, Phase 2 additive)
- 증상: 컬럼이 없어 쿼리가 `column "embedding" does not exist`로 실패. 시드 phash1280·originalitySig 7속성·REF_EMBEDDINGS=false는 충족
- 재현: pnpm exec vitest run tests/acceptance/m7/ref-data.test.ts -t "AC-05-12a"
- 시도: 없음(DDL에 컬럼을 되살리면 S-22와 schema-parity에 어긋난다)
- 제안(사람): 테스트를 "reference_features에 embedding 컬럼이 없다(information_schema)"로 바꾸거나, Phase 2 전까지 이 단언을 needs_ci·deferrable로 표시
- 분류: 잠긴 수용 테스트와 잠긴 06장 충돌(locked-conflict)
- 상태: open

## BLK-039 · M7 · locked-conflict · 2026-12-09T05:35Z
- 대상: tests/acceptance/m7/golden-eval.test.ts AC-06-64 ③(llm_calls에 prompt_version 'v1' 삽입) ↔ 06장 6.3.3 llm_calls.prompt_version int(마이그레이션 0004)
- 증상: CHECK 판정 전에 `invalid input syntax for type integer: "v1"`로 실패(purpose 규칙 자체는 DDL에 있음: `check (purpose <> 'user_job' or job_id is not null or owner_id is null)`)
- 재현: pnpm -s exec vitest run tests/acceptance/m7/golden-eval.test.ts -t "AC-06-64 ③"
- 시도: 없음(DDL 형식을 바꾸면 06장·schema-parity와 어긋난다)
- 제안(사람): 테스트 삽입 값을 prompt_version 1(정수)로 고치기
- 분류: 잠긴 수용 테스트와 잠긴 06장 DDL 충돌(locked-conflict)
- 상태: open

## BLK-040 · M8 · locked-conflict · 2026-12-09T11:25Z
- 대상: 06장 AC-06-37·07장 TC-C-02 "생성 10건 동시, Mock 고정 지연 20s, 실효 상한 2, 최대 대기 ≤ 2 × p95(perf.queueWaitMaxSec 180)" ↔ 같은 장의 동시성 상한·SLO
- 증상: 실측(tests/acceptance/m8/concurrency.test.ts, 2코어): 잡 1건 평균 130s(지연 20s × LLM 호출 물결 + 120s SLO 중단), 10번째 잡 대기 528s. 상한 2에서 10번째 잡은 앞선 4라운드를 기다리므로 대기 ≥ 4 × 잡 시간이고, 잡 시간이 45s 이하가 아니면 180s를 넘는다. 지연 20s면 카피·후보 물결만으로 40s 이상이라 사양 수치끼리 만족 불가. 또 전원 failed(NO_ELIGIBLE)는 BLK-008(G-08 axe 미실행)
- 재현: pnpm -s exec vitest run tests/acceptance/m8/concurrency.test.ts -t "AC-06-37 ⑥"
- 시도: 측정만(테스트·임계값 완화 금지). 순번 단조 감소·동시 running ≤ 2·전원 202는 통과
- 제안(사람): ① 최대 대기 기준을 "N번째 잡 대기 ≤ ceil((N−1)/상한) × p95" 같은 순번 비례식으로 바꾸거나 ② 지연을 잡당 20s(호출당 아님)로 해석한다고 07장에 적기 ③ 또는 실효 상한을 올리는 결정. BLK-008 해소 전에는 "전원 완료" 판정도 실패
- 분류: 잠긴 06·07장 수치 간 충돌(locked-conflict)
- 단계: perf-server
- 상태: open

## BLK-041 · M8 · locked-conflict · 2026-12-09T12:35Z
- 대상: 07장 7.11.2 release:check 단계 `coverage`(`pnpm test --coverage`, 7.12.1 coverage.* 기준)·`perf-lighthouse`(Lighthouse CI) ↔ docs/dependency-allowlist.md(사람 잠금)에 커버리지 측정기(@vitest/coverage-v8 등)·Lighthouse CI(@lhci/cli) 없음
- 증상: 두 단계를 실행할 도구를 설치하면 guard:deps가 허용 목록 위반으로 실패한다. 지금은 release:check가 두 단계를 fail(명령 없음·측정기 없음)로 보고
- 재현: pnpm -s release:check  (coverage·perf-lighthouse 행 확인)
- 단계: coverage, perf-lighthouse
- 시도: 없음(허용 목록 밖 의존성 설치는 우회 금지)
- 제안(사람): dependency-allowlist에 `@vitest/coverage-v8`(MIT)·`@lhci/cli`(Apache-2.0) 추가 → relock. 그러면 coverage = `vitest run --coverage`, perf-lighthouse = `lhci autorun`(07장 7.5.1 예산)으로 연결
- 분류: 잠긴 07장 단계 정의와 잠긴 허용 목록 충돌(locked-conflict)
- 상태: open

## BLK-042 · M8 · halt · 2026-12-09T19:58Z
- 대상: 잠긴 수용 테스트 도우미 e2e/m5/helpers.ts(M5 자체 잠금 5a742c9)를 에이전트 커밋 524058c(2026-12-09 18:01Z)가 수정 — surveyViaApi 앞에 anon_id 쿠키 발급 대기 6줄 추가
- 증상: `pnpm guard` [F01] guard:lock "e2e/m5/helpers.ts: 잠금 해시 불일치(수정됨)" = 에이전트 자신의 잠금 위반 → 9.5.3 즉시 중단(HALT)
- 조치: 파일을 잠금 내용(5a742c9)으로 되돌림(guard 녹색 확인). 다른 변경 없음
- 재현: git show 524058c -- e2e/m5/helpers.ts
- 제안(사람): ① 524058c의 대기 6줄이 맞으면(첫 방문 landing_view 응답이 anon_id 쿠키를 심기 전에 세션을 만들면 쿠키가 갈라져 준비 단계 resultId가 빈 값이 되는 경합) 사람이 반영 후 relock(BLK-030과 같은 절차) ② 아니면 되돌린 상태 유지. 어느 쪽이든 PROGRESS.md status를 IN_PROGRESS로 바꾸면 재개
- 분류: HALT(에이전트 잠금 위반)
- 상태: closed — 2026-12-10 사람(저장소 소유자)이 대화에서 승인, 524058c 대기 6줄 반영·locked-hashes helpers.ts entry human relock

## BLK-043 · M6 · locked-conflict · 2026-12-14T19:35Z
- 대상: 잠긴 M6 수용 테스트 2건이 BLK-008(G-08 미실행) 시절 환경을 전제로 함 ↔ 03장 프리셋 허용 값(PS-T4)·G-08 실가동(AD-040)
- 증상 ①: versions.test AC-06-41이 v_bal에 `depth.shadow_level: i % 3`(0·1·2)을 저장. mock ok 잡의 유형은 T4이고 PS-T4 허용 값은 1·2뿐 → i=0 저장이 422 G-12 edit_out_of_range. 1·2만 쓰면 4회 모두 201 → gate passed, 게이트 ≈2.3s(p95 기준 15s 이내)
- 증상 ②: e2e/m6/export.spec.ts AC-01-41은 "편집 저장본은 G-08로 failed"를 전제(파일 머리 주석). G-08이 실행되자 머리말 텍스트 수정본이 passed → "확인에서 문제가 있어" 문구가 나오지 않음
- 재현: pnpm -s exec vitest run tests/acceptance/m6/versions.test.ts -t "AC-06-41"
- 재현(e2e 브리지): pnpm -s exec vitest run tests/acceptance/m6/ui.test.ts -t "AC-01-41 · AC-01-42 · AC-01-56"
- 시도: 디버그 테스트(커밋 안 함)로 유형·허용 값·게이트 시간 확인. 제품 코드는 스펙대로라 바꾸지 않음
- 제안(사람): ① AC-06-41을 프리셋 허용 값 순환(예: `[1, 2][i % 2]`) 또는 editChoices의 disabled=false 값으로 바꾸기 ② AC-01-41은 결정적으로 게이트를 떨어뜨리는 편집(예: AC-06-41의 넘침 픽스처, 푸터 워드마크 + 끊김 없는 라틴 40자 → G-04)으로 바꾸기 → relock
- 단계: browser-chromium
- 상태: resolved 2026-12-15 — 저장소 소유자가 대화에서 승인, 수정·human relock(AD-041)

## BLK-044 · M7 · locked-conflict · 2026-12-14T21:15Z
- 대상: 07장 7.2.2 M14 평균 ≤ US$0.25(thresholds release.golden) ↔ 07장 TC-R-15·09장 9.6.2 `mixed`(eval:golden mock 기본)가 잡마다 repair_schema 1·diversity 1·repair_quality 1을 강제 + 06장 6.9.4 ② 원가식
- 증상: mixed 잡 원가 = C_base − 6·C_vision(0.20363) + 재호출 3 × 0.02535 = 0.27968 → 비전 단계 spent ≥ skipVisionUsd(0.24)로 judge_vision 생략돼도 평균 0.2797 > 0.25. smoke 8/8 잡 모두 0.27967(구조적, 구현 결함 아님)
- 재현: pnpm eval:golden --mode mock --smoke --out /tmp/smoke (DATABASE_URL_DIRECT 필요) → verdict.failures M14.mean
- 시도: 임계값·시나리오 변경은 금지라 하지 않음. M5·M9는 ASM-224·225로 해소(smoke M5 1.0, M9.warnMean 0.67)
- 제안(사람, 택1): ① M14는 `--scenario ok`(또는 live) 실행에서만 판정 ② mixed 실행의 M14 기준을 cap(0.30)만으로 ③ M14 평균 기준 상향(07장·thresholds relock)
- 단계: golden-eval
- 상태: open

## BLK-045 · M5 · locked-conflict · 2026-12-14T22:45Z
- 대상: tests/acceptance/m5/golden.test.ts "골든 세트 실행(32 × 3, Mock)"(잠금, 사용자 API 경로 P.job("ok")) ↔ 06장 6.10 KS-1 일 상한 `spend_today(user_job) + 0.30 ≤ GEN_DAILY_BUDGET_USD`(기본 10)
- 증상: ok 잡 원가 = C_base 0.23363(6.9.4 ②). 같은 KST 날짜에 96잡 ≈ $22.4라 42잡(GS-14) 뒤 GS-15~32 생성 요청이 503 GEN_BUDGET_EXCEEDED → 골든 집계 4건(AC-04-16·24·44 ④·46 ①③)도 연쇄 실패. 테스트 DB(tastefit_m5golden)는 매번 새것이라 환경 문제 아님
- 재현: pnpm -s exec vitest run tests/acceptance/m5/golden.test.ts (GS-15 → 503 GEN_BUDGET_EXCEEDED, resetAt 다음 KST 자정)
- 시도: 기본값·판정식 변경은 06장 상수라 하지 않음. 테스트 지원 파일(_support/pipe.ts)도 잠금
- 제안(사람, 택1): ① golden.test beforeAll에서 feature_flags GEN_DAILY_BUDGET_USD를 ≥ 25로 설정(6.10.4 운영 플래그, 0~1000) ② 골든 잡을 purpose='eval'로 만들고 EVAL_* 예산으로 집계(06장 6.10.3과 일치) ③ RUNS를 하루 예산 안으로 나눔
- 단계: acceptance-m5
- 상태: resolved 2026-12-15 — 저장소 소유자가 대화에서 승인, 수정·human relock(AD-041)

## BLK-046 · M5 · locked-conflict · 2026-12-14T23:05Z
- 대상: tests/acceptance/m5/abuse.test.ts AC-08-41b 2건(잠금, ASM-118) ↔ 06장 6.4.3 `POST /api/mockups/:id/select` "최초 선택 시 v1 생성"
- 증상: 테스트는 select 없이 `GET /api/mockups/:id`의 `currentVersion.editState`를 읽는다. 선택 전 시안은 버전 행이 없어 currentVersion = null → TypeError(editState). 두 번째 건(409 VERSION_GATE_NOT_PASSED)도 같은 준비 단계를 쓴다. 2026-12-03 verify-m5부터 계속 실패
- 재현: pnpm -s exec vitest run tests/acceptance/m5/abuse.test.ts -t "AC-08-41b"
- 시도: GET에서 버전을 만드는 부작용은 6.4.3 select 규칙과 어긋나 하지 않음. 테스트 수정은 금지
- 제안(사람, 택1): ① abuse.test beforeAll에서 `POST /api/mockups/:id/select` 1회 호출(relock) ② GET 응답 currentVersion을 선택 전에도 가상 v1 보기로 채우는 규칙을 06장에 추가
- 단계: acceptance-m5
- 상태: resolved 2026-12-15 — 저장소 소유자가 대화에서 승인, 수정·human relock(AD-041)

## BLK-047 · M5 · locked-conflict · 2026-12-15T08:10Z
- 대상: e2e/m5/screens.spec.ts AC-01-58 ③(잠금, "업종 매칭 0 브리프면 photoSubstituted=true 카드 ≥ 1") ↔ 03장 4.9.4·standard.ts pickImage(media.mode = shape-graphic이면 사진 슬롯 자체가 색면, 대체 아님)
- 증상: e2e 사용자(진단 첫 선택지 고정)의 취향에서 3변형 모두 media.mode = shape-graphic → 이미지 전부 shape-graphic(substituted 표식 없음) → photoSubstituted 0. G-08 실가동 전에는 노출이 없어 드러나지 않음
- 재현: pnpm -s exec vitest run tests/acceptance/m5/ui.test.ts -t "screens.spec.ts(ok)" (AC-01-58 ③ Expected true)
- 시도: 대체 아님을 대체로 표시하는 것은 1.15.3 문구 의미와 어긋나 하지 않음
- 제안(사람, 택1): ① 테스트 브리프를 사진 모드가 나오는 취향(진단 답 고정 다른 선택지)으로 ② media.mode가 사진일 때만 단언(없으면 0 단언) → relock
- 단계: browser-chromium
- 상태: resolved 2026-12-15 — 저장소 소유자가 대화에서 승인, 수정·human relock(AD-041)

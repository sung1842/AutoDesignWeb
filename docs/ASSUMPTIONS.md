# ASSUMPTIONS (09장 9.5.4 형식, append)

운영·환경 결정은 docs/spec/DECISIONS_LOG.md

에이전트가 문서에 없는 결정을 가장 보수적으로 내린 기록. 형식은 FINAL 09장 9.5.4.

## ASM-001 · M0 · gap · 2026-11-19T13:20Z
- 질문: worker `/health`의 포트·주소가 문서에 없음(06장 6.13.2 env 표에도 없음)
- 근거 탐색: 06장 6.13.1·6.13.2, 09장 9.4.2 — 언급 없음
- 선택: 고정 `http://127.0.0.1:8081`(env 추가 안 함. `.env.example` = 6.13.2 표 규칙 유지)
- 영향 범위: apps/worker health 서버, tests/acceptance/m0/stack.test.ts
- 되돌리기 비용: 낮음

## ASM-002 · M0 · conflict · 2026-11-19T13:20Z
- 질문: AC-09-01(클린 클론 → `verify:m8` 종료 0)이 M0 배정인데, M0 시점엔 통과 불가하고 verify:m0가 자기 자신을 포함하면 재귀
- 근거 탐색: 07장 7.12.1 acMilestones, 09장 9.4.2·9.9
- 선택: m0 테스트는 클린 클론 `pnpm i --frozen-lockfile` 성공만 검사. 전체 `verify:m8` 실행은 `release:check`(M8)가 판정
- 영향 범위: tests/acceptance/m0/repo.test.ts
- 되돌리기 비용: 낮음

## ASM-003 · M0 · gap · 2026-11-19T13:20Z
- 질문: AC-09-14 "300줄", AC-06-50 "120초"는 비교 기준인데 thresholds 키도 사양 상수 표(SC) 행도 아님. 값이 thresholds 잎(300·120)과 같아 `qa:trace --audit` 대상이 됨
- 근거 탐색: 07장 7.12.1 사양 상수 표, 7.12.2 audit 정의
- 선택: 비교 매처 대신 `lines.slice(300)` 비었는지, `AbortSignal.timeout(120_000)` 도달 여부로 판정. 키 커버리지 공백은 HUMAN_TODO로 사람 확인 요청
- 영향 범위: tests/acceptance/m0/repo.test.ts·stack.test.ts, qa:trace 키 커버리지
- 되돌리기 비용: 낮음(사람이 SC 행 추가 후 relock)

## ASM-004 · M0 · conflict · 2026-11-19T13:20Z
- 질문: F06은 `testTimeout`을 "policy 외 값" 금지로 두는데 test-policy에 타임아웃 키가 없음. 7.12.1은 "타임아웃 값은 러너 설정에만 두며 판정 기준이 아니다"라고 함. guard·스택 수용 테스트는 기본 5초를 넘음
- 근거 탐색: 09장 9.5.5 F06, 07장 7.12.1 test-policy 설명
- 선택: 루트 `vitest.config.ts` 한 곳에만 러너 타임아웃을 두고(테스트 파일·per-test 인자 금지), F06 검사는 retry를 policy 값과 대조하고 timeout은 "루트 러너 설정 1곳 외 지정 금지"로 구현
- 영향 범위: vitest.config.ts, scripts/guard F06
- 되돌리기 비용: 낮음

## ASM-005 · M0 · gap · 2026-11-19T14:35Z
- 질문: AC-00-01 "사용자 기능 명세 표"·AC-00-07 "기능 항목"을 문서 검사로 어떻게 식별하나(09장에 검사 정의 없음)
- 근거 탐색: 00장 2.1 태그 규칙·7.1, 07장 7.12.1(--docs로 M0), 09장 전체 grep(정의 없음)
- 선택: AC-00-01 = 01~09장 각각에 `대상` 열 값이 전부 P1|P2|P1,P2|운영자인 표가 1개 이상. AC-00-07 = 각 장에 끝 대괄호 태그 제목이 1개 이상이고 태그는 [P0]/[P2]/[P3]/[MVP 제외]로 시작
- 영향 범위: scripts/qa/docs-check.ts(`qa:trace --docs`), BLK-004
- 되돌리기 비용: 낮음

## ASM-006 · M0 · conflict · 2026-11-19T14:40Z
- 질문: 7.12.2 8d는 tuned 변경 커밋에 `diagnosis-tuned.json`·`tuning-log.json` 외 변경 0을 요구하지만, 9.5.6 규칙 1(entry 해시 = 파일)·규칙 3 예외를 지키려면 같은 커밋에서 `config/lock/locked-hashes.json`의 tuned entry 해시도 바꿔야 함
- 근거 탐색: 07장 7.12.2 8단계, 09장 9.5.6 판정 규칙 1·3
- 선택: 8d 검사에서 `config/lock/locked-hashes.json`도 허용. 그 커밋에서 tuned 외 entry가 바뀌면 guard:lock 규칙 3이 FAIL
- 영향 범위: scripts/guard/stages/tuned.ts
- 되돌리기 비용: 낮음

## ASM-007 · M0 · conflict · 2026-11-19T15:00Z
- 질문: 9.4.2 종료 처리·9.5.6 표는 M0 끝에 `scripts/verify/**`·`scripts/guard/**`·`.guard/verify-scripts.json` 자체 잠금을 요구하는데, 9.5.6 규칙 4는 "이번 커밋에서 새로 추가된 파일만 등록"이라 여러 커밋에 걸쳐 만든 이 파일들을 잠글 수 없음
- 근거 탐색: 09장 9.4.2·9.5.6 판정 규칙 4·5
- 선택: `guard:self-lock --m0-end`(닫힌 목록, entry 없는 추적 파일만)을 9.4.2가 명시한 1회 예외로 둔다. guard가 import하는 판정 코드 `scripts/qa/**`(7단계)·`scripts/spec/**`(5·6단계)와 AD-023이 M0 종료 잠금을 정한 `docs/dependency-allowlist.md`도 같이 잠근다(잠금을 늘리는 쪽이라 기준 완화 아님)
- 영향 범위: scripts/guard/self-lock.ts, config/lock/locked-hashes.json
- 되돌리기 비용: 낮음(사람 relock)

## ASM-008 · M1 · gap · 2026-11-19T15:40Z
- 질문: M1 수용 테스트를 쓰려면 ① temp id 접두사 범위 ② 거부(42501)와 "0행"의 관계 ③ 명령·API 계약이 정해져야 하는데 장에 없음
- 근거 탐색: 09장 9.2.1·9.2.2·9.4.3, 02장 2.11.1(id `T1`~`T8`·`PS-T1`~), 06장 DDL CHECK(`types.id ~ '^T[1-8]$'` 등)·R-5·AC-06-03, 05장 AC-05-04
- 선택: ① `tmp_` 접두사는 id 형식을 다른 장이 정하지 않은 temp 묶음(B6 폰트·B7 페어링·B8 이미지·B13 레퍼런스)에만 적용. 축·유형·프리셋·용도·템플릿·카드·A/B·텍스트 역할 등 장이 형식을 고정한 id(DB CHECK 포함)는 그대로 둔다 ② AC-06-03의 "0행"은 권한 거부(42501)도 0행으로 센다. AC-05-04는 42501만 통과 ③ 계약: `pnpm db:reset`(native: `DATABASE_URL_DIRECT`의 DB를 drop/create → shim → 마이그레이션, `ON_ERROR_STOP`), `pnpm verify:schema-parity`·`db:types`·`db:seed`는 같은 env를 따름. 테스트 DB는 `tastefit_m1acc`. `@tastefit/db`는 `createDbPort(url)`·`q(tx, sql, params)`(withX 안의 tx로만 실행)를 export하고, 픽스처 행은 `packages/db/src/testing/fixtures.ts`(`seedOwnership`·`insertSurveyItem`·`insertJob`·`insertAuditLog`)가 만든다. `@tastefit/taxonomy`는 `loadTaxonomy(root)`(`types`·`standardVectors`·`cardPlan`·`abPlan`)·`classifyType`·`checkBridgeRules`(02장 2.4.2 규칙 1~3 위반 목록)를 export. `seed:temp`는 data/가 비면 03장 3.0 파일 14종도 03장 값으로 만든다
- 영향 범위: tests/acceptance/m1/**, packages/db, packages/taxonomy, scripts/data
- 되돌리기 비용: 중간(잠긴 테스트라 바꾸려면 사람 relock)

## ASM-009 · M1 · gap · 2026-11-19T15:20Z
- 질문: m1 수용 테스트가 패키지 소스를 상대 경로로 import해 `qa:trace --audit` import 그래프에 `packages/config/src/env.ts`가 들어왔고, 06장 6.13.2 비밀값 하한 `>= 32`(임계값 아님)가 thresholds 잎 값 32와 우연히 같아 F04로 잡힘
- 근거 탐색: 07장 7.12.2 audit 정의(범위 = 수용 테스트와 상대 import 모듈), 06장 6.13.2
- 선택: 비교 연산 대신 동치·더 엄격한 길이 검사로 표현(`z.string().min(32)`: 문자 수 ≥ 32 ⇒ UTF-8 바이트 ≥ 32, base64는 43자 이상 = 디코딩 ≥ 32바이트). 임계값 판정이 아니라 감사 오탐 해소이며 기준을 낮추지 않음. 앞으로 수용 테스트가 닿는 구현의 사양 상수는 data/·config에서 읽는다
- 영향 범위: packages/config/src/env.ts
- 되돌리기 비용: 낮음

## ASM-010 · M1 · conflict · 2026-11-19T15:35Z
- 질문: ① 02장 2.11.2 `descriptionKo` 고정 문안 8개가 154~190자로 같은 장·09장 9.2.3의 "200~400자"보다 짧음 ② 봉투 `taxonomyVersion` 형식이 9.2.1("2026.1")·03장 3.0(`tx-YYYY.N`)·06장 DDL(`taxonomy_releases.version ~ '^\d{4}-S[1-4]'`, types 등 FK)에서 서로 다름 ③ 용도 `nameKo`가 어느 장에도 없음
- 근거 탐색: 02장 2.11.2, 09장 9.2.1·9.2.3, 03장 3.0, 06장 taxonomy_releases DDL, 00장 세그먼트 표(D-03)
- 선택: ① 문안이 단일 원천(R-04, "고정")이므로 그대로 쓰고 스키마 하한은 두지 않음(상한 400 유지). 문안 보강은 HUMAN_TODO ② DB 저장과 FK가 걸리는 06장 형식(시즌 ID)을 따른다. temp는 `2026-S4` ③ 00장 세그먼트 표 문구로 "SaaS·앱 소개"·"포트폴리오"·"가게 소개(카페·식당·공방)"
- 영향 범위: packages/data-contracts(typeDef), scripts/data/seed-temp.ts
- 되돌리기 비용: 낮음

## ASM-011 · M1 · gap · 2026-11-19T16:13Z
- 질문: `palettes.json` 파생 속성(3.2.3 warm·chromaScore·structure·brandColorCount)의 "브랜드 색" 범위와 structure 판정 경계, PAL-T6-0 tintHue(3.4.3 "30~85 역할별")가 어느 장에도 수치로 없음
- 근거 탐색: 03장 3.2.1·3.2.2·3.2.3·3.4.2(structure 표기)·3.4.3·3.1.4
- 선택: 브랜드 색 = primary·accent, 유채(C ≥ 0.04) 개수로 structure(0 mono·1 accent-on-neutral·2는 hue 차 ≤60 analogous, ≥165 complementary, 그 사이 split-complementary). PAL-0 8벌의 3.4.2 표기와 모두 일치함을 seed:temp가 검사. T6-0 tintHue = null(3.1.4 규칙대로 neutral C 0)
- 영향 범위: scripts/data/seed-temp.ts(genPalettes), 04장 deriveTokens(M2)
- 되돌리기 비용: 낮음

## ASM-012 · M1 · gap · 2026-11-19T16:18Z
- 질문: `blocks.json`의 ① `default_heading_ko`·`nav_label`이 03장에 예시(faq·menu·location)만 있음 ② variant별 `allowed_bg` 값이 없음(LT-06이 참조만) ③ "50 variant"가 3.6.1 표 합계 53과 다름 ④ 슬롯↔덱 키 대응이 블록 단위로만 적혀 있음
- 근거 탐색: 03장 3.6.1~3.6.3·3.2.4·3.6.7 LT-06, 04장 4.5.2·4.6.2
- 선택: ① temp 한국어 문안(seed-temp `BLOCK_META`), 사람 확인은 HUMAN_TODO ② cta.band=inverse, text_over_image=image, hero=bg·surface, 나머지 bg·surface·inverse ③ 50 = nav(컴파일러 생성) 3개 제외, 파일에는 53개 모두 ④ 비미디어 슬롯 수 = 덱 키 수면 순서 대응, 아니면 블록의 덱 키 전체. maxLength = 04장 4.6.2 덱 상한
- 영향 범위: data/taxonomy/blocks.json, packages/layout-schema(M2)
- 되돌리기 비용: 낮음(seed:temp 재실행)

## ASM-013 · M1 · conflict · 2026-11-19T16:24Z
- 질문: 03장 3.7.2·3.7.3이 폰트(`kr-pretendard`…)·페어링(`FP01`~`FP20`) ID를 정했는데, 잠긴 M1 수용 테스트(ASM-008)는 B6·B7 temp id 전부에 `tmp_` 접두를 요구. 프리셋 l2 `type.pairing_id`는 03장 값(`FP01`)이어야 함(AC-03-09). 폰트 원본 파일은 사람 묶음
- 근거 탐색: 03장 3.2.1·3.4.4·3.7.2·3.7.3, 09장 9.2.2·9.2.4, tests/acceptance/m1/data.test.ts FREE_ID_BUNDLES
- 선택: B6·B7 `id = tmp_<장 ID>`, 장 ID는 `code`에 둔다. 프리셋·매핑·편집은 `code`로 참조하고 data:validate가 프리셋 페어링 code의 존재·허용 유형을 검사. 폰트 `files: []` + `filesPending: true` + `verified_by: temp-agent`(9.2.4 S-10, 파일·sha256·RFN 확인은 HUMAN_TODO B6). 9.2.4의 "Noto CJK temp 전용 레지스트리 항목"은 B6 수량(한글 12) 검사와 겹치므로 M2 렌더러 폴백 설정에 둔다. 사람 데이터 투입 시 id = 장 ID로 바꿔도 code 참조라 영향 없음
- 영향 범위: scripts/data/seed-temp.ts·validate.ts, packages/design-spec 컴파일러(M2: 폰트 파일 없으면 시스템 폴백 스택)
- 되돌리기 비용: 낮음

## ASM-014 · M1 · conflict · 2026-11-19T16:27Z
- 질문: 03장 3.10.2 "카테고리 내 톤 태그 각 ≥ 30%"는 8장 카테고리(saas.hands-device·portfolio.nature·local_business.flower)에서 성립 불가(3톤 × ⌈2.4⌉ = 9 > 8). 사진 원본·id 형식(`img:<tag>-<nnn>`)과 tmp_ 접두 요구도 겹침
- 근거 탐색: 03장 3.10.2·3.10.3·3.10.5, 09장 9.2.2 B8, ASM-008
- 선택: temp는 톤 순환(warm·neutral·cool)으로 8장 카테고리는 3/3/2, 방향은 교대(50/50). id `tmp_img:<tag>-<nnn>`. 파일은 에이전트가 만든 무늬 SVG(`source: placeholder`, `license: LicenseRef-TasteFit-Generated`·`verified_by: temp-agent`(9.2.4 S-10), sha256은 실제 파일 값). 수량은 9.2.4 B8의 "태그×비율 조합마다 1장 PNG" 대신 03장 3.10.2 표 192건(AC-03-30 수량과 일치)을 따르고 sharp 없이 SVG로 만든다. 톤 기준 정정은 HUMAN_TODO
- 영향 범위: data/images/**, 04장 이미지 선택(M2)
- 되돌리기 비용: 낮음

## ASM-015 · M1 · conflict · 2026-11-19T16:24Z
- 질문: AC-03-11(한 축 증가 시 구동 서수 키 인덱스 감소 0건)이 `type.headline_weight`에서는 3.3.2 규칙만으로 성립하지 않음. A1이 커지며 페어링이 바뀌면(예: PS-T5 FP08→FP13, 허용 웨이트 700~900 → 400) 웨이트 목록 자체가 바뀌어 인덱스가 떨어짐(8유형 × A1 격자에서 4건)
- 근거 탐색: 03장 3.3.2(headline_weight k = 페어링 허용 웨이트 수 − 1, "페어링 확정 후 계산"), 3.7.3 페어링 웨이트, AC-03-11
- 선택: AC-03-11 판정 대상은 값 목록이 고정된 서수 키(k 숫자 또는 허용 집합 순서)로 보고 headline_weight는 제외한다. headline_weight는 "선택된 페어링 안에서" 단조(같은 페어링 구간에서 감소 0)로만 검사. M2/M3 수용 테스트도 이 해석을 따른다
- 영향 범위: packages/taxonomy/src/map.ts·map.test.ts, AC-03-11 수용 테스트(M2·M3)
- 되돌리기 비용: 낮음

## ASM-016 · M1 · gap · 2026-11-19T16:26Z
- 질문: B9·B10 temp에서 ① 2.4.6 "축 서술 고정 사전"이 예시 1개(A3 L4)만 있음 ② alt의 "선택지 {n}"은 노출 위치라 시드 시점에 없음 ③ alt의 축 서술 3개를 고르는 기준·x_card(렌더 실측) 부재 ④ tpl-text 본문 2단락 문장이 02장에 없음
- 근거 탐색: 02장 2.1.2·2.2 표시 구간·2.4.2·2.4.3·2.4.6, 09장 9.2.4 B9·B10
- 선택: ① 2.1.2 앵커 묘사로 5축 × L0~L4 서술 사전을 평가어 없이 작성(seed-temp `AXIS_PHRASES`) ② `{n}`을 그대로 둔 템플릿 문자열(클라이언트가 위치로 치환) ③ target_l1 기준, 0.5에서 먼 3축(동률은 축 순서), survey:build가 x_card로 다시 쓴다 ④ `[임시]` 문장. 카드 `status: draft`(채택은 survey:build·B12)
- 영향 범위: data/survey/templates.json·card_plan.json, M4 survey:build
- 되돌리기 비용: 낮음

## ASM-017 · M1 · conflict · 2026-11-19T16:31Z
- 질문: B23에서 08장 8.7.6 processors.yaml 예시와 06장 6.1.3 흐름표가 어긋남: ① vercel items [P11] vs 흐름표 P1~P13 다수(compliance:flows ①은 items ⊇ 흐름표 행) ② 흐름표의 `llm-judge`·`llm-secondary`·`turnstile`이 8.7.6에 없음(대신 `cloudflare-turnstile`) — AC-06-58은 llm-judge 필수 ③ 9.2.4 B23은 전 항목 approved:false
- 근거 탐색: 06장 6.1.3, 08장 8.7.6·8.8.2, 09장 9.2.4 B23
- 선택: 8.7.6 YAML을 그대로 옮기되 items는 원문 P코드 ∪ 흐름표 행(원문은 `items_note`), 흐름표에만 있는 id는 `stub: true` 항목으로 추가, `cloudflare-turnstile`은 원문대로 두고 `turnstile` 스텁을 별도로 둔다. 전부 approved:false. 장 간 id 정리는 HUMAN_TODO
- 영향 범위: legal/processors.yaml·data-flows.yaml, M7 compliance:flows
- 되돌리기 비용: 낮음

## ASM-018 · M1 · gap · 2026-11-19T17:12Z
- 질문: B20 copy_templates.json·axis_hints.json의 항목 구조가 장에 없다(4.6.2는 키·개수·길이만, 4.11은 "방향 2종 × 5축"만)
- 근거 탐색: 04장 4.6.2·4.7(buildTemplateDeck)·4.11 repair, 09장 9.2.4 B20
- 선택: copy_templates 항목 = (용도 × 4.6.2 키) 1개, id `<purpose>:<key>`, count·length(또는 항목 필드별 lengths)·values(개수 상한만큼). 값은 `[임시]` 문장으로 길이 하한을 맞추고, cta.primary는 4.6.2 용도별 권장 동사 그대로, proof는 `[예시]`·김○○·placeholder, menu 가격 `[예시] 0,000원`, stats는 빈 배열, contact.*는 제외. 일부 첫 값은 치환 토큰(`{name}`·`{description}`·`{key_points.0}`)이며 길이 검사는 치환 후(M5 buildTemplateDeck)에 한다. axis_hints 항목 = `<axis>:up|down` 10개
- 영향 범위: config/copy_templates.json·axis_hints.json, M5 buildTemplateDeck·repair 프롬프트
- 되돌리기 비용: 낮음

## ASM-019 · M1 · gap · 2026-11-19T17:12Z
- 질문: B21·B22·B24 temp 시드의 구체 항목(장에는 범주·하한만)
- 근거 탐색: 08장 8.9.2(HighRiskBrand 스키마·범주·판정 규칙), 04장 4.9.4, 03장 3.10.2, 09장 9.2.4 B21·B22·B24
- 선택: B21 공개적으로 알려진 국내 금융·통신·포털·커머스·물류·공공기관 87개(domains 빈 배열). 8.9.2 (b) 부분 포함 규칙의 오탐을 피하려고 일반 영단어 부분열이 되는 짧은 alias(SKT·nts·nps·apple)는 넣지 않았다. B22 범주 6 × 키워드 10~12(일반 단어 부분열 오탐 우려 단어 제외). B24 키워드 62개, 각 1태그(03장 3.10.2 ImageTag만, data:validate 교차 참조 추가). 적정성은 사람 확인(HUMAN_TODO, 08장 Q13)
- 영향 범위: config/high_risk_brands.json·prohibited_categories.json·image_tag_keywords.json, M5 compliance/abuse·industryTags
- 되돌리기 비용: 낮음

## ASM-020 · M1 · conflict · 2026-11-19T17:14Z
- 질문: 09장 9.2.4 B18은 코퍼스 200 렌더 + 추출기로 분위표·b0/b1을 만들라고 하지만, 렌더러(M2)·추출기(M3)가 M1에 없다. 그런데 M1 ① data:validate는 25묶음(B18 포함) 존재를 요구한다
- 근거 탐색: 05장 5.5.3·5.5.4·5.8.2·5.9 temp 분기, 09장 9.2.2·9.2.4 B18·9.4.3 ①·9.4.4 ③
- 선택: M1에는 5.8.2 스키마의 부트스트랩 `2026-S0`을 만든다. mapping = 5.5.4 `mapping.initial` 그대로(b0=0·b1=1, (1−F)는 sign −1), 분위표 = 특징 단위 범위 등간격 자리표시(`placeholder: true`), `corpus.n=0`, 전 축 reliable=false, inter_rater unverified. M3 추출기 단위에서 seed:temp가 9.2.4 절차(200 렌더, b0·b1만 최소제곱)로 다시 만든다(PROGRESS M3에 할 일로 기록). 홀드아웃 재적합 금지(F19)는 그때 그대로 지킨다
- 영향 범위: data/normalizers/2026-S0.json, M3 extractor-roundtrip·M4 survey:build
- 되돌리기 비용: 낮음(M3에서 재생성)

## ASM-021 · M1 · gap · 2026-11-19T17:15Z
- 질문: M1 ① data:validate는 B15 존재를 요구하지만, 9.2.4는 B15를 M3에서 04장 규칙 정의로 작성·자체 잠금하라고 한다(PageSchema·렌더러는 M2)
- 근거 탐색: 09장 9.2.2·9.2.4 B15·9.4.4 ①, 04장 4.13
- 선택: M1에는 4.13 AIL-01~24 규칙별 pos-1(violation)·neg-1(clean) 골격만 둔다(`skeleton: true`, page·tokens null). M3 시작 단위에서 실제 예시로 교체한 뒤 자체 잠금한다(PROGRESS M3 이월)
- 영향 범위: data/linter/examples/**, M3 ①
- 되돌리기 비용: 낮음

## ASM-022 · M1 · gap · 2026-11-19T17:28Z
- 질문: db:seed의 대상 테이블과 temp 데이터의 DB 표현(B13에는 사람 라벨이 없는데 AC-05-02는 primary 라벨을 요구, 프리셋·정규화기 status)
- 근거 탐색: 06장 6.3.3(0002·0003·blocked_brands 주석)·6.16 시드 규칙, 05장 5.3.6·AC-05-02, 09장 9.2.4 B13·B18, 08장 8.9.2
- 선택: 대상 = taxonomy_releases(envelope taxonomyVersion, active, 공개일 = 분기 첫 월요일)·types·presets·sources('direct' 1행)·reference_sites·reference_labels·normalizers·blocked_brands, 전부 upsert. temp B13이면 primary 라벨을 유도: axes = round(1+4·l1)(1..5), l2 = 같은 유형 앵커 프리셋 l2, type_primary = typeId, checklist S-04/05/08/10 = "temp", rater op·session `seed:temp`, reference_sites.flags = ['temp']. human B13이면 라벨을 만들지 않는다(라벨 도구 몫). 프리셋은 status approved(앱이 읽을 수 있게, provenance jsonb에 temp 표시가 그대로 남음), 정규화기는 status draft(temp는 released 금지, 이미 released면 덮지 않음)
- 영향 범위: scripts/data/db-seed.ts, M4 닮은 사이트·survey:build
- 되돌리기 비용: 낮음

## ASM-023 · M2 · gap · 2026-11-19T18:12Z
- 질문: M2 수용 테스트를 쓰려면 design-spec·renderer·data-contracts의 공개 API 계약과 AC-03-02·03·04·08의 측정 대상이 정해져야 하는데 장에 함수 이름만 있음
- 근거 탐색: 03장 3.1.2~3.1.7·3.1.12·3.2.2·3.2.4·3.4.7, 04장 4.2.1·4.9.2 CM-02·4.14
- 선택: ① `@tastefit/design-spec`: `loadDesignData(root)`(MapData 호환 + `presets`·`palettes[].roles`·`signatures`·`harmony`(items)·`taxonomyVersion`), `deriveTokens({presetId,l2,brand?}, data) → {tokenSet, accentTextSafe, inverseButtonMode}`(TokenSet은 schema.json 그대로, 두 플래그는 바깥), `exportTokens(derived,{presetId,l2,taxonomyVersion}) → {경로: 문자열}` 3파일, `predictL1(l2,data) → {expression..depth}`(기본 L2만, 시그니처 인자 없음), `signatureEligible(id, SigCtx)`(SigCtx = 3.2.4 요구·충돌 열을 그대로 필드로), `DesignSpecSchema`(zod, `.shape.l2`가 18키 enum 객체) ② `@tastefit/data-contracts`: `validateTokenSet(x) → {ok, errors}`(schema.json, zod fromJSONSchema 허용) ③ `@tastefit/renderer`: `rendererCssSources() → {path, css}[]`(base·blocks·signatures 층), `cssLiteralViolations(css)`(CM-02 허용 목록) ④ AC-03-02 13쌍 = 3.1.3 "하드" 표기 쌍(fg·fg-muted 각 2, fg-inverse, border-strong, primary, on-primary 3, on-accent, focus 2), accent 없으면 on-accent 쌍 생략, 리포트 `reports/m2/contrast-pairs.json` ⑤ AC-03-04 크기 = `type.display`·`type.body` typography 토큰의 데스크톱 fontSize, 범위(2.5~8.0)·웨이트 상한(3)은 thresholds 키가 아니고 감사 리터럴과 값이 겹쳐 harmony.json H7 range·H5 만점 tier max에서 읽는다(같은 03장 원천) ⑥ AC-03-08 SIG-05는 예약이라 항상 불가, SIG-09는 조건·충돌이 없어 음성 픽스처 대신 "모든 음성 문맥에서도 가능"을 검사 ⑦ AC-03-09~11은 taxonomy `mapL1toL2`(purpose=null)에 design-spec 데이터를 넣어 검사, 단조성은 ASM-015 해석
- 영향 범위: tests/acceptance/m2/**, packages/design-spec·renderer·data-contracts
- 되돌리기 비용: 중간(잠긴 테스트라 바꾸려면 사람 relock)

## ASM-024 · M2 · gap · 2026-11-19T18:18Z
- 질문: 04장 AC-04-03~10·30 수용 테스트를 쓰려면 compileSpec·calibrate·LayoutTreeRaw·정적 린트의 공개 API와 "대표 벡터"·골든 입력이 정해져야 함
- 근거 탐색: 04장 4.2.1·4.2.2·4.3·4.4·4.5.2·4.14, 02장 2.3.1 TasteResult, 09장 9.4.4, data/golden(GS-01~32, persona.thetaStar)
- 선택: ① `compileSpecs({taste: TasteResult, purpose, brand: {brand_color} | null, jobSeed}, data) → {v_true, v_fit, v_bal}`(변형 간 거리·L2 차이 강제가 서로 의존하므로 3개를 함께 만든다. compileSpec 1개 = 그 원소) ② `calibrate({taste, purpose, alpha}, data) → {v1, v2, g, ...}`(Vec5는 R-01 키 객체), 용도 표는 04장 4.3 값, 유형 범위 = 앵커 ± 0.20을 [0,1]로 자른 값 ③ 대표 벡터 = μ: 앵커, σ: 0.08 전 축, κ: 0.8, 둔감 축 없음 ④ AC-04-08 L2 층은 골든 θ*를 μ로 넣어 7키(depth는 style|level 묶음, hero는 hero_variants 목록) 차이 ≥ l2DiffMin. 렌더 D ≥ 0.15 충족률은 render.test(01e) ⑤ `@tastefit/linter`의 `staticLint(spec) → {rule, severity}[]`(M2는 단계 S 최소 구현) ⑥ `@tastefit/layout-schema`의 `LayoutTreeRawSchema`(zod)·`layoutTreeRawJsonSchema()`, 퍼징 기준 트리 = fixtures/layouts 첫 파일(`raw` 필드가 있으면 그것) ⑦ 기준 구현의 κ 구간 상수는 표(KAPPA_BANDS)로 둔다(기대값 계산식이며 판정 기준이 아님) ⑧ 무채 브랜드 입력의 hue 비교·±5°·0.20 대조는 BLK-007로 단위 테스트 ⑨ 브랜드가 accent로 강등되면 on-accent 쌍 생략(3.13.2 S-37)
- 영향 범위: tests/acceptance/m2/spec.test.ts, packages/design-spec·layout-schema·linter
- 되돌리기 비용: 중간(잠긴 테스트)

## ASM-025 · M2 · gap · 2026-11-19T18:21Z
- 질문: 03장 AC-03-15~27·42·45·46 수용 테스트를 쓰려면 렌더 하네스·렌더러·표준 트리·게이트 API와 "골든 세트 시안"(M5 전)의 대체가 정해져야 함
- 근거 탐색: 03장 3.1.5·3.1.5a·3.5·3.6·3.7·3.8, 04장 4.9·4.10.2, 09장 9.4.4(하드 게이트 4종 선구현), dependency-allowlist(playwright는 worker·e2e)
- 선택: ① `apps/worker/src/render/harness.ts`: `openHarness() → Harness{measure(html, vw, {spec}?), withPage(html, vw, fn(page)), platformFontsForHangul(html, vw) → {selector,family}[], firstViewFontBytes(html, vw), headlineLines(html, vw) → {role,lines,lastLineChars}[], close()}` ② `@tastefit/scoring`: `evaluateGates(measure, ids) → {id, pass, violations}[]`(M2: G-02·03·04·05·06·07·12, AIL-17), `harmonyScore(spec, tree).total` ③ `@tastefit/renderer`: `compilePage(spec, tree, data) → {html}`, `renderBlockSample({presetId,block,variant,purpose,copy:'max'|'typical'}, data) → html|null`(프리셋 제외 variant면 null), `renderComponentGallery(presetId, data, {copy}) → {html, cases}`(각 케이스 `data-case`), `renderStepProbe(spec, data)`(단계 9개 `data-step-probe`) ④ `@tastefit/design-spec`: `standardTree(typeId, purpose, data, {pairingId?}) → {spec, tree}`, `expectedSize(tokens, step, vw)`, `letterSpacingEm(px, 'sans'|'serif'|'latin-heading')` ⑤ `@tastefit/layout-schema`: `copyDeckLimits() → {덱키: 수 | {필드: 수}}`(04장 4.6.2) ⑥ `@tastefit/linter`: `treeLint(spec, tree) → {rule, message}[]` ⑦ `@tastefit/data-contracts`: `validateBundle(경로, json) → {ok, errors}` ⑧ blocks.json 비미디어 슬롯에 `textRoles`(배열) 필드를 둔다(AC-03-46 ①), fallback 체인 끝 = image null variant 또는 `"remove"` ⑨ AC-03-22: verified_at은 provenance temp일 때만 null 허용(사람 검증 전), human이면 빌드 실패 ⑩ AC-03-24·26 "골든 세트 시안"은 M5 파이프라인 전이라 표준 트리 24개 렌더로 대신하고 M5·M8에서 골든 렌더로 다시 잰다 ⑪ 허용 오차 0.5px·자간 표 범위·페어링 상한은 harmony.json(H6 tolerancePx·H4 tier)에서 읽는다 ⑫ axe(AC-03-15)·CLS 0.05(AC-03-24)는 BLK-008·BLK-007
- 영향 범위: tests/acceptance/m2/blocks.test.ts, apps/worker, packages/renderer·design-spec·scoring·linter·layout-schema·data-contracts, data/taxonomy/blocks.json
- 되돌리기 비용: 중간(잠긴 테스트)

## ASM-026 · M2 · gap · 2026-11-19T18:24Z
- 질문: 03장 AC-03-28~37·41 수용 테스트의 API·측정 대상과 temp 데이터에서의 해석
- 근거 탐색: 03장 3.9~3.13, data/icons/map.json(40)·data/images/manifest.json(192, temp)
- 선택: ① `@tastefit/assets`: `iconSvg(set, 의미ID, {strokeWidth}) → '<svg data-icon-set aria-hidden …>'`, 120 = 의미 40 × 세트 3. 렌더 svg에 `data-icon-stroke` ② 하네스에 `firstViewImageBytes(html, vw)` 추가(ASM-025 계약 확장) ③ 이미지 src는 `/assets/images/` 또는 `data:image/`, 미디어 슬롯 요소 `data-media-slot`, shape-graphic 면 `data-shape-graphic` ④ temp manifest는 `LicenseRef-TasteFit-Generated`(무늬 SVG, ASM-014)도 허용, human이면 3.10 두 라이선스만 ⑤ AC-03-36 "160건"은 24 × 8 = 192와 맞지 않아 192건으로 검사(픽스처 24 = AC-04-03 20 + 밝은 색 4) ⑥ `applyBrandColor({presetId, paletteId, hex}, data) → {notice, reason, role}`, `deriveTokens`의 `brand: {hex} | null` ⑦ 무채 사유 코드는 reason 필드 ⑧ `loadDesignData().colorNames` = 색 이름 사전(3.13.5, `config/color-names.ko.json` 또는 data 묶음), 기본 이름 "검정"·"흰색" ⑨ 다크 규칙 3.12 표·아이콘 상한 3.9.1 표는 상수 표로 둔다 ⑩ AC-03-29·31·32 "골든"은 표준 트리 24개로 대신(ASM-025 ⑩) ⑪ 시간·hue·사전 수·일치율은 BLK-007
- 영향 범위: tests/acceptance/m2/assets.test.ts, packages/assets·design-spec·taxonomy, apps/worker
- 되돌리기 비용: 중간(잠긴 테스트)

## ASM-027 · M2 · conflict · 2026-11-19T18:27Z
- 질문: 렌더러 형태(09장 9.4.4 "renderToStaticMarkup"(React) ↔ 04장 CM-01 "render(...) → HTML string 순수 함수")와 AC-04-18a(브라우저 번들 실행)의 번들러 부재, 미리보기·render 잡·폴백 생성기 API
- 근거 탐색: 04장 4.8·4.9 CM-01~17, 06장 6.11.4·AC-06-24~28, 09장 9.4.4, dependency-allowlist(번들러 없음)
- 선택: ① 우선순위(장 > 09장)에 따라 블록 템플릿은 문자열 템플릿 순수 함수(CM-01), 런타임 의존성 없는 ESM으로 만든다. 그래서 브라우저 검증은 하네스가 dist ESM을 page.route로 서빙해 import map으로 실행한다(`Harness.compileInBrowser(spec, tree, data) → html`). React는 renderer에서 쓰지 않는다 ② `@tastefit/renderer`: `fixturePage(fx, data, {presetId?}) → {spec, tree}`(픽스처 = `{purpose, typeId, raw: LayoutTreeRaw, deck}`, `fixtures/layouts/*.json`), `compileForEdit(tokens, tree, vw, {webOrigin, spec, data}) → {html}`(head 첫 요소 meta CSP) ③ `@tastefit/design-spec`: `fallbackMockup(typeId, purpose, variant, data, {spec?}) → {spec, tree}`, `standardTree` 옵션 `{paletteId, brandName, copyOverride, pairingId}` ④ 하네스 추가: `extractL1(html, vw) → number[5]`(05장 추출기), `parentProbe(html) → {xss, contentDocumentNull}`, `measure()` 결과에 `externalRequests` ⑤ `apps/worker/src/jobs/render.ts`: `runRenderJob({html}, harness) → {screenshots:[{viewport, png}], renderBlockedRequests, externalRequests}` ⑥ `apps/web/src/lib/preview.ts`: `signPreview(secret, kind, id, vp, exp)`(HMAC-SHA256 hex, `kind|id|vp|exp`), `handlePreview(Request, deps) → Response`, `issuePreviewUrl({userId, kind, id, vp}, deps) → {status, url?}`, `previewFrame({kind:'display'|'measure', src|srcdoc}) → iframe 문자열`. deps는 env·now·loadCandidate·data 주입(Next 라우트는 얇게 감싼다) ⑦ preview CSP 기대값은 06장 6.11.4 문자열을 테스트에 그대로 둔다(preview는 APP_ENV별 차이 없음) ⑧ 9.4.4 ⑤ 시각 회귀 기준선은 Playwright toHaveScreenshot이 필요해 e2e(M2-12) 몫 ⑨ AC-04-08 렌더 D는 골든 θ*로 만든 변형 3개를 폴백 트리로 렌더해 잰다(LLM 트리는 M5)
- 영향 범위: tests/acceptance/m2/render.test.ts, packages/renderer·design-spec, apps/worker, apps/web
- 되돌리기 비용: 중간(잠긴 테스트)

## ASM-028 · M2 · gap · 2026-11-19T19:15Z
- 질문: 03장 3.2.2 `predictL1(l2, palette)`를 L2만으로 계산할 때 시그니처(장식 효과 수의 입력)·반올림·0.333/0.667 표기, 04장 4.3 calibrate의 moved_axes 사유·용도 표 위치가 정해지지 않음
- 근거 탐색: 03장 3.1.5·3.2.2·3.2.4·3.4.4·3.4.7, 04장 4.3, D-0302, 프리셋 decorCountDefault
- 선택: ① 시그니처는 선택 인자, 없으면 팔레트 유형 프리셋의 기본 시그니처(decorCountDefault 8/8 일치) ② 3등분 값 표기 0.333·0.667은 1/3·2/3로 읽는다 ③ 소수 둘째 자리 반올림은 0.5를 0 쪽으로(3.3.2 매핑 round와 같은 규칙). ①~③으로 3.4.7 앵커 8×5 재현 ④ moved_axes 사유 = 이동 몫이 큰 단계(1단계 type, 2단계 purpose), from=μ, to=v2. distance는 compileSpecs(4.4)에서 ⑤ 4.3 용도 표는 `config/calibration.json` 대신 design-spec 사양 상수(PURPOSE_CALIB, config/*.json 잠금 대상이라 새로 만들지 않음) ⑥ D-0302는 predictL1을 taxonomy에 두라 하나 팔레트·시그니처 로더가 design-spec에 있어 design-spec에 두고 05장은 이를 import
- 영향 범위: packages/design-spec(predict.ts·calibrate.ts)
- 되돌리기 비용: 낮음
- 추가 ⑦: κ 구간(0.75)·moved 0.20은 04장 사양 상수인데 값이 thresholds 잎(tmValidityMin·candidatePairDistMin)과 우연히 같아 감사(qa:trace --audit)가 걸림. thresholds 키가 아니므로 테스트 기준 구현(ASM-024 ⑦)과 같이 표 객체(KAPPA_BANDS·CALIB_SPEC)로 둠. 사람 확인 권장(HUMAN_TODO)

## ASM-029 · M2 · gap · 2026-11-19T19:20Z
- 질문: 04장 4.3 3단계 snapToFeasible의 F 집합 중 "conflict 규칙 0건"을 L2만으로 어디까지 판정하는지, 용도 경로 mapL1toL2의 API, 앵커가 용도 금지값일 때 시작점
- 근거 탐색: 03장 3.3.1·3.3.2·3.6.5, 04장 4.3·4.10.3 CF 목록, purposes.json forbiddenL2, 프리셋 buttonPill·theme·defaultSignatureId
- 선택: ① L2로 판정 가능한 CF-03·04·05·08·09·10·11만 F에서 검사(CF-01·02·06·07·12는 토큰·트리·렌더 수준이라 컴파일러·린터 몫) ② `mapL1toL2ForPurpose(t, typeId, purpose, data)` = taxonomy mapL1toL2 + 용도 금지값 대체(purpose=null이면 그대로) ③ `snapToFeasible(l2_0, t, σ, {typeId, purpose, signatureId?}, data)`: 시작점이 F 밖이고 앵커도 F 밖이면 앵커에 용도 대체값 적용 ④ J의 predictL1은 반올림값(3.2.2 정의), 동률 비교 1e-12 ⑤ 사양 상수(σ 바닥 0.05·벌점 0.02·반복 3·CF-09 3종)는 감사 리터럴과 겹치지 않게 표 객체(SNAP_SPEC·CF_SPEC)
- 영향 범위: packages/design-spec(snap.ts)
- 되돌리기 비용: 낮음

## ASM-030 · M2 · gap · 2026-11-19T19:25Z
- 질문: AC-03-02 `validateTokenSet`이 data/tokens/schema.json(JSON Schema 2020-12)으로 검증해야 하나 dependency-allowlist에 JSON Schema 검증기(ajv 등)가 없음
- 근거 탐색: dependency-allowlist(zod만), 03장 3.1.2, schema.json 사용 키워드 22종
- 선택: data-contracts에 사용 키워드만 지원하는 최소 검증기(MiniValidator)를 둔다. 스키마 원본은 그대로 읽는다(zod로 옮겨 쓰지 않음 → 이중 원천 방지). ajv 추가는 사람 결정(HUMAN_TODO)
- 영향 범위: packages/data-contracts(json-schema.ts·m2.ts)
- 되돌리기 비용: 낮음

## ASM-031 · M2 · gap · 2026-11-19T19:40Z
- 질문: 03장 3.1 TokenSet의 그룹 안 토큰 이름·DTCG 타입이 없는 값(media.treatment·glass·motion.level)의 표현, 모바일 pad, 팔레트에 없는 역할
- 근거 탐색: 03장 3.1.2~3.1.11·3.7.4·3.11.1·3.12, data/tokens/schema.json(tokens-1), AC-03-02~05·44
- 선택: ① type 그룹 토큰 이름 = caption·small·body·lead·h4·h3·h2·h1·display(단계 이름 t-…는 `$extensions.app.tastefit.step`, 모바일 크기는 `mobileSize`). h4~display = heading 서체·웨이트·3.8.2 자간, 나머지 = body·400 ② 단계 크기는 3.4.6 표가 아니라 3.1.5 공식으로 계산(기본 L2에서 표와 일치). 모바일 값은 데스크톱 이하로 자름 ③ media = grayscale·contrast·sepia·saturate number + duotone일 때 duotone-shadow·highlight 색, motion.enter = subtle이면 base(200ms) 아니면 0, glass는 shadow.glass.alpha-n·blur-n ④ 모바일 pad ±1 = 한 단계 조밀한 밀도의 데스크톱 값(3.1.6 예시 regular +1 → 80과 일치), compact는 스케일 한 단계 아래 ⑤ primary-active가 팔레트에 없으면 hover에서 같은 방향 0.04(방향 = hover−primary 부호), focus-inverse = fg-inverse ⑥ 다크(T7)는 그림자 층 비움(3.12) ⑦ 팔레트에 없는 역할(accent·on-accent)은 palettes.json에서 null 대신 키 생략(seed:temp 수정, AC-03-44 테스트가 roles 값을 모두 hex로 읽음) ⑧ 브랜드 색은 M2-03c applyBrandColor에서 반영
- 영향 범위: packages/design-spec(tokens.ts·data.ts), scripts/data/seed-temp.ts, data/taxonomy/palettes.json(temp)
- 되돌리기 비용: 중간

## ASM-032 · M2 · gap · 2026-11-19T22:15Z
- 질문: 03장 3.13 applyBrandColor의 탐색 순서·on-primary 반대 극·무채/강등/틴트 결과 표기
- 근거 탐색: 03장 3.13.1~3.13.3·3.1.3·3.14.1, 04장 4.2.2 표(S-37), assets.test AC-03-36·37(ASM-026 ⑥⑦)
- 선택: ① 입력은 1색(01장 R-21), 두 번째 색 규칙(3.13.3 첫 줄)은 강등된 색에만 적용 ② L 탐색은 "대비가 커지는 방향" 대신 가까운 순(0, ±0.01 … ±0.25)으로 양방향, 이어서 C −0.01×≤15마다 다시 L 탐색. 상한이 있어 반드시 끝난다(반복 수는 사양 74보다 많지만 결과는 가장 가까운 해) ③ on-primary 후보 = 팔레트 값과 반대 극(L ≥ 0.5면 L 0.145 무채, 아니면 흰색), 두 후보 중 시작점에서 덜 움직인 해 ④ 판정 대상은 on 대 primary·hover·active ≥ 본문, primary 대 bg ≥ 대형(3.1.3 하드) ⑤ hover/active는 브랜드 primary에서 3.1.3 공식으로 다시 파생(팔레트 방향 무시) ⑥ accent는 hue 차가 3.14.1 범위일 때만, C ≤ 팔레트 primary C × 1.3, 대 bg·surface ≥ 대형, on-accent는 후보 중 대비 최대(쓰임 금지는 컴파일러 몫) ⑦ 틴트 = surface의 C·h만 교체(C ≤ 0.035), fg·fg-muted 대 surface ≥ 본문·focus ≥ 대형일 때만 ⑧ 무채 반전 적용은 notice `used_as_tint`·role `tint`·reason `brand_neutral_inverse`, 무시는 `ignored`·`brand_neutral_ignored` ⑨ 형식 오류는 예외 대신 `ignored`·`brand_invalid_format` ⑩ 반환에 `overrides`(색 역할 → 값)·`record`(04장 brand_color) 추가, deriveTokens가 overrides를 팔레트 위에 얹는다(source `brand`)
- 영향 범위: packages/design-spec/src/brand.ts·tokens.ts·stubs.ts, packages/taxonomy/src/color.ts(hexToOklch·deltaEOk)
- 되돌리기 비용: 낮음

## ASM-033 · M2 · gap · 2026-11-19T22:25Z
- 질문: 04장 4.4 최소 거리 강제의 세부(반대 방향도 미달일 때, v_bal 기록값, moved_axes 사유)
- 근거 탐색: 04장 4.3·4.4, thresholds generation.variant.targetDistTf, calibrate.ts(ASM-028)
- 선택: ① α_TRUE = 0, α_FIT = min(0.8, α_p + 0.4)를 사양 상수로 둔다(`config/calibration.json` 부재, ASM-028 ⑤와 같음) ② e_p = PURPOSE_CALIB.emphasis ③ 정방향·반대 방향 모두 미달이면 D가 더 큰 쪽(같으면 정방향), distance_enforced = 강제 시도 여부(세 변형 모두 같은 값) ④ v_bal trace = v_fit trace에 alpha = α_FIT/2(소수 3자리)·v2 = t_BAL ⑤ 강제로 값이 바뀐 축은 moved_axes 사유 `distance` ⑥ target_vector는 강제 후 소수 3자리 반올림(범위 경계가 소수 1자리라 범위를 벗어나지 않음)
- 영향 범위: packages/design-spec/src/variants.ts
- 되돌리기 비용: 낮음

## ASM-034 · M2 · gap · 2026-11-19T22:35Z
- 질문: 04장 4.14 pickSignature의 용도 순위표 부재, 03·04장 카탈로그 차이, apply_to
- 근거 탐색: 04장 4.14, 03장 3.2.4 표(우선), data/taxonomy/signatures.json(temp, purpose_rank 없음), signature.ts(AC-03-08)
- 선택: ① 후보 = 프리셋 signatureIds ∩ signatureEligible(3.2.4 요구 조건·충돌). 시안당 1개라 시그니처 사이 충돌은 해당 없음 ② `purpose_rank`는 사양 상수 PURPOSE_RANK(SIG-05 제외 11종, 임시, HUMAN_TODO) ③ V-FIT = 순위 최상위(동률이면 후보 순서), V-BAL = 둘과 다른 첫 후보, 없으면 V-TRUE와 같은 값(BAL 후보에 없으면 BAL 첫 후보) ④ 후보가 비면 SIG-01, 03장 기준 SIG-01 조건(border ≠ bold)도 불가하면 SIG-09(조건 없음) ⑤ intensity: V-TRUE는 t_TRUE.expression ≥ 0.6이면 2, 나머지 1 ⑥ apply_to(블록 ID)는 layoutConstraints와 함께 M2-03d3에서 정한다
- 영향 범위: packages/design-spec/src/pick-signature.ts
- 되돌리기 비용: 낮음

## ASM-035 · M2 · gap · 2026-11-25T03:52Z
- 질문: 04장 4.2.2 7·8·10단계(layoutConstraints·copyTone·decor)와 4.8 슬롯·4.14 apply_to의 빈 곳(용도 허용 hero, 패턴 카탈로그 파일, 잡 내 패턴 상한 충돌, 적용 블록 매핑, tone 기본 순서)
- 근거 탐색: 04장 4.2.1·4.2.2·4.6.1·4.8·4.14, 03장 3.2.4·3.6.5·3.6.6, data/taxonomy/purposes·presets·blocks·signatures, images manifest
- 선택: ① hero_variants: TRUE = 프리셋 heroVariants, FIT = purposes.standardHero, BAL = 유형 ∩ "용도 허용"(= 그 용도 패턴 4개의 hero 힌트), 비면 유형 목록. 값은 `hero.<id>` ② 패턴 카탈로그는 사양 상수 PATTERNS(config/patterns.json 없음). FIT = [표준, job_seed 회전으로 고른 표준 외 1], TRUE = preferredPatterns, BAL = [표준, 유형 선호 중 표준 아닌 것]. 표준이 TRUE에도 있어 3회가 되면 "잡 내 ≤ 2"가 이기고 BAL 슬롯1을 남은 패턴으로 바꾼다 ③ SigCtx: 섹션 수 = 용도 하한, chroma medium→moderate, 숫자 슬롯 = stats·process·value.numbered 허용, 이미지 슬롯 = SIG-12 적용 블록(hero.split·story·about) 중 이미지 variant 허용 ④ allowed_variants = 용도 블록(required ∪ requiredAny ∪ optional, nav·hero·footer 포함) − excludedVariants, `*.bento`는 grid_mode=bento일 때만, hero = hero_variants ⑤ apply_to는 03장 3.2.4 적용 블록(순서 = 우선) ∩ 이 명세 블록, 최대 수는 04장 4.14(전체 = 후보 수), SIG-02·08 = 섹션 전체, SIG-09 = nav + 섹션, SIG-10 = 이미지 variant 블록, SIG-07 = "page"(페이지 배경) ⑥ image_tags_allowed: 업종 태그 입력이 CompileInput에 없어 지금은 항상 {defaultImageTag} ∪ common.texture-*(M5 BrandInput 업종 연결 때 industryTags 인자 사용) ⑦ tone 기본 헤드라인 순서(4.6.1 "tone 기본 순서" 미정): PRECISE factual>benefit>emotive, WARM benefit>emotive>factual, EDITORIAL·PLAYFUL emotive 우선 ⑧ decor.effects가 max를 넘는 조합(DecorId 시그니처 + glass/brutal-offset, max 1)은 M2-03d4 staticLint(S)에서 걸러 재시도한다
- 영향 범위: packages/design-spec/src/layout.ts·data.ts(blocks·imageTags 로드)
- 되돌리기 비용: 낮음

## ASM-036 · M2 · gap · 2026-11-25T03:56Z
- 질문: 04장 4.4 enforceVariantL2Diff의 탐색 방식(교체 키·평가 쌍·종료)과 4.2.1 spec_id "입력 정규화 JSON"의 범위
- 근거 탐색: 04장 4.2.1·4.2.2·4.3 3단계(J·F)·4.4 표, thresholds generation.variant.l2DiffMin
- 선택: ① 교체 대상 = 7키 중 L2 키 6개(pairing·palette·radius·depth.style·shadow_level·density). hero·signature는 l2에서 다시 계산하는 extras 콜백으로 차이에 반영 ② V-FIT은 (TRUE, FIT) 쌍만, V-BAL은 (TRUE, BAL)·(FIT, BAL) 부족분 합을 줄이는 단일 키 교체 중 J 증가량 최소(동률이면 키·값 순서 앞)를 F 안에서 반복(≤ 7회) ③ 페어링 교체 시 헤드라인 굵기가 새 페어링 허용값 밖이면 페어링 기본값(없으면 첫 허용값)으로 맞춘 뒤 F 판정 ④ 끝까지 미달이면 예외 없이 satisfied=false(4.4 렌더 층·low_separation으로 넘김) ⑤ spec_id = sha256(키 정렬 JSON(compile 입력 + variant + 버전)) 앞 16자. 조립 필드는 M2-03d4 compileSpecs에서 확정
- 영향 범위: packages/design-spec/src/enforce.ts
- 되돌리기 비용: 낮음

## ASM-037 · M2 · gap · 2026-11-25T04:05Z
- 질문: 04장 4.2.2 compileSpec 조립 순서(시그니처가 L2 차이 7키에 들어가는데 9단계에서 정해짐)와 DesignSpecSchema 세부(버전 필드·forbidden·hero 형식)
- 근거 탐색: 04장 4.2.1·4.2.2·4.4, 03장 3.2.4·AC-03-06, data/normalizers(2026-S0)·presets.version(2026-S4)
- 선택: ① 순서: variantTargets → 변형별 mapL1toL2ForPurpose·snapToFeasible(시그니처 = 프리셋 기본) → enforceVariantL2Diff(extras = hero_variants·pickSignatures를 후보 l2로 다시 계산) → pickSignatures 확정 → 변형별 브랜드·토큰·제약·톤·apply_to·decor ② preset_version = 프리셋 version, normalizer_version = data/normalizers 최신 파일명(R-30은 둘이 같은 시즌이라 했으나 temp 데이터는 S4/S0으로 다름 → 데이터 값을 그대로 기록, M3 B18 재생성 때 맞춤) ③ forbidden.lint_rules_strict = [](용도·유형 엄격 규칙 원천 미정), conflict_ids = l2Conflicts(확정 시그니처 기준) ④ DesignSpecSchema는 strict, l2는 taxonomy.json에서 단방향 생성(18키 enum), tokens는 record(TokenSet 세부 검증은 validateTokenSet) ⑤ staticLint 실패 시 재시도(11단계)는 M2-03d4b에서 붙인다
- 영향 범위: packages/design-spec/src/compile.ts·data.ts, packages/data-contracts/src/m2.ts
- 되돌리기 비용: 낮음

## ASM-038 · M2 · gap · 2026-11-25T04:15Z
- 질문: 04장 4.13 단계 S의 판정 대상(명세서만으로 볼 수 있는 규칙)과 4.2.2 11단계 "error면 다음 후보 값으로 재시도"의 구체 방식
- 근거 탐색: 04장 4.13.1·4.13.2(AIL-01·03·06·09 단계 S), 03장 3.2.4·3.3(radius.md = 버튼·카드)·S-33(allowSoftRoundShadow T3·T4·T6), 4.2.1 decor 주석(시그니처 포함 개수)
- 선택: ① 단계 S = AIL-01(토큰 gradient 정지점), AIL-03(font.heading·body 첫 항목을 fonts registry 별칭→패밀리로 풀어 비교, mono 제외), AIL-06(depth.style이 그림자형일 때 radius.md ∈ [12,16] ∧ 해당 shadow level 최대 blur ≥ 16 ∧ 전 층 α ≤ 0.15, T3·T4·T6 warn), AIL-09(a)(glass 장식 ∧ depth.style ≠ glass) + 명세 정합 규칙 SPEC-DECOR(effects > max)·SPEC-CF(conflict_ids)·SPEC-RESERVED(shadow 3)·SPEC-DUOTONE·SPEC-SIG. 탐지 상수는 packages/linter/data/rule-params.json(자체 잠금은 M2 끝 --m2-end에서) ② 11단계 재시도 대신 실패 원인을 선택 단계에서 막는다: pickSignatures 후보를 "장식 예산 안"(decorFor 결과 effects ≤ max)으로 거르고, 비면 SIG-01/SIG-09(장식 없음). 그 결과 72조합 단계 S error 0(AC-04-04). 다른 S 규칙 위반은 생성 경로가 없어(그라디언트 토큰 없음·F 집합이 상충 제외) 재시도 루프는 두지 않는다
- 영향 범위: packages/linter/src/stage-s.ts·data/rule-params.json, packages/design-spec/src/pick-signature.ts·compile.ts
- 되돌리기 비용: 낮음

## ASM-039 · M2 · gap · 2026-11-25T04:26Z
- 질문: 04장 4.5.2 LayoutTreeRaw zod의 enum 원천·슬롯 필수성·섹션 수 상한과 4.6.2 copyDeckLimits 형식, AC-04-10 기준 픽스처
- 근거 탐색: 04장 4.5.2·4.5.3·4.6.2, 03장 blocks.json(slots.kind·required)·purposes.json(sectionCount)·images manifest, ASM-024 ⑥·ASM-027 ②
- 선택: ① 섹션 = 블록별 discriminatedUnion(block 리터럴), variant enum·슬롯 키는 blocks.json, 슬롯 값은 kind별(copy·list·image·link) strict 객체, required 슬롯은 필수 ② nav·footer는 섹션 블록에서 제외(footer는 별도 필드) ③ 섹션 수 스키마 상한 = purposes 최대(8), 용도별 범위·LT-01~04·09·10은 명세서가 필요해 린트 T(M2-08)에서 ④ image.tag enum = manifest 태그(orient.·tone. 제외) ⑤ 섹션 id 중복은 superRefine으로 거부 ⑥ JSON Schema는 zod 4 `z.toJSONSchema` ⑦ copyDeckLimits = 4.6.2 상한(목록은 한글 필드명 객체, blocks.json maxLength 키와 같음), `work.items[0]`(showcase 캡션)·`contact.*`(컴파일러 채움, 0) 포함 ⑧ 기준 픽스처 fixtures/layouts/saas-ps1.json(`{purpose, typeId, provenance: temp, raw, deck}`), 나머지 픽스처는 M2-08
- 영향 범위: packages/layout-schema/src/schema.ts, fixtures/layouts
- 되돌리기 비용: 낮음

## ASM-040 · M2 · gap · 2026-11-25T04:33Z
- 질문: 04장 4.5.2 확정 트리(LayoutTree = 06장 PageSchema)의 세부 형태(목록 항목 2필드, nav·footer 표현, role_overrides 키)와 9.4.4 ⑥ 정적 검사 기준
- 근거 탐색: 04장 4.5.1·4.5.2(확정 치환 규칙·nav 최대 5·T-30 role_overrides), 06장 jsonb 원본 규칙, 09장 9.4.4 ⑥
- 선택: ① copy → `{copy: {text, sub?, placeholder, deck_ref}}`(sub = 목록 항목 둘째 필드: 본문·답·설명·라벨·이름), image → `{tag, ratio, asset_id, alt, focal}`, link.label도 같은 Text ② nav = `{variant, items[≤ 5]{label ≤ 20, target 앵커}}`, footer = `{variant, slots}`(blocks.json footer 슬롯) ③ role_overrides = 이미지가 아닌 슬롯 키만, 값은 타입 단계 9종 ④ 자유 키 record를 쓰지 않는다(전부 strict 객체) → ⑥ 검사 = JSON Schema에서 금지 키(style·className·css·html·script·on*) 속성 0 ∧ 열린 객체 0. 단위 테스트에서 PageSchema·LayoutTreeRaw 둘 다 검사 ⑤ 텍스트 상한 400자(덱 최대 240 + 여유), 이스케이프는 렌더러 책임
- 영향 범위: packages/layout-schema/src/schema.ts
- 되돌리기 비용: 낮음

## ASM-041 · M2 · gap · 2026-11-25T07:25Z
- 질문: CM-02 리터럴 허용 목록(0·100%·auto·1fr·inherit·currentColor)의 검사 범위(단위 없는 수·@media 머리·var 대체값)와 03장 px 크기(버튼 36/44/52)의 토큰 표현
- 근거 탐색: 04장 4.9.2 CM-02·03, 03장 3.5.1·3.5.3, AC-03-16(색·그림자·radius 리터럴 0)
- 선택: ① 위반 = 색 리터럴(hex·색 함수·color-mix·이름 색·transparent) + 단위 있는 치수(0·100%·1fr 제외, %·ms·deg 포함) + `!important` ② 단위 없는 수(opacity 0.06·flex 1)는 허용 ③ @media 등 at-rule 머리는 CSS 변수가 안 되므로 검사 밖(03장 브레이크포인트 값만 씀) ④ var(--x, 대체값)의 대체값은 검사 대상 ⑤ px 크기는 space 토큰 calc 합(36=8+1, 44=10+1, 52=12+1 단계), ghost hover α는 ::before currentColor + opacity ⑥ CSS는 문자열 TS 모듈(isomorphic, 4.9.1)로 두고 `rendererCssSources()`가 층 순서로 반환
- 영향 범위: packages/renderer/src/css/**
- 되돌리기 비용: 낮음

## ASM-042 · M2 · gap · 2026-11-25T07:50Z
- 질문: renderer가 DesignSpec.tokens(DTCG)를 tokens.css로 바꿀 때 design-spec의 변환 코드를 어떻게 쓰나(9.1.3 의존 표에 renderer→design-spec 없음, 4.9.1 isomorphic), 블록 기본 제목·확정 트리 타입은 어디서
- 근거 탐색: 04장 4.9.1·CM-01~16, 03장 3.1.12, 09장 9.1.3, ASM-027 ①
- 선택: ① design-spec의 토큰→CSS 변환을 순수 모듈 `tokens-css.ts`(+ 상수 `type-spec.ts`)로 분리하고 하위 경로 `@tastefit/design-spec/tokens-css`로만 renderer가 가져온다(fs·config 미사용, 내보내기 tokens.css와 같은 코드) ② renderer는 layout-schema를 런타임에 가져오지 않고 같은 모양의 구조 타입(PTree)을 둔다(테스트만 devDependency) ③ 블록 기본 제목은 `data.blocks[].default_heading_ko`, 없으면 시각 숨김 h2(aria-labelledby 유지) ④ data-slot-id = `<섹션>.<슬롯>[.<항목>]`(목록 둘째 필드 `.sub`), 푸터 `footer.<슬롯>` ⑤ variant 템플릿이 없으면 일반 템플릿(슬롯 종류 순서)으로 그리고 M2-05b·06에서 variant별로 교체 ⑥ 이미지는 M2-07 전까지 자리표시 틀(`data-media-slot`·`data-asset-id`)
- 영향 범위: packages/design-spec(tokens-css·type-spec·package exports), packages/renderer
- 되돌리기 비용: 낮음

## ASM-043 · M2 · gap · 2026-11-25T15:45Z
- 질문: 3.1.5a 역할 표를 CSS로 어떻게 옮기나(행간·자간 변수 없음), blocks.json 슬롯별 역할은 어디서 정하나, 조건부 단계(stepRuleKo)는 어떻게 고르나
- 근거 탐색: 03장 3.1.5a·3.8.2, AC-03-42·46, 04장 CM-02
- 선택: ① tokens.css에 단계별 `--tf-type-<키>-leading`·`-tracking` 추가, 모바일 자간은 모바일 크기로 계산해 `:root` 안 `@media (max-width: 47.99rem)`로 재선언(clamp 중간 크기는 두 값 중 하나로 근사) ② `text-roles.css`를 스펙마다 B25에서 생성해 components 층 뒤·blocks 층 앞에 둔다. weight heading→heading 글꼴·웨이트, emphasis→본문 글꼴·emphasis 웨이트, tracking label은 0(한글 기본, 라틴 대문자 +0.06·SIG-09는 시그니처 층) ③ 조건부 단계: hero.type-only·full-bleed-image / cta.big-type / footer.big-type → t-display, button sm → t-small, nav.link는 데스크톱 t-small < 15px면 컴파일 시 t-body. nav.wordmark 줄 예산 강등은 하네스(M2-09) 이후 ④ blocks.json 슬롯 textRoles는 seed:temp `BLOCK_SLOT_TEXT_ROLES` 표로 고정(list 슬롯은 항목 요소 순서) ⑤ 버튼 라벨은 `a > span[data-role=button.label][data-size]`, 스킵 링크는 nav.link
- 영향 범위: packages/design-spec(tokens·tokens-css·data), packages/renderer(compile·css/text-roles), data/taxonomy/blocks.json(temp)
- 되돌리기 비용: 낮음

## ASM-044 · M2 · gap · 2026-11-25T15:58Z
- 질문: hero 6 variant의 칸 배치·모바일 변환을 어떻게 그리나, offset의 둘째 이미지(1:1)는 PageSchema에 슬롯이 없는데 어떻게 하나
- 근거 탐색: 03장 3.6.1·3.6.2(text_cols)·3.11.3, 04장 CM-01·4.5.2, blocks.json hero variants
- 선택: ① 텍스트 칼럼(eyebrow → h1 → sub → CTA lg)은 공통, 칸 수 = text_cols.lg(12열 그리드, ≥64rem), 48~63.99rem은 split·offset 2열, 그 미만 1열(텍스트 → 이미지) ② full-bleed는 이미지·텍스트를 같은 격자 칸에 겹치고 스크림 `--tf-color-overlay`, 모바일 4:5·≥48rem 16:9, 텍스트 폭 7/12 ③ offset 보조 1:1은 같은 자산을 1:1로 자른 장식(aria-hidden, ≥64rem에서만 표시) — 둘째 이미지 슬롯은 스키마 밖이라 추가하지 않음 ④ variant 템플릿은 컴파일러가 만든 제목(ctx.heading)을 직접 배치, 등록은 패키지 진입점(blocks/index)에서 1회(순환 import 방지) ⑤ 헤드라인 단계 강등(role_overrides)은 M2-08·09 헤드라인 예산과 함께
- 영향 범위: packages/renderer(blocks/hero·css/blocks/hero·compile)
- 되돌리기 비용: 낮음

## ASM-045 · M2 · gap · 2026-11-25T16:10Z
- 질문: value·feature·showcase·stats·process 13 variant 배치, 항목별 이미지(zigzag)·아이콘·bento 칸을 어떻게 그리나
- 근거 탐색: 03장 3.6.1·3.6.3·3.11.3, 04장 CM-01, layout-schema(목록 항목 = 카피만)
- 선택: ① 공용 배치 층 `blocks/layout.css`(head·cols·rule-list·bento·split)와 블록 CSS. cols는 ≥64rem에서 항목 수만큼 같은 폭, 48rem~ 2열, 그 미만 1열. stats는 모바일 2×2 ② feature.zigzag는 스키마에 항목 이미지가 없어 media를 첫 항목에만 두고 나머지 행은 좌우 교차 텍스트 ③ icon-grid 아이콘은 `span[data-icon=auto]` 자리(M2-07 assets가 인라인 SVG로 채움) ④ bento는 3열·첫 칸 2×2 ⑤ list 항목 = [list.index] 제목(text) + 본문(sub), 역할은 슬롯 textRoles 순서. stats는 제목 태그 p(stat.value)
- 영향 범위: packages/renderer(blocks/common·content-a, css/blocks/content-a)
- 되돌리기 비용: 낮음

## ASM-046 · M2 · gap · 2026-11-25T16:05Z
- 질문: proof·pricing·faq·cta·menu 12 variant에서 목록 항목(카피 text/sub뿐)을 어떤 필드로 읽나, 덱 키가 없는 pricing·cta.image 이미지는 어떻게 하나
- 근거 탐색: 03장 3.6.1·3.6.3·3.11.3, 04장 4.6.2 덱 표(proof·faq·menu 비고), D-0312
- 선택: ① 필드 대응 고정: proof = 인용/이름(아바타 이니셜 = 이름 첫 글자, 장식), pricing = 플랜/가격, faq = 질문/답(details·summary), menu = 항목명/설명 + 가격은 항상 `[예시] 0,000원`(placeholder) ② pricing.cards 강조는 3플랜일 때 가운데 1개, 모바일은 강조 먼저(order) ③ menu 그룹은 1그룹으로 펼침(그룹 제목 = 블록 기본 제목), menu.cards 항목 이미지는 스키마 밖이라 생략 ④ cta 슬롯에 media가 없어 cta.image는 media가 있을 때만 겹치고 없으면 band 틀(fallback band) ⑤ inverse 섹션의 primary 버튼은 bg/fg를 뒤집어 대비 확보
- 영향 범위: packages/renderer(blocks/content-b, css/blocks/content-b)
- 되돌리기 비용: 낮음

## ASM-047 · M2 · gap · 2026-11-25T16:20Z
- 질문: highlight·gallery·location·story·about·service·contact 16 variant 배치, 여러 이미지 칸·지도·정적 폼은 어떻게 그리나
- 근거 탐색: 03장 3.6.1·3.6.3·3.11.3, 04장 4.5.2, 06장 contact 폼(정적 내보내기 action 없음)
- 선택: ① 여러 이미지 칸은 첫 칸만 실제 이미지, 나머지 빈 틀(BLK-010). gallery 칸 수 = captions 수, masonry 비율은 4:5·1:1·3:2 고정 순환, feature는 첫 칸 2×2 ② location 라벨 "주소·영업시간·전화"(dt, stat.label 역할), 지도는 3:2 자리표시(임베드 MVP 제외) ③ story·about 같은 틀(split/text), 본문 폭 `.tf-measure` = 컨테이너 1/2(36em 근사, 리터럴 금지) ④ contact 폼: 이름·이메일·문의 내용 고정 라벨 + form 슬롯은 도움말, action 없음, 보내기 버튼. contact.simple은 링크 슬롯이 없어 연락처를 강조 행으로 ⑤ 섹션 안 요소는 섹션 클래스(tf-<블록>, tf-<블록>--<variant>)를 쓰지 않는다(gallery 충돌 수정, 단위 테스트) ⑥ html `el`은 void 태그(input 등)를 닫지 않는다
- 영향 범위: packages/renderer(blocks/content-c, css/blocks/content-c, html)
- 되돌리기 비용: 낮음

## ASM-048 · M2 · gap · 2026-11-25T16:35Z
- 질문: nav 3·footer 3 variant 배치, sticky 적용 대상, nav CTA
- 근거 탐색: 03장 3.5.1 C08·C10·C18, 3.6.1 footer 행
- 선택: ① nav: split(로고 좌·링크 우), center(≥48rem 로고 위·링크 아래 가운데), minimal(로고 + 메뉴 버튼, 모든 폭 drawer). 768 미만 모두 drawer ② sticky = 프리셋 유형 T2·T7(`STICKY_NAV_TYPES`, C08 표) ③ nav CTA는 트리 nav에 슬롯이 없어 생략 ④ footer: minimal 세로 묶음, columns 3칸(브랜드+태그라인 / 링크 / 사업자 정보), big-type은 태그라인·링크·사업자 정보 뒤 맨 아래 워드마크(display) ⑤ 배치 CSS는 blocks/nav-footer.css(컴포넌트 층 위)
- 영향 범위: packages/renderer(compile navHtml·footerHtml, css/blocks/chrome)
- 되돌리기 비용: 낮음

## ASM-049 · M2 · gap · 2026-11-25T16:50Z
- 질문: 아이콘 패키지 없이 3.9 인라인 SVG를 어떻게 내나, value.icon-grid 항목별 의미는 무엇으로 고르나
- 근거 탐색: 03장 3.9.1, 04장 4.9.3, 09장 9.1.3(renderer → assets 허용), dependency-allowlist(잠금)
- 선택: ① 임시 자체 선 아이콘 40개(map.json 의미 그대로, 24 그리드, currentColor, aria-hidden, data-icon-set·data-icon-stroke)로 iconSvg 구현(BLK-011) ② 굵기 = radius family(sharp·soft 1.5, round·pill 2), 세트 = l2 icon.set ③ icon-grid 의미는 용도별 고정 순환(saas bolt·chart·shield-check·users, local coffee·store·heart·leaf, portfolio brush·camera·image·link), 크기 32 ④ location 행 라벨 앞 map-pin·clock·phone(20) — 3.9.1 연락처 행 예외 안
- 영향 범위: packages/assets(icons), packages/renderer(common·content-a·content-c, renderer → assets 의존)
- 되돌리기 비용: 낮음(PATHS 표 교체)

## ASM-050 · M2 · gap · 2026-11-25T17:05Z
- 질문: 순수 컴파일러(4.9.1)가 3.7.5 페이지 서브셋 woff2를 어떻게 "생성"하나, 파일 이름·경로·preload는 무엇으로 정하나
- 근거 탐색: 03장 3.7.4·3.7.5, 04장 CM-09, 09장 9.2 B6(temp: 시스템 Noto CJK KR 대체), D-0308
- 선택: ① 컴파일러는 폰트 계획만 낸다: 페어링 → heading(토큰 heading 웨이트, preload)·body 400(preload)·body emphasis·heading 라틴·mono(classification=mono) ≤ 5면, 글자 집합 = 본문 텍스트 + 제목 + ASCII 95 + 한글 문장부호, 파일 `assets/fonts/<code>-<웨이트>-<FNV-1a 64 해시 12자>.woff2`(상대 경로, 외부 요청 0) ② `compilePage` 반환에 `fonts`(FontPlan) 추가 — 실제 woff2는 node 쪽 assets가 같은 계획으로 만든다(M2-07b2) ③ @font-face family = registry `subsetFamily`, `font-display: swap`, 폴백 면 tf-fb-sans·serif(3.7.4 local·메트릭 오버라이드), base에 `font-synthesis: none` ④ 해시는 순수 JS(FNV-1a 64, BigInt)로 node API 없이 계산
- 영향 범위: packages/renderer(fonts·compile·m2·base.css)
- 되돌리기 비용: 낮음

## ASM-051 · M2 · gap · 2026-11-25T17:20Z
- 질문: 페이지 서브셋 woff2를 무엇으로 만들고, temp(B6 파일 없음)에서 어떤 원본을 쓰나, 렌더 측정(AC-03-23 getPlatformFontsForNode)이 지정 서체로 보이게 하려면
- 근거 탐색: 03장 3.7.5, 09장 9.2 B6(temp: 시스템 Noto CJK KR), AD-032
- 선택: ① `@tastefit/assets/fonts-node`(node 전용 하위 경로)가 python3 fontTools로 서브셋(layout 기능 전부, notdef 유지, 타임스탬프 재계산 없음 → 같은 입력 같은 바이트) ② 원본: registry files(있으면) → temp는 serif 분류 Noto Serif CJK KR, mono DejaVu Sans Mono, 그 외 Noto Sans CJK KR. 웨이트는 CSS 매칭 규칙(500 초과는 더 굵은 쪽)으로 가장 가까운 스타일 ③ 서브셋 파일의 이름 표(1·4·6·16)를 CSS family(subsetFamily)로 바꾼다 — temp 대체 서체여도 측정에는 지정 family로 나온다(실제 서체 품질 검증은 사람 데이터 B6 이후) ④ 같은 파일 이름이 있으면 다시 만들지 않는다(이름 = 글자 집합 해시)
- 영향 범위: packages/assets(fonts-node·py/subset_fonts.py)
- 되돌리기 비용: 낮음

## ASM-052 · M2 · gap · 2026-11-25T17:45Z
- 질문: 미디어 슬롯을 어떤 마크업으로 그리나(경로·크기·초점·shape-graphic), 3.10.5 구성 선택 seed는 무엇인가
- 근거 탐색: 03장 3.10·3.10.5·AC-03-31·32, 04장 CM-03(style 속성 금지)·CM-09, ASM-026 ③
- 선택: ① photo-led·type-led: `<img src="/assets/images/<manifest path에서 data/images/ 뺀 것>" width height(슬롯 비율, manifest 폭 기준) loading(hero eager + fetchpriority high, 나머지 lazy) decoding=async>`를 `.tf-media[data-media-slot][data-asset-id]` 안에 ② 초점은 10% 단위 `data-fx·data-fy` + 생성 CSS(focal.css, 소스 층 밖)로 object-position 변수 설정 ③ media.mode = shape-graphic 또는 manifest에 없는 자산 → 3.10.5 색면 G1~G4(12×12 격자 직사각형, primary·accent·surface-inverse), 선택 = FNV-1a(spec_id‖slot) mod 4(sha256(job_seed‖slot) 대신, 잡 seed가 아직 없음), role=img + "<alt> 이미지 자리" ④ BLK-010 빈 칸도 색면(aria-hidden, data-media-slot 없음) ⑤ 폰트·이미지 경로는 `/assets/...` 절대 경로(내보내기에서 상대 경로로 바꿈, M6). srcset은 human 래스터 이미지가 들어올 때(지금 temp는 SVG)
- 영향 범위: packages/renderer(media·compile·blocks), packages/design-spec(DesignData.images), packages/assets(py 경로)
- 되돌리기 비용: 낮음

## ASM-053 · M2 · gap · 2026-11-25T18:20Z
- 질문: standardTree·fallbackMockup(4.12 buildFallback)의 명세·트리·카피·이미지를 어떻게 결정하나
- 근거 탐색: 03장 3.4.7(앵커 = predictL1(기본 L2)), 04장 4.5.2·4.8 패턴 표·4.9.4·4.12·CP-10, copy_templates(B?·temp), purposes.json
- 선택: ① 앵커 취향 μ = predictL1(프리셋 기본 L2), σ 0.08, κ 0.8 → compileSpecs(jobSeed `standard:<유형>:<용도>`·`fallback:…`). standardTree = v_true, fallbackMockup = 지정 변형(명세 토큰 그대로) ② 트리 = 용도 표준 패턴 PS-1/PL-1/PP-1(layout.ts PATTERNS). variant = 명세 allowed_variants 첫 값(type-led면 이미지 없는 것 우선), hero = 패턴 힌트가 hero_variants에 있으면 그것, 아니면 첫 값. bg = 순환 surface·bg·bg·surface, 마지막 섹션 inverse(허용 밖이면 allowed_bg 첫 값), pad hero 1·나머지 0. 섹션 수는 footer 포함으로 셈(PL-1 = 5 + footer) ③ 카피 = copy_templates 용도별 + 브랜드 치환({name}·{description}·{key_points.N}), `[예시]`·`[임시]` 포함 문구는 placeholder. contact.*·사업자 정보는 CP-10 예시값, contact 제목 "문의하기" ④ 덱 값 모양 → text/sub(title·body, quote·name, name·desc, value·label). menu.groups 그룹은 항목으로 펼치고 deck_ref는 그룹 참조 ⑤ 이미지: 명세 image_tags_allowed에서 용도 태그 → 같은 태그·미사용 manifest 중 sha256(seed‖섹션‖슬롯) 선택(톤 규칙·fallback_variant 치환은 M5). 후보 없음·shape-graphic이면 asset_id `shape-graphic`(색면). PageSchema asset_id 정규식에 `:` 허용(temp id `tmp_img:…`) ⑥ nav = nav_label 있는 섹션 ≤ 5, footer = 워드마크(브랜드명)·태그라인·사업자 예시값 ⑦ 갤러리 캡션이 없으면 variant 기본 칸 수(grid·masonry 6, feature 5)
- 영향 범위: packages/design-spec(standard·stubs·data), packages/layout-schema(asset_id), packages/renderer(gallery)
- 되돌리기 비용: 중간(폴백 시안 모양 전체)

## ASM-054 · M2 · gap · 2026-11-25T18:40Z
- 질문: 9.4.4 ① 픽스처 30개를 어떻게 만들고 fixturePage는 어떤 명세로 확정하나
- 근거 탐색: 09장 9.4.4 ①, 04장 AC-04-11(용도 × 패턴 4), ASM-027 ②, ASM-053
- 선택: ① `pnpm fixtures:layouts`가 용도별 10개를 결정론으로 만든다: 패턴 = 번호 mod 4 + 1, 유형 = (3 × 번호 + 용도 순번) mod 8, variant = 그 유형 앵커 명세 allowed_variants에서 (번호 + 블록 순번) 순환, hero = hero_variants 순환. 덱 = 용도 템플릿 덱(+ PS-2용 [예시] stats 3개). provenance temp, 수동 픽스처 saas-ps1.json 유지 ② fixturePage(fx, data, {presetId?}) = 유형(또는 프리셋 유형) standardTree 명세(v_true) + resolveTree(raw, 픽스처 덱), spec_id는 명세 것으로 바꿈
- 영향 범위: scripts/data/fixtures-layouts.ts, fixtures/layouts/*.json, packages/renderer(m2 fixturePage), package.json
- 되돌리기 비용: 낮음

## ASM-055 · M2 · gap · 2026-11-25T19:10Z
- 질문: 렌더 하네스가 페이지·자산을 어떻게 띄우고, 하드 게이트 G-02·04·05·06·07을 어떤 측정으로 판정하나
- 근거 탐색: 04장 4.10.2 게이트 표·4.11 자동 보정, 03장 3.1.3(inverseButtonMode·fg-inverse), ASM-025 ①②
- 선택: ① 하네스: chromium 1회 실행, 페이지마다 새 컨텍스트, 가상 오리진 http://tf.local/ 에 route로 HTML·`/assets/images`(data/images)·`/assets/fonts`(요청 시 fonts-node로 서브셋 생성, tmp 캐시)만 응답, 나머지는 차단해 externalRequests로 센다. worker 의존성에 playwright 1.63.0·sharp·assets·renderer·design-spec·scoring 추가 ② G-02: 텍스트 노드의 부모 요소별 전경색 vs 조상 배경색 알파 합성(캔버스로 sRGB 변환, 기본 흰색), 큰 글자 = ≥ 24px 또는 ≥ 18.66px·700. 이미지 위(.tf-hero__overlay·[data-text-over-image]) 텍스트는 글자를 투명하게 한 뒤 bbox 픽셀별 대비의 하위 5% 값 ③ G-05: overflow hidden/clip인 텍스트 요소의 scroll > client + 1(시각 숨김·스킵 링크 제외) ④ G-06: 텍스트 줄 상자(Range 사각형을 line-height 높이로 자름)끼리·텍스트 vs 인터랙티브, 조상-자손 제외, 교차 > 2px² ⑤ G-07: 이미지 naturalWidth 0(lazy도 eager로 바꿔 측정), 폰트 error(3.7.4 폴백 면 tf-fb-* 제외), 404, 콘솔 error, 외부 요청 ⑥ 판정은 `@tastefit/scoring` evaluateGates(thresholds contrastBodyMin·LargeMin), 미구현 id는 실패로 낸다 ⑦ 결과에 맞춘 렌더러 수정: inverse 섹션의 fg-muted·border = fg-inverse, 버튼@inverse를 3.1.3 표대로(invert 모드 = bg fg-inverse·글자 surface-inverse, `html[data-inverse-button]`), 이미지·색면 위 hero 텍스트는 surface-inverse 판 위에(4.11 오버레이 보정은 생성 파이프라인 M3·M5) ⑧ inverseButtonMode·accentTextSafe는 TokenSet 루트 `$extensions["app.tastefit"]`(3.1.3), tokens-1 스키마(seed temp)에 루트 $extensions 허용
- 결과: 폴백 72 × 1280·375에서 G-02·04·05·06·07 위반 0(로컬 측정 약 80초)
- 영향 범위: apps/worker(render/harness·measure), packages/scoring, packages/renderer(base·hero·compile), packages/design-spec(tokens), data/tokens/schema.json(temp)
- 되돌리기 비용: 중간

## ASM-056 · M2 · gap · 2026-11-25T19:40Z
- 질문: 하네스 headlineLines·compileInBrowser를 어떻게 재나
- 근거 탐색: 03장 3.8.1(헤드라인 줄 수·고아 글자), 04장 AC-04-18a, ASM-027 ①
- 선택: ① headlineLines: [data-role=hero.headline|cta.headline] 요소의 글자별 Range 사각형을 top으로 묶어 줄 수, 마지막 줄 글자 수(공백 제외) ② compileInBrowser: renderer·design-spec·assets dist ESM을 가상 오리진에서 import map(`@tastefit/design-spec/tokens-css`·`@tastefit/assets`)으로 서빙하고, blocks/index.js 등록 후 compile.js의 compilePageImpl을 실행(node 전용 진입점 m2.js는 쓰지 않는다). import()는 문자열 평가로 실행(테스트 변환기 회피)
- 영향 범위: apps/worker(render/harness)
- 되돌리기 비용: 낮음

## ASM-057 · M2 · gap · 2026-11-25T19:55Z
- 질문: G-03 비텍스트 대비의 표본·기준값
- 근거 탐색: 04장 4.10.2 G-03, 03장 3.1.3 focus·focus-inverse, WCAG 1.4.11
- 선택: ① 표본: 입력(테두리·채움 중 큰 대비), .tf-button(채움·테두리 중 큰 대비, 둘 다 없으면 제외), 모든 인터랙티브 요소의 `--tf-color-focus`(요소 문맥에서 해석) — 각각 부모 쪽 합성 배경과 비교 ② 기준 3:1은 thresholds에 별도 키가 없어 같은 값인 `generation.contrastLargeMin`을 쓴다(키 추가는 사람 결정)
- 영향 범위: apps/worker(render/measure), packages/scoring
- 되돌리기 비용: 낮음

## ASM-058 · M2 · gap · 2026-11-25T20:15Z
- 질문: worker render 잡의 입력·출력과 06장 6.8.3 네트워크 규칙을 로컬 하네스에서 어떻게 맞추나
- 근거 탐색: 06장 6.8.2(javaScriptEnabled false)·6.8.3(자산 오리진 /assets/·/fonts/, 그 외 abort + render_blocked_requests), AC-06-28, ASM-027 ⑤
- 선택: ① 글꼴 경로를 `/fonts/<파일>`로(6.8.3), 이미지는 `/assets/images/…`. 운영 자산 오리진(http://assets.local)과 문서 오리진 분리는 운영 워커(M7)에서, 로컬 하네스는 가상 오리진 하나(http://tf.local)로 문서·자산을 같이 응답 ② 하네스 페이지는 javaScriptEnabled false(측정 evaluate는 동작, addStyleTag 대신 evaluate로 style 삽입) ③ Harness에 `screenshot(html, vw) → {png, blocked[]}` 추가, `runRenderJob({html}, h)` = renderViewports 5종 전체 페이지 PNG, renderBlockedRequests = 막은 URL 수(중복 제거), externalRequests = 실제로 나간 요청(route가 전부 막으므로 빈 배열)
- 영향 범위: apps/worker(jobs/render·render/harness·measure), packages/renderer(fonts)
- 되돌리기 비용: 낮음

## ASM-059 · M2 · gap · 2026-11-25T20:40Z
- 질문: 6.11.4 preview 호스트·서명·iframe·편집 srcdoc CSP를 어떤 함수로 두나
- 근거 탐색: 06장 6.11.4, AC-06-25·26, 09장 9.4.4 ⑧, ASM-027 ⑥
- 선택: ① `apps/web/src/lib/preview.ts`: signPreview(HMAC-SHA256 hex, `kind|id|vp|exp`), handlePreview(GET /render/{candidate|version}/{id}, 서명 timingSafeEqual, exp ≤ now 또는 > now + 15분이면 403, 없는 후보 404, 본문 = compilePage, 헤더 6.11.4 문자열 그대로), issuePreviewUrl(소유자 아니면 404, exp = 발급 + 600초), previewFrame(표시 sandbox=""·측정 sandbox="allow-same-origin" 화면 밖). share는 공개 링크 확인(M6) 전까지 404 ② 자산 URL은 루트 상대(`/fonts/…`·`/assets/…`)로 두어 문서 오리진(preview = PREVIEW_ORIGIN, srcdoc = 부모 WEB_ORIGIN)으로 해석되게 한다(6.11.4 "WEB_ORIGIN 절대 URL"과 같은 대상, 본문 외부 URL 0) ③ compileForEdit(tokens, tree, vw, {webOrigin, spec, data}) = 편집 토큰으로 컴파일 + `<head>` 첫 요소 CSP meta ④ 하네스 parentProbe: JS 켠 부모 페이지에 sandbox="" iframe srcdoc → `window.__xss` 미설정·`contentDocument === null` 확인 ⑤ web → renderer 의존 추가
- 영향 범위: apps/web(lib/preview), packages/renderer(m2 compileForEdit), apps/worker(harness parentProbe)
- 되돌리기 비용: 낮음

## ASM-060 · M2 · gap · 2026-11-25T21:00Z
- 질문: AC-06-24 정적 검사(`\son\w+=`)가 이스케이프된 사용자 문구(`<img onerror=…>` → `&lt;img onerror=…`)까지 잡는다
- 근거 탐색: 04장 CM-05, 06장 AC-06-24, render.test staticBad
- 선택: 컴파일러 `esc`가 `=`도 `&#61;`로 바꾼다(텍스트·속성 값 공통, 브라우저 표시는 같음). 폰트 서브셋 글자 수집은 `&#61;`을 되돌려 센다
- 영향 범위: packages/renderer(html·compile), apps/worker(harness facesOf)
- 되돌리기 비용: 낮음

## ASM-061 · M2 · gap · 2026-11-25T21:40Z
- 질문: AC-03-15·17·18·45·46 검사용 렌더(renderBlockSample·renderComponentGallery·renderStepProbe)를 어떻게 만드나
- 근거 탐색: 03장 3.5.1·3.5.3·3.6.1·3.1.5, 04장 4.6.2 상한, ASM-025 ③
- 선택: ① renderBlockSample = 프리셋 유형 표준 명세 + 블록 하나만 있는 원시 트리(patternRaw order 지정, 마지막 inverse 끔, footer 샘플은 hero 1개 + 해당 footer) + 덱(typical = 용도 템플릿, max = 4.6.2 상한 길이 한국어 문구 `maxDeck`, 템플릿에 없는 stats·work는 예시 값), 프리셋 excludedVariants면 null ② renderStepProbe = 토큰 CSS + 단계 9종 `[data-step-probe]` ③ renderComponentGallery = components.json 18종 × variant × state(true인 것만) 케이스(`<id>.<variant>.<state>`), hover·active·focus-visible은 층 CSS 상태 규칙을 `[data-state=…]`로 바꾼 사본으로 강제, disabled·error·checked·open·expanded·placeholder는 실제 속성. max 카피 = Button 10·Tag 8·Stat 값 10자(AC-03-17) ④ 문서 머리 조립을 `documentHtml`로 분리해 갤러리도 같은 폰트·토큰·층 CSS를 쓴다 ⑤ 결과에 맞춘 수정: Stat 값 nowrap 해제(10자 상한이 375에서 넘침), pricing 플랜 덱이 없으면 목록 생략
- 결과: 갤러리 8프리셋 × typical(G-02·G-07)·max(G-04·G-05) 위반 0
- 영향 범위: packages/renderer(samples·gallery·compile·m2·components.css), packages/design-spec(patternRaw opts)
- 되돌리기 비용: 낮음

## ASM-062 · M2 · gap · 2026-11-25T22:00Z
- 질문: 3.13.5 colorName 사전(≥ 40)과 판정 순서, 사전 파일은 어디서 만드나
- 근거 탐색: 03장 3.13.5·AC-03-41, 01장 D-0111, 09장 seed:temp(config 묶음 temp 생성)
- 선택: ① 사전 원천 = `packages/taxonomy` COLOR_NAMES(기본 색 22개가 0~360 빈틈없이 + 명도·채도 조건 색 20개 = 42), seed:temp가 같은 내용을 `config/color-names.ko.json`(provenance temp)으로 낸다. DesignData.colorNames는 이 파일 ② 판정: OKLCH → C < 0.03 무채색 5단계 → 조건 색(h·l·c 모두 맞으면, 수식어 없음) → 기본 색 + 수식어(밝은 ≥ 0.80 / 짙은 < 0.40 / 탁한 C < 0.08 / 선명한 C ≥ 0.20, 최대 1개, 명도 우선) ③ 사람 라벨 60색 일치율(85%)은 fixtures/color-names.json이 사람 데이터라 BLK-007 범위
- 영향 범위: packages/taxonomy(color-name), scripts/data/seed-config.ts, config/color-names.ko.json, packages/design-spec(data)
- 되돌리기 비용: 낮음

## ASM-063 · M2 · gap · 2026-11-25T22:10Z
- 질문: 3.6.1 fallback 열의 "블록 제거…"(feature.stack·showcase·gallery.grid)를 blocks.json에 어떻게 적나
- 근거 탐색: 03장 3.6.1 표·AC-03-21(끝 = 이미지 0장 variant 또는 블록 제거)
- 선택: seed:temp가 "블록 제거"가 든 셀(〃 포함)을 `fallback_variant: "remove"`로 적는다. 조건부 문구(saas에서 value 없으면 value.numbered 등)는 `fallbackKo`로 남기지 않고 제거로 본다(생성 파이프라인 M5에서 용도 필수 블록 처리)
- 영향 범위: scripts/data/seed-temp.ts, data/taxonomy/blocks.json(temp)
- 되돌리기 비용: 낮음

## ASM-064 · M2 · gap · 2026-11-25T22:35Z
- 질문: 3.8.1 헤드라인 넘침 처리(덱 교체 → 단계 하향 → warn)를 확정 단계에서 어떻게 계산하나
- 근거 탐색: 03장 3.8.1 headlineBudget(S-39·T-30·U-11)·AC-03-26, 04장 4.10.2
- 선택: ① headlineBudget(size = expectedSize(단계, vw), vw, text_cols, container) = floor(floor(textWidth / (size × 0.95)) × 줄수 × 0.85), 1280 2줄·375 3줄. 상수는 HEADLINE_SPEC ② 토큰 판정: 공백 뺀 글자 수 ≤ maxChars, 마지막 줄 글자 수(한 줄 글자 수로 나눈 나머지 근사) ≥ 3(1줄 2자 이하도 고아로 봄) ③ resolveTree에 budget(tokens, sizeOf)이 오면 hero·cta 헤드라인에 적용: 같은 덱 키 옵션을 시작 옵션부터 순서대로 → 다 안 되면 한 단 하향(t-display → t-1 → t-2) 후 다시 → 그래도 안 되면 원래 옵션 유지(warn, M3 AIL-24). 하향은 섹션 role_overrides.headline ④ 렌더러는 role_overrides를 `data-step`으로 내고 text-roles.css 끝의 `[data-role][data-step=…]` 규칙이 문맥 규칙을 이긴다 ⑤ cta는 text_cols가 없어 {lg 12, base 4}
- 결과: 표준 트리 24 중 8개 하향, AC-03-26 통과
- 영향 범위: packages/design-spec(standard·stubs), packages/renderer(compile·text-roles)
- 되돌리기 비용: 낮음

## ASM-065 · M2 · gap · 2026-11-25T21:30Z
- 질문: G-12 명세 무결성·AIL-17 스케일 밖 값의 표본 범위와 margin:auto 식별(M2-09e)
- 배경: 04장 G-12·AIL-17은 "토큰 집합 안"을 요구하지만 표본 범위(어떤 요소·속성)와 margin:auto 식별법을 정하지 않았다.
- 근거 탐색: 04장 4.10.2 G-12·4.11 AIL-17(T-28), 03장 3.1.5 expectedSize·H6 tolerancePx, AC-03-45
- 선택: ① 기준 집합(design-spec tokenReference): 색 = color 토큰 + border 토큰 color(ΔE_OK ≤ 0.01, alpha 차 ≤ 0.01), radius = radius.*, spacing = space.* + layout.*.gutter/margin + 0, font-size = 9단계 expectedSize(vw)(±H6 tolerancePx) ② 표본(worker measure): 보이는 요소 전부(svg 내부 제외)의 배경색·테두리색(폭>0)·px radius(>0), 텍스트 요소의 color·font-size, `data-layout-auto` 밖의 padding·flex/grid gap·세로 margin, 좌우가 다른 가로 margin(같으면 auto 중앙 정렬로 봄). 음수 margin은 절댓값 ③ G-12 = deriveTokens(l2[, brand hex_in]) 잎 비교 불일치 + AIL-17 판정, spec 없으면 실패 ④ ΔE 계산은 scoring 안 OKLab(의존 규칙: scoring → config만)
- 결과: 표준 트리 24 × 뷰포트 5 위반 0, 13px·15px 픽스처 전 뷰포트 검출, 폴백 3종 위반 0
- 영향 범위: packages/design-spec(integrity), apps/worker(measure), packages/scoring(gates)
- 되돌리기 비용: 낮음

## ASM-066 · M2 · gap · 2026-11-25T21:50Z
- 질문: 05장 5.5 추출기(원시 특징 F01~F30)의 정의가 모호한 부분을 어떻게 구현하나(M2-09d1, AC-04-08 선행)
- 근거 탐색: 05장 5.4.2·5.5.1~5.5.3·5.5.6, 09장 9.1.3 의존 규칙(extractor = Page 입력, 의존 없음)
- 선택: ① Sec "최상위 블록(중첩 시 가장 바깥)": 조건을 만족하는 자식이 2개 이상인 감싸개(main 등)는 내려가서 그 자식들을 Sec로 본다 ② F13 = 블록 수 / (측정 면적 / 1280×800)(면적 정규화, 2400px이면 /3) ③ F18 = 첫 뷰포트 T 최대 font-size / 본문 크기 ④ F29 = 2개 이상인 행만 최빈값, 없으면 1 ⑤ F28 line-height normal = 1.2 ⑥ 합집합 면적은 4px 격자 래스터화 ⑦ 미등록 generic: sans-serif·system-ui → sans_neo_grotesque, cursive → script, fantasy → display ⑧ 픽셀: 측정 영역 스크린샷을 sharp(nearest)로 폭 320 축소(worker가 decode 주입, 추출기는 이미지 라이브러리 무의존), k-means++ PRNG = mulberry32(42) ⑨ 하네스 `features(html, vw)`: 애니메이션 finish 후 추출(5.4.2 7단계, 로컬 렌더는 대기 없음)
- 결과: 앵커 8종 키 30개·2회 DOM 일치·픽셀 차 ≤ 0.01, 다크=T7·pill=T6. 표준 saas 트리에는 그림자 표면이 없어 F05=0(Sf 정의상 그림자만 있는 카드는 표면 아님) → M3 왕복 검증에서 depth 축 판단
- 영향 범위: packages/extractor(dom·pixels·index), apps/worker(harness.features)
- 되돌리기 비용: 낮음

## ASM-067 · M2 · gap · 2026-11-25T22:05Z
- 질문: extractL1의 null 축·정규화기 선택(M2-09d2)
- 근거 탐색: 05장 5.5.3(null 대체 금지)·5.5.4·5.8.2, 09장 9.2.4 B18
- 선택: ① 정규화기 = data/normalizers 가장 늦은 버전(design-spec normalizerVersion 규칙과 같음) ② 축이 null이면 extractL1은 예외(0·0.5 대체 금지) ③ quantileRank: 같은 값 구간 = (첫 분위 + 끝 분위)/2/100
- 결과: AC-04-08 실행 가능, 부트스트랩 자리표시 분위(2026-S0 placeholder)로는 충족률 0.406 < 0.95 → 9.2.4 B18 코퍼스 200 렌더 재생성(ASM-020 M3 이월분)을 M2-09d3으로 당긴다
- 영향 범위: packages/extractor(l1), apps/worker(harness.extractL1)
- 되돌리기 비용: 낮음

## ASM-068 · M2 · gap · 2026-11-25T22:30Z
- 질문: 9.2.4 B18 코퍼스 200 렌더를 seed:temp에서 어떻게 돌리나(렌더는 브라우저·비동기, seed:temp 1단계는 동기·결정적)
- 근거 탐색: 09장 9.2.4 B18·F19, 05장 5.5.4·5.8.2·5.9 temp 분기, 03장 3.4.5
- 선택: ① `pnpm seed:temp --corpus` = 1단계 뒤 2단계(scripts/data/seed-normalizer.ts). 빌드된 worker dist 하네스 사용(tsx keepNames가 page.evaluate를 깨뜨림) ② 1단계 genNormalizer는 corpus.n > 0 파일이 있으면 덮어쓰지 않는다(빈 data/면 자리표시 생성 → AC-09-04 그대로) ③ 변형 = 프리셋 기본 L2에서 키마다 allowedValues(팔레트는 preset.palettes) 균등 추출, mulberry32(20261116), inFeasible 통과·홀드아웃(앵커 기본·카드 48·A/B 이미지 L2) 밖·중복 없음, 용도는 saas·local_business·portfolio 순환 ④ standardTree에 `l2` 전체 덮어쓰기 옵션(트리 제약은 앵커 명세) ⑤ 분위 = R type 7, 소수 6자리 ⑥ b0·b1 = s_k(초기 가중치) → predictL1(l2) OLS ⑦ reliable = 앵커 8 왕복 오차 ≤ roundtripAbsMax 인 축(이번 결과 전 축 false), corpus에 fit·anchor_roundtrip_max 기록
- 결과: 200 렌더 정규화기 생성, AC-04-08 0.365 < 0.95(추출 특징 다수가 퇴화: F22·F07~F09 상수, F01 중앙값 0) → 다음 단위에서 원인 진단
- 영향 범위: scripts/data(seed-normalizer·seed-temp·seed-config), packages/design-spec(stubs TreeOptions.l2), data/normalizers/2026-S0.json
- 되돌리기 비용: 낮음

## ASM-069 · M2 · gap · 2026-11-25T22:40Z
- 질문: renderer 시그니처 층(4.14·3.2.4)을 DOM·CSS로 어떻게 표현하나(04장은 `data-signature` 속성만, CM-02는 리터럴 금지)
- 근거 탐색: 03장 3.2.4 표(원천, 4.14 규칙 1), 04장 4.14·AC-04-30, CM-02, 3.8.2
- 선택: ① 루트 `<html data-signature data-signature-intensity>`, 적용 블록(spec.signature.apply_to) 섹션·nav·footer에 `data-sig="on"` ② 정적 층 `signatures.css`(층 맨 끝, 리터럴 0)에 SIG-01~04·06~08·10~12 규칙 ③ 요소형: SIG-06 마키 띠(apply_to 첫 블록이 hero면 그 뒤, cta면 그 앞, 문구 = 브랜드, aria-hidden, reduced-motion 정지), SIG-07 인라인 SVG feTurbulence 그레인(fixed, z -1, α 0.05, 배경색 섹션 background none), SIG-11 aria-hidden 아웃라인 브랜드 텍스트(hero·footer, 채움 = 섹션 배경색) ④ SIG-09 자간은 역할 단계 토큰 × 비율(라틴 0.08·한글 0.02, 3.2.4 우선) 생성 CSS, 라틴 판정 = eyebrow·nav.link 텍스트가 ASCII만이고 문자 포함 → `data-script="latin"` + 대문자 ⑤ SIG-10 = grayscale + primary screen 겹침, SIG-12 = md 이상 이미지 오프셋 그림자(space-4)·상단 여백 ⑥ 시그니처 없는 명세(검사용 페이지)는 층이 꺼진다
- 영향 범위: packages/renderer(signature.ts·css/signatures.ts·compile.ts·sources.ts)
- 되돌리기 비용: 낮음

## ASM-070 · M2 · gap · 2026-11-26T00:50Z
- 질문: 카드 그림자 단계(3.1.8 S-33)와 radius 역할(3.1.7)을 renderer가 어떻게 따르나(기존 카드 level-1 고정, 카드 lg·미디어 md로 표와 뒤바뀜)
- 근거 탐색: 03장 3.1.7 표(radius.md = 버튼·카드, radius.lg = 이미지·큰 패널), 3.1.8(카드 = depth.shadow_level, 강조·hover +1 최대 2, 3은 떠 있는 레이어), CM-02
- 선택: ① 루트 `<html data-shadow-level="0|1|2">`(l2 값이 0~2일 때만) ② components.css: level 0이면 카드 level-0, 2면 level-2, `data-featured` 카드는 +1, level 0 hover는 level-1 ③ `.tf-card` radius-md, `.tf-media` radius-lg ④ B18 temp 정규화기 재생성(`seed:temp --corpus`)
- 영향 범위: packages/renderer(compile.ts·css/components.ts), data/normalizers/2026-S0.json(temp)
- 되돌리기 비용: 낮음

## ASM-071 · M2 · gap · 2026-11-26T02:00Z
- 질문: 9.4.4 ⑤ 렌더러 기준선 24장의 "대표 페이지 3"·캡처 범위·환경 지문 계산 방식
- 근거 탐색: 09장 9.4.1 S-02(RENDER_ENV_ID), D-0910, 07장 7.1 시각 회귀(렌더러) 행(1280×800, 고정 레이아웃 트리 픽스처), test-policy visual.maxDiffPixelRatio
- 선택: ① 대표 페이지 = 용도별 패턴 1 픽스처 `saas-ps1-00`·`local-business-pl1-00`·`portfolio-pp1-00`를 `fixturePage(…, {presetId})`로 프리셋 8에 적용 ② 1280×800 뷰포트, 전체 페이지 캡처, 애니메이션 끔(worker 하네스 가상 오리진으로 자산 로드) ③ RENDER_ENV_ID = sha256(chromium 실행 파일 리비전 + fc-list 폰트 파일 경로:내용 해시(정렬) + /etc/os-release ID-VERSION_ID) 앞 12자, `RENDER_ENV_ID` env로 덮어쓰기 가능 ④ maxDiffPixelRatio는 playwright.config.ts에서 test-policy를 읽는다 ⑤ 기준선 `chore(visual): baseline <id>` 단독 커밋 후 자체 잠금(spec 파일 포함). Docker 지문은 needs_ci(visual-docker-baseline)

## ASM-072 · M2 · gap · 2026-11-26T02:55Z
- 질문: `validateBundle(path, json)`(ASM-025 계약)의 경로 해석과 "verified_at은 temp만 비어도 됨"(AC-03-22)을 어디서 검사하나
- 근거 탐색: 03장 AC-03-22, 09장 9.2.1 봉투, data-contracts 레지스트리(BUNDLES)
- 선택: ① 경로 = 레지스트리 `paths` 정확 일치(디렉터리 배치는 접두사) → data:validate와 같은 스키마(envelope/itemDir) + bundle 이름 검사, text·yaml 묶음은 ok=false로 거절 ② 봉투 superRefine에 "provenance human이면 items[].verified_at null 금지"를 넣어 data:validate에도 같은 규칙 적용(registry·images manifest)

## ASM-073 · M2 · conflict · 2026-11-26T03:30Z
- 질문: 린트 단계 T(LT-01~11·RH-01~02·G-01)의 판정 세부와, 4.8 패턴 힌트(hero + 4 = 5섹션)가 LT-03 하한(local_business 6, saas 6)보다 짧은 충돌
- 근거 탐색: 04장 4.5.3·4.8·4.10(“LT-09 유지”), 03장 3.6.7(다크 inverse 0~1)·892행(섹션 수 nav·footer 제외), AC-03-20·AC-04-11
- 선택: ① G-01 = PageSchema 파싱 실패, LT-01~04·09·10 error, LT-05 error(AIL-07 a), LT-06~08·11·RH-01·02 warn. 상수는 linter/data/rule-params.json "T"(skeleton 연속 ≤2, 이미지 유무 연속 ≤3, CTA ≤2, 다크 inverse [0,1]), 리듬 값은 spec.rhythm ② 엄격 교대 = 6섹션 이상이 전부 bg/surface이고 인접이 모두 다름 ③ LT-09는 목록 슬롯 안 같은 참조를 1회로 센다(menu 그룹 펼침), link 라벨 제외 ④ RH-02 이미지 섹션 = image 슬롯 있음 또는 bg=image ⑤ patternRaw: 하한보다 짧으면 용도 선택 블록(명세 순서) 중 없는 것을 마지막 섹션 앞에 넣는다(ASM-053 ②의 “footer 포함으로 셈”을 대체) ⑥ variant는 선호 순 깊이 우선 탐색으로 RH-01·LT-05를 피한다(pick 고정 블록은 그대로) ⑦ 같은 덱 키를 여러 슬롯이 쓰면 이어지는 index(feature·process, showcase·gallery), 헤드라인 줄 예산 교체는 다른 슬롯이 쓰는 옵션을 제외한다 ⑧ AIL-04·05·12·18(단계 T)은 M3 린터에서
- 영향 범위: packages/linter(stage-t), packages/design-spec(standard.ts), fixtures/layouts(pl1-00 제외 재생성)
- 되돌리기 비용: 낮음

## ASM-074 · M2 · gap · 2026-11-26T04:20Z
- 질문: AC-03-20은 `harmonyScore(spec, tree).total`(렌더·린터 입력 없음)인데 3.14.5는 1280 렌더 측정·리듬 위반을 입력으로 둠. scoring 의존은 config뿐(9.1.3)이라 linter·design-spec 데이터를 import할 수 없음
- 근거 탐색: 03장 3.14.1~5, 04장 4.10.3, 09장 9.1.3(scoring 입력 `{Features, Violation[], DesignSpec}`), design-spec compile.ts(`forbidden.conflict_ids` = l2Conflicts)
- 선택: ① 3번째 선택 인자 `{render, violations, conflicts}`. 없으면 정적 판정: H1~H3 팔레트 역할 토큰(primary·accent·bg·surface·surface-inverse, 상태·on-*·hover 제외), H4·H5·H7 font·type 토큰, H6·H8·H9 토큰 생성 값이라 만점, H12는 판정 보류(만점, measured "not_provided"; 파이프라인은 linter 위반을 넘긴다) ② 상충 = spec.forbidden.conflict_ids(CF-03·04·08 등 데이터 의존) ∪ 명세·트리 판정(CF-01 glass+이미지 섹션 없음, 05, 06, 09, 10, 11, 12 hero.centered+eyebrow 정규식) ∪ 인자 ③ bg 채도 상한은 theme 키(dark는 light 값 0.03) ④ 상수는 findRepoRoot()/data/taxonomy/harmony.json에서 읽음(scoring 새 의존 없음)
- 영향 범위: packages/scoring(harmony.ts·harmony.test.ts)
- 되돌리기 비용: 낮음

## ASM-075 · M2 · gap · 2026-11-26T04:50Z
- 질문: AC-03-33 터치 타깃 위반(블록 샘플마다 1~3건): 건너뛰기 링크 43px, wordmark 39×36, navbar 링크 28×27(@768), 닫힌 drawer 안 링크가 Chrome ::details-content 크기로 14×54로 잡힘. 또한 하네스가 폰트 요청마다 python을 띄워(이미 있는 서브셋도) 180s 초과
- 근거 탐색: 03장 3.11(touchTargetPx 44), components.ts summary(44 = space-10 + space-1, ASM-041)
- 선택: ① skip-link·a.tf-wordmark·navbar 링크·drawer 링크에 min-height(·min-width) = space-10 + space-1, inline-flex 가운데 정렬 ② 닫힌 drawer 패널 display:none(시각·포커스 동작 변화 없음) ③ navbar 안 wordmark min-width 0 → 44 ④ 하네스: 같은 이름 서브셋 파일이 있으면 materializeFonts 생략. 시각 회귀 24장 그대로 통과
- 남은 위험: 빈 폰트 캐시(새 컨테이너·CI)에서는 서브셋 생성(CJK 원본 로드) 비용으로 2코어 환경 180s 초과 가능 → 14d 후속(상주 서브셋 프로세스 검토)
- 영향 범위: packages/renderer/src/css(base·components·blocks/chrome), apps/worker/src/render/harness.ts
- 되돌리기 비용: 낮음

## ASM-076 · M2 · conflict · 2026-11-26T05:25Z
- 질문: AC-03-23(한글 텍스트 실제 폰트 = 지정 한글 서체, 시스템 폴백 0) 실패 원인 ① temp 서브셋은 라틴 서체도 Noto CJK 원본에서 만들어 한글 글리프를 담음 → heading 라틴 서체가 한글까지 렌더(3.7: 라틴 글자만) ② 3.7.4 mono 스택("tf-<mono>", ui-monospace, monospace)에 한글 서체가 없어 SIG-08 모노 라벨(eyebrow)의 한글이 시스템 폰트로 빠짐 ③ 하네스가 노드 전체 플랫폼 폰트를 읽어 라틴 글자(괄호·숫자)의 라틴 서체까지 셈
- 근거 탐색: 03장 3.7.3(983·987행), 3.7.4, 411행 SIG-08, AC-03-23
- 선택: ① subset_fonts.py: script=latin 서체는 한글·CJK 글자를 빼고 서브셋(실제 라틴 서체와 같은 동작) ② mono 스택 = [mono, body 한글, ui-monospace, monospace](3.7.4의 heading 라틴→한글 순서와 같은 원리) ③ 하네스 platformFontsForHangul: 한글 연속 구간을 클래스 없는 span으로 감싸 그 span만 판정. 시각 회귀 24장 그대로, AC-04-08 0.5625·AC-04-11 BLK-013 변화 없음
- 영향 범위: packages/assets/py/subset_fonts.py, packages/design-spec/src/tokens.ts, apps/worker/src/render/harness.ts. 폰트 캐시(/tmp/tastefit-harness-fonts)는 비워야 함(이름 같고 내용 다름)
- 되돌리기 비용: 낮음

## ASM-077 · M3 · gap · 2026-11-26T08:30Z
- 질문: M3 린터 수용 테스트(AC-04-12·26, 9.4.5 ①)의 API·예시 형식이 장에 없음. "규칙 수 = 04장 규칙 수"의 규칙 범위도 불명(AIL만인지 LT·CP 포함인지)
- 근거 탐색: 04장 4.6.4·4.13.1~2·AC-04-26(24개 규칙), 09장 9.4.5 ①·9.2 B15, 기존 linter m2.ts(staticLint·treeLint)·data/linter/examples 골격(ASM-021)
- 선택: ① 규칙 = 4.13.2 AIL 24개(AC-04-26 "24개 규칙"). LT·RH·G·CP는 게이트·트리 검사로 각자 AC가 있음 ② `RULES: {id, stage[], severity[], appliesTo[], messageKo, fixHint}[]`, severity는 표 심각도 칸에 나오는 error·warn 집합 ③ `lintAll({spec?, tree?, copy?, brand?, snapshot?, ...}) → LintFinding[]`, 렌더 단계 D·P 입력은 하네스 `lintSnapshot(html, vw, {spec?})`(계약 확장)이 만든 스냅숏 ④ B15 예시 `data/linter/examples/AIL-xx/*.json` = `{ruleId, expect: violation|clean, severity?, stages[], provenance, input}`; input.html·vw가 있으면 렌더, 나머지는 lintAll에 그대로 ⑤ `matchCliche(text, {slot?: llm|user, userText?}) → {id, severity, lang}[]`, 기본 slot=llm(error), user 슬롯에서 userText와 같은 표현은 warn. 사전 패턴은 temp라 활용형 어간 정규식으로 seed:temp에서 다시 만든다
- 영향 범위: tests/acceptance/m3/linter.test.ts, packages/linter, apps/worker harness, data/linter
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-078 · M3 · gap · 2026-11-26T08:55Z
- 질문: AC-04-19(게이트·조화 순수 함수, 픽스처 ≥2)·AC-04-21·AC-08-11·12·13a(G-11)의 API·픽스처 위치·"통과/실패"의 H 항목 뜻이 장에 없음. `config/originality.json`(08장 8.3.3)이 저장소에 없음
- 근거 탐색: 04장 4.10.2·4.10.3·4.10.6·4.10.7, 08장 8.3.1~8.3.5, 기존 scoring gates.ts(evaluateGates)·harmony.ts(harmonyScore), 05장 레퍼런스 temp 시드(originality_sig 없음)
- 선택: ① scoring `GATE_FNS: Record<G-01..G-13, (input) => {id, pass, violations[]}>`, `HARMONY_FNS: Record<H1..H12, (input) => {score, max, measured}>`(max 합 100). 픽스처 `packages/scoring/fixtures/<id>/*.json` = `{id, expect: pass|fail, input}`, H는 pass = 만점·fail = 감점 ② `checkOriginality({sig, phash, texts}, ReferenceSig[], cfg) → OriginalityReport`(8.3.3 필드 + g5_max_run), G-11 게이트 입력 `{originality}` ③ extractor `phash64(rgb, w, h, channels) → 16자리 hex`(그레이스케일 DCT 64비트), `hamming64(a, b)` ④ `config/originality.json`은 08장 8.3.3 블록을 그대로 옮긴 파일(구현 단위에서 생성·잠금 대상 등록), `loadOriginalityConfig(root)` ⑤ 레퍼런스 temp 시드에 서명이 없어 픽스처는 합성 서명 10개와 하네스 렌더 1장으로 만든다. 변형 이미지는 worker 의존성 sharp로 만든다
- 영향 범위: tests/acceptance/m3/gates.test.ts, packages/scoring, packages/extractor, config/originality.json
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-079 · M3 · gap · 2026-11-26T09:15Z
- 질문: AC-04-20(QualityReport 저장·컬럼 일치)·AC-04-45(reliable·subjective)·AC-04-43(임계값 원천)을 M3에서 어떻게 검사할지. 후보 저장은 파이프라인(M5) 몫이고 M3에는 잡이 없음
- 근거 탐색: 04장 4.10.4·4.10.7·4.12·4.19, 06장 candidates DDL(harmony_score·taste_score smallint, rank_score real, eligible), 07장 7.12.1 배정표(M3)
- 선택: ① scoring `tasteMatch({v, t, sigma, reliable, subjective?}) → {tm, sFree|null, warnings[], weights, rawWeights, axisGaps[{axis,…}]}`(축 키 A1~A5, 벡터는 5원소 배열) ② `eligibility({gatesPass, harmony, tm, sFree, warn, fallback})`(경계 포함, 폴백은 G·H만), `rankScore({tm, harmony})`, `selectVisible(CandidateScore[]) → {v_true|v_fit|v_bal: id|null}`(동률은 patternSlot 1) ③ `QualityReportSchema`(zod, 4.10.7 + warnings[]), `qualityColumns(report) → {quality_report, harmony_score, taste_score, eligible, rank_score}`(반올림, rank는 eligible일 때 공식값). M3 AC-04-20은 이 유도 함수 일치로 보고, 실제 DB 저장·노출 100%는 M5 파이프라인 테스트가 같은 함수를 쓴다 ④ AC-04-43 리터럴 검사는 packages/scoring/src(주석 제외)에서 비교·곱·나눗셈 뒤 generation 임계값 숫자, 잠금 검사는 guard lockStage
- 영향 범위: tests/acceptance/m3/scoring.test.ts, packages/scoring
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-080 · M3 · gap · 2026-11-26T09:45Z
- 질문: 9.4.5 ③④⑤·AC-05-12·14·15·22·24·25의 "프리셋 앵커 렌더"가 어떤 페이지인지, extractL2의 형태, 후보 1개 평가 함수, 왕복 보고 형식이 장에 없음
- 근거 탐색: 05장 5.5.3~5.5.6·5.8·5.9, 03장 3.4.7, 기존 extractor(extractFeatures·toL1)·하네스 extractL1·design-spec anchorTaste, 06장 normalizers DDL(트리거 주석만 있음)
- 선택: ① 앵커 렌더 = `anchorTaste(T)`(μ = predictL1(기본 L2))로 compileSpecs한 v_true 명세 + fallbackMockup 표준 트리, 용도 = types.json goodPurposes[0], 1280 ② `extractL2(page, opts)` = 5.5.3 원시 특징(기존 extractFeatures의 공개 이름), `toL1(l2, normalizer)`, 하네스에 `extractOptions()`·`normalizer()` 노출(계약 확장) ③ `l1Distance({version, vector}, {version, vector})` 버전 불일치 예외 ④ worker `evaluateCandidate(harness, {spec, tree, html}, data) → {viewports[], report: QualityReport}`(렌더 5뷰포트 + 추출 + 린트 + 게이트) ⑤ `eval:extractor:selfcheck --json <path>` 보고 `{presets[{typeId, intended, measured, radiusErrPx, bgDeltaE, accentDeltaE, bodyFontMatch}]}`, `eval:extractor` → reports/extractor_eval.md + .json `{normalizer, axes[{axis, rho, mae}]}` ⑥ released 정규화기 UPDATE 거부 트리거는 새 마이그레이션으로 추가(6.3.3 표의 주석 "05장 5.3.7"을 구현) ⑦ AC-05-15는 사람 라벨이 없으면 실패가 정상이고 BLOCKED로 넘긴다(temp 라벨로 합격 처리하지 않음)
- 영향 범위: tests/acceptance/m3/extractor.test.ts, packages/extractor, apps/worker(harness·quality/evaluate), scripts(eval), packages/db 마이그레이션
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-081 · M3 · gap · 2026-11-26T10:10Z
- 질문: AC-04-13·AC-08-13("골든 노출 시안")·AC-08-15(프롬프트 조립)·AC-03-43(편집 선택지 disabled)은 M5·M6 기능에 기대는데 07장 배정표는 M3. 같은 AC를 M3에서 어떻게 검사할지, AC-08-14의 "approved 저장"(프리셋 파일에 status 없음)
- 근거 탐색: 07장 7.12.1 배정표, 04장 4.6.3·4.12 buildFallback, 08장 8.3.4·8.3.5, 03장 3.4.1 lint-matrix, data/golden(brand 포함)·presets(provenance만)
- 선택: ① M3 골든 노출 시안 = 골든 θ*로 compileSpecs한 변형별 `buildFallback({typeId, purpose, variant, spec, brand}, data)`(템플릿 카피·LLM 0). M5 파이프라인 시안은 M5 테스트가 같은 검사 함수로 다시 본다 ② linter `COPY_RULES`(CP-01~12)·`copyRules(tree, {brand, spec}) → {rule, message}[]` ③ worker `evaluateCandidate(..., data, {fallback?})`가 OriginalityReport까지 채움(레퍼런스 서명은 seed) ④ llm `assemblePrompt(role, input) → 메시지`: 입력에 references가 와도 출력에 넣지 않음 ⑤ AC-08-14 = 저장소의 프리셋 파일은 모두 사용 중(approved)으로 보고 `data:validate`가 cluster_median 프리셋의 eTLD+1(공개 접미사 처리) 수 < g1_min_domains이면 실패 ⑥ AC-08-16 보고서는 사람 2인 라벨이 필요하므로 provenance human·labelers ≥ 2·yes_count 0을 요구하고, 없으면 BLOCKED(temp 대체 없음) ⑦ AC-03-39 CF 픽스처 `packages/scoring/fixtures/conflicts/CF-xx/*.json` = `{cf, spec, tree}`, H ≤ 79는 harmonyFloor 미만으로 읽음 ⑧ AC-03-43 `presets:lint-matrix --json` 보고 `{presets[{presetId, combos, errors[{key, value, rules, cf}]}]}`, design-spec `editChoices(spec, data) → {key, value, disabled}[]`
- 영향 범위: tests/acceptance/m3/golden.test.ts, design-spec, linter, llm, scoring, worker, scripts
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-082 · M3 · gap · 2026-11-26T14:00Z
- 질문: AIL 규칙의 D·C·T 입력 형태(카피 역할·스냅숏 필드)와 표의 모호한 조건(AIL-04 pill 판정, AIL-12 항목 유형, AIL-14 고유명사, AIL-16 기본값 목록 위치)이 장에 없음
- 근거 탐색: 04장 4.13.1·4.13.2·4.6.3 CP-10·4.6.4, 03장 3.1.7 radius 표·theme.css 초기화 목록, blocks.json(align·icon_grid), data/taxonomy/harmony.json(defaultsBlacklist 없음)
- 선택: ① 카피 = `CopyItem{role, text, source?: llm|user, style?}[]`(role 예 hero.headline·hero.eyebrow·button·proof.quote·proof.author) ② AIL-04 pill = eyebrow style "pill" 또는 spec `shape.radius_family=pill`(태그 999) ③ AIL-12 항목 유형 = 숫자 포함→number, 인용부호 시작→quote, 그 밖→text, 섹션 image 슬롯→image 1칸 ④ AIL-14 키워드 = brand keywords·keyPoints·tags·properNouns·location, 고유명사 = 대문자 시작 라틴 단어 ⑤ AIL-16 목록은 harmony.json에 키가 없어 `packages/linter/data/defaults.json`(03장 목록 + 표 예시)에 둔다. 서체(Inter 등)는 AIL-03이 맡는다 ⑥ AIL-13 사용자 원문 슬롯의 사용자 표현은 4.6.4대로 warn(메타 심각도는 표대로 error) ⑦ D 탐지 상수는 rule-params.json에 추가 ⑧ 규칙이 받는 입력은 그 규칙 단계의 입력뿐(spec은 톤·프리셋 문맥으로 항상 전달)
- 영향 범위: packages/linter(rules·data), apps/worker harness(lintSnapshot)
- 되돌리기 비용: 낮음

## ASM-083 · M3 · gap · 2026-11-26T14:20Z
- 질문: 하네스 lintSnapshot의 스냅숏 필드와 카드·버튼·배지 판정 기준, B15 예시를 어떻게 만들지(seed:temp 골격과의 관계)가 장에 없음
- 근거 탐색: 04장 4.13.1·4.13.2, 03장 3.8.1(헤드라인 줄), 기존 하네스 headlineLines·features, seed-config genLinterExamples 골격(ASM-021)
- 선택: ① 스냅숏 = 요소별 computed style(본문 하위 전 요소, svg 내부 제외) + 아이콘 카드 행(자식 전부가 ≤48px svg+제목+본문) + :root custom property 원문 + 헤드라인 줄(3.8.1과 같은 방법) + 글래스 뒤 휘도 표준편차(요소를 숨긴 스크린샷, 0–255) + spec.tokens 허용 집합(색 hex·radius·space px·스텝별 expectedSize) ② 카드 = data-card·article·클래스 card/__item/__cell, 버튼 = button·role=button·btn 클래스·cta 역할, 배지 = eyebrow·badge 역할·badge/pill/tag 클래스, 장식 = aria-hidden 또는 글자 없음, margin:auto = 좌우 여백 같고 0보다 큼 ③ B15 예시는 seed:temp가 scripts/data/linter-examples.ts 정의로 만든다(골격 교체, provenance temp). 손으로 쓴 최소 HTML·JSON이며 실제 렌더러 출력 검증은 골든·폴백 단위가 맡는다
- 영향 범위: apps/worker/src/render/lint-snapshot.ts, scripts/data, data/linter/examples
- 되돌리기 비용: 낮음

## ASM-084 · M3 · gap · 2026-11-26T14:20Z
- 질문: 게이트 순수 함수의 입력 형태(G-01·G-08~G-11·G-13), G-13이 쓸 abuse 판정 함수(08장 8.9.2 `packages/compliance/abuse.ts`)가 없음, ΔE2000을 OKLab 값에 어떻게 적용할지
- 근거 탐색: 04장 4.10.2·4.10.6, 08장 8.3.2·8.3.3·8.9.2, 기존 scoring evaluateGates·harmonyScore, config/high_risk_brands.json·prohibited_categories.json
- 선택: ① 측정 게이트(G-02~07·12) 입력 = PageMeasure 1개 또는 `{measures: []}`, G-01 = `{spec, tree}`(treeLint의 G-01·LT-01~04·09·10 error), G-08 = `{axe: [{vw, violations[{id, impact}]}]}`(serious·critical 차단), G-09 = `{lint}`(error 수 > generation.lint.errorMax), G-10 = `{brandName, nav[], hero[], footer[]}`(NFC 포함), G-11 = `{originality}`, G-13 = `{texts}` ② `judgeAbuse(texts)`: 8.9.2 정규화 후 canonical·alias(길이 ≥ 3) 포함·도메인 포함 = high_risk, 피싱 문구 11개 = phishing_term, 금지 업종 키워드 = prohibited_category. 편집 거리(c)는 브랜드명 단독 판정(브리프)에서 M5에 추가 ③ ΔE2000 = OKLab → 선형 sRGB → XYZ(D65) → CIELAB 후 CIEDE2000 ④ G3 비교 대상이 없으면 min_phash_distance = 64(비트 수), 참조 id null ⑤ H 항목 함수 입력 = `{spec, tree, render?, violations?, conflicts?}` → harmonyScore의 해당 항목 {score, max, measured} ⑥ 픽스처는 scripts/data/gen-scoring-fixtures.ts가 결정적으로 만들고 자체 잠금
- 영향 범위: packages/scoring(gate-fns·originality·fixtures), packages/compliance, packages/extractor(phash), config/originality.json
- 되돌리기 비용: 낮음

## ASM-085 · M3 · gap · 2026-11-26T14:20Z
- 질문: evaluateCandidate의 구성(뷰포트별 측정·린트 입력·G-08 미실행 처리·G-10 브랜드명 출처·원본 유사도 비교 집합)과 자기검증 토큰 수준 판정 방법이 장에 없음
- 근거 탐색: 04장 4.10.1~4.10.7·4.13, 05장 5.9, 08장 8.3.1, 하네스 measure·features·lintSnapshot
- 선택: ① 측정 = generation.renderViewports 5개 measure, L1 = 1280 features→toL1, 린트 = S·C·T(spec·트리 카피·brand) + D·P(375·1280 스냅숏) ② 트리 카피 role = `블록.슬롯`(목록 항목 `.item`, 링크 라벨 = button) ③ G-08은 axe 실행기를 받을 때만 판정하고 없으면 fail "axe 미실행(BLK-008)" ④ G-10 브랜드명 = opts.brand.name, 없으면 nav 워드마크 텍스트 ⑤ 원본 유사도 비교 집합 기본 = 빈 집합(temp 레퍼런스에 originality_sig 없음), phash는 비교 대상이 있을 때만 계산 ⑥ TM reliable = 정규화기 reliable ∧ 측정 가능, σ = spec.calibration_trace.sigma ⑦ 자기검증 radius = 요소별 computed radius(원형·pill 상한 제외)와 토큰 radius 집합의 최대 차, 주 배경 = body·html·첫 자식 중 처음 불투명한 배경, accent = 페이지 computed 색 중 최소 ΔE2000(accent 토큰이 없는 단색 팔레트는 0, accentToken false)
- 영향 범위: apps/worker/src/quality/evaluate.ts, scripts/eval
- 되돌리기 비용: 낮음

## ASM-086 · M3 · gap · 2026-11-26T14:20Z
- 질문: CP-01~12를 확정 트리에서 어떻게 판정할지(표의 검사 칸이 AIL 규칙이 아닌 CP-01·02·06·08·10·11), 브랜드 입력에 brand_color가 없을 때 compileSpecs 동작
- 근거 탐색: 04장 4.6.3·4.6.4·4.13.2, 08장 8.7.5·8.9.2, 골든 32 brand(brand_color 없음), 3.13(브랜드 색 선택 입력)
- 선택: ① CP-03·04·05·07·09·12 = AIL-21·21·13·19·22·23 error(단계 C) ② CP-01 = 워드마크 슬롯 텍스트 = NFC 브랜드명 ③ CP-02 = hero.headline·sub에 브랜드명 또는 입력 문장(description·key_points·audience, 자리표시 제외)의 2자 이상 어절 ④ CP-06 = 종결 어미(다·요·까·시오)로 끝나는 문장 중 tone.ending 패턴 비율 ≥ 90%(자리표시·사용자 원문·브랜드명 제외) ⑤ CP-08 = 브랜드명 제외 라틴 4단어 연속 ⑥ CP-10 = 전화·이메일·사업자번호 패턴이 8.7.5 예시값과 다르면 위반 ⑦ CP-11 = 고위험 브랜드 사전(judgeAbuse high_risk)에서 브랜드 입력에 없는 상표 ⑧ brand_color가 없거나 빈 값이면 브랜드 색 단계를 건너뛴다(팔레트 그대로) ⑨ buildFallback = fallbackMockup 명세 + 브랜드 치환 템플릿 트리
- 영향 범위: packages/linter(copy-rules·tree-copy), packages/design-spec(compile·stubs)
- 되돌리기 비용: 낮음

## ASM-087 · M3 · gap · 2026-11-26T14:20Z
- 질문: 프롬프트 조립 함수의 블록 구성과 BRAND_DATA에 자리표시 입력을 넣을지, AC-08-14 eTLD+1 계산(공개 접미사 목록)을 어떻게 할지
- 근거 탐색: 04장 4.7.2, 08장 8.3.2 G1·AC-08-14, dependency-allowlist(PSL 패키지 없음)
- 선택: ① assemblePrompt = SYSTEM(prompts/<role>@v1.md) + DESIGN_SPEC + BRAND_DATA(경계 id = 입력 해시 8자리, 잡 id를 받으면 그것). 레이아웃 = purpose·primary_action·key_points 개수, 카피 = BrandInput(brand_color 제외). CATALOG·FEWSHOT·PATTERN·COPY_KEYS·FORBIDDEN·OUTPUT_SCHEMA는 M5 파이프라인 단위에서 붙인다 ② `[임시]`·`[예시]`로 시작하는 입력은 브랜드 사실이 아니므로 BRAND_DATA에서 뺀다 ③ eTLD+1 = 국내·주요 2단계 공개 접미사 27개 최소 목록 + 마지막 2라벨(전체 PSL은 허용 목록 밖) ④ 저장소의 프리셋 파일은 모두 approved로 보고 data:validate에서 판정
- 영향 범위: packages/llm(prompt·prompts), scripts/data/validate.ts
- 되돌리기 비용: 낮음

## ASM-088 · M3 · gap · 2026-11-26T14:32Z
- 질문: presets:lint-matrix의 렌더 범위·용도, 등록 상충(CF-13~)의 저장 형태, 편집 선택지 disabled 판정이 장에 없음. harmony.json에 3.14.4가 말하는 `conflicts` 키가 없음(CF가 items 안에만 있음)
- 근거 탐색: 03장 3.4.1 S-33·3.14.4·AC-03-43, 04장 4.3 F 집합·4.15, design-spec snap(allowedValues·inFeasible·l2Conflicts)
- 선택: ① 조합 = 프리셋 기본 L2에서 키 1개를 allowedValues(페어링 제약 반영)의 다른 값으로 바꾼 것, standardTree(용도 saas) → compilePage → S·C·T 린트 + 375·1280 D·P 린트, AIL error가 있으면 error 조합 ② harmony.json에 top-level `conflicts` = CF-01~12(id·comboKo) + lint-matrix 등록분 {id, preset, key, value, rules, comboKo, source}. seed:temp의 LINT_MATRIX_CONFLICTS가 원천(현재 CF-13 = PS-T7 depth.style=flat → AIL-09) ③ 등록분은 inFeasible에서 제외(F 밖) ④ editChoices = 프리셋 allowed 키 × allowedValues, 현재 값이 아니면서 inFeasible이 아니면 disabled ⑤ AIL-16 기본 색 쌍은 03장 목록의 쌍(0.141 0.005 285.823 / 0.985 0 0)만 쓴다(앞서 넣은 shadcn v4 쌍 0.145/1은 T2·T6 팔레트와 우연히 같아 오탐이라 뺌)
- 영향 범위: scripts/data(presets-lint-matrix·seed-temp), data/taxonomy/harmony.json, design-spec snap, linter defaults
- 되돌리기 비용: 낮음

## ASM-089 · M3 · gap · 2026-11-26T14:37Z
- 질문: 폴백 시안 63/72가 G-10(hero에 브랜드명)에서 실패. 템플릿 hero.headline 0번 "{name}"이 짧은 이름(예 "한결")이면 헤드라인 예산(headlineFits)에 걸려 [임시] 옵션으로 바뀌고 hero의 다른 슬롯에도 이름이 없음
- 근거 탐색: 04장 4.10.2 G-10·4.12 폴백(사전 검증 트리, 템플릿 치환 name·description·primary_action·key_points), seed-config TOKEN_BASE
- 선택: temp 템플릿(B20) hero.eyebrow 0번을 "{name}"으로 둔다(seed:temp 재생성). 헤드라인 예산 규칙은 바꾸지 않는다. 사람 템플릿 확정 때 확인(HUMAN_TODO)
- 영향 범위: scripts/data/seed-config.ts, config/copy_templates.json(temp)
- 되돌리기 비용: 낮음

## ASM-090 · M4 · gap · 2026-11-26T16:11Z
- 질문: 진단 엔진(02장 2.5~2.13)의 코드 API·자극물 입력 형태·결과 필드 이름이 장에 없음
- 근거 탐색: 02장 2.3(스키마)·2.5~2.13·2.17, config/thresholds.json diagnosis, config/diagnosis-tuned.json, data/survey card_plan·ab_plan, types.json centroid
- 선택: ① packages/diagnosis: `priorMu(purpose)`, `updateMNL({mu,var}, X, chosen, beta, lam)`, `nearestType(mu, sigma, types) → {typeId, secondTypeId, margin, isTie, isBoundary, order}`, `stage1Score({mu,var}, X, types)`(2.6.1 D-최적 + w_type 판별 항), `pickNotice({flags, kappa, isBoundary})`, `createEngine({items, types, seed, purpose, mobile?}) → {next, answer, back, canBack, state, result, log}` ② 자극물 `EngineItems = {cards[{id, sv, template, x, targetL1?, mobile}], pairs[{id, axis(A1~A5), typeId, levels, a{id,x}, b{id,x}}]}`, x = x_card(실측). 엔진은 targetL1을 읽지 않는다 ③ 문항 = `{seq, stage, kind: four|ab|check, axis?, options[{itemId, slot, x}], policy, debug{argmaxOpenAxis}}`, 응답 = `{seq, kind: option|none_of_these|cant_tell, chosen?, latencyMs}` ④ 결과 = `{typeId, secondTypeId, adjacentTypeIds, isBoundary, confidence, flags, notice, kappa, mu, var, axes[{key, mu, sigma, sigmaDisplay, state}], insensitiveAxes, endReason, seed, consistencyDetail, versions{engine, types, items, normalizer}}` ⑤ AC-02-06 ≤ 0.05·AC-02-24 20ms는 사양 상수 표 밖이라(BLK-014 유형) 수용 테스트는 값을 재고 대조는 packages/diagnosis 단위 테스트에서 한다
- 영향 범위: tests/acceptance/m4/diagnosis.test.ts, packages/diagnosis
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-091 · M4 · gap · 2026-11-26T16:22Z
- 질문: sim:survey의 코드 위치(장은 packages/diagnosis/sim/)·리포트 스키마·부트스트랩 방법·튜닝 루프의 세부(gate 실행 수 세는 법)가 장에 다 적혀 있지 않음
- 근거 탐색: 02장 2.16.1·2.16.2·AC-02-22·35·36, 07장 7.12.1 tuning-log 스키마·guard 8단계, thresholds release.surveySim·diagnosis.tunable
- 선택: ① 시뮬레이터·튜너는 packages/diagnosis/src/sim.ts·tune.ts(tsconfig rootDir src), CLI scripts/sim/survey.ts(`pnpm sim:survey`) ② 응답 난수 = seed·사용자 번호로 고정(공통 난수 쌍체: V-RAND와 같은 θ*·같은 응답 난수열) ③ 부트스트랩 = 사용자 재표집 200회 2.5·97.5 분위, 상한·하한형 합격선이 구간 안이면 margin_warning ④ 리포트 = sim/reports/<mode>-latest.{json,md} {mode, seeds, stimulus{source, normalizer_version, normalizer_provenance}, conditions[{…, blocking}], rmseCurve, checks[{key, value, limit, kind, pass, ci?, marginWarning?}], margin_warning, verdict} ⑤ 튜너: 바퀴마다 시작점 dev(캐시) → ①~⑥ 비현재 값 dev → 사전식 목적함수(미달 수, 부족분 합, 엄격 개선만 채택 = 같으면 현재 유지, 새 미달 유발 값 거부) → 바퀴 끝 gate 1회(gateRuns++, PASS면 종료). dev 시도가 maxTrials에 닿으면 남은 좌표 고정 후 gate. gateRuns ≤ maxGateRuns. 같은 구성 dev는 캐시(cached=true, 세지 않음) ⑥ x_card 원천 = data/survey/manifest.lock.json(survey:build 산출) {items[{assetId, sha256, x, status}]}
- 영향 범위: packages/diagnosis(sim·tune), scripts/sim, sim/reports
- 되돌리기 비용: 낮음

## ASM-092 · M4 · gap · 2026-11-26T16:26Z
- 질문: 설문 자극물 페이지를 어떻게 렌더할지(templates.json 슬롯 이름이 blocks.json 슬롯과 다름, 갤러리 이미지 3장·제목 슬롯 없음)
- 근거 탐색: 02장 2.4.3·2.4.5, data/survey/templates.json(B9), 03장 blocks.json 슬롯, BLK-010(블록당 이미지 1장)
- 선택: ① surveyPage({presetId, templateId, l2Overrides}) = standardTree(프리셋 유형, portfolio, l2 = 프리셋 기본 + 덮어쓰기)의 명세 + 템플릿 고정 트리 → 같은 compilePage로 렌더 ② 슬롯 대응: hero = headline·sub·primaryCta·secondaryCta·media, value.numbered = "제목 / 본문" 3항목, gallery.grid = media 1장(BLK-010) + captions 6, cta.band headline = grid.desc, proof.quote-large = 인용 + 서명, story.text = body·media, stats.row = 값 3 + 라벨 ③ 고정 문구 deck_ref = "deck:survey.fixed#0", pattern_id = "PP-1"(스키마 enum, 설문 고정 구성 표시), 하단에 footer.minimal(워드마크·CP-10 예시값) ④ 헤드라인 줄바꿈 "\n"은 렌더러가 공백으로 합친다
- 영향 범위: packages/design-spec/src/survey.ts, survey:build
- 되돌리기 비용: 낮음

## ASM-093 · M4 · gap · 2026-11-26T18:30Z
- 질문: survey:build의 CLI 옵션·manifest.lock 스키마·저장 경로·멱등 판정·--check 출력이 장에 다 적혀 있지 않고, 경로 형식이 02장(`<tv>/<sha256>.webp`)과 06장(`<tv>/{id}.{device}.{sha12}.webp`)에서 다름
- 근거 탐색: 02장 2.3.6·2.4.2~2.4.7·2.6.1, 05장 5.9, 06장 survey_items DDL·Storage 표·6.13.1 fs 드라이버, 09장 9.4.6 ①②③
- 선택: ① 경로는 06장(Storage 원천) `survey-assets` 버킷 `<tv>/{id}.{desktop|mobile}.{sha12}.webp` ② CLI `pnpm survey:build [--only id,…] [--manifest p] [--storage-root d] [--no-db] [--report p] [--check [--items p]]`. `--only`는 카드·이미지·쌍 ID(쌍은 두 이미지 포함) ③ manifest.lock = `{bundle:"survey-manifest", taxonomyVersion, normalizerVersion, extractorVersion, items[assetId 정렬]: {assetId, kind, status, target|null, x|null, inputHash, domHash, assets{desktop,mobile?}{path,sha256,w,h,bytes}, altText, dominantColors, focusRegion, reasons[]}}` ④ 멱등: inputHash(명세·트리·렌더러·정규화기 버전)가 같고 저장소에 같은 sha 파일이 있으면 렌더·업로드 생략, DB upsert는 값이 다를 때만 쓰고 바뀐 행 수를 report.dbChanged로 ⑤ temp 모드(approvals provenance temp) 자동 승인: verified → active(2.4.7), human이면 approved만 active ⑥ `--check`는 manifest(또는 --items 픽스처 `{items:[{assetId,status,x}]}`)로 2.4.2 커버리지와 2.6.1 (템플릿, 문항 순번 1~8)마다 (a)(b) 만족 4장 조합 ≥1을 검사, 부족하면 `INSUFFICIENT stage=1 template=<t> seq=<n>` 줄과 종료 1 ⑦ 앵커 참조 ANC-{A}-{level} 25장 = tpl-hero, 대상 축 수준·나머지 0.5 L1을 mapL1toL2(최근접 유형)로, desktop만
- 영향 범위: scripts/survey, packages/storage(fs), packages/diagnosis(검사 함수), tests/acceptance/m4/survey-build.test.ts
- 되돌리기 비용: 중간(자체 잠금 전까지 낮음)

## ASM-094 · M4 · gap · 2026-11-26T18:35Z
- 질문: 2.4.5 dominant_colors(면적 상위 3색)에서 병합 후 군집이 3개 미만인 단색 자극물, WebP 인코더 세부 설정, 앵커 참조 ID 수준 표기·대체 텍스트, DB에 넣는 axis·level(DDL은 A/B만)
- 근거 탐색: 02장 2.3.6·2.4.5, 05장 5.5.1 군집, 06장 survey_items DDL
- 선택: ① 군집은 05장 5.5.1 colorClusters(320px 축소) 결과를 HEX로 바꿔 중복 제거, 3개 미만이면 마지막 색 반복 ② sharp webp quality 80/78, effort 4, smartSubsample false ③ 앵커 ID = `ANC-{A}-{000|025|050|075|100}`, 대체 텍스트 "기준 이미지 {A}: {축 서술}"(사용자 비노출), DB axis·level은 null ④ ab_image level = 대상 축 수준, ab_pair level = null·axis = 대상 축 ⑤ 촬영 시 애니메이션 정지 CSS는 문서에 삽입(JS off에서 addStyleTag 대기 불가)
- 영향 범위: apps/worker/src/render/survey.ts·harness.ts surveyShot, scripts/survey/build.ts
- 되돌리기 비용: 낮음

## ASM-095 · M4 · gap · 2026-11-26T18:45Z
- 질문: 진단 API를 수용 테스트에서 어떻게 호출할지(Next 서버 기동은 느리고 라우트 매니페스트 수집은 AC-06-08 M5 이후), 서버 처리 시간 측정 지점, 테스트용 활성 자극물 픽스처(실제 survey:build 산출은 대부분 draft)
- 근거 탐색: 06장 6.2.2·6.4.1~6.4.4·6.5.1, 09장 9.4.6 ⑤⑥⑦, 07장 7.12.1 SC-04
- 선택: ① 라우트 로직은 `apps/web/src/server/api.ts`의 `handle(req: Request, deps: {db, webOrigin, now?}) → Response`(표준 Fetch API), Next 라우트 파일(`app/api/**/route.ts`)은 이것에 위임만 한다 → 수용 테스트는 in-process 호출 ② 서버 처리 시간 = 응답 헤더 `Server-Timing: app;dur=<ms>`(입력 파싱~DB 커밋), 관측 시간 = 테스트가 잰 handle 왕복. HTTP 경유 관측은 M4 E2E(⑧)에서 ③ `seedSurveyFixture(db, {activeCard?})`(packages/db testing) = card_plan·ab_plan 전부를 x = 계획 L1·더미 자산으로 survey_items에 upsert(active, 필터 밖 카드는 draft) ④ 계약 zod는 `@tastefit/api-contract`의 `SurveyViewSchema`·`ResultViewSchema`·`SurveyItemsViewSchema`(6.4.3 타입 그대로) ⑤ 문항 kind 매핑: 엔진 four → pick4
- 영향 범위: apps/web/src/server, packages/api-contract, packages/db/src/testing, tests/acceptance/m4/api.test.ts
- 되돌리기 비용: 중간

## ASM-096 · M4 · gap · 2026-11-26T18:55Z
- 질문: `POST /api/events`의 Event 본문 필드(06장은 `Event[1..20]`만), client가 server 이벤트를 보낼 때 처리, 배치 일부 위반 처리, identity_links 기록 함수 위치
- 근거 탐색: 00장 8.2~8.4, 06장 6.4.1(camelCase)·6.4.3 events 행·6.4.4(event_id on conflict)
- 선택: ① Event = `{eventId: uuid, name, sessionId, device: mobile|tablet|desktop, clientTs, referrerHost?, utm?: {source?,medium?,campaign?}, props}`(strict). 서버가 ts·anon_id(쿠키)·user_id·source='client'·app_version·taxonomy_version(현재 active 시즌)을 채운다 ② 레지스트리 `EVENT_REGISTRY: Record<name, {source, props: zod strict}>`(@tastefit/api-contract), source=server 이름이 client 배치에 오면 400 ③ 배치 중 하나라도 위반이면 배치 전체 400 `VALIDATION_FAILED`·저장 0 ④ `linkIdentity(tx, anonId, userId)`는 packages/db(insert … on conflict do nothing). 최초 연결 우선은 분석 쿼리 쪽(8.4) ⑤ 서버 이벤트는 진단 응답과 같은 트랜잭션에서 events에 insert(source='server', session_id = 'server')
- 영향 범위: packages/api-contract, packages/db, apps/web/src/server, tests/acceptance/m4/events.test.ts
- 되돌리기 비용: 낮음

## ASM-097 · M4 · gap · 2026-11-26T19:00Z
- 질문: build-answers의 자극물 입력·출력 위치·재생 함수 API, 응답 로그 행 형식
- 근거 탐색: 07장 7.2.2(answers = survey_answers 행 형식, seed = 케이스 번호, 오프셋 축 교체 규칙 1회)·7.2.4 M1a, 02장 2.15 재생, 09장 B16·9.4.6 ⑪
- 선택: ① 자극물 = data/survey/manifest.lock.json의 active 항목 x_card(2.4.1 S-05, 진단 런타임과 같은 입력). 활성 자극물이 부족해 엔진이 SURVEY_ITEMS_INSUFFICIENT면 build-answers 실패(종료 1)·BLOCKED ② CLI `pnpm eval:golden:build-answers [--out <dir>]`(기본 data/golden 제자리 갱신) ③ answers 행 = `{seq, stage, kind, item_id, shown:[{option_id, slot}], answer, chosen_option_id}`(survey_answers 컬럼 이름, 시각·latency 없음) ④ `replayGolden(case, {beta?}) → {mu, typeId}`(packages/diagnosis, 엔진 seed = 케이스 번호, purpose = case.purpose) ⑤ 시뮬레이터 응답 = persona.simulator(beta 16, argmax) θ* 기준 최대 효용 선택지
- 영향 범위: packages/diagnosis, scripts/eval, tests/acceptance/m4/golden-answers.test.ts
- 되돌리기 비용: 낮음

## ASM-098 · M4 · conflict · 2026-11-26T19:15Z
- 질문: 02장 2.4.1 S-02(한 문항 이미지는 같은 텍스트·같은 이미지 파일, 다른 것은 토큰 L2뿐)·AC-02-09(DOM 텍스트·img src 집합 동일)와 프리셋 L2 `media.mode=shape-graphic`(사진 → 색면), 장식 시그니처(SIG-06 마키·SIG-11 아웃라인 텍스트)가 충돌
- 근거 탐색: 02장 2.4.1·2.4.3, 03장 3.10.5·4.14 시그니처(aria-hidden 장식), 전체 survey:build의 템플릿별 domHash 3~4종
- 선택: ① 설문 페이지에서는 `media.mode=shape-graphic`을 `photo-led`로 바꿔 템플릿 사진을 쓴다(S-02 우선) ② AC-02-09의 DOM 텍스트 비교는 `aria-hidden="true"` 안의 장식 텍스트를 뺀다(시그니처는 L2 토큰이 정하는 장식, 보조기술에 노출되지 않음)
- 영향 범위: packages/design-spec/src/survey.ts, apps/worker harness surveyShot, survey:build manifest
- 되돌리기 비용: 낮음(survey:build 재실행)

## ASM-099 · M4 · gap · 2026-11-26T19:35Z
- 질문: 진단 서버의 상태 보존·뒤로가기·재시작 종료 방식, propensity 값, 문항 kind 매핑이 장에 다 정해져 있지 않음
- 근거 탐색: 02장 2.3.1~2.3.3·2.6·2.7, 06장 6.2.2·6.4.3·6.5.1 DDL(diag_one_open_per_anon)
- 선택: ① 매 요청 활성 응답(superseded=false)을 seq 순 재생해 엔진 상태를 만든다(state 열은 캐시 + backed 표시) ② restart·시즌 변경 시 기존 미완료 세션은 status=completed·completed_at 기록·결과 행 없음·state.ended="restart"(열린 세션 유니크 인덱스 때문에 다른 값 불가) ③ 뒤로가기 = 직전 응답 superseded=true, `fromSeq`는 현재 문항 seq(= 마지막 응답 seq + 1)만 허용, 연속 불가·완료 후 불가(409 UNDO_NOT_ALLOWED). 다시 답하면 question_id attempt +1, survey_answer.revised=true ④ propensity: explore = ε, dopt = 1 − ε, ab_fisher·check = 1 ⑤ 엔진 kind four → pick4, 선택지 2개(ab·check) → ab. none_of_these는 pick4만, cant_tell은 ab만(그 밖은 400) ⑥ 결과 guide = 앵커(또는 override) 프리셋의 페어링 이름·팔레트 bg·surface·fg·primary·accent HEX·radius_family(formatGuide T-32 전 임시). similarSites는 M4-07
- 영향 범위: apps/web/src/server/survey.ts
- 되돌리기 비용: 낮음

## ASM-100 · M4 · gap · 2026-11-26T20:00Z
- 질문: M4 E2E(⑧⑨⑩)의 서버 기동·데이터 준비 방식, 결과 화면 경로(01장은 공유 링크 `/r/[shareId]`인데 공유 API는 M6 범위), 화면 요소의 테스트 식별자
- 근거 탐색: 01장 1.4·1.5.1·1.5.2·1.15, 09장 9.4.6 ⑧⑨⑩, playwright.config(러너 설정 1곳, retries 0)
- 선택: ① playwright.config webServer = `e2e/serve.ts`(전용 DB tastefit_e2e reset·seed, 설문 픽스처 전부 active + 자산 경로 = manifest.lock, 닮은 사이트 픽스처, `next build` → `next start -p 3100`, 비밀값 실행마다 임의). e2e/m0~m3만 고른 실행에서는 띄우지 않는다. webServer 준비 대기 상한은 서버 기동용(테스트 타임아웃 아님) ② M4 결과 화면 경로 = `/d/[sessionId]/result`(소유자 보기). 공유 링크 `/r/[shareId]` 이동은 공유 API(M6)와 함께 ③ 식별자: 문항 컨테이너 `data-testid="question"`(`data-seq`·`data-kind` pick4|ab·`data-layout` grid2x2|list1|pair|toggle|pager·`data-items` 쉼표 결합), 카드 버튼 접근 이름 "선택지 n"·"A"·"B", 모바일 썸네일 "카드 n 보기", 축 표 `data-testid="axes-table"`, 닮은 사이트 목록 `data-testid="similar-sites"` ④ SC-04 "로컬 200요청"은 반복 횟수(측정 조건)라 비교 연산 없이 길이 200 배열로 돈다(spec-constants.ts는 잠긴 _support 디렉터리에 새 파일이라 guard 규칙 5에 걸려 만들지 않음)
- 영향 범위: e2e/m4, e2e/serve.ts, playwright.config.ts, apps/web
- 되돌리기 비용: 낮음

## ASM-101 · M4 · gap · 2026-11-26T20:40Z
- 질문: 닮은 사이트 match_axes를 06장 ResultView 타입에 어떻게 싣는지, A/B 품질 감시(2.4.4 노출 ≥ 30·cant_tell > 30%)의 갱신 시점·진행 중 세션 처리
- 근거 탐색: 02장 2.4.4·2.14·2.15, 01장 1.5.2 ⑥·8.10.2(일치 축 태그), 06장 ResultView·survey_items.stats
- 선택: ① `ResultView.similarSites[].matchAxes`(축 키 2개, 표시 시점 계산)를 추가 ② 품질 감시 = 세션 완료 시 `refreshPairStats`(같은 시즌 ab 응답 집계 → stats.exposures·cant_tell_rate, 조건 충족 시 flag=low_discrimination·flagged_at). 운영자 복원 flag=restored는 다시 표시하지 않음 ③ 제외는 flagged_at 이후 시작한 세션부터(진행 중 세션의 문항 풀을 바꾸면 응답 로그 재생이 달라짐)
- 영향 범위: apps/web/src/server/survey.ts, packages/api-contract
- 되돌리기 비용: 낮음

## ASM-102 · M4 · gap · 2026-11-26T22:10Z
- 질문: AC-06-08(6.4.3 모든 라우트 스키마 + 라우트마다 정상·오류 계약 테스트, 라우트는 빌드 매니페스트에서 수집)을 M4에서 어떻게 만족하는지(대부분 라우트는 M5~M7 구현)
- 근거 탐색: 06장 6.4.3·6.4.6, 07장 7.12.1 배정표(AC-06-08 = M4)
- 선택: ① `@tastefit/api-contract` ROUTES = 6.4.3 표 51개 키 전부(구현 라우트는 req·res 스키마, 미구현은 담당 마일스톤만) ② 빌드된 라우트 = `apps/web/.next/server/app-paths-manifest.json`(없으면 app/api의 route.ts, 같은 원천)에서 수집 × route.ts가 내보내는 메서드, `/api/_storage`(local 전용) 제외 ③ 빌드된 라우트마다 스키마와 정상·오류 사례가 없으면 FAIL → 이후 마일스톤에서 라우트를 추가하면 같은 테스트가 계약을 요구한다 ④ health는 route 모듈 GET 직접 호출(200 또는 503 둘 다 계약 응답), 오류 사례 = 다른 메서드 미노출(Next가 405)
- 영향 범위: packages/api-contract/src/routes.ts, tests/acceptance/m4/contract.test.ts
- 되돌리기 비용: 낮음

## ASM-103 · M5 · gap · 2026-11-26T20:35Z
- 질문: 매직링크 요청·로그아웃의 경로(6.4.3 표에 없음, 6.1.1은 "/auth/*"), local 드라이버의 1회용 토큰·세션 폐기 저장, 세션 쿠키 이름, 콜백 파라미터
- 근거 탐색: 06장 6.1.1·6.4.3 인증 표·6.5.1~6.5.4·6.13.1 AuthPort local, 01장 1.5.3·1.5.4, 08장 8.7.4
- 선택: ① 매직링크 요청·로그아웃은 route.ts가 아니라 서버 함수(`apps/web/src/server/auth.ts`의 `requestMagicLink(deps, {email, next, turnstileToken})`·`logout(deps, req) → Headers`)를 S04·헤더의 서버 액션이 호출(6.4.3 라우트 목록·AC-06-08 레지스트리를 바꾸지 않음) ② 콜백 `GET /auth/callback?token=&next=`(local: 서명 토큰, supabase: `code`) ③ local 토큰 = HS256(LOCAL_JWT_SECRET) `{email, jti, exp(1h)}`, 사용한 jti는 shim `auth.audit_log_entries`(payload.action='magiclink_used')에 기록해 재사용 거부 → `/login?error=CLIENT_LINK_EXPIRED` ④ 세션 = HS256 JWT `{sub, role, aal, sid}` 쿠키 `tf_session`(HttpOnly·Secure·SameSite=Lax·Path=/), sid는 shim `auth.sessions` 행. signOut·adminSignOutAll = 그 행 not_after = now() ⑤ 메일 = `dev_mail_outbox` subject `[magic_link] …`, 본문에 링크 1개. 테스트는 `latestMagicLink(db, email)`(packages/db testing)로 읽는다
- 영향 범위: packages/auth, apps/web/src/server, packages/db/src/testing
- 되돌리기 비용: 중간

## ASM-104 · M5 · gap · 2026-11-26T22:14Z
- 질문: AuthPort local 세부(세션 수명·리프레시, 메일 템플릿 형식, 문서 현재 버전 원천, 의존 방향), consents 필수 판정
- 근거 탐색: 06장 6.5.2·6.5.4·6.13.1 AuthPort 행·메일 템플릿 표, 08장 8.7.4 B·C, 09장 9.1.3 auth/mail 행
- 선택: ① 세션 JWT exp 30일, 실제 유효성은 shim `auth.sessions.not_after`(signOut·adminSignOutAll = now()). 6.13.1의 "세션 세대 번호"와 같은 효과(이전 JWT 거부), 액세스 1시간·리프레시 회전은 supabase 드라이버 몫 ② 메일 템플릿 `packages/mail/templates/<id>.ko.md` = `subject: …` / `---` / 본문, 변수 `{{name}}`만. auth local은 MailPort local(dev_mail_outbox)로 보낸다. auth·mail → db 의존(9.1.3 표에 금지 없음) ③ 현재 문서 버전은 `apps/web/src/server/auth.ts` `CURRENT_DOC_VERSIONS`(terms·age_14·privacy_notice = 2026-11-16, legal/*.md에 frontmatter가 없어 임시). legal 확정 시 frontmatter에서 읽게 바꾼다 ④ POST /api/consents: 현재 버전 age_14·terms agreed=true가 없으면 400 VALIDATION_FAILED(issues code `required_consent`), 첫 동의 화면 이동은 "첫 로그인"이 아니라 `consentsOk=false`면 매번(문서 버전 변경 재동의를 같이 처리, 8.7.4) ⑤ supabase 드라이버(GoTrue)는 needs_ci, M5는 local만 ⑥ CONSENT_HASH_KEY·ADMIN_EMAILS는 Deps 값 → env 순, 테스트에서 키가 없으면 프로세스별 임시 키 ⑦ MeView는 이번 단위에서 id·email·role·consentsOk·inviteOk만(quota·retest·adoptionFollowup은 M5-07·08)
- 영향 범위: packages/auth, packages/mail, apps/web/src/server/auth.ts
- 되돌리기 비용: 낮음

## ASM-105 · M5 · gap · 2026-11-26T22:24Z
- 질문: 브리프 임시본 API의 `maskedFields` 형태, 경계값 위반 상태 코드(07장 TC-B-07 "422 {field, code}" ↔ 01장 AC-01-25·1.5.5.3 "400 VALIDATION_FAILED"), 브랜드 판정 거부 감사 기록 형태, fixtures/brands 구성
- 근거 탐색: 06장 6.4.3 brief-drafts·6.4.5, 01장 1.5.5.2·1.5.5.3, 07장 7.4.2, 08장 8.7.5·8.9.2, 09장 9.4.7 산출물
- 선택: ① `maskedFields` = 종류별 건수 객체 `{phone?, email?, rrn?, bizno?, card?, account?}`(0은 키 생략, 마스킹 없으면 `{}`). M1·M2 → phone, M3 email, M4 rrn, M5 bizno, M6 card, M7 account. S06 배너 "전화번호 1건"을 그대로 만들 수 있는 형태 ② 형식·길이·빈 값 위반은 모두 400 `VALIDATION_FAILED` + `details.issues[{path, code}]`(path는 요청 본문 기준 `brand.name`, `brand.keyPoints.0` 등, 미지 필드는 `brand`). 01장이 BrandInput 원천이고 6.4.2 코드표도 400 → TC-B-07의 422 표기는 01장을 따른다 ③ 422는 남용 판정(`BLOCKED_BRAND`)·`BRAND_ATTESTATION_REQUIRED`만 ④ 거부 시 `admin_audit_logs` 1행: action `brand_blocked`, target_type `brief`, target_id = 정규화 브랜드명 SHA-256(hex), after = `{reason, ref}`(원문 없음), admin_hash null ⑤ 픽스처 `fixtures/brands/normal.json`(정상 10, 저장값 = 입력값), `security.json`(보안 페이로드 21, 기대 결과 포함), `high-risk.json`(고위험 변형 20 + 일반 50, AC-08-41). 편집 거리 규칙 8.9.2 (c)는 high-risk.json의 `Coupamg Eats`로 검사 ⑥ 길이는 정규화 후 grapheme 수, keyPoints 중복은 정규화 후 완전 일치
- 영향 범위: tests/acceptance/m5/brief.test.ts, apps/web/src/server/brief.ts(예정), packages/compliance
- 되돌리기 비용: 낮음

## ASM-106 · M5 · gap · 2026-11-26T22:31Z
- 질문: 6.4.5 ② 제로폭 제거(U+200D 포함) ↔ 07장 TC-B-03 가족 이모지 원문 유지 충돌, maskPII 패턴 적용 순서, 브리프 남용 판정의 필드 범위
- 근거 탐색: 06장 6.4.5, 07장 TC-B-03, 08장 8.7.5 M1~M7·8.9.2 (a)~(d)·입력별 적용 단계 표
- 선택: ① U+200D(ZWJ)는 앞뒤가 그림 문자(Extended_Pictographic, 변이 선택자·피부색 수식 허용)인 이모지 ZWJ 시퀀스 안에서만 남기고 나머지는 제거. U+200B·U+200C·U+FEFF는 항상 제거 ② maskPII 적용 순서 M3 → M4 → M6(Luhn) → M5 → M7 → M1 → M2(긴·구체적 패턴 먼저, 사업자번호·카드가 전화로 오인되지 않게) ③ `judgeBrief`(packages/compliance): 고위험 (a)~(c)는 브랜드명만, (d) 도메인은 브랜드명·한 줄 소개·강점, 피싱은 한 줄 소개·강점·주요 고객, 금지 업종은 넷 다. 판정 입력은 정규화·마스킹 후 값. G-13용 `judgeAbuse`는 기존대로 모든 텍스트에 (a)~(c)를 적용하고 (c) 편집 거리·접미 분리 비교를 추가 ④ 8.9.2 사양 상수(alias 길이 3·5, 거리 1)는 thresholds가 아니므로 상수 객체로 둔다(0c8eca9와 같은 방식)
- 영향 범위: packages/api-contract/src/brand.ts, packages/compliance, apps/web/src/server/brief.ts
- 되돌리기 비용: 낮음

## ASM-107 · M5 · gap · 2026-11-26T22:41Z
- 질문: MockProvider·models.yaml의 코드 계약(공급자 계층 인터페이스, L1~L5 필드 위치, 계열 필드, 기동 검사 명령, mock usage 픽스처 형식), CopyDeck zod 위치
- 근거 탐색: 06장 6.9.1~6.9.6, 08장 8.7.6·8.8.1~8.8.4, 09장 9.6.1·9.6.2, 04장 4.6.2·4.10.5
- 선택: ① 공급자 계층 `createMockProvider({scenario, latencyMs?, sleep?}).complete(MockCall)`. MockCall = `{role, callKind, candidateIndex: 0..5|null, attempt, input, signal, cacheState?: 'none'|'cache_write'|'cached'}`. 결과 = `{kind:'ok', text, usage:{tokensIn, cachedTokensIn, cacheWriteTokensIn, tokensOut, images}, latencyMs, priceMultiplier, estimateMultiplier}` | `{kind:'rate_limited', retryAfterMs}` | `{kind:'provider_error', httpStatus}` | `{kind:'refused'}` | `{kind:'aborted'}`. 스키마 검증·재시도·폴백·예산·llm_calls 기록은 그 위의 `callLlm`(6.9.1) 몫 ② 입력: gen_copy `{brand, purpose}`, gen_layout `{spec(DesignSpec), purpose, brand, deck}`, judge_vision `{candidates:[{id},{id}]}`(배열 순서 = 위치 A·B), ref_tagger `{referenceId}` ③ `parseScenario(s)` → `{name, sticky, scope:{kind:'all'}|{kind:'candidate', index}|{kind:'role', role}}`, `*`는 all, 모르는 값은 `LlmError('E_MOCK_SCENARIO')` ④ models.yaml 각 항목(primary·fallbacks)에 `family`(공급자 계열, 4.10.5 judge 분리 검사)와 `compliance:{L1..L5: boolean, checked_at}`(8.8.1. 사람이 원문 확인 후 true). `checkModelsCompliance(models)` = 미충족·미승인 목록(temp 상태면 비어 있지 않음 → AC-08-39는 사람 확인 전까지 BLK) ⑤ 기동 검사 `pnpm llm:check`(LLM_MODE=live|record면 `assertLiveReady` → `UnapprovedProcessorError`면 종료 코드 1, mock·replay는 승인 검사 생략 후 0) ⑥ `fixtures/llm/mock-prompt-sizes.json` = `{roles:{<role>:{static, dynamic, output, repair_dynamic?}}}` 문자 수(6.9.4 ② 표 토큰 × 3), usage = ceil(문자/3). cache_write면 static을 cacheWriteTokensIn, cached면 cachedTokensIn, none이면 tokensIn에 더한다 ⑦ 배율: cost_spike 단가·추정 10, cost_ramp 1.2, usage_overrun usage 3배·추정 1 ⑧ `CopyDeckSchema(purpose)`는 packages/layout-schema(4.6.2 키 표, 용도별 고정 키, 추가·삭제 금지) ⑨ `mockSeed({specHash, candidateIndex, role, callKind, attempt})` = SHA-256 하위 32비트(부호 없는 정수)
- 영향 범위: packages/llm, packages/layout-schema, fixtures/llm, 루트 package.json(llm:check)
- 되돌리기 비용: 중간

## ASM-108 · M5 · gap · 2026-11-26T22:54Z
- 질문: 생성 API 세부(테스트 시계 주입 경로, 임시본 만료 정리 진입점, 목 시나리오 헤더 기록, ETag 문자열 형식, 레퍼런스명 일치·증빙 해시, 프로젝트 제목, 동의·소유 검사 순서)
- 근거 탐색: 06장 6.4.3 프로젝트·생성 표·GenerationView, 6.4.4, 6.6 보관, 6.13.1 env(RETENTION_NOW는 worker 행), 08장 8.9.2 레퍼런스 사이트명 일치, 09장 9.6.2(x-mock-scenario)
- 선택: ① 시계: `Deps.now?: () => Date`(기본 현재). Next 배선은 APP_ENV=local에서만 RETENTION_NOW(`+25h`·`+31d` 상대값 또는 ISO)를 읽는다(prod는 env 검사가 이미 거부). 만료 판정 SQL은 now() 대신 이 값을 쓴다 ② 임시본 정리: `apps/worker/src/jobs/retention.ts`의 `runRetention(db, {now})`. M5는 brief_drafts(만료 행 삭제) 규칙만, 나머지 규칙은 M7 ③ `x-mock-scenario` 헤더(LLM_MODE=mock ∧ NODE_ENV≠production에서만)는 parseScenario 검증 후 `config_snapshot.mockScenario`에 기록, 모르는 값은 400 ④ ETag 헤더 = `"<sha1 hex>"`(따옴표 포함), If-None-Match 일치 시 304 본문 없음 ⑤ 레퍼런스명 일치 = normalizeAbuse(브랜드명) ∈ {normalizeAbuse(reference_sites.title·title_ko·domain의 eTLD 앞부분)}. 증빙 consents(brand_attestation) subject_ref = SHA-256(normalizeAbuse(브랜드명)) hex(= projects.brand_hash) ⑥ projects.title = 정규화 브랜드명(≤ 60자) ⑦ 검사 순서: 로그인(401) → 동의(403 CONSENT_REQUIRED, details.docTypes = 빠진 필수 문서) → 본문·소유(400·404) → 멱등(6.4.4) → 진행 중 잡(409). 남의 프로젝트도 동의 검사가 먼저다 ⑧ pollAfterMs(queued·running) = 1000, 종료 시 null
- 영향 범위: apps/web/src/server(projects·generations), apps/worker/src/jobs/retention.ts, packages/api-contract
- 되돌리기 비용: 낮음

## ASM-109 · M5 · gap · 2026-11-26T23:03Z
- 질문: 파이프라인 워커의 코드 계약(진입점·하네스·시나리오 전달), 후보·호출 행 기록 단위, 공급자 안전 거부의 잡 기록, 테스트 시간 예산
- 근거 탐색: 04장 4.1·4.7.1·4.8·4.11·4.12, 06장 6.2·6.9.3·6.9.4, 07장 TC-R·7.4.3, 09장 9.6.2, vitest.config.ts(testTimeout 180s, 테스트별 타임아웃 금지)
- 선택: ① `apps/worker/src/jobs/generation.ts`: `openPipelineHarness()`(Chromium 하네스 1개, 후보 평가는 evaluateCandidate) · `runGenerationJob({db, harness, provider?, now?, axe?}, jobId)`(queued 잡 1건을 S1~S9 끝까지 동기 실행, pg-boss 소비자는 이 함수를 감싼다). 시나리오 = config_snapshot.mockScenario ?? MOCK_LLM_SCENARIO ② 후보 행: 최초 6행(origin llm, round 0, slot = candidateIndex) + 재호출마다 1행(origin repair·diversity, round 1, 같은 slot). 스키마 실패 후보도 행을 남긴다(schema_valid=false, layout_tree null) ③ llm_calls: 호출 시도마다 1행(candidate_id = 그 호출이 만든 후보 행), gen_copy는 candidate_id null ④ 공급자 안전 거부(gen_copy refused) = 우회 재요청 없이 잡 failed, error_code `BLOCKED_BRAND`, error_message에 reason `content_policy`(06장 6.4.2 BLOCKED_BRAND.reason), 한도 환불 ⑤ 노출 시안 카드(GenerationView.mockups)는 워커가 만든 mockups 행에서 조립(previewUrl·screenshotUrl은 M5-09 미리보기 배선 전까지 빈 문자열 허용) ⑥ 잡 1건 실행은 테스트 1개 안에서 끝나야 한다(180s). 잡 여러 개를 쓰는 검사는 테스트를 나누고 결과를 공유한다
- 영향 범위: apps/worker/src/jobs, packages/pipeline, tests/acceptance/m5/pipeline.test.ts
- 되돌리기 비용: 중간

## ASM-110 · M5 · gap · 2026-11-26T23:30Z
- 질문: 6.3.4의 create/cancel/finish_generation_job·spend_* 함수가 마이그레이션에 없다(DDL에 provision_user·kst_day만). 한도·취소·킬 스위치·예산·레이트리밋·초대·잡 예산의 코드 계약
- 근거 탐색: 00장 9.3·7.2, 06장 6.2.3·6.3.4·6.4.3·6.9.4 ③~⑥·6.10.1~6.10.5, packages/db/supabase/migrations(손으로 고치지 않음, schema-parity 대조)
- 선택: ① 6.3.4 함수 동작은 SQL 함수를 새로 만들지 않고 TS로 같은 순서·같은 잠금(pg_advisory_xact_lock(hashtext(user_id)))으로 한 트랜잭션에서 구현한다: web 생성(③ GEN_ENABLED ④ 일·월 예산 ⑤ 초대 ⑥ 일·월 한도 ⑥b 계정 원가 ⑦ 진행 중 잡 ⑧ INSERT + reserve), web 취소, worker `apps/worker/src/jobs/finish.ts`의 `finishGenerationJob(db, jobId, {now})`(R-15 판정 + 필요 시 refund)·`applyKillSwitch(db, {now})`(GEN_ENABLED=false면 queued 잡 failed(GEN_DISABLED) + refund, 처리 수 반환) ② 플래그 = feature_flags 행 값 → 환경 변수 → 6.10.4 기본값 순 ③ MeView.quota = {dayLimit(users.quota_day_override ?? 3), dayUsed, monthLimit(?? 15), monthUsed, resetDayAt(다음 KST 자정), resetMonthAt(다음 달 1일 KST), refundableCancelsLeft(2 − 당일 환불 취소, 하한 0)}, used = reserve − refund(KST 기준) ④ QUOTA_DAY·QUOTA_MONTH details = {limit, resetAt, reason: 'quota'|'cost_cap'}, GEN_BUDGET_EXCEEDED details = {resetAt} ⑤ 레이트리밋(6.10.1 계정 2회/분)은 rate_limits 고정 창(키 `gen:min:u:<uuid>:<분 버킷>`), 거부 시 429 RATE_LIMITED + 헤더 Retry-After(창 끝까지 초, 1~60) + 본문 retryAfterS. 시계는 Deps.now ⑥ 거부마다 서버 이벤트 generate_rejected {stage:'generation', code} ⑦ POST /api/generations/:jobId/cancel → 202 {refunded}, 종료 잡은 409 JOB_ALREADY_FINISHED(details.status) ⑧ POST /api/invites/redeem {code} → 204(같은 사용자 재사용도 204), 없음·만료 404, 소진 409 ⑨ `createJobBudget({jobCapUsd})`(packages/pipeline): capEff = min(jobCapUsd, generation.costGuard.capUsd), ratio = capEff/capUsd, skipVisionEff·skipRepairEff = 기준 × ratio. `reserve(est, {role, callKind})` → {ok:true, id} | {ok:false, reason: 'cost_cap'|'skip_vision'|'skip_repair'}(뮤텍스로 직렬화, 판정에 자기 est는 생략 기준에 넣지 않음), `settle(id, actual)`, `release(id)`, 읽기 spent·reserved
- 영향 범위: apps/web/src/server/generations.ts·auth.ts(me)·invites, apps/worker/src/jobs/finish.ts, packages/pipeline/src/budget.ts
- 되돌리기 비용: 중간
- 추가(ASM-110 ⑩, 2026-11-26T23:34Z): 초대 소진 409의 오류 코드는 6.4.2 카탈로그에 없어 `INVITE_EXHAUSTED`(409)를 api-contract에 더했다. 06장 확정 때 카탈로그 반영 필요

## ASM-111 · M5 · gap · 2026-11-26T23:38Z
- 질문: 6.9.4 ⑥ A11 알림 저장처(`alerts.dedupe_key`)가 06장 6.3.3 DDL에 없다. 워커 예산 배선의 기록 형식
- 근거 탐색: 06장 6.3.3 DDL 전체(alerts 테이블 없음), 6.9.4 ③~⑥, 6.12.4, 6.4.2 잡 오류 코드
- 선택: ① A11은 `generation_jobs.warnings`에 'A11'(잡당 1회) + 워커 로그 `[alert] A11`로 남긴다. alerts 저장·발송은 M7 관측 단위에서 테이블이 정해지면 옮긴다(06장 확정 필요 → HUMAN_TODO 아님, 06장 공백) ② 예산 생략 호출은 llm_calls 1행(status budget_skipped, error_code `COST_CAP`|`SKIP_VISION`|`SKIP_REPAIR`, cost 0), 한 번이라도 생략되면 잡 error_code `COST_CAP`(노출 0이면 NO_ELIGIBLE 우선) ③ 추정 = 6.9.4 ③ 식(mock은 mock-prompt-sizes 블록 토큰 × 1.1, 출력 = models.yaml maxOutputTokens) ④ 잡 종료·환불은 finishGenerationJob 한 곳(공급자 거부·예외 경로 포함) ⑤ 미구현: U-01 두 물결 예약(카피 + 후보 0 → t1 뒤 후보 1~5 동시 예약). 지금은 순차라 usage_overrun에서 후보 1~5 일부가 생략된다(TC-R-20 n_real 3 기대와 다름) → M5-07c
- 영향 범위: apps/worker/src/jobs/generation.ts
- 되돌리기 비용: 낮음

## ASM-112 · M5 · gap · 2026-11-26T23:40Z
- 질문: 생성 잡 큐 투입·소비 방식(04장 S0 "apps/web → pg-boss", 9.1.3 pg-boss 사용처 = worker·db만, web은 pg-boss 금지)
- 근거 탐색: 04장 4.1 S0, 06장 6.2.3 시퀀스·6.3.4 claim_generation_job, 09장 9.1.3 의존 표
- 선택: ① 큐 원천 = generation_jobs(status='queued') 행. web은 행 INSERT만 하고(pg-boss import 없음), worker가 1초 폴링으로 `claimNext`(전역 잠금 + GEN_MAX_CONCURRENT_JOBS + FOR UPDATE SKIP LOCKED) 후 `runGenerationJob(..., {claimedBy})` ② 워커 프로세스당 동시 1잡(Chromium 하네스 1개). 머신당 컨텍스트 3(R-16)은 프로세스 수로 맞춘다 ③ pg-boss는 기동 마이그레이션·향후 스케줄 잡(retention·alerts, M7)과 WORKER_LOST 재투입에 쓴다(heartbeat 만료 재투입은 M5-07c)
- 영향 범위: apps/worker/src/main.ts, apps/worker/src/jobs/queue.ts
- 되돌리기 비용: 중간

## ASM-113 · M5 · gap · 2026-11-26T23:58Z
- 질문: M5 화면·보안 AC의 판정 범위(E2E 화면 식별자, 기동 가드 위치, 약관 렌더, 마이그레이션 문자열 검사 범위)
- 근거 탐색: 01장 1.5.3~1.7, 06장 6.5.4 AC-06-60·AC-06-52, 08장 8.5.1·AC-08-26·AC-08-42, 09장 9.6.1·AC-09-13, 07장 AC-07-13
- 선택: ① AC-06-60 ①의 "마이그레이션 SQL 전체"는 실행되는 SQL로 본다(주석 제외). 생성 마이그레이션은 06장 6.3.3 DDL 원문을 옮긴 것이라 주석에 키 이름 설명(HMAC 키 출처)이 있고, 잠긴 원문을 고칠 수 없다. 의도(키를 DB에 두지 않음, GUC 미사용)는 실행문 검사로 확인된다 ② AC-09-13은 기동 검사(`loadEnvOrExit` = web check-env·worker main)에서만 적용한다. 런타임 loadEnv에 넣으면 next start(NODE_ENV=production)로 도는 로컬 E2E(mock)가 깨진다 ③ /terms = legal/terms.md(temp)를 제목·단락만 렌더(HTML 해석 없음). 8.5.1 조항 초안을 그대로 넣었다(원문 확인 대상) ④ AC-08-42는 fixtures/layouts 31종 × 변형 3의 폴백 경로 컴파일 산출물로 검사(생성 잡 노출 시안 검사는 pipeline 테스트가 BLK-008 해소 후) ⑤ 화면 식별자(e2e/m5): S06 필드 라벨 = 1.5.5 문구, 카드 `article[data-variant][data-ready]`, AI 배지 aria-label "AI로 생성된 시안", 진행 `data-testid=steps`, 실패 `data-testid=failed`, 매직링크 전송 `data-testid=sent`
- 영향 범위: tests/acceptance/m5/security.test.ts, e2e/m5, apps/web/src/app/{login,onboarding,brief,g,terms}, packages/config/src/env.ts
- 되돌리기 비용: 낮음

## ASM-114 · M5 · gap · 2026-11-27T03:17Z
- 질문: 9.6.2 전 시나리오·비용·시간 AC(AC-00-14, 04-22·37, 06-07b·21·39·40·61, 07-02, 09-07)의 관측 방법
- 근거 탐색: 09장 9.6.2 표, 07장 7.4.3 TC-R, 06장 6.9.4 ⑥⑦·AC-06-61·62, ASM-109·111
- 선택: ① 시나리오마다 잡 1회(tests/acceptance/m5/scenarios.test.ts의 ran 캐시)를 돌려 AC-07-02(7.4.3 공통 기대)와 AC-09-07(TC-R 행별 기대)이 같은 결과를 본다. 헬퍼는 tests/acceptance/_support/pipe.ts로 묶고 pipeline.test도 이것을 쓴다 ② "미처리 예외 0" = 잡 실행 중 `[generation]` stderr(runGenerationJob 최상위 catch) 0줄 ③ TC-R-07(1차·폴백 모두 다운) = `timeout` 시나리오(전 호출 적용, 폴백 모델 포함) ④ AC-04-22 "스키마 위반 반복·린터 error 반복" = `schema_violation!`·`lint_error!`(9.6.2 `!` 형식) ⑤ A11 = generation_jobs.warnings의 'A11'(ASM-111, alerts 테이블 공백) ⑥ AC-06-40 abort 시각 = llm_calls.started_at + latency_ms ⑦ TC-R-17 가짜 시계 = 워커 now()가 첫 판독 뒤 61초 앞 ⑧ AC-06-61 ④ t0 = 후보 0 gen_layout initial started_at, est 값은 DB 열이 없어 budget_skipped 0과 출발 시각으로 본다 ⑨ AC-06-39 일 사용량 = /api/me quota.dayUsed(새 사용자 0 → 환불 뒤 0) ⑩ AC-04-37 ③은 일일 예산 플래그로 503 GEN_BUDGET_EXCEEDED(TC-C-01)
- 영향 범위: tests/acceptance/m5/scenarios.test.ts, tests/acceptance/_support/pipe.ts, tests/acceptance/m5/pipeline.test.ts
- 되돌리기 비용: 낮음

## ASM-115 · M5 · gap · 2026-11-27T03:23Z
- 질문: M5 화면 AC(AC-01-01·26·29·31·34·51·58)의 E2E 판정 방법과 픽스처
- 근거 탐색: 01장 1.5~1.7·1.15.3, 06장 6.4(GenerationView·queuePosition), 09장 9.6.2, ASM-100·113
- 선택: ① 화면 E2E는 e2e/m5/screens.spec.ts, vitest 브리지 tests/acceptance/m5/ui.test.ts(스펙 파일의 test 개수 = 결과 수, 전부 통과) ② 사용자·잡 준비는 브라우저 안 fetch(쿠키·Origin 동일)로 진단·프로젝트·생성(x-mock-scenario), 로그인·동의만 화면으로(e2e/m5/helpers.ts) ③ AC-01-01 로그인 요청 UI = 이름에 "로그인"이 든 링크·버튼, 이벤트는 events.name='login_prompt_view' ∧ 그 anon_id ④ AC-01-26 "입력값 복원" = 자동 제출된 잡의 projects.brand(name·description·primaryAction)·purpose가 다른 브라우저에서 입력한 값과 같음 ⑤ AC-01-29 "목 서버 지연" = page.route로 첫 응답은 running 보기, 이후 응답을 10초 보류하고 5초 동안 data-testid=steps 텍스트 표본이 1종 ⑥ AC-01-31 "그대로" = 재접속 화면의 준비된 카드 수 = 그 시각 GenerationView.mockups 수, 진행 중이면 aria-current=step 1개 ⑦ AC-01-34 등록 도메인 다름 = 호스트가 다르고 서로의 하위 도메인이 아님(localhost ↔ 127.0.0.1) ⑧ AC-01-51 "전역 실행 5건" = slow 잡 5건을 먼저 넣은 뒤 새 요청, 순번은 API queuePosition 폴링 최대 5회가 증가 0(관찰 구간 안의 감소는 요구하지 않음), 끝나면 6건 모두 취소 ⑨ AC-01-58 ② 비폴백 2 + 폴백 1 픽스처 = cost_ramp(6.9.4 ⑦ 변형 C 폴백), ③ 업종 매칭 0 = 업종 사전 낱말이 없는 브리프, 카드별 배지 유무 = mockups[].photoSubstituted ⑩ AC-01-58 ④ 문구 대조는 자리표시자 이름({용도 라벨} ↔ {purpose})을 같은 표식으로 맞춰 비교. 누락 키 drafts.photoSubstituted·drafts.mobile.* 3개는 1.15.3 원문으로 ko.ts에 추가
- 영향 범위: e2e/m5/screens.spec.ts·helpers.ts, tests/acceptance/m5/ui.test.ts, apps/web/src/copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-116 · M5 · gap · 2026-11-27T03:26Z
- 질문: M5 골든 집계 AC(AC-01-30·32, AC-04-16·24, AC-08-25)를 골든 답안 없이(BLK-022) 어떻게 실행하나
- 근거 탐색: 07장 골든 세트·R-11, 04장 AC-04-16·24, 01장 AC-01-30·32, 08장 AC-08-25, M4 build-answers(계획 L1 픽스처), BLK-022
- 선택: ① tests/acceptance/m5/golden.test.ts가 케이스마다 진단 픽스처 사용자 → 프로젝트 생성 → taste_snapshot.mu = persona.thetaStar, type_id = expected.typeId 주입 → Mock `ok` 생성 × runsPerCase(케이스당 it 1개, 각 ≈ 30s). 골든 답안이 생기면 답안 재생 결과(replayGolden)로 바꾼다 ② AC-04-16 "노출 집합 다양성 충족" = 노출 비폴백 후보 전부 eligible·hide_reason 없음, D = 슬롯 0~5 QualityReport.taste.v(렌더 L1) 유클리드 평균 쌍 거리 ③ AC-01-30 첫 카드 노출 = 잡 첫 mockups.created_at − queued_at, 전체 = finished_at − queued_at, 표본 = 실행 순서 첫 20잡 ④ AC-01-32 = 실행 뒤 queued/running ∧ killAtSec 초과 잡 0 + 모든 골든 잡 경과 ≤ killAtSec ⑤ AC-08-25 = copy_deck에 다른 케이스 브랜드명(자기 이름에 포함된 이름은 제외) 0 ⑥ AC-01-28 = 수동(usability-*) 체크리스트
- 영향 범위: tests/acceptance/m5/golden.test.ts, tests/acceptance/_support/pipe.ts(beforeGenerate), release/manual-checklist.md
- 되돌리기 비용: 낮음

## ASM-117 · M5 · gap · 2026-11-27T03:27Z
- 질문: AC-04-25(M5 배정) "72개 폴백 조합 G-01~G-13 통과, H ≥ 80"이 M3 골격 폴백 테스트(tests/acceptance/m3, 배정 밖)와 어떻게 다른가
- 근거 탐색: 04장 4.12, 07장 7.12.1 배정표, apps/worker generation.ts 폴백 경로(buildFallback + brand), ASM-081
- 선택: M5 판정은 워커가 실제로 쓰는 `buildFallback({typeId, purpose, variant, brand})`(브랜드 카피 포함) 산출을 evaluateCandidate(fallback)로 본다(tests/acceptance/m5/fallback.test.ts). 용도별 대표 브리프 1개, 유형마다 it 1개(9조합) + 조합 수 72 확인. 현재 G-08은 BLK-008(axe)로 실패
- 영향 범위: tests/acceptance/m5/fallback.test.ts
- 되돌리기 비용: 낮음

## ASM-118 · M5 · gap · 2026-11-27T03:30Z
- 질문: AC-08-41b·41d의 요청 모양(편집 저장 EditState의 텍스트 반영, 권리 요청 필드 이름, "그 버전으로 공유")
- 근거 탐색: 01장 1.8.5·1.8.6 EditOp, 06장 6.4 versions·share·report·rights-requests 행, 08장 8.1.6 RightsRequest·8.9.2 표·피싱 문구 필터
- 선택: ① 텍스트 수정은 EditState.texts(경로 → 문자열, 예 'slots.hero.headline') + ops에 kind 'text' op 1개(before·after). 서버는 texts를 G-13 판정·재컴파일 입력으로 쓴다 ② 저장 거부(422)는 버전을 만들지 않으므로 "그 버전으로 공유"는 게이트를 아직 통과하지 않은(pending) 버전으로 POST /api/share → 409 VERSION_GATE_NOT_PASSED로 본다 ③ 피싱 문구 11종은 08장 원문 줄에서 읽고 "지금 {문구} 하세요"로 넣는다, 고위험 20종은 fixtures/brands/high-risk.json ④ 권리 요청 본문 = 08장 RightsRequest 입력 필드의 camelCase(type·domain·targetUrl·requesterEmail·requesterRole·details) + turnstileToken(API 본문 관례), 공유 신고 reason = 'phishing' ⑤ 41d 공유는 결과 공유(targetType 'result')
- 영향 범위: tests/acceptance/m5/abuse.test.ts, apps/web(M6 편집·공유 라우트 구현 시)
- 되돌리기 비용: 낮음

## ASM-119 · M5 · gap · 2026-11-27T03:32Z
- 질문: AC-06-59 ①~⑦의 검사 범위(정규식 원문, E2E 대상, 미리보기 healthz)
- 근거 탐색: 06장 6.13·AC-06-59, 6.4.3 _storage 라우트, 6.11.4 미리보기, M7 ③ 계정 삭제, security.test 기동 방식(start:check-env)
- 선택: ① 원문 rg 패턴 `"\.from\(\|\.rpc\("`은 rg에서 `\|`가 문자 그대로라 의도(쿼리 빌더 호출)를 따라 `.rpc(`와 `.from('<소문자_표>')`(Array·Buffer·Uint8Array·Object·Set·Map.from 제외)로 검사, 범위 apps/web·apps/worker·packages(테스트·dist·node_modules 제외, supabase 드라이버 제외). pg·kysely import는 packages/db 밖 0. .next/static이 있으면 @supabase/ 문자열 0 ② db:types는 DOCKER_HOST를 없는 소켓으로 두고 실행, web·worker typecheck ③ 브라우저 대신 in-process handle로 survey-items URL → /api/_storage 200 image/webp(자산은 manifest.lock, serve.ts와 같은 방식). CSP 위반 보고는 e2e/m4 화면이 같은 URL을 쓰므로 거기서 본다 ④ 계정 삭제 E2E 전체는 M7 ③. M5는 AuthPort.adminSignOutAll → 이전 쿠키 401, adminDeleteUser → auth.users 0행 ⑤ start:check-env 종료 코드(native local 0, staging·supabase에서 4개 중 하나 비우면 1) ⑥ APP_ENV=prod in-process 404, 미리보기 handlePreview GET /healthz 200(미리보기 서버 = handlePreview). api-parity 대조는 M7 ⑪(verify:api-parity)에서 ⑦ 문자열 검사 범위 = ① 범위 + .env.example
- 영향 범위: tests/acceptance/m5/access.test.ts, apps/web/src/lib/preview.ts(/healthz 추가 필요)
- 되돌리기 비용: 낮음

## ASM-120 · M5 · gap · 2026-11-27T03:39Z
- 질문: AC-04-44·46의 함수 계약·픽스처·판정(업종 태그 추출, maxChars_job, README 교체 목록, cta 줄 수, 클라이언트 미리보기)
- 근거 탐색: 04장 4.2.1·4.6.2·4.9.4·4.10.2·AC-04-44·46, 03장 3.6.5·3.8.1, config/image_tag_keywords.json(B24)
- 선택: ① `industryTags(brand: {description, keyPoints?}, dict: {keyword, tags}[]): string[]`(@tastefit/design-spec) = description·keyPoints 문자열에 사전 keyword가 부분 문자열로 들어 있으면 그 tags의 합집합(명사 추출 대신 결정론 부분 문자열, 정렬·중복 제거). 픽스처 fixtures/image-tags/briefs.json(30건, 기대 집합은 이 규칙 + 4.9.4 교집합 규칙으로 계산, provenance temp) ② ②의 "MockProvider가 허용 밖 태그를 내는 픽스처" = 폴백 트리의 첫 이미지 태그를 다른 용도 태그로 바꾼 트리 → treeLint LT-10 error ③ `maxCharsJob(specs: {v_true, v_fit, v_bal}, data): number`(@tastefit/design-spec) = 4.6.2 정의(변형 3 × hero_variants × {1280, 375} headlineBudget 최소, t-display는 t-1) ④ Mock gen_copy는 input.maxCharsJob을 받아 hero.headline 3옵션 중 ≥ 1개를 그 이하로 합성한다 ⑤ AC-04-46 ② 워드마크 판정 = 폴백 v_true 페이지의 G-04·G-06(뷰포트 375·1280 또는 뷰포트 미표기 집계) pass ⑥ ③ "cta big-type 1280 ≤ 2줄, 375 ≤ 3줄" = 노출 후보 QualityReport에 AIL-24 0 + G-05 pass(줄 수 직접 측정은 M7 골든 평가기) ⑦ ④ S09 E2E는 M6 편집 화면 전이라 harness.compileInBrowser(클라이언트)와 compilePage(서버)의 data-step 열 비교로 대신하고, M6 S09에서 E2E로 옮긴다 ⑧ AC-04-44 ④ README "교체 필요 이미지" 원천 = 트리 이미지 슬롯 placeholder:true, portfolio 작업물 블록 = gallery(work.items 덱)·showcase ⑨ 톤 판정은 manifest 태그 tone.warm·tone.cool(질감 이미지 제외)
- 영향 범위: tests/acceptance/m5/deck.test.ts·golden.test.ts, fixtures/image-tags/briefs.json, packages/design-spec(industryTags·maxCharsJob 추가 필요), packages/llm mock(gen_copy maxCharsJob)
- 되돌리기 비용: 중간(함수 시그니처)

## ASM-121 · M5 · gap · 2026-11-27T03:49Z
- 질문: e2e/m5 화면 테스트가 생성 잡을 기다리는데 Playwright 테스트당 기본 타임아웃(30s, 러너 설정 1곳 원칙·상향 금지)과 next start(NODE_ENV=production → x-mock-scenario 금지)에서 어떻게 시나리오·대기를 다루나
- 근거 탐색: 09장 9.6.2(MOCK_LLM_SCENARIO env 또는 헤더, 헤더는 NODE_ENV≠production만), ASM-004, playwright.config(타임아웃 미지정), e2e/serve.ts(process.env 전달)
- 선택: ① 시나리오는 실행 env MOCK_LLM_SCENARIO로만 준다. 브리지(tests/acceptance/m5/ui.test)가 시나리오별로 `-g`로 고른 테스트만 따로 돌리고, 각 테스트는 needScenario()로 env가 맞는지 먼저 단언(틀린 env로 돌리면 실패) ② 생성 대기가 필요한 확인(AC-01-31·34·58 ③)은 "준비" 테스트(잡 생성·storageState 파일 저장)와 확인 테스트로 나누고, 그 사이에 다른 테스트를 두어 대기를 테스트당 타임아웃 밖으로 뺀다. AC-01-31 ②는 닫은 시각 + 30초까지 남은 만큼만 기다린다 ③ AC-01-51 바쁜 잡 5건은 병렬 컨텍스트로 만들고 순번 폴링은 3회 ④ 러너 타임아웃은 바꾸지 않는다
- 영향 범위: e2e/m5/screens.spec.ts·helpers.ts, tests/acceptance/m5/ui.test.ts
- 되돌리기 비용: 낮음

## ASM-122 · M5 · gap · 2026-11-27T04:20Z
- 질문: AC-08-41b·41d가 M5에 배정됐는데 공유(POST /api/share, M6)·신고·권리 요청(M7) 라우트가 레지스트리상 뒤 마일스톤이다
- 근거 탐색: 06장 6.4.3 표, 08장 8.1.6·8.9.5, 07장 7.12.1 배정표, 0005_share_ops·0003_references DDL
- 선택: M5에서 최소 경로를 먼저 만든다 — POST /api/share(결과: anon·user 소유·기본 공개, 시안: user 소유·버전 gate_status = passed만, 아니면 409 VERSION_GATE_NOT_PASSED, 기존이면 200), POST /api/share/:shareId/report(202, 본문 낱말 필터 없음, 증거 스냅샷 {targetType, versionId, ownerHash, objectPaths:[]}·ip_hmac), POST /api/rights-requests(201 {requestId, dueAt}, 기한 7d/10d/24h, privacy_request는 awaiting_verification + 토큰 해시·24h 만료, 메일 발송은 M7). TURNSTILE local = 비어 있지 않은 토큰. 공개 보기(GET /api/share/:id)·신고 자동 비공개·abuse_holds는 M6·M7. 레지스트리 milestone 값은 그대로 두고 req·res 스키마만 채운다
- 영향 범위: apps/web/src/server/share.ts·api.ts, apps/web/src/app/api/{share,rights-requests}, packages/api-contract/src/share.ts·errors.ts·routes.ts
- 되돌리기 비용: 낮음

## ASM-123 · M5 · gap · 2026-12-01T18:18Z
- 질문: 06장 6.4.3 표가 `GET /api/projects`의 `ProjectSummary`, `GET /api/projects/:id`의 `project`·`JobSummary` 필드를 정하지 않았다
- 근거 탐색: 06장 6.4.3 표·6.2 진행 상태 전달(activeJobId 탭 복원), 01장 1.10 S12 "진행 중 작업"(브랜드명·단계·경과), 0004_generation DDL
- 선택: ProjectSummary = {projectId, title, purpose, createdAt, updatedAt, activeJobId, activeJobPhase, activeJobQueuedAt}(활성 = queued·running 최신 1건), 상세 project에 useSampleContent·resultId 추가, JobSummary = {jobId, kind, status, phase, queuedAt, finishedAt, nReal}(최근 10). 목록 커서 = base64url("created_at|id"), 쪽 크기 20, 잘못된 커서 400 VALIDATION_FAILED. 남의 것·없는 것·형식 오류 404
- 영향 범위: packages/api-contract/src/generation.ts, apps/web/src/server/projects.ts·api.ts, apps/web/src/app/api/projects/(route.ts·[id]/route.ts), tests/web/projects.test.ts
- 되돌리기 비용: 낮음

## ASM-124 · M5 · gap · 2026-12-01T18:21Z
- 질문: 6.4.3 `DELETE /api/projects/:id`의 "즉시 잡"(deleteOwnedRenders, U-04)을 투입할 큐가 6.2.5 표에 없고, web은 pg-boss 생산자를 아직 두지 않았다(allowlist: pg-boss는 worker·db). 진행 중 잡이 있는 프로젝트 삭제 동작도 정해지지 않았다
- 근거 탐색: 06장 6.2.5 큐 표·대체안(행 INSERT + reconcile), 6.2.5 deleteOwnedRenders, 6.6 renders_orphan 규칙, 0004 DDL(cascade, mockups.candidate_id restrict)
- 선택: M5는 행 삭제만 한다(소유 확인·사용자 잠금, cascade, 204). 진행 중(queued·running) 잡이 있으면 409 JOB_IN_PROGRESS(워커가 지워진 행에 쓰지 않게). 렌더·내보내기 객체 삭제(신고 증거 이동 포함)는 M7 보관·account-delete 잡과 함께 worker deleteOwnedRenders로 만들고, 그 전까지 참조 0 객체는 renders_orphan 대상으로 남는다. M7 주의: 행 삭제 뒤에는 versionId가 사라지므로 증거 대상 판정은 reports.evidence.versionId·objectPaths로 한다
- 영향 범위: apps/web/src/server/projects.ts·api.ts, apps/web/src/app/api/projects/[id]/route.ts, tests/web/projects.test.ts
- 되돌리기 비용: 낮음

## ASM-125 · M5 · gap · 2026-12-01T18:24Z
- 질문: 6.9.3 프롬프트 프런트매터·prompts.lock.json 형식과 promptSha256 계산 대상이 정해지지 않았다(prompt.ts는 본문, web 스냅샷은 파일 전체를 해시해 서로 달랐다). v1 파일은 프런트매터 없이 main에 있었다
- 근거 탐색: 06장 6.9.2 검사 표·6.9.3, 04장 4.7.2, 07장 7.1 계약 계층
- 선택: 첫 잠금 전이므로 v1 4개 파일에 YAML 프런트매터({id, version, role, output_schema, variables, changelog, approved_report:null})를 붙이고 이번에 처음 잠근다(이후 수정 = 새 @vN). promptSha256 = 파일 바이트 전체 SHA-256(lock·llm_calls 동일). 선언 variables ≠ 본문 {{var}}면 오류, renderPrompt는 미정의·미사용 변수 오류, escapeData는 <·>·&를 <·>·&으로. `pnpm prompts:lock`(새 파일만 추가, 잠긴 파일 변경·삭제 시 1), `--check`, llm:check에 파일 존재·version·lock 대조 추가. output_schema 이름(CopyDeck·LayoutTreeRaw·JudgeVisionResult·VlmTags)은 참조 표기일 뿐 검증하지 않는다
- 영향 범위: packages/llm/prompts/*.md, packages/llm/prompts.lock.json, packages/llm/src/prompt-file.ts·prompts-lock.ts·prompt.ts·check.ts·index.ts, package.json
- 되돌리기 비용: 낮음

## ASM-126 · M5 · gap · 2026-12-01T18:27Z
- 질문: 6.2.3 워커 취소 신호와 6.2.4 t_kill(180s)의 구현 수단·검사 지점이 정해지지 않았다(pg NOTIFY 또는 폴링 ≤ 1s)
- 근거 탐색: 06장 6.2.3 취소 처리 규칙, 6.2.4 시간 경계 규칙, thresholds generation.killAtSec
- 선택: 폴링 1s(`status='canceled'` 감지)와 killAtSec 타이머가 잡 stop 신호를 끊고, stop은 SLO 신호도 끊어 진행 중 호출 aborted·새 호출 미출발. 취소면 단계 경계(S2 뒤·S5 앞·S7 앞·S8 앞·시안 INSERT 앞)에서 시안 없이 반환하고 finish를 부르지 않는다(상태·환불은 cancel API가 이미 처리). kill이면 남은 LLM 단계는 건너뛰고 S8 폴백 경로로 가며 노출 0이면 error_code GEN_TIMEOUT. setJob은 queued·running 잡만 갱신. 렌더·브라우저 단계는 신호를 받지 않으므로 협력적 중단이다(렌더가 멈추면 reconcile WORKER_LOST가 처리, M7)
- 영향 범위: apps/worker/src/jobs/generation.ts, tests/worker/cancel.test.ts
- 되돌리기 비용: 낮음

## ASM-127 · M5 · gap · 2026-12-01T18:31Z
- 질문: 6.2.5 전역 실효 상한(살아 있는 워커 × WORKER_GEN_CONCURRENCY)·하트비트를 DB 폴링 소비자(ASM-112)에서 어떻게 셀지
- 근거 탐색: 06장 6.2.5(살아 있는 워커 = last_beat_at > now−60s, 잡 10s·프로세스 30s 하트비트), 6.13.2 WORKER_GEN_CONCURRENCY, 0006 worker_heartbeats
- 선택: claimNext 상한 = min(GEN_MAX_CONCURRENT_JOBS, (자신 + 다른 살아 있는 워커 수) × perWorker). 자신은 하트비트 전이라도 1로 센다. worker main은 머신당 perWorker(env 1~8, 기본 2)개까지 동시에 실행하고 30s마다 worker_heartbeats upsert(version = GIT_SHA 또는 local), 잡 하트비트는 취소 폴링 10번째마다 heartbeat_at 갱신. 자리 없음은 다음 1s 폴링에서 재시도(startAfter 5s 대신)
- 영향 범위: apps/worker/src/jobs/queue.ts·generation.ts·main.ts, packages/config/src/env.ts, tests/worker/queue.test.ts
- 되돌리기 비용: 낮음

## ASM-128 · M5 · gap · 2026-12-01T18:35Z
- 질문: 4.12 "변형 v의 두 후보 점수 확정 → 즉시 선택·mockups INSERT"에서 '확정'의 시점(수정 루프 전후)과 n_real 갱신 시점이 정해지지 않았다
- 근거 탐색: 04장 4.12 시간·상태 규칙 표, 4.11.2 수정 루프, 06장 6.2.3 취소 시 n_real 기준 차감
- 선택: S5 평가 뒤 수정 대상 후보가 없는 변형은 바로, 수정 대상이 있는 변형은 수정 루프 뒤에 selectVisible로 골라 INSERT한다(S7 비전은 기록 전용이라 기다리지 않음). 남은 변형은 S8에서 폴백. INSERT와 같은 트랜잭션에서 n_real·n_fallback을 1 올린다. 노출 쌍 분리 검사(D < 0.15 교체)는 아직 없어 점진 노출과 충돌하지 않는다(생기면 교체 대상은 마지막 변형에서만 판정해야 함)
- 영향 범위: apps/worker/src/jobs/generation.ts, tests/worker/progressive.test.ts
- 되돌리기 비용: 낮음

## ASM-129 · M5 · gap · 2026-12-01T18:39Z
- 질문: MockupCard.previewUrl 발급과 preview 호스트(같은 배포, Host 분기) 라우트의 연결 방식, 후보 렌더 입력(명세는 후보 행에 없음)이 정해지지 않았다
- 근거 탐색: 06장 6.1 표 preview 호스트 행, 6.4.3 GenerationView(previewUrl 15분), 6.11.4, 0004 DDL(candidates.tokens·layout_tree, generation_jobs.design_spec)
- 선택: web Deps.preview = {PREVIEW_ORIGIN, PREVIEW_SIGNING_SECRET}이 있으면 GET /api/generations/:id 카드에 후보 서명 URL(vp 1280, TTL 600s)을 넣는다(없으면 ""). ETag는 그대로(URL 재발급만으로 200을 만들지 않음). Next 라우트 /render/[kind]/[id]는 요청 Host = PREVIEW_ORIGIN Host일 때만 handlePreview, 아니면 404. 후보 렌더 입력 = generation_jobs.design_spec[variant] + 후보 tokens + 후보 layout_tree. native에서 3001 포트 기동(같은 앱 2번째 프로세스)·preview 오리진의 /assets·/fonts 서빙·S08 iframe 표시는 다음 단위
- 영향 범위: apps/web/src/lib/preview.ts·server/{api,generations,next,preview-host}.ts·app/render/[kind]/[id]/route.ts, apps/web package.json·tsconfig(design-spec 의존), tests/worker/progressive.test.ts
- 되돌리기 비용: 낮음

## ASM-130 · M5 · gap · 2026-12-01T18:47Z
- 질문: 9.6.2 low_score는 "fixtures/llm/low-score-trees/의 고정 트리, 72개 명세 조합 모두 H < 80"인데, 렌더 측정 없는 워커 조화 점수는 토큰 항목이 만점이라 트리만으로 깎을 수 있는 폭이 H12 리듬 8점뿐이고(H ≥ 92), 고정 파일 트리는 명세마다 다른 허용 variant를 맞출 수 없다. 또 장애 시나리오는 initial에만 적용돼 수리 호출이 정상 트리로 돌아온다(07 TC-R-14 "재생성 1회 → 여전히 미달"과 충돌)
- 근거 탐색: 09장 9.6.2 Mock 합성 규칙·장애 표, 03장 3.14.4 CF-12, data/taxonomy/harmony.json(H10 capWithConflict 79), scoring harmony.ts, 07장 TC-R-14
- 선택: 파일 대신 결정론 변형으로 만든다 — gen_layout 출력의 hero를 hero.centered로, eyebrow를 덱 hero.eyebrow#0으로 두고 gen_copy는 eyebrow[0] = "신규 오픈 소식" → CF-12 상충으로 H ≤ 79. low_score는 Mock 안에서 재호출에도 유지(sticky 취급). 72조합 검사는 tests/worker/low-score.test.ts(buildFallback 명세 × 변형 트리)로 둔다. 제품 결정 아님(Mock 동작)
- 영향 범위: packages/llm/src/mock.ts, tests/worker/low-score.test.ts
- 되돌리기 비용: 낮음

## ASM-131 · M5 · gap · 2026-12-01T18:54Z
- 질문: 4.11.2 카피 패치의 발동 조건·패치 범위(덱 전체 vs 위반 키)·위반 키 판정 방법이 정해지지 않았다. 덱 전체를 바꾸면 lint_error의 eyebrow "✨ New"(AIL-10)까지 지워져 07 TC-R-06(폴백 기대)과 어긋난다
- 근거 탐색: 04장 4.11.2 마지막 항목, AC-04-23(카피 패치 잡당 ≤ 1), 07장 TC-R-06, linter AIL-13·14·19·21·23
- 선택: S5 뒤 노출 불가 후보 중 카피 원인 규칙(AIL-13·14·19·21·23) 위반이 있고 덱 출처가 llm이면 gen_copy repair_quality 1회. 위반 덱 옵션 = 옵션 텍스트를 단계 C로 린트해 13·21·23에 걸리는 것 + (19 위반 시) 권유형 종결 옵션 + (14 위반 시) hero.headline·hero.sub. 그 옵션만 패치 값으로 바꾸고, 여전히 위반이면 같은 키의 깨끗한 다른 옵션 → 없으면 템플릿 덱(copy_templates) 값. 그 뒤 모든 후보 재병합·재검사(행 갱신). SLO 이후·템플릿 덱이면 생략
- 영향 범위: apps/worker/src/jobs/generation.ts, tests/worker/copy-patch.test.ts
- 되돌리기 비용: 낮음

## ASM-132 · M5 · gap · 2026-12-01T19:08Z
- 질문: qa:trace는 같은 AC의 매핑 줄을 합쳐 "배정 위치 안 매핑이 하나라도 유효하면 PASS"로 판정해, M5에서 AC-06-09를 m5에 매핑한 뒤 M0 수용 테스트 AC-07-23 ②(tests/unit 매핑 추가 → FAIL 기대)가 깨졌다
- 근거 탐색: 07장 AC-07-23 ②("M5 배정 AC는 tests/acceptance/m5/ 매핑만 PASS"), scripts/qa/trace.ts readTrace·trace
- 선택: 배정 위치 밖 매핑 항목이 하나라도 있으면 FAIL(사유에 밖 항목 표시). 현재 traceability는 ≤M5 268/268 그대로 PASS
- 영향 범위: scripts/qa/trace.ts
- 되돌리기 비용: 낮음

## ASM-132 철회 · 2026-12-01T19:42Z
- scripts/qa/trace.ts는 잠금 파일이라 수정을 되돌렸다(BLK-030, HALT). 수정안은 wip/blocked-qa-trace

## ASM-133 · M5 · gap · 2026-12-03T12:40Z
- 질문: preview 오리진의 `/assets/*`·`/fonts/*` 서빙 방식과 페이지 서브셋 woff2를 언제 만들지 정해지지 않았다(ASM-129 이월)
- 근거 탐색: 06장 6.11.4(/assets 응답 헤더 ACAO *·immutable, sandbox opaque origin), 6.8.3(글꼴 /fonts/), 03장 3.7.5 서브셋, worker 하네스(요청 시 materializeFonts)
- 선택: Next 라우트 `/assets/images/[...path]`(= data/images)·`/fonts/[...path]`(= `tmpdir()/tastefit-web-fonts`)를 두 호스트 공통으로 둔다(헤더: ACAO *·`public, max-age=31536000, immutable`·nosniff·CORP cross-origin, 폰트도 같은 규칙). 경로 탈출·숨김 파일·알 수 없는 확장자 = 404. 서브셋은 미리보기 렌더 때(handlePreview onFonts) 빠진 것만 materializeFonts로 만든다(같은 파일 이름 = 같은 글자 집합). `@tastefit/assets`는 import.meta.url로 py를 찾으므로 next `serverExternalPackages`. 편집 미리보기(WEB_ORIGIN srcdoc) 폰트 준비는 M6
- 영향 범위: apps/web/src/server/{static-assets,preview-host,next}.ts·lib/preview.ts·app/{assets/images,fonts}/[...path]/route.ts, next.config.mjs, web package.json·tsconfig(assets 의존, 9.1.3 허용)
- 되돌리기 비용: 낮음

## ASM-134 · M5 · gap · 2026-12-03T13:20Z
- 질문: 9.6.2 효과표의 "standardTree 문맥"이 모든 block을 담지 않는다(standardTree 24개에 showcase·stats·process·pricing 없음), Δ의 기준점이 정해지지 않았다
- 근거 탐색: 09장 9.6.2 수리 규칙·효과표 줄, Mock 수리 규칙(섹션 variant만 교체), fixtures/layouts 31(패턴 1~4 전부, standardTree와 같은 resolve 경로 fixturePage)
- 선택: 문맥 = fixtures/layouts 이름 순으로 그 block이 처음 나오는 섹션(fixturePage = standardTree 명세 + resolveTree). 그 섹션 variant만 바꿔 1280에서 extractL1, Δ = L1(바꾼 것) − L1(원래)(원래 variant는 0). nav·footer는 Mock 수리 대상이 아니라 제외. 어떤 생성기에도 없는 pricing은 skipped(no_context). 소수 4자리, `--check`로 2회 바이트 동일 확인
- 영향 범위: scripts/data/mock-effects.ts, package.json `mock:effects`, fixtures/llm/mock-variant-effects.json
- 되돌리기 비용: 낮음

## ASM-135 · M5 · gap · 2026-12-03T13:45Z
- 질문: 9.6.2 mixed@2 "expression을 낮추는 variant"의 적용 범위와, 수리 피드백 axis_gaps를 워커가 어디서 받는지 정해지지 않았다(워커는 빈 배열을 보냄)
- 근거 탐색: 09장 9.6.2(mixed·수리 규칙), 04장 4.11.2 피드백 형식·axis_gaps(reliable 상위 3·≥0.10, config/axis_hints.json), 4.8 같은 변형 두 후보 hero 차이
- 선택: Mock `pickByEffect(sections, lc, axis, dir)` = 허용 목록 중 dir·Δ(axis) 최대(동점 = 현재 값). mixed@2 = hero 외 섹션에 expression −1(hero는 4.8 차이 유지). 수리 호출은 axis_gaps 중 첫 레이아웃 축(expression·density) 방향으로 적용. 워커는 evaluateCandidate의 tasteMatch axisGaps를 후보에 보관해 `{axis, target, actual, hint}`(소수 2자리, hint = axis_hints `<axis>:up|down`)로 보낸다
- 영향 범위: packages/llm/src/mock.ts(+mock-effects.test), apps/worker/src/quality/evaluate.ts(EvaluateResult.axisGaps), apps/worker/src/jobs/generation.ts
- 되돌리기 비용: 낮음

## ASM-136 · M5 · gap · 2026-12-03T16:05Z
- 질문: 4.8 "같은 변형 두 후보 hero 다름"은 그 변형의 hero_variants가 1종이면 충족 불가이고, 잡 단위 조건(hero 종류 ≥ 3)은 어느 후보를 재호출할지·무엇으로 바꿀지 정해지지 않았다. Mock ok는 이 조건을 자주 어겨(v_true·v_fit·v_bal이 용도 표준 hero 2종만 씀) AC-06-56(gen_layout 6)과 어긋났다
- 근거 탐색: 04장 4.8 다양성 표(종류 조건의 "허용 목록이 3종 미만이면 허용 목록 전체"), 4.2.2 hero_variants(v_fit = 용도 표준 2종), 4.11.2 피드백 예(fix_hint가 구체 값 지목), 09장 9.6.2 ok 보장
- 선택: ① DIV-HERO는 뒤 후보 허용 hero가 2종 이상일 때만, fix_hint에 다른 허용 값을 적는다 ② DIV-HERO-KINDS 대상 = 뒤쪽부터, 같은 hero를 다른 후보도 쓰고 자기 허용 목록에 아직 안 쓴 값이 있는 후보, fix_hint에 그 값(DIV-HERO 힌트로 생길 값은 미리 셈) ③ Mock 수리는 fix_hint가 허용 값을 지목하면 그 값, 아니면 다음 값 ④ Mock v_true 슬롯 1은 용도 표준 밖 hero를 먼저 고른다(ok 6잡 연속 diversity 0, mixed diversity = 후보 1만)
- 영향 범위: packages/pipeline/src/diversity.ts(+test), apps/worker/src/jobs/generation.ts(SeqInfo.allowedHeroes), packages/llm/src/mock.ts
- 되돌리기 비용: 낮음

## ASM-137 · M5 · gap · 2026-12-03T16:45Z
- 질문: 워커가 S7 비전 채점을 수정 루프·노출 뒤에 두어, 06장 6.9.4 ⑦ cost_ramp 기대 순서(judge_vision 6 skip_vision → repair ok → repair skip_repair)와 어긋난다. 비전 채점과 수정 루프의 선후가 4.1 표에 명시되지 않았다
- 근거 탐색: 04장 4.1 phase 순서(`scoring`(H·TM·가드·S7) → `repairing`(S6)), 4.17 시간표(S7 병렬·기록 전용), 06장 6.2.3 시퀀스, AC-06-61, ASM-128(점진 노출)
- 선택: 수정 대상 계산·수정 없는 변형 점진 노출 뒤, 수정 호출 전에 S7을 순차 실행(수리 전 후보 쌍 기준). 예산 생략 순서가 결정론이 되도록 병렬로 돌리지 않는다. 비전은 기록 전용이라 선택·노출 결과는 그대로
- 영향 범위: apps/worker/src/jobs/generation.ts
- 되돌리기 비용: 낮음

## ASM-138 · M6 · gap · 2026-12-03T19:55Z
- 질문: 01장 1.8.6은 EditState를 "스텝 위치·후보 선택·섹션 순서/숨김·텍스트 수정 + ops"로만 적고 필드 모양이 없다(06장 6.2 zod 원본이라고만 함)
- 근거 탐색: 01장 1.8.6 EditOp, 04장 4.15.1 컨트롤 범위·반영 경로, 4.15.3, 06장 mockup_versions·6.4.3 버전 라우트, AC-04-31
- 선택: `{l2: 4.15.1 L2 경로 6개 → enum·ID·정수(scale_ratio는 문자열 enum), sections: {order, hidden, variants}, texts·images: 'slots.<섹션>.<슬롯>[.<i>]' → 값, ops ≤ 50}`. v1 대비 적용값만 담고 비면 v1 그대로. trigger → change_source 매핑(autosave→edit_autosave 등)
- 영향 범위: packages/api-contract/src/edit.ts(+test), M6 버전 API·편집 화면·수용 테스트
- 되돌리기 비용: 중간(저장된 edit_state 모양)

## ASM-139 · M6 · gap · 2026-12-03T20:05Z
- 질문: M6 버전 수용 테스트에 필요한 세 가지가 장에 없다 ① AC-04-32 "API 우회" 입력이 무엇인지(팔레트는 전부 사전 AA 통과) ② AC-01-53·04-33·06-41의 "넘침 픽스처" 내용 ③ 버전 render 잡의 워커 진입점 이름
- 근거 탐색: 04장 4.15.1·4.15.2, 06장 6.4.3·D-0623, 07장 TC-D-02·04·06, 01장 1.8.6, 9.4.8 ②
- 선택: ① 클라이언트가 비활성으로 막는 4.15.1 선택지 밖 값(다른 유형 팔레트)을 API로 보내면 422 `EDIT_GATE_FAILED`(failed는 `GATE_FAILED:G-xx` 형식만 검사) + 편집 텍스트 슬롯 피싱 문구 → `GATE_FAILED:G-13` ② hero 헤드라인(maxLength 24)을 끊김 없는 라틴 24자로 채운 EditState → 렌더 게이트 failed ③ `apps/worker/src/jobs/version-gate.ts`의 `runVersionGateJob({db}, versionId)`. 노출 시안이 0이면(BLK-008) 테스트가 ok 잡 후보로 mockups 행을 픽스처로 만든다(생성 게이트 판정은 바꾸지 않음)
- 영향 범위: tests/acceptance/m6/versions.test.ts, M6 버전 API·워커
- 되돌리기 비용: 낮음

## ASM-140 · M6 · gap · 2026-12-03T19:55Z
- 질문: 저장 게이트(D-0623: G-01·02·03·09·10·12)를 렌더 없이 어떻게 판정하나 — 범위 밖 값의 게이트 ID, 토큰 대비 쌍, 렌더러가 그리는 nav 워드마크의 G-10
- 근거 탐색: 04장 4.15.1·4.15.2, 06장 6.4.3 버전 저장 처리·EDIT_GATE_FAILED 상세, 03장 3.1.3, design-spec inFeasible·editChoices(AC-03-43)
- 선택: ① L2 편집값은 v1 명세 l2에 덮어 `inFeasible`(프리셋 허용·상충·용도 금지)로 검사, 밖이면 `GATE_FAILED:G-12` ② 통과하면 deriveTokens(브랜드 색 포함)로 전체 토큰 재생성, fg/bg·fg/surface·fg-muted/bg·on-primary/primary·fg-inverse/surface-inverse < contrastBodyMin이면 G-02 ③ 트리 경로 없음·고정 섹션 숨김·첫 섹션 이동은 G-01, 이어 G-01·G-09(treeLint)·G-10(hero·footer 트리 텍스트, nav는 렌더러 워드마크 = 브랜드명) ④ 편집된 텍스트만 judgeAbuse → G-13 ⑤ mockup_edit 이벤트는 저장 1회당 최근 op 10개(auto_fix·reset 제외). v1 게이트 상태: 노출 후보(eligible)·폴백은 passed, 그 밖(픽스처)은 pending
- 영향 범위: apps/web/src/server/mockups.ts
- 되돌리기 비용: 낮음

## ASM-141 · M6 · gap · 2026-12-03T20:15Z
- 질문: 8.4.1 자산 레지스트리(packages/assets/registry.json) temp를 무엇으로 채우나, asset_id 형식은
- 근거 탐색: 08장 8.4.1·8.4.4, 09장 9.2(tmp_ 접두사·S-10 temp 규칙·Noto CJK temp 항목), 03장 3.9(BLK-011 임시 아이콘)
- 선택: `pnpm assets:registry`가 B6·B8 temp 묶음에서 결정적으로 생성(226건). id = `tmp_font:<code>`·manifest id(`tmp_img:…`)·`tmp_icon-set:<set>`·`tmp_code-lib:<name>`. 임시 아이콘 도형은 자체 생성이라 `LicenseRef-TasteFit-Generated`(meta.intendedLicense MIT). temp 대체 원본 Noto Sans/Serif/Sans Mono CJK KR(OFL) 등록. mono 대체는 DejaVu Sans Mono(Bitstream Vera, 허용 목록 밖)에서 Noto Sans Mono CJK KR로 바꿈(subset_fonts.py). 라이선스 전문은 SPDX 데이터(spdx-license-list@6.12.0)에서 옮김, author는 "미확인(temp)"
- 영향 범위: packages/assets/{registry.json,licenses/,src/registry.ts}, scripts/data/{build-asset-registry,assets-verify}.ts
- 되돌리기 비용: 낮음

## ASM-142 · M6 · conflict · 2026-12-03T20:22Z
- 질문: 내보내기 zip을 무엇으로 만드나 — 허용 목록(dependency-allowlist)의 jszip을 설치하면 guard:deps(잠금)가 jszip `(MIT OR GPL-3.0-or-later)`·pako `(MIT AND Zlib)`를 허용 밖으로 FAIL
- 근거 탐색: docs/dependency-allowlist.md(jszip 이중 라이선스 MIT로 사용), 09장 F12, 06장 6.4.3 내보내기 잡, 04장 4.16
- 선택: 의존성 없이 node:zlib(deflateRaw·crc32)로 결정적 zip 쓰기·읽기(packages/exporter/src/zip.ts, 경로 정렬·1980-01-01 고정 시각). jszip은 추가하지 않음. 함께: html_zip 조립(buildExport: <style>→styles.css, 자산 상대 경로, Credits 주석, 공통 파일·licenses/, E-01 외부 참조 검사). E-13(zip ≤15MB)은 thresholds 키가 없어 보류(BLK-003류)
- 영향 범위: packages/exporter/src/{zip,package,licenses}.ts
- 되돌리기 비용: 낮음(사람이 guard 라이선스 규칙을 고치면 jszip으로 교체 가능)

## ASM-143 · M6 · gap · 2026-12-03T20:30Z
- 질문: 8.4.4 `used_assets` 매니페스트를 어디에 두나(06장 mockup_versions DDL에 컬럼 없음), LICENSES.md 표에서 asset_id를 어떻게 읽나(AC-08-18), 내보내기 수용 테스트의 게이트 통과 버전은
- 근거 탐색: 08장 8.4.4·AC-08-18, 06장 mockup_versions·exports DDL·6.4.3 내보내기 잡, 07장 TC-X-05, BLK-008
- 선택: ① used_assets는 내보내기 잡이 그 버전 컴파일 결과(폰트 계획·data-icon-set·이미지)에서 만들고 저장하지 않는다. temp 폰트는 선언 서체 + 실제 바이트 원본(Noto CJK)을 함께 넣는다 ② LICENSES.md 표에 `asset_id` 열(구분 다음) 추가 ③ html_zip code_libs = [](렌더러 CSS는 tailwind 빌드 산출이 아님), react_zip = next·react·tailwindcss, dtcg_json = 없음 ④ 수용 테스트는 v1 gate_status를 service 연결로 passed로 둔 픽스처(게이트 판정은 versions.test 소관, G-08 BLK-008)와 자산을 뺀 레지스트리 주입으로 AC-08-19 검사. 사진이 그려지는 시안이 필요해 골든 GS-22(T8) 취향을 beforeGenerate로 주입(ASM-116 방식) ⑤ styleguide.html E-14: 팔레트 HEX(bg·surface·fg·primary·accent)·페어링·radius 계열을 data-* 속성으로 표기해 같은 zip tokens.json과 대조, 대비 쌍은 저장 게이트 쌍(ASM-140)
- 영향 범위: packages/exporter/src/licenses.ts, tests/acceptance/m6/exports.test.ts, apps/worker/src/jobs/export.ts(예정)
- 되돌리기 비용: 낮음

## ASM-144 · M6 · gap · 2026-12-03T20:45Z
- 질문: 워커 내보내기 잡의 파일명 슬러그·서버 이벤트 anon_id·styleguide 범위
- 근거 탐색: 04장 4.16.1(파일명), 06장 스토리지 표 exports(`<owner_id>/<export_id>.zip`), 00장 8.2 events(anon_id not null), 08장 8.4.4
- 선택: ① 객체 경로는 `<owner_id>/<export_id>.zip`, 파일명 `<brand-slug>-<variant>-v<N>-<format>.zip`은 zip 메타(다운로드 이름)용. 슬러그 = 브랜드명 ASCII 영숫자·하이픈, 비면 `mockup-<id 앞 8자>` ② 워커 서버 이벤트(export_complete·export_failed·mockup_adopted)의 anon_id = 사용자 최근 identity_links.anon_id, 없으면 user_id 문자열, device desktop ③ styleguide.html 1차는 tokens 색 칩·HEX·타입·radius·space 표(대비 쌍·컴포넌트 샘플은 M6-02d) ④ mark_adopted는 같은 트랜잭션의 조건부 UPDATE(6.3.4 동작)
- 영향 범위: apps/worker/src/jobs/export.ts, packages/exporter/src/styleguide.ts, apps/web/src/server/exports.ts(downloadUrl 5분 서명)
- 되돌리기 비용: 낮음

## ASM-145 · M6 · gap · 2026-12-03T21:05Z
- 질문: react_zip의 블록 TSX 판(`packages/blocks/<block>/<variant>.tsx`, 사람 작성)이 없을 때 무엇으로 만드나
- 근거 탐색: 04장 4.16.1 생성 방법·파일 트리, 4.16.2 E-08, 07장 TC-X-02, docs/dependency-allowlist.md
- 선택: temp로 컴파일러 HTML을 JSX로 옮긴다(packages/exporter/src/react.ts: 속성명 변환·숫자 속성·중괄호 이스케이프·textarea defaultValue). `<section data-block data-variant>`마다 `components/sections/<Block><Variant>.tsx`(같은 이름은 번호), 나머지 골격은 app/page.tsx, html 속성·metadata.generator는 app/layout.tsx, CSS는 globals.css(`@import "tailwindcss"` + theme.css + 컴파일 CSS), 자산은 public/{fonts,images}. 템플릿 고정 파일은 packages/exporter/templates/react-tailwind(next 16.4.6·react 19.3.1·tailwindcss 4.3.5 고정, 빌드 도구 typescript·@types·eslint·eslint-config-next는 devDependencies). 2026-12-04 이 환경(npm 레지스트리 접속)에서 1회 `npm i && tsc --noEmit && next build && eslint .` 오류 0 확인(경고: no-img-element 4). 오프라인 캐시 빌드·픽셀 비교(E-02·E-08)는 야간 CI(needs_ci)
- 영향 범위: packages/exporter/{src/react.ts,templates/react-tailwind/}
- 되돌리기 비용: 중간(사람 TSX 판이 들어오면 react.ts를 그 판 조립으로 교체)

## ASM-146 · M6 · gap · 2026-12-03T21:55Z
- 질문: 공유 PATCH·DELETE·GET(06장 6.4.3)의 세부 — 레이트리밋 카운트 시점, ShareView 결과 부분집합, 배너 값
- 근거 탐색: 06장 6.4.3 공유 라우트·6.10.1(`view:min:ip:<hmac>` 120회/분)·AC-06-27, 08장 8.9.4 배너 문구, 00장 8.3 share_link_enable/disable·mockup_adopted
- 선택: ① 조회 한도는 별도 트랜잭션으로 먼저 센다(404·410 응답도 카운트, 롤백 방지) — 한도값은 quota.ts QUOTA_DEFAULTS.shareViewPerMinIp(6.10.1 표) ② 비공개 링크는 소유자 아닌 조회에 404(존재 은닉) ③ mockup ShareView = {previewUrl(서명 kind 'share', 미설정 시 ""), variant, banner(8.9.4 문구)} ④ result ShareView는 targetType·isOwner·surveyId(소유자)만, 공개용 ResultView 부분집합은 /r 화면 단위(BLK-023 관련)에서 채운다 ⑤ PATCH는 상태가 바뀔 때만 이벤트, 시안 공개 전환은 mark_adopted(share) 조건부 UPDATE
- 영향 범위: apps/web/src/server/{share,api,quota}.ts, packages/api-contract/src/{share,routes}.ts
- 되돌리기 비용: 낮음

## ASM-147 · M6 · gap · 2026-12-03T22:25Z
- 질문: 페이크 도어 `paywall_interest`(server 이벤트)를 어떤 경로로 기록하나 — 06장 API 표에 라우트가 없다
- 근거 탐색: 00장 9.6·8.3(paywall_view client·paywall_interest server), 01장 S14 `/pricing`, 06장 6.4.3(해당 라우트 없음)
- 선택: 새 /api 라우트를 만들지 않고(API 대조 6장 1:1 유지) `/pricing` 서버 액션 `registerInterest` → `paywallInterest()`가 같은 트랜잭션 서버 이벤트를 쓴다. 로그인 사용자는 계정 이메일로 알림(별도 저장 없음), 비로그인은 anon 이벤트 + "로그인하면 계정 이메일로 알려드려요" 안내. 마케팅 수신 동의 문서는 08장 동의 유형에 없어 받지 않는다(HUMAN_TODO 아님, 실제 발송은 P3). `paywall_view`는 클라이언트 `lib/track.ts`로 POST /api/events. 한도 도달 화면(placement quota_*) 연결은 S05·S06 화면 단위
- 영향 범위: apps/web/src/app/pricing/*, apps/web/src/server/events.ts, apps/web/src/lib/track.ts, copy/ko.ts(pricing.*)
- 되돌리기 비용: 낮음

## ASM-148 · M6 · conflict · 2026-12-03T21:45Z
- 질문: S09 편집 미리보기를 어디서 컴파일하나 — 01장 1.8.5·04장 4.15.1은 "브라우저에서 deriveTokens + isomorphic 컴파일러", 그러나 deriveTokens는 `@tastefit/config`(임계값 단일 원천, fs 읽기)에 묶여 있고 DesignData도 서버 파일이다. 선택지(4.15.1 "생성 시 고정")를 어디에 두나
- 근거 탐색: 01장 1.8.3~1.8.5, 04장 4.15.1·4.15.2, 06장 6.4.3(편집 선택지·미리보기 라우트 없음), 09장 9.5.6(임계값은 getThresholds만), ASM-147(새 /api 대신 서버 액션)
- 선택: ① 적용·판정 로직을 `server/edit.ts applyEdit` 하나로 모아 저장 게이트와 미리보기가 같은 함수를 쓴다(R-17 "같은 규칙" 보장) ② 미리보기는 `/edit/[mockupId]` 서버 액션이 applyEdit → compilePage → CSP meta(editCsp) → 조화 점수를 돌려주고, 브라우저는 srcdoc만 교체(postMessage 0, sandbox="", 스크립트 0 유지). LLM 호출 0. 서버 계산 p95는 단위 테스트에서 100ms 미만 확인, 최종 기준은 AC-01-36 e2e ③ 선택지(`edit-options.ts editOptions`)는 v1 명세·트리에서 결정적으로 계산(같은 입력 → 같은 선택지 = 고정). 서체 조합은 snapObjective J 증가량 오름차순 ≤4, 색 조합은 유형 팔레트 ≤3, 둘 다 inFeasible + 토큰 대비 AA 사전 통과. 섹션 variant 후보의 LT-05 비활성은 아직 미적용(저장 게이트 G-01이 막는다) ④ 목록 슬롯 텍스트: `{list:[…]}` 항목은 경로 `slots.<sec>.<slot>.<i>`(첫 줄)·`…<i>.sub`(둘째 줄)로 편집(SLOT_PATH 확장, `.sub`는 인덱스 뒤에서만 → hero `sub` 슬롯과 충돌 없음). 이미지 후보 태그 = 트리 슬롯 image.tag ⑤ AA 위반 auto_fix(텍스트 색 스냅)는 후보가 사전 통과라 발생 경로가 없어 미구현, 발생 시 조작 거부 + 01장 문구
- 영향 범위: apps/web/src/server/{edit,edit-options,mockups}.ts, packages/api-contract/src/edit.ts(SLOT_PATH)
- 되돌리기 비용: 중간(브라우저 컴파일로 바꾸려면 config 브라우저 진입점·DesignData 직렬화 필요)

## ASM-149 · M6 · gap · 2026-12-03T21:55Z
- 질문: undo 히스토리를 새로고침 뒤에도 유지하려면(01장 1.8.6, TC-N-06) 저장 EditState(값 + ops 최근 50)에서 어떻게 되살리나. `reset` op의 before는 연속값이 아닌 enum·ID·문자열만 담을 수 있어 전체 상태를 넣을 수 없다
- 근거 탐색: 01장 1.8.6 EditOp, 04장 4.15.3, 07장 TC-N-06
- 선택: 편집 상태를 "경로 → 값" 평면 맵(v1과 같은 값은 뺌)으로 들고, 복원 시 저장값에서 ops를 before로 거꾸로 풀어 base를 구한다. ops에 reset이 있으면 마지막 reset 뒤 op만 히스토리로 되살린다(그 전 상태는 저장값으로 알 수 없음 → reset 자체는 새로고침 뒤 undo 불가, 이전 저장본 복원으로 대체). reset op는 path "*", before·after "". 같은 값으로 바꾸는 조작은 op를 만들지 않는다. 이미지 교체 op 경로는 `slots.<sec>.<slot>`(kind candidate), 섹션 숨김·variant는 `sections[<id>].hidden|variant`, 순서는 `sections.order`
- 영향 범위: apps/web/src/lib/editor-state.ts
- 되돌리기 비용: 낮음

## ASM-150 · M6 · gap · 2026-12-03T22:20Z
- 질문: e2e/m6(S09~S13)의 편집 대상 시안을 어떻게 얻나 — 지금 환경은 G-08(axe 미실행, BLK-008)로 노출 시안이 0개일 수 있다
- 근거 탐색: BLOCKED BLK-008, tests/acceptance/m6/versions.test.ts(후보에서 mockups 행 생성), e2e/m5/helpers(userWithJob·waitDone)
- 선택: e2e/m6/helpers `editableMockup`이 화면으로 로그인·동의 + API로 생성 → 잡 종료 대기 → 시안 행이 없으면 후보(llm·schema_valid, slot 0·2·4)로 mockups 행을 서비스 연결로 만들고 그 후보를 eligible=true로 표시(노출 시안 흉내 → select v1 = passed)한 뒤 POST select. 편집기 검사(편집·저장·내보내기)는 생성 게이트와 독립이라 BLK-008 해소 전에도 돌릴 수 있게 한다. BLK-008이 풀려 노출 시안이 있으면 그 행을 그대로 쓴다. 편집 e2e는 로그인 세션을 한 컨텍스트로 유지(serial). 넘침 픽스처(AC-01-53, 사양에 정의 없음): hero 헤드라인 라틴 24자는 렌더러 `overflow-wrap:anywhere`로 줄바꿈되어 G-04를 만들지 못한다 → 줄바꿈 없는(nowrap) 푸터 워드마크에 브랜드명 + 끊김 없는 라틴 40자(375에서 가로 넘침, G-10 통과). AC-06-41(versions.test, 잠금 전 WIP)의 헤드라인 픽스처는 지금 G-08로만 failed가 되므로 01e 잠금 전에 같은 픽스처로 맞춘다
- 영향 범위: e2e/m6/*
- 되돌리기 비용: 낮음

## ASM-151 · M6 · gap · 2026-12-03T23:05Z
- 질문: fs 드라이버(local)의 비공개 버킷 서명 URL(`/api/_storage/<bucket>/<path>?exp&sig`, 내보내기 `downloadUrl`)을 누가 응답하나 — 공개 버킷 라우트만 있어 다운로드가 404(취소)였다
- 근거 탐색: 06장 6.13.1 StoragePort(fs 서명 URL), packages/storage `verifyFsSignature`, 01장 1.9 ⑥
- 선택: `GET /api/_storage/<bucket>/<path>`가 LOCAL_JWT_SECRET로 서명·만료를 검사하고 객체를 `content-disposition: attachment`·no-store로 준다(APP_ENV=local·STORAGE_DRIVER=fs에서만 Deps.storageSecret 설정). supabase 드라이버는 자체 서명 URL이라 해당 없음(needs_ci)
- 영향 범위: apps/web/src/server/{api,next}.ts
- 되돌리기 비용: 낮음

## ASM-152 · M6 · gap · 2026-12-03T23:30Z
- 질문: S13 `/p/[shareId]`를 어떻게 그리나 — AC-01-43은 404·410 상태 코드를 요구하고(Next 페이지는 410을 못 낸다), 미리보기 호스트는 share 종류를 404로 막고 있었다. S11은 공유 링크 상태(공유 시점 버전 번호)를 어디서 읽나
- 근거 탐색: 01장 1.10.1·1.10.2, 06장 6.4.3(GET /api/share/:shareId ShareView.mockup.previewUrl), 6.11.4, 08장 8.9.4 배너
- 선택: ① `/p/[shareId]`는 라우트 핸들러가 스크립트 0 HTML(고정 배너·[신고] 링크·sandbox="" iframe(PREVIEW_ORIGIN 서명 URL)·[데스크톱][모바일] = ?vp 링크·CTA `/?ref=p`·noindex 메타+X-Robots-Tag·CSP frame-src=PREVIEW_ORIGIN)를 200/404/410/429로 돌려주고 `share_page_view`(server)를 남긴다. 문서는 폭 무관 HTML이라 서명 URL은 그대로 두고 iframe 폭만 바꾼다 ② 미리보기 호스트 `render/share/<id>` = 공개·숨김 아님 링크의 공유 시점 버전 tokens·layout_tree + 명세(L2는 edit_state.l2를 겹침) ③ S11 상태는 서버 액션 `shareStateAction`(링크·공개 여부·공유 버전 번호·현재 버전 번호). 처음 켜기 = pre_share 저장 → 게이트 판정 대기 → POST /api/share → PATCH isPublic. 새 링크 = DELETE 후 같은 순서 ④ 신고는 모달 대신 `/p/<id>/report` 링크(신고 화면·Turnstile은 S03 공개 보기와 같은 단위에서 구현, 아직 없음) ⑤ 누락돼 있던 Next 라우트 파일 `/api/share/[shareId]`(GET·PATCH·DELETE)·`/api/mockups/[id]/adoption-followup`(POST) 추가
- 영향 범위: apps/web/src/app/p/*, apps/web/src/app/edit/[mockupId]/share-modal.tsx, apps/web/src/server/{preview-host,editor}.ts, apps/web/src/lib/preview.ts, apps/web/src/app/api/{share/[shareId],mockups/[id]/adoption-followup}/route.ts
- 되돌리기 비용: 낮음

## ASM-153 · M6 · gap · 2026-12-03T23:55Z
- 질문: S12 `/me`의 프로젝트 카드에 시안 목록(다듬는 중·내보냄/공유함)·최근 잡이 필요한데 `GET /api/projects`(ProjectSummary)에는 시안이 없다
- 근거 탐색: 01장 1.11 표, 06장 6.4.3 ProjectSummary·MeView, ASM-147(새 /api 대신 화면 서버 조회)
- 선택: `/me`는 서버 컴포넌트가 `mePage()`(MeView + 소유 프로젝트 10개·각 시안 최대 3·진행 중/최근 잡)를 직접 조회해 그린다(새 /api 없음). 시안 썸네일 이미지·진단 결과 목록(`GET /api/surveys?mine=1`)·프로젝트 삭제·탈퇴는 이 단위 밖(다음 S12 단위). 재검사 배너·채택 후속 시트는 1.11대로(localStorage `tf_retest_dismissed_{resultId}`, sessionStorage 방문 플래그 `tf_followup_shown`, 시트 브랜드명은 GET /api/projects/:id title)
- 영향 범위: apps/web/src/app/me/*, apps/web/src/app/_components/followup-sheet.tsx, apps/web/src/server/me-page.ts
- 되돌리기 비용: 낮음

## ASM-154 · M6 · gap · 2026-12-04T00:15Z
- 질문: S08 "취향 그대로와 다른 점"은 `l2.plain.<key>.<value>`인데 `MockupCard.diffFromTrue`는 키 목록뿐(06장 DiffKey[])이라 값이 없다. 또 7키 중 pairing·palette·hero·signature는 enum이 아닌 ID라 쉬운 말 사전이 없다. 보정 칩 {축}·{방향} 문법
- 근거 탐색: 01장 1.7.1·1.15.3, 04장 4.4·S-32, 06장 6.4.3 MockupCard
- 선택: ① `/g/[jobId]` 서버 컴포넌트가 소유 잡의 변형별 diff 7키 값·유형 이름(`jobVariantPlain`)을 props로 넘긴다(API 계약은 그대로) ② 사전: radius_family·density는 값별 문구, depth는 shadow_level별(평평한 면·옅은 그림자·입체적인 그림자), pairing·palette·hero·signature는 "다른 서체 조합/다른 색 조합/다른 첫 화면 구성/다른 장식 요소" ③ 칩 문구는 `{축}을/를 {양 끝 라벨} 쪽으로`(받침으로 을/를, 축 이름·양 끝 = AXIS_POLES). 원문 표 문구와 문법만 다르다(정적 대조 대상 키 variant·drafts 아님) ④ S09 편집 허용 판정을 1.3.1 정의(`(pointer: fine)` 또는 `screen.width ≥ 768`, 마운트 1회)로 맞춤
- 영향 범위: apps/web/src/app/g/[jobId]/*, apps/web/src/server/generations.ts, apps/web/src/copy/ko.ts, apps/web/src/app/edit/[mockupId]/editor.tsx
- 되돌리기 비용: 낮음

## ASM-155 · M6 · gap · 2026-12-04T00:50Z
- 질문: AC-01-50 J1 이벤트 중 비어 있던 것 — `generate_complete`(서버)·`landing_view`·`result_view`·`login_prompt_view`·`mockup_view`(클라이언트)를 어디서 남기나. 첫 방문에서 landing_view와 세션 생성이 동시에 anon_id를 발급받으면 landing_view가 다른 익명 ID에 남는다
- 근거 탐색: 01장 1.16 이벤트 표, 00장 8.3 props, 06장 6.3.4 finish_generation_job
- 선택: ① generate_complete = `finishGenerationJob`이 상태 확정과 같은 트랜잭션에서 기록(n_shown = 시안 행 수, first_shown_ms = 첫 시안 행 − started_at, duration_ms = 종료 − queued_at, failed면 error_code). 워커 이벤트 함수는 `apps/worker/src/events.ts`로 옮겨 export·finish가 같이 쓴다 ② landing_view = S01 마운트 1회, [진단 시작]은 그 전송 응답(anon 쿠키 발급)을 기다린 뒤 세션 생성 ③ result_view = S03 결과 로드 1회(is_shared_view=false, 공개 보기는 /r 단위) ④ login_prompt_view trigger = next 경로(/brief → generate, /edit → save, /me → history, 그 밖 generate) ⑤ mockup_view = S08 미리보기에 처음 보인 변형마다 1회 ⑥ CSRF(6.4.1) 규약대로 S08 select·S11 DELETE도 JSON 본문으로 보냄
- 영향 범위: apps/worker/src/{events.ts,jobs/finish.ts,jobs/export.ts}, apps/web/src/lib/track.ts, apps/web/src/app/{start-button,login/login,d/[id]/result/result,g/[jobId]/gen}.tsx, share-modal.tsx
- 되돌리기 비용: 낮음

## ASM-156 · M6 · gap · 2026-12-04T01:25Z
- 질문: M6 화면 AC(e2e/m6)를 수용 테스트로 어떻게 묶고, AC-06-42(srcdoc 교체 → load, 구간 네트워크 0)의 "load"와 "캐시 적중"을 어떻게 판정하나. AC-00-09 핵심 12개 이벤트는 어디서 확인하나
- 근거 탐색: 06장 AC-06-42, 01장 1.8.5, 00장 AC-00-09, 01장 1.16 J1 표, ASM-113·115(m5 브리지)
- 선택: ① `tests/acceptance/m6/ui.test.ts` = m5 브리지와 같은 실행기(직렬 스펙은 "준비:" 테스트를 함께 grep) ② AC-06-42 표시 완료 = max(현재 표시 iframe이 지금 srcdoc으로 load된 시각, 그 iframe이 표시로 바뀐 시각) — 더블 버퍼가 이미 load된 iframe을 앞으로 바꾸면 load가 새로 나지 않기 때문. load는 document 캡처로 받는다 ③ 네트워크 = Chromium CDP requestWillBeSent 중 requestServedFromCache·fromDiskCache·fromPrefetchCache가 아닌 것 ④ AC-00-09 12개 ⊂ J1 14개 → j1.spec 한 번 실행으로 확인
- 결과(2026-12-04): AC-06-42 시간은 통과, 네트워크 0은 실패 — 미리보기를 서버 액션으로 계산(ASM-148)해 조작마다 POST /edit/<id> 1건. 01장 1.8.5·04장 4.15.1(브라우저 컴파일)대로 바꾸는 구현 단위를 M6에 추가(ASM-148 되돌리기)
- 영향 범위: tests/acceptance/m6/ui.test.ts, e2e/m6/edit.spec.ts·j1.spec.ts
- 되돌리기 비용: 낮음

## ASM-157 · M6 · gap · 2026-12-04T01:35Z
- 질문: AC-01-35·37·38·39를 무엇으로 판정하나 — 조작 시퀀스 생성기, "원본 해시", 속성 테스트 라이브러리(허용 목록에 fast-check 없음), "MockProvider 호출 카운터"
- 근거 탐색: 01장 1.8.3~1.8.6, 04장 4.15.1·4.15.3, 07장 TC-D-05, ASM-148·149, docs/dependency-allowlist.md
- 선택: ① 조작 = 편집기 선택지(editOptions, 비활성 스텝·숨김 불가 섹션 제외)에서 시드 고정 mulberry32로 뽑은 8종(step·서체·팔레트·순서·숨김·variant·텍스트·이미지), 유형 8 × 용도 3 순환 ② AC-01-37 원본 = stateKey(빈 편집) + applyEdit 결과 tokens·layout_tree JSON 동일. auto_fix는 발생 경로 없음(ASM-148 ⑤)이라 원인 op 묶음 취소는 단위 테스트(editor-state.test)만 ③ AC-01-38 = 1,000 시퀀스(길이 1~12) 적용 결과 G-02·G-12 위반 0, tokenContrast 0(라이브러리 없이 시드 PRNG) ④ AC-01-39 = llm_calls 행 수(게이트웨이가 모든 호출을 기록)가 선택·저장 5회·복원 동안 불변 + 편집 계산 모듈 4개의 import 그래프에 @tastefit/llm 0. 화면·서버 액션 파일은 공용 appDeps를 거쳐 모든 패키지에 정적으로 닿아 그래프 판정에서 뺀다
- 영향 범위: tests/acceptance/m6/editor.test.ts
- 되돌리기 비용: 낮음

## ASM-158 · M6 · gap · 2026-12-04T01:45Z
- 질문: AC-08-17(렌더 DOM 자산 ↔ 레지스트리)을 어느 게이트·함수로 판정하고, 메트릭 폴백 서체(`tf-fb-*`, src가 local()뿐)와 서체 파일 url은 어떻게 대응시키나. AC-08-22 RFN 검사 위치, AC-08-23 "어느 모드에서든 fail", AC-08-28 골든 실행 방식은
- 근거 탐색: 08장 8.3.2 G5(a)·8.4.1·AC-08-17·22·23·28, 04장 4.10.2 G-11("08장 8.3 G1·G2·G3·G5"), 04장 AIL-21, 03장 3.7.5 서브셋
- 선택: ① `@tastefit/assets domAssetViolations(dom, reg)` + `harness.domAssets(html, vw)`(computed font-family 전 요소, @font-face family·src, data-icon-set, img src·srcset, 스타일시트·인라인 CSS url()). 위반은 G-11 입력 `assets`로 넣어 `GATE_FAILED:G-11 G5 …`(하드 게이트, evaluate 1280 한 번) ② 예외 = CSS 일반 글꼴군, src가 전부 local()인 @font-face(사용자 기기 서체 참조, 파일을 싣지 않음 → 자산 아님) ③ `/fonts/<slug>-<weight>-<hash>.woff2` → `tf-<slug>` subsetFamily로 레지스트리 서체, `/assets/images/<rel>` → meta.path `data/images/<rel>`, 그 밖 경로는 위반 ④ RFN = 서브셋 스크립트(subset_fonts.py)가 face.reservedNames(레지스트리 B6 reservedFontName → [family])와 출력 family를 대소문자·공백·_- 무시로 비교해 같으면 종료 코드 4(캐시 파일이 있어도) ⑤ verifyStatus: verified_by≠temp-agent && verified_at=null이면 release 여부와 무관하게 fail ⑥ AC-08-28 = 골든 32 케이스를 각 1회(ok 시나리오, 케이스 brand·purpose, 취향 주입 없음 — 카피 사실성은 취향과 무관) 실행해 llm·schema_valid 후보 트리 전부의 copyOfTree를 검사. 숫자+단위 정규식은 장 문장(명·%·건·년 연속·위)에서 직접 쓰고(린터 AIL-21 파라미터와 독립), 후기 = proof 블록 목록 항목(.item)
- 영향 범위: packages/assets/src/{registry.ts,fonts-node.ts}, packages/assets/py/subset_fonts.py, packages/scoring/src/gate-fns.ts(G-11), apps/worker/src/{render/harness.ts,quality/evaluate.ts}, tests/acceptance/m6/assets.test.ts
- 되돌리기 비용: 낮음

## ASM-159 · M6 · conflict · 2026-12-04T02:20Z
- 질문: 01장 1.8.5(브라우저에서 deriveTokens + isomorphic 컴파일)를 어떻게 지키나 — deriveTokens·@tastefit/config(임계값)·taxonomy가 fs에 묶여 클라이언트 번들에 넣을 수 없다(ASM-148 서버 액션 → AC-06-42 네트워크 0 실패, ASM-156)
- 근거 탐색: 01장 1.8.5, 04장 4.15.1·4.15.2, 09장 9.5.6(임계값 단일 원천), renderer compile.ts(브라우저 안전, harness compileInBrowser AC-04-18a)
- 선택: ① 토큰 키트: 서버가 편집기 선택지 값마다 deriveTokens를 돌려 tokenSet 최상위 그룹별 의존 L2 키를 섭동으로 찾고, 그룹마다 의존 키 조합 전부의 값을 표로 만든다(`server/edit-kit.ts buildTokenKit`). 브라우저는 `lib/edit-kit.ts kitTokens`(import 0)로 병합 → deriveTokens와 바이트 동일(edit-kit.test: 8유형 허용 조합 전부). 키트 밖 조합이면 null → 서버 계산으로 대체 ② 대비 위반은 color 표 항목마다 미리 계산(G-02 같은 목록) ③ 임계값은 서버에서만 읽는다(키트에는 결과만) ④ 다음 단위: applyTree를 fs 없는 모듈로 옮기고 renderer `./compile` 서브패스로 브라우저 컴파일 → 미리보기 서버 액션 제거
- 영향 범위: apps/web/src/{lib/edit-kit.ts,server/edit-kit.ts}
- 되돌리기 비용: 낮음

## ASM-160 · M6 · conflict · 2026-12-04T03:20Z
- 질문: ASM-159 다음 단계 — 브라우저 컴파일을 어떻게 서버 미리보기와 같게 유지하고, 조화 점수·정적 게이트·서체 서브셋은 어디서 채우나
- 근거 탐색: 01장 1.8.5, 04장 4.9.1(isomorphic), 06장 AC-06-42(구간 네트워크 0, /fonts 캐시 적중), 06장 6.11.4 (b) CSP
- 선택: ① renderer `./browser` 서브패스(blocks 등록 + compilePageImpl + editCsp, node import 0). m2.ts는 editCsp를 재수출 ② `lib/edit-preview.ts clientPreview` = applyTree + kitTokens(l2 편집 없으면 v1 tokens, 서버 applyEdit와 같음) + compileEditPreview. 편집기 뷰가 CompileKit(v1 명세·트리·tokens·DataLike 필드만 줄인 데이터 ~90KB)을 싣는다 ③ 서버 previewEdit와 html 바이트 동일(edit-preview.test, 3유형×스타일·팔레트·서체·순서·숨김·텍스트·이미지) ④ 서체 서브셋: 키트 생성 때 v1과 "한 키만 바꾼" 조합의 계획을 ensureFonts로 미리 만들고 해시 목록을 싣는다. 계획 해시가 목록 밖(텍스트 편집 등)이면 그 조작만 서버 미리보기 ⑤ 조화 점수·G-01/09/10/13 배너는 1.5초 디바운스 서버 확인(previewAction)이 채우고, 서버가 대비 위반을 내면 이전 모델로 되돌린다. 여러 키를 바꾼 조합에서 G-12(선택지 밖)는 화면 선택지가 막으므로 브라우저는 키트 값을 보여 주고 서버 확인이 바로잡는다
- 영향 범위: packages/renderer/{src/browser.ts,src/m2.ts,package.json}, apps/web/src/{lib/edit-preview.ts,server/edit-kit.ts,server/editor.ts,app/edit/[mockupId]/editor.tsx}
- 되돌리기 비용: 낮음

## ASM-161 · M6 · gap · 2026-12-04T04:40Z
- 질문: AC-01-36(e2e/m6/edit.spec) "undo → 원본"의 원본을 goto 직후 표시 문서로 잡으면, 앞 테스트(TC-D-02)가 남긴 로컬 백업 복원(1.8.6 ①)이 브라우저 미리보기(ASM-160)로 즉시 반영돼 원본이 v1이 아니게 된다(서버 미리보기 때는 왕복 지연으로 우연히 v1을 잡았다)
- 근거 탐색: 01장 1.8.6(처음 상태로 = v1, 원본과 비교 = v1), e2e/m6/edit.spec AC-01-36
- 선택: 원본 = [원본과 비교]를 누르는 동안 측정 iframe 문서(v1). 판정(처음 상태로 → v1과 같음, 되돌리기 → 다름)·횟수·p95 상한은 그대로. 자체 잠금(01e) 전 수정
- 영향 범위: e2e/m6/edit.spec.ts
- 되돌리기 비용: 낮음

## ASM-162 · M6 · gap · 2026-12-04T05:05Z
- 질문: styleguide.html "사용 컴포넌트 variant×state 샘플"(04장 4.16.1 S-35)의 범위·표현 — 외부 참조 0·style 속성 0·axe 0을 지키면서 그 버전 토큰으로 그리려면
- 근거 탐색: 04장 4.16.1·E-14, 03장 3.5(components.json state), renderer gallery(AC-03-15 갤러리)
- 선택: ① 범위 = 상태가 있는 원자 컴포넌트 C01~C07 중 시안 html에 클래스로 쓰인 것, variant도 쓰인 것만(Button은 tf-button--<v>) × components.json state 전부 ② 렌더러 `renderUsedComponents`가 그 버전 명세로 갤러리 문서를 컴파일(서체 파일 제외, local() 대체 서체만) ③ styleguide는 그 문서를 `<iframe sandbox="" srcdoc>`로 싣고 케이스 목록(data-case)을 붙인다 ④ exports.test E-14에 버튼 variant별 5상태·절 존재 단언 추가(자체 잠금 전)
- 영향 범위: packages/renderer/src/m2.ts, packages/exporter/src/styleguide.ts, apps/worker/src/jobs/export.ts, tests/acceptance/m6/exports.test.ts
- 되돌리기 비용: 낮음

## ASM-163 · M6 · gap · 2026-12-04T05:40Z
- 질문: S09 "다른 문구" 덱 대안 카드(01장 1.8.4)의 대상·출처
- 근거 탐색: 01장 1.8.4 텍스트 행, 04장 CopyDeck(generation_jobs.copy_deck), design-spec resolveRef
- 선택: 대상 = 단일 문구 슬롯(copy·link.label, 목록 항목·.sub 제외). 출처 = 잡의 copy_deck에서 슬롯 deck_ref 키의 다른 옵션 문구(빈 값·중복·현재 옵션 제외, `deckAlternatives`). 칩을 누르면 입력 정지 대기 없이 text op 1개. 칩 묶음은 label 밖(라벨 안 대화형 요소 금지). 헤드라인 줄 예산(T-30 role_overrides)은 다음 단위
- 영향 범위: packages/design-spec/src/standard.ts, apps/web/src/server/{edit-options.ts,editor.ts}, apps/web/src/app/edit/[mockupId]/editor.tsx, e2e/m6/edit.spec.ts
- 되돌리기 비용: 낮음

## ASM-164 · M6 · conflict · 2026-12-04T06:20Z
- 질문: 01장 1.8.4 헤드라인 줄 예산(T-30) "role_overrides를 op에 함께 기록"을 EditState(.strict(), role_overrides 필드 없음, ASM-138)에서 어떻게 지키나 + 브라우저 미리보기에서 headlineBudget(design-spec standard.ts, node import)을 어떻게 쓰나
- 근거 탐색: 01장 1.8.4, 03장 3.8.1, 04장 4.5.2 role_overrides·AC-04-46 ④(클라이언트 = 서버 재컴파일)
- 선택: ① op에 따로 적지 않고 applyTree가 편집된 헤드라인 텍스트·그 상태 tokenSet·variant text_cols에서 결정론적으로 다시 계산(기본 단계 예산 안 → v1 값, 넘으면 LOWER_STEP 1단, 하향 뒤에도 넘치면 경고 {n}줄 — n = 처음 넘친 뷰포트(1280→375)의 ⌈글자/한 줄⌉). 저장 게이트·미리보기·브라우저가 같은 함수 ② design-spec에 `./headline` 서브패스(순수: TYPE_STEPS·expectedSizeImpl을 type-spec.ts로, 3.8.1 함수를 headline.ts로 옮기고 기존 경로는 재수출) ③ 경고는 입력란 아래 role=status, 저장은 막지 않음 ④ edit-preview.test에서 3유형 × 짧은·24자·아주 긴 제목의 html·경고가 브라우저 = 서버
- 영향 범위: packages/design-spec/src/{headline.ts,type-spec.ts,tokens.ts,standard.ts,package.json}, apps/web/src/{lib/edit-apply.ts,lib/edit-preview.ts,server/edit.ts,server/edit-options.ts,server/edit-kit.ts,app/edit/[mockupId]/editor.tsx,copy/ko.ts}
- 되돌리기 비용: 낮음

## ASM-165 · M6 · gap · 2026-12-04T05:45Z
- 질문: S03 결과 공유 보기 `/r/[shareId]`(ASM-100 ②가 M6로 미룸)와 ShareView.result 부분집합, 결과 공유의 소유자 판정, AC-01-59 ①
- 근거 탐색: 01장 1.5.2(보기 모드·⑨ retestHint 공개 숨김)·1.12, 06장 6.4.3 ShareView, 08장 8.9.4 noindex
- 선택: ① getShare 결과 공유에 `result` = publicResultView(유형·override·축·가이드·닮은 사이트·시즌, 평가·surveyId 없음) ② 소유자 = 귀속 계정(share.owner_user_id 또는 세션 user_id) 또는 anon_id 일치(share.owner_anon_id 또는 세션 anon_id) — 이전에는 계정만 봐서 익명 소유자가 공개 보기로 떨어졌다 ③ `/r/[shareId]` 페이지: 소유자면 기존 소유자 보기(Result) 그대로, 아니면 서버 렌더 공개 보기(주 CTA "나도 진단하기" → /?ref=r, 하단 신고 링크 /r/<id>/report는 M7 신고 화면과 함께), metadata robots + next.config X-Robots-Tag ④ 진단 완료 직후 자동 발급·/r 이동(1.5.1)은 M4 e2e 경로(/d/[id]/result, ASM-100 ②)를 바꾸므로 이번 단위에서 하지 않고 M7 이월 목록에 적는다
- 영향 범위: apps/web/src/{server/share.ts,server/survey.ts,app/r/[shareId]/page.tsx,copy/ko.ts}, apps/web/next.config.mjs, tests/acceptance/m6/{share.test.ts,ui.test.ts}, e2e/m6/me.spec.ts
- 되돌리기 비용: 낮음

## ASM-166 · M7 · gap+conflict · 2026-12-04T06:12Z
- 질문: native aal2 승격 경로(API 표에 MFA 라우트 없음), otplib(허용 목록 밖), aal1 관리자 화면 처리(06장 6.11.2 "/admin/mfa로 보낸다" ↔ 09장 9.4.9 ② "aal1 관리자 /admin → 404")
- 근거 탐색: 06장 6.5.4·6.11.2·6.13.1 AuthPort(enrollTotp·verifyTotp), 00장 AC-00-19, 09장 9.4.9 ②, docs/dependency-allowlist.md
- 선택: ① `POST /api/auth/mfa/enroll`(세션 필요, 관리자 후보 = role admin ∧ 요청 시점 ADMIN_EMAILS일 때만, 아니면 404) → 200 {secret(base32 ≥16자), otpauthUri}. 미검증 요소는 덮어쓰고, 검증된 요소가 있으면 404(재등록은 사람 운영 절차) ② `POST /api/auth/mfa/verify` {code} → 204 + aal2 세션 쿠키(새 sid), 틀린 코드·2스텝 이상 지난 코드·이미 쓴 스텝 재사용 → 400 VALIDATION_FAILED(새 오류 코드 없음). 후보가 아니면 404 ③ TOTP = RFC 6238 SHA-1·30초·6자리·±1 스텝, node:crypto로 구현(otplib는 허용 목록 밖이라 쓰지 않음), 시계는 Deps.now ④ 화면: 우선순위상 06장이 09장을 이기므로 관리자 후보의 aal1은 /admin/* → /admin/mfa, 후보가 아니면(익명·일반·ADMIN_EMAILS에서 빠짐) /admin/*·/admin/mfa 모두 404. API는 aal1이어도 404 ⑤ 관리자 API 404 본문은 일반 NOT_FOUND와 같다(admin·mfa·aal 단어 없음)
- 영향 범위: packages/auth, apps/web/src/server/{auth,api,admin}.ts, apps/web/src/app/admin/**, tests/acceptance/m7/admin.test.ts, e2e/m7/admin.spec.ts
- 되돌리기 비용: 중간

## ASM-167 · M7 · gap+conflict · 2026-12-04T06:12Z
- 질문: 6.10.1 레이트리밋 행을 M7에서 모두 켜면 잠긴 M4~M6 테스트(한 IP·한 익명에서 진단 20회/일·임시본 10회/시간 이상)가 깨진다. 무엇을 언제 세는가, 매직링크(서버 액션)는 IP를 어디서 받는가
- 근거 탐색: 06장 6.10.1 표·6.4.1, 07장 TC-E-07, 09장 9.4.9 ①, tests/acceptance/m5/brief.test.ts(같은 익명 임시본 10회 초과)
- 선택: ① `Deps.rateLimits?: boolean` — true일 때 M7 추가 행(생성 IP·진단 세션·응답·임시본·내려받기·프로젝트·버전·내보내기·공유·신고/문의/권리 요청·이벤트·매직링크)을 적용. 기존 2행(생성 계정 gen:min:u, 공유 조회 view:min:ip)은 지금처럼 항상 적용 ② 운영 조립(next.ts)은 `rateLimitsFor(APP_ENV)` = APP_ENV가 local이 아니면 true(production·staging·preview·test·미설정 모두 true). local 스택(dev·e2e, 단일 IP)만 false ③ 사용자·익명 키는 인증·익명 확인 직후, 소유·본문 검증 전에 센다(404·400도 1회. 열거 방지) ④ 신고·문의·권리 요청 세 창구는 rep:hour:a·rep:day:ip 키를 함께 쓴다 ⑤ 이벤트 120개/분은 이벤트 개수로 센다(1건 배치 120회 = 120개) ⑥ `requestMagicLink(d, input, {ip}?)` 셋째 인자로 클라이언트 IP(서버 액션은 headers()의 x-forwarded-for 첫 값), 없으면 0.0.0.0 ⑦ 429 본문 retryAfterS = Retry-After 헤더(정수 1..창 길이)
- 영향 범위: apps/web/src/server/{api,quota,auth,survey,brief,projects,editor,exports,share,events,next}.ts, apps/web/src/app/login/actions.ts, tests/acceptance/m7/ratelimit.test.ts
- 되돌리기 비용: 낮음

## ASM-168 · M7 · gap · 2026-12-04T06:16Z
- 질문: 보관 잡의 함수 계약(반환·규칙 주입·저장소 주입), 08장 8.7.7 표 중 06장 예시에 ID가 없는 행의 규칙 ID, CLI 명령
- 근거 탐색: 06장 6.6 보관 실행·AC-06-43·54, 6.2.5 retention 큐, 08장 8.7.7·AC-08-09·33, 기존 apps/worker/src/jobs/retention.ts(M5 brief_drafts만)
- 선택: ① `runRetention(db, {now?, storage?, rules?}) → {results: {rule, deleted, error?}[], failed: string[]}`. 규칙 실패는 throw하지 않고 failed에 담는다. 규칙마다 `admin_audit_logs(action='retention_sweep', target_type='retention', after={rule, deleted, error?})` 1행 ② `RETENTION_RULES`는 `apps/worker/src/retention/rules.ts`(06장 경로), 실행은 배열 순서(후보 삭제 → renders_orphan 순) ③ storage가 없으면 bucket 규칙은 error('storage 없음')로 failed에 든다(M5 호출 호환) ④ 06장 예시에 없는 8.7.7 행 ID: `llm_payloads_30d`(llm-payloads 객체, llm_calls.created_at), `exports_7d`(exports 버킷 객체, exports.created_at), `events_1y`(1년 지난 이벤트를 일 단위 집계 뒤 원본 삭제), `rights_closed_1y`·`reports_handled_1y`·`support_closed_1y`(P13), `account_inactive_1y`(D-0804 안내 메일 후 삭제, 메일·잡 연결은 M7-04) ⑤ `pnpm retention:sweep`(루트 스크립트): env DB·RETENTION_NOW(APP_ENV=local에서만, production 거부)·fs 저장소 기본 루트로 1회 실행, failed가 있으면 종료 코드 1
- 영향 범위: apps/worker/src/{jobs/retention.ts,retention/rules.ts}, package.json scripts, tests/acceptance/m7/retention.test.ts
- 되돌리기 비용: 낮음

## ASM-169 · M7 · gap · 2026-12-04T06:19Z
- 질문: account-delete 큐 투입(web은 pg-boss 금지, ASM-113 대체안), 페이로드 email_hash 계산 위치, 강제 실패 주입 방법, DELETE /api/me 즉시 처리 범위
- 근거 탐색: 06장 6.2.5 account-delete ⑤~⑦·대체안(행 + reconcile)·AC-06-53, 6.4.3 DELETE /api/me, 6.5.4 provision_user, 08장 AC-08-34, ASM-113·124
- 선택: ① 큐 원천 = `users.status='deleting'` 행(6.2.5 대체안과 같은 방식). `pendingAccountDeletes(db)`가 오래된 순 id를 주고 워커 루프가 폴링해 `runAccountDelete`를 부른다. 재시도 5회·지수 대기는 워커 루프가 관리, 5회 실패 시 A8 + `account_delete_failed` 감사 행 ② DELETE /api/me {confirm:'탈퇴'}(정확히 일치, 아니면 400 VALIDATION_FAILED) → 같은 요청 안에서 ①만 수행(status=deleting, adminSignOutAll, 소유 공유 비공개) 후 202. ⑤가 ①보다 먼저라는 규칙은 정지 상태를 status 덮기 전에 읽어야 하기 때문이므로, web이 ① 직전 정지 상태(gen_suspended/suspended)면 `suspend_source`를 그대로 두고 워커 ⑤가 `suspend_source`·삭제 전 status 대신 sanctions를 먼저 upsert한다(정지 계정은 web에서 ⑤를 먼저 실행) ③ email_hash·user_hash는 워커가 `CONSENT_HASH_KEY`(워커 env)로 auth.users.email·uid에서 계산한다. 키는 여전히 DB에 없다 ④ `runAccountDelete({db, storage, auth, consentHashKey, failAfter?}, uid) → {done, steps}`: steps = 이번 실행에서 수행한 단계(이미 끝난 단계는 건너뜀). `failAfter`는 테스트 전용 주입(그 단계 직후 1회 throw) ⑤ 단계 완료 기록은 `admin_audit_logs`가 아닌 상태 판정(행·객체 존재)으로 멱등 처리
- 영향 범위: apps/web/src/server/{me,api}.ts, apps/worker/src/jobs/account-delete.ts, apps/worker 루프, tests/acceptance/m7/account-delete.test.ts
- 되돌리기 비용: 중간

## ASM-170 · M7 · gap · 2026-12-04T06:23Z
- 질문: local Turnstile의 "검증 실패 토큰", 토큰 누락 시 400/403 순서, opt-out "접수 즉시 제외"(9.4.9 ⑤)의 구현 지점, ADM-07 opt-out 요청 모양, AC-00-21 웹훅 주입, "영업일", copyright 3건 판정 단위, 메일 템플릿 식별
- 근거 탐색: 06장 6.4.3(세 창구·verify·ADM-04/07/11)·6.13.1 TurnstilePort·AC-06-66, 00장 AC-00-21~23, 05장 5.13.3, 08장 8.1.6·AC-08-06, dev_mail_outbox(템플릿 열 없음)
- 선택: ① TURNSTILE_DRIVER=local은 토큰 없음·공백·`local-fail`을 실패로 본다(그 외 통과). 세 창구는 본문 스키마보다 먼저 토큰을 검사해 누락도 403 TURNSTILE_FAILED ② optout_domain 접수(POST /api/rights-requests, domain 있음) 즉시 `excluded_domains(domain, reason='optout', request_id)` 등록 → similar_site_candidates 뷰와 결과 표시 시점 재확인(5.13.3)으로 다음 요청부터 제외. 데이터 삭제는 관리자 처리 시 ③ ADM-07 `PATCH /api/admin/references/:id {status:'opted_out', rightsRequestId?}` → 5.13.3 삭제(행·캡처·특징·스크린샷 객체, 프리셋 needs_review)·excluded_domains 보장·요청 done+closed_at·감사 행 1(target_type='reference'). ADM-11 PATCH {status:'done'}이 optout_domain이면 같은 절차 ④ 알림 = `Deps.notify?(event)`(기본: ALERT_WEBHOOK_URL 있으면 POST, 없으면 생략). 문의 접수 1건 = notify 1회 ⑤ 영업일 = KST 월~금(공휴일 미반영, 사람 확인 HUMAN_TODO 후보). ADM-05 목록 항목에 `overdue` ⑥ copyright·trademark 자동 비공개는 서로 다른 ip_hmac 3개째(같은 IP 반복은 1로 셈) ⑦ 메일 식별: local 드라이버 subject 접두 `[<템플릿 id>] `(06장 6.4.3 메일 표 아래 문장). 같은 주소·템플릿 하루 1통(8.9.5, magic_link 제외)은 발송 생략으로 처리
- 영향 범위: apps/web/src/server/{share,support,admin}.ts, tests/acceptance/m7/{requests.test.ts,helpers.ts}
- 되돌리기 비용: 낮음

## ASM-171 · M7 · gap · 2026-12-04T06:25Z
- 질문: eval:golden CLI 인자(출력 경로·Mock 원가 픽스처), eval 잡의 귀속·지출 분리, 예산 중단 시 종료 코드, AC-06-64 ② release:check G2(M8 명령)의 최소 형태
- 근거 탐색: 07장 7.2.1·7.2.4·7.2.7, 06장 6.10.3(T-21)·AC-06-64, 09장 9.4.9 ⑥, BLK-028(mixed 4번 미구현)
- 선택: ① `pnpm eval:golden --mode mock|live [--smoke] [--scenario mixed] [--out <dir>(기본 eval/reports)] [--mock-cost-per-job <usd>(mock 전용, 잡 하나의 Mock 호출 원가 합이 이 값이 되게 호출마다 균등 배분)]` ② eval 잡은 시스템 eval 사용자(users 행 1개, is_internal=true)의 프로젝트로 돌리고 llm_calls.purpose='eval'로 기록해 spend_today(user_job)·사용자 한도에 넣지 않는다 ③ 매 LLM 호출 직전 spend_eval_run()+est > EVAL_RUN_BUDGET_USD면 즉시 중단, 리포트는 runsCompleted<runsPlanned·abortReason='EVAL_BUDGET_EXCEEDED'로 쓰고 종료 코드 1. 완주는 verdict와 무관하게 종료 코드 0(합격 판정은 release:check G2) ④ release:check는 M8 전체 구현 전에 `--stage G2 --golden-report <file>`만 먼저 둔다: runsCompleted<runsPlanned 또는 verdict.thresholds=FAIL이면 종료 코드 1 ⑤ 리포트 metrics.M3·M6은 {rate}(0~1), cases.runs.exposed.v는 5축 키
- 영향 범위: scripts/eval/golden.ts, scripts/release/check.ts, package.json scripts, tests/acceptance/m7/golden-eval.test.ts
- 되돌리기 비용: 낮음

## ASM-172 · M7 · gap · 2026-12-04T06:28Z
- 질문: verify:api-parity의 위치(scripts/verify는 잠금 경로)·출력 형식, 오류 코드의 copy/ko.ts 키 형식, 관리자 표의 "GET/PATCH …" 표기 해석
- 근거 탐색: 09장 9.4.9 ⑪·9.5 잠금 경로, 06장 6.4.2·6.4.3 관리자 표, 01장 1.12.2(기본 규칙 U-13), 기존 api-contract ROUTES(AC-06-08)·m4 contract.test
- 선택: ① `pnpm verify:api-parity` = `tsx scripts/data/api-parity.ts`(db:schema-parity와 같은 위치, 잠금 경로 scripts/verify 밖): FINAL 06장 6.4.3 엔드포인트(관리자 표의 GET/PATCH·말줄임 포함) ↔ ROUTES 응답 스키마 ↔ app/**/route.ts 메서드 대조, 결과 마지막 줄 `api-parity: 누락 0`(누락이 있으면 목록 + 종료 1) ② 관리자 "GET/PATCH /api/admin/references…"는 /api/admin/references 하나의 GET·PATCH로 읽고, 개별 대상 경로(:id)는 06장에 따로 적힌 것만 대조 ③ 오류 문구 키 = `KO["error.<CODE>"]`, 카탈로그 전 코드. 01장 1.12.2 표에 행이 없는 코드는 INTERNAL 행 문구와 같은 값(U-13 기본 규칙) ④ 요청 칸이 "—"가 아닌 POST·PATCH·PUT은 req 스키마 필수
- 영향 범위: scripts/data/api-parity.ts, package.json, packages/api-contract/src/routes.ts, apps/web/src/copy/ko.ts, tests/acceptance/m7/contracts.test.ts
- 되돌리기 비용: 낮음

## ASM-173 · M7 · gap · 2026-12-04T06:30Z
- 질문: 6.12.1 pino·6.12.2 Sentry가 허용 목록에 없음, 로그 수집(통합 테스트) 방법, 알림 중복 방지 키, 플래그 반영 지연, 관리자 변경 요청 모양(ADM-02·04·06·07·10)
- 근거 탐색: 06장 6.12.1~6.12.4·AC-06-07c·29~31, 00장 AC-00-18·20, 08장 AC-08-56, docs/dependency-allowlist.md, alert_state DDL(rule_id·last_fired_at·last_value)
- 선택: ① 의존성 없는 JSON 1줄 로거를 `@tastefit/config`에 둔다(`createLogger(service)`, `setLogSink(fn|null)` 테스트용, 기본 stdout). 6.12.1 공통 필드·리댁션 키·이메일/전화/IPv4 정규식 치환을 싱크 전에 적용. pino·Sentry는 쓰지 않고 SENTRY_DSN은 no-op(허용 목록 추가는 사람 결정, HUMAN_TODO) ② web handle()은 요청마다 1줄(requestId·route·status·durationMs·userHash), worker는 잡 시작·종료 줄(requestId=generation_jobs.request_id·jobId) ③ `runAlerts({db, notify, now}) → 보낸 알림[]`(apps/worker/src/jobs/alerts.ts). 중복 방지 키 = alert_state.rule_id: 규칙 단위는 'A5' 등, 잡 단위 A11은 'A11:<jobId>'(1회만), A1은 'A1:<임계>:<KST 날짜>' ④ feature_flags 읽기 캐시 TTL ≤ 60초(Deps.now 기준), 관리자 PATCH는 즉시 무효화 ⑤ 관리자 변경 본문: flags {key,value}, reports/:id {status}, users/:id {quotaDayOverride?,quotaMonthOverride?,status?,reason}, references/:id {status('approved'|'rejected'|'opted_out'), rightsRequestId?}, blocked-brands POST {name}·DELETE /:id(204). 생성은 before={}로 채운다(AC-00-20 "before/after 채움")
- 영향 범위: packages/config/src/log.ts, apps/web/src/server/{api,admin}.ts, apps/worker/src/jobs/{alerts,generation}.ts, tests/acceptance/m7/ops.test.ts
- 되돌리기 비용: 낮음

## ASM-174 · M7 · gap · 2026-12-04T06:33Z
- 질문: AC-08-31 페이로드 수집 지점, /api/me/export zip 파일 목록, 법적 문서 페이지 검사 방법·버전 표기, 처리방침 국외 이전 표 대조 방법, 프로젝트 삭제 즉시 잡(U-04)의 큐·증거 경로 확보 시점, 반복 기각 IP 판정
- 근거 탐색: 08장 8.7.5·8.7.9·8.11·AC-08-29~59, 06장 6.2.5 deleteOwnedRenders·6.4.3 me/export, ASM-124(행 삭제 뒤 versionId 소실), legal/*.md(임시 문안)
- 선택: ① `@tastefit/llm` `setPayloadSink(fn|null)`: 모든 모드의 LLM 요청 페이로드(마스킹 후 실제 전송 값)를 받는 훅. 기본은 worker가 llm-payloads 저장에 쓴다 ② export zip = account.json·diagnosis_results.json·projects.json(마스킹 브리프)·mockups.json·consents.json(+ 06장 표의 나머지) ③ `apps/web/scripts/render-page.ts <path>`: App Router 페이지를 서버 렌더한 HTML을 stdout으로(종료 코드 0=200) — 스냅샷·헤딩 검사용. 헤딩 원천 = FINAL 08장 8.11.2(15)·8.11.3·8.11.4(6)의 굵은 항목 ④ legal/*.md 첫머리에 `version: YYYY-MM-DD` 줄, consents.doc_version은 같은 형식 ⑤ 처리방침 국외 이전 표 행은 `data-processor="<processors.yaml id>"` 속성으로 표시하고 approved:true 집합과 같아야 한다 ⑥ impersonation·phishing 신고 접수 시 evidence.objectPaths = 공유 버전의 renders 경로(`renders/<owner>/<render_hash>/<vp>.webp`) ⑦ 프로젝트 삭제 즉시 잡 = `runProjectCleanup({db, storage})`(apps/worker/src/jobs/project-cleanup.ts, DB 폴링): objectPaths가 아직 renders/를 가리키는 open·hidden·actioned 신고의 증거를 abuse-evidence/<report_id>/로 복사·sha256 검증·경로 갱신 후, 참조가 사라진 해당 사용자의 렌더 객체를 deleteOwnedRenders로 삭제 ⑧ phishing 자동 비공개 예외: 같은 ip_hmac의 최근 7일 dismissed 신고 ≥4건이면 비공개하지 않고 open으로만 접수 ⑨ docs/compliance/auth-metadata.md(needs_ci gotrue-auth-tables 결과 칸) 신설
- 영향 범위: packages/llm, apps/web/{scripts/render-page.ts,src/server/{me,share}.ts,src/app/(legal)}, apps/worker/src/jobs/project-cleanup.ts, legal/*.md, docs/compliance/auth-metadata.md, tests/acceptance/m7/privacy.test.ts
- 되돌리기 비용: 중간

## ASM-175 · M7 · gap · 2026-12-04T06:35Z
- 질문: ingest CLI의 코드 위치·테스트 가능한 경계(목 네트워크), 결과 형태, 하위 페이지 상한 설정, compliance:check 버킷 검사 경계, 트렌드 모듈 위치
- 근거 탐색: 05장 5.2.3·5.4.1·5.4.2·AC-05-05~09·13, 06장 6.1(ingest CLI 배포 안 함)·6.11.6 이그레스 가드·6.6 버킷 공개 열, 08장 8.1.4·AC-08-01~08
- 선택: ① 위치 `apps/ingest`(배포 대상 아님, `pnpm ingest <add|capture|tag|quota|season-build>`) ② `capture(url, {db, net, now?, sleep?, pages?})` / `captureMany(urls, deps)`: 모든 HTTP(robots·tdmrep·문서·하위 리소스)는 NetPort `net(url, {method, headers})`로만 나간다. Playwright는 context.route로 NetPort에 위임(실 네트워크 0). CLI는 NetPort를 6.11.6 이그레스 가드가 붙은 실제 fetch로 조립 ③ 검사 순서: sources(url_pattern·status=active) → https/443 → excluded_domains → robots(TasteFitBot 그룹 우선, 5xx=robots_5xx, 404=허용) → tdmrep.json → 문서 1건(헤더·메타 noai/tdm 검사) → 캡처. 거부는 throw가 아니라 {status:'rejected', rejectReason}, 허용 목록·스킴 위반만 throw ④ 결과 `{status, rejectReason, tdmReserved, features(F 원시 특징, 거부 시 null), l1(5축), screenshots(저장한 장수)}` ⑤ 페이지 수: 기본 1(MVP), `pages` 인자는 상한 3으로 자른다 ⑥ 요청 간격은 주입 sleep/now로 측정(도메인당 문서 요청 ≥5,000ms) ⑦ `scripts/compliance/check.ts`의 `checkBuckets(buckets)`가 6.6 공개 열과 대조, CLI `pnpm compliance:check`는 StoragePort/공급자 목록으로 조립 ⑧ 트렌드 집계 모듈은 `apps/ingest/src/trend/`
- 영향 범위: apps/ingest/**, scripts/compliance/check.ts, package.json, tests/acceptance/m7/ingest.test.ts
- 되돌리기 비용: 중간

## ASM-176 · M7 · gap · 2026-12-04T06:37Z
- 질문: 금칙어 CI·오류 대조·마이그레이션 왕복·브라우저 버전·처리 흐름 대조의 명령 이름과 인자(장에 이름만 있거나 없음)
- 근거 탐색: 01장 1.12.2·1.13 MC-3/4/8·AC-01-49·60, 06장 6.15/AC-06-33·34·58, 08장 8.7.6 data-flows·processors, 07장 deferrable(needs_ci worker-image-build)
- 선택: ① `pnpm copy:lint [--file <ts>]`: MC-3·MC-4·MC-8 사전(01장 원문 줄에서 읽음) × copy/ko.ts + render-page로 렌더한 S01~S15 텍스트, 버튼 라벨 12자 초과 검사. 위반 시 규칙 ID와 함께 종료 1, 통과 시 화면 ID별 요약 ② `pnpm errors:map`: 6.4.2 코드 중 관리자 전용 제외 집합 ↔ 01장 1.12.2 행 + 기본 규칙, 마지막 줄 `대응 100%` ③ `pnpm db:migrate-check --base <git ref>`: 임시 DB에 base 시점 migrations 적용 → 이후 신규 migrations를 트랜잭션으로 적용(apply ok) → ROLLBACK(rollback ok) → 다시 적용(reapply ok). native에서 실행 가능한 형태(실제 Supabase 브랜치 검사는 CI) ④ `pnpm env:check-browsers [--expect-version x]`: package.json @playwright/test 정확 버전과 설치 Chromium 리비전(playwright-core browsers.json) 대조, 불일치 종료 1 ⑤ `pnpm compliance:flows [--flows f] [--processors f]`: 08장 8.7.6 표 ↔ legal/data-flows.yaml ↔ processors.yaml 대조 ⑥ AC-08-47 S03 공개 보기·S13(/p route)는 공용 Footer 사용, 검사는 render-page HTML의 footer 링크
- 영향 범위: scripts/{qa,data,env,compliance}/*, package.json, apps/web 공용 Footer, tests/acceptance/m7/release-prep.test.ts
- 되돌리기 비용: 낮음

## ASM-177 · M7 · gap · 2026-12-04T06:39Z
- 질문: eval:compare·eval:blind:score·eval:baseline의 인자·출력, AC-07-03(live)의 키 없는 검증 범위, 0단계 컴플라이언스 실패 시 동작
- 근거 탐색: 06장 6.15(출력 형식·AC-06-35·36), 07장 7.2.1·7.2.8·7.8.3·7.8.4·AC-07-03·09·15·26, 08장 8.8.1
- 선택: ① `pnpm eval:compare --baseline <파일|reportId> --candidate <파일|reportId> [--finalize --eval-set <id>]`: 6.15 JSON을 stdout 마지막 블록으로 출력, verdict REJECT면 종료 1. finalize는 eval_judgments(left_ref/right_ref = candidate/baseline, tie 제외)로 blind_wilson_lb 계산, 쌍 < 40이면 reasons에 blind_pairs ② 0단계 컴플라이언스: eval:golden·eval:compare가 시작 시 models.yaml(MODELS_CONFIG_PATH)의 공급자를 processors.yaml approved와 대조, 실패면 `REJECT(compliance)` 출력·종료 1·리포트·LLM 호출 0 ③ `pnpm eval:blind:score <evalSetId>` → JSON {protocol, n(tie 제외), ties, ratio, wilsonLow, wilsonHigh, pValue(00장 이항 검정), pass} ④ `pnpm eval:baseline --mode mock|live --cases <ids> [--fixture <이름>] --out <dir>`: Mock 픽스처 `baseline-external`(외부 URL·웹폰트 포함 고정 HTML)·`baseline-no-images`(이미지 0장), 산출물 `<case>.html`(정리본)·`report.json` {externalRequests, excluded, prompts[]} ⑤ AC-07-03은 같은 코드 경로를 mock smoke로 검증하고 live 실행은 키가 생긴 뒤 사람이 돌린다(HUMAN_TODO). CLI 요약 줄 `thresholds: X`·`regression: Y`·`failures: N`
- 영향 범위: scripts/eval/{compare,blind-score,baseline,golden}.ts, eval/blind/*, fixtures/llm, package.json, tests/acceptance/m7/{eval-tools,golden-eval}.test.ts
- 되돌리기 비용: 낮음

## ASM-178 · M7 · gap · 2026-12-04T06:41Z
- 질문: 00장 8.5 쿼리의 구현 형태(06장 6.12.3 "KPI는 8.5 쿼리를 뷰로"), 매개변수(:from·:to·:beta)가 있는 쿼리의 SQL 객체 이름, ADM-01 응답 모양, A1b·A2·A3 원천 함수
- 근거 탐색: 00장 6.1~6.5·8.5·AC-00-04·06·13, 06장 6.12.3, 07장 7.8(블라인드)
- 선택: ① 마이그레이션에 뷰 `ev`(8.5 공통 그대로) + 함수 `kpi_funnel(from, to, beta) → f1_start_rate·f2_complete_rate·f5_share_rate·f6_login_rate·f7_generate_rate`, `kpi_f3(from,to) → numeric`, `kpi_f4(from,to) → f4_top2·f4_mean`, `kpi_f8_f9(from,to) → f8·f9`, `kpi_quality(from,to) → q5_success·q6_full3·first_p50_ms·g5_fail·p50_ms·p95_ms·max_cost`, `kpi_wam() → week_kst·wam·wam_fallback`, `kpi_f11(now)`, `kpi_a5()`, `kpi_a7(from,to) → a7_interest`, `kpi_blind(protocol)`(eval_judgments 기반 A1b·A2·A3). 정의는 8.5 문장 그대로(security definer 아님, service만 EXECUTE) ② `GET /api/admin/metrics?from&to` → {daily[], weekly[], totals}: totals는 위 함수 값 합본, daily·weekly는 KST 일·ISO 주 구간마다 같은 키(wam 포함) ③ kpi_a5·kpi_blind 외 함수는 events·ev·identity_links·invite_redemptions만 읽는다(AC-00-04)
- 영향 범위: packages/db/supabase/migrations(신규), apps/web/src/server/admin.ts, tests/acceptance/m7/kpi.test.ts
- 되돌리기 비용: 낮음

## ASM-179 · M7 · gap · 2026-12-04T06:42Z
- 질문: AC-05-01·11·12a·16~18의 명령·리포트 형태, 사람 라벨이 없을 때의 시드, 임베딩 플래그 위치
- 근거 탐색: 05장 5.2.2·5.3·5.6·5.7.3·5.13.3·AC-05-01·11·12a·16~18, 09장 사람 데이터 묶음(temp 규칙), data/references/seed.json(temp, 쿼터 필드 없음)
- 선택: ① `pnpm ingest quota [--seed <file>]`(기본 data/references/seed.json): 5.2.2 차원별 판정 줄 + 마지막 `위반 0`/위반 목록(종료 1). 사람 라벨이 없으면 seed:temp가 쿼터를 만족하는 temp 시드(lang·era·theme·축별 사람 라벨 수준·sourceId·maker·builder·flags·phash1280·originalitySig 7속성 포함)를 만든다(provenance temp 유지) ② `pnpm ingest optout <domain>`: 5.13.3 표 실행(ADM-07·ADM-11 opt-out과 같은 함수) ③ `pnpm ingest tag --runs N --report <file>`: ref_tagger(LLM_MODE에 따름) 리포트 {stability:{stdevMean, unstableRate}, axes:[{axis, rhoVision, rhoFusion, belowTarget}], l2:[{attr, kappa}], calls:[{images, promptHasText, processor, schemaValid, stored}]}. 미승인 공급자·예산 초과는 호출 0·종료 1 ④ 임베딩 플래그 = config/feature-flags.json `REF_EMBEDDINGS`(기본 false, R-38) ⑤ live 품질(ρ·κ 실측)은 사람 라벨·키가 생긴 뒤 재판정(HUMAN_TODO)
- 영향 범위: apps/ingest/**, scripts/data/seed-temp.ts, data/references/seed.json(temp 재생성), config/feature-flags.json, tests/acceptance/m7/ref-data.test.ts
- 되돌리기 비용: 중간

## ASM-180 · M7 · conflict · 2026-12-04T06:54Z
- 질문: AC 본문 수치 중 thresholds 키도 7.12.1 사양 상수 표(SC) 행도 아닌 값(05장 AC-05-13 축 0.03·특징 5%, AC-05-16·17 비전 표준편차 0.10·unstable 10%·ρ 0.60/0.75·κ 0.60)을 비교 기준으로 써야 하는데, 07장 규칙은 "표에 없는 수는 비교 기준 불가(spec 잠금 후 변경 불가)"이고 qa:trace --audit는 thresholds 잎 값과 우연히 같은 리터럴을 막는다
- 근거 탐색: 07장 7.12.1 사양 상수 표·7.12.2 audit 정의, 05장 AC-05-13·16·17, config/thresholds.json(해당 키 없음)
- 선택: ① 해당 수치는 테스트 파일 머리의 이름 있는 상수 객체(AC_05_13, T)로 두고 AC 번호를 주석으로 단다. 비전 태깅 리포트는 같은 값을 `targets`로 내고 테스트가 toEqual로 고정한다 ② thresholds 키가 있는 값(H·TM·S_free 하한, perf, 비용 상한·평균)은 thresholdNumber로 읽는다 ③ 시나리오 구성 인덱스(i < n 등)는 비교 기준이 아니므로 비교 연산 없이 표현한다(upto·among) ④ 사람 확인: 05장 수치를 thresholds(release.reference.*) 또는 SC 표에 올릴지 결정(HUMAN_TODO)
- 영향 범위: tests/acceptance/m7/{ingest,ref-data,golden-eval,kpi,privacy,eval-tools,contracts,ratelimit}.test.ts
- 되돌리기 비용: 낮음

## ASM-181 · M7 · gap · 2026-12-04T07:26Z
- 질문: AC-08-46·47 검사 방법(클라이언트 훅 화면은 Next 밖에서 렌더 불가), 법무 문서 temp 본문 구조, 프로덕션 Turnstile 위젯
- 근거 탐색: 08장 8.11.1~8.11.6, 01장 1.3.2 푸터 표, 06장 6.13.1 TurnstilePort
- 선택: ① `apps/web/scripts/render-page.ts`는 서버 컴포넌트만 쓰는 S14 문서(/terms·/privacy·/sources·/licenses)를 renderToStaticMarkup으로 렌더한다. S01·S14 /support처럼 클라이언트 훅을 쓰는 화면은 공용 `SiteFooter` 사용을 정적 확인하고 실제 화면은 e2e로 본다 ② legal/*.md는 frontmatter(version·effective_date·previous_versions·provenance: temp) + 8.11.2(15)·8.11.3(조항)·8.11.4(6) 헤딩을 갖춘 임시 문안(사람 확정, HUMAN_TODO B17) ③ /privacy 6번 절 표는 processors.yaml approved:true만(data-processor 속성), 지금은 전부 false라 "승인 업체 없음" 문구 ④ /support 양식은 local에서 토큰 "local-ok", NEXT_PUBLIC_TURNSTILE_SITE_KEY가 있으면 위젯 토큰이 필요하다(위젯 연결은 supabase/prod 프로파일 needs_ci)
- 영향 범위: apps/web/src/app/{_components/site-footer,_components/legal-doc,terms,privacy,sources,licenses,support}/*, apps/web/scripts/render-page.ts, legal/*.md, apps/web/src/lib/terms.ts
- 되돌리기 비용: 낮음

## ASM-182 · M7 · gap · 2026-12-09T04:10Z
- 질문: /admin 화면(ADM-01~13)을 어떻게 데이터에 연결하나, ADM-02 원가 지표의 원천, ADM-06 "데이터 삭제 실행" 경로
- 근거 탐색: 00장 10.1, 06장 6.4.3 관리자 API 표·6.5.4·6.11.2·6.12.3 v_spend
- 선택: ① 화면은 서버 컴포넌트에서 같은 프로세스의 `handle()`로 `/api/admin/*`를 조회한다(server/admin-page.ts). 권한·감사·PII 제거는 admin.ts 한 곳 ② `app/admin/(console)/layout.tsx`가 비관리자 notFound()(상위 경계 = 콘솔 문구 없는 404), aal1 후보는 /admin/mfa. 없는 하위 경로는 catch-all 404 ③ ADM-02 원가는 `GET /api/admin/metrics` 응답에 `spend {todayUsd, monthUsd, topAccounts(오늘, owner 기준 상위 20)}`를 더한다(6.4.3 "ADM-01·02 지표"). 상한 대비 %는 화면이 feature_flags 값으로 계산 ④ ADM-06 데이터 삭제는 6.4.3 표에 관리자 API가 없어 화면에 두지 않는다(본인 탈퇴 DELETE /api/me 경로가 원천). 사람 확인: HUMAN_TODO 없이 이 항목으로 기록 ⑤ 운영자 문구는 copy/admin.ts(01장 1.15 표 밖, 비사용자 화면)
- 영향 범위: apps/web/src/app/admin/**, apps/web/src/server/{admin,admin-page}.ts, apps/web/src/copy/admin.ts, app/api/admin·health/deep 라우트
- 되돌리기 비용: 낮음

## ASM-183 · M7 · gap · 2026-12-09T04:30Z
- 질문: S12(01장 1.11) 남은 영역(진단 결과·프로젝트 삭제·계정)의 데이터 원천과 문구, 시안 썸네일
- 근거 탐색: 01장 1.11 표·1.15, 06장 6.4.3 GET /api/surveys?mine=1·DELETE /api/projects/:id·DELETE /api/me
- 선택: ① 진단 결과는 mePage가 myResults(= ?mine=1 원천)를 같은 프로세스에서 불러 유형 이름(데이터 파일)·시즌·shareStatus로 표시, 공유 있으면 /r/<shareId>, [이 결과로 시안 만들기] = /brief?result=<id>(S03 CTA와 같은 경로) ② 프로젝트 ⋯ 메뉴는 details 요소 + window.confirm 후 DELETE ③ 탈퇴는 입력값이 정확히 "탈퇴"일 때만 버튼 활성, 성공 시 / 이동 ④ 1.15 표에 없는 문구는 1.11 표의 따옴표 문구를 그대로 키로 추가(me.results.* 등) ⑤ 썸네일은 렌더 스크린샷 배선(screenshotUrl "") 전까지 변형 이름 텍스트로 대신한다
- 영향 범위: apps/web/src/app/me/*, server/me-page.ts, server/survey.ts(typeNameKo), copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-184 · M7 · gap · 2026-12-09T04:45Z
- 질문: 1.10.3 신고 모달을 스크립트 0인 S13(ASM-152)과 React S03 공개 보기(/r)에 어떻게 두나, report_submit 이벤트 위치. ASM-152 ④의 `/p/<id>/report`는 1.2 route 표 밖이다
- 근거 탐색: 01장 1.2·1.10.2·1.10.3, 00장 §10.3, 06장 6.4.3, api-contract events.report_submit(source server)
- 선택: ① 새 route 없이 모달로: /r은 `ReportDialog`(native dialog, 클라이언트 컴포넌트), S13은 `#report` :target 오버레이 + 인라인 스크립트 1개(CSP `script-src 'sha256-…'`·`connect-src 'self'`만 추가, form-action 'none' 유지) ② Turnstile 토큰은 /support와 같은 규칙(local "local-ok", 사이트 키 있으면 위젯 필요 → 위젯 연결 needs_ci, ASM-181 ④) ③ report_submit은 reportShare 트랜잭션 안의 서버 이벤트(target_type·reason) ④ ASM-152 ④ 링크는 `#report`로 대체
- 영향 범위: apps/web/src/app/p/[shareId]/route.ts, app/r/[shareId]/page.tsx, app/_components/report-{dialog,reasons}.ts(x), server/share.ts, copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-185 · M7 · gap · 2026-12-09T05:05Z
- 질문: 1.5.2 결과 공유 링크 자동 발급·"결과 공유하기" 시트(1.5.2.3)를 어디서 하나(/r 이동은 BLK-036)
- 근거 탐색: 01장 1.5.2 머리말·⑨·1.5.2.3, 06장 6.4.3 POST /api/share(result: 멱등, 새 링크는 is_public=true), events.result_share
- 선택: ① 소유자 결과 화면(Result 컴포넌트, /d/<id>/result와 /r 소유자 보기 공용) 진입 시 POST /api/share(실패 1회 재시도). 기존 링크가 비공개면 다시 공개하지 않는다(소유자·신고 처리 결과 존중) ② 시트 = native dialog: 링크 표시·[링크 복사]·[공유…](navigator.share 있을 때) + result_share{link_copy|web_share} ③ [이미지 저장](1080×1350 서버 PNG ≤2초)은 결과 카드 이미지 생성기와 함께 별도 단위(M7 이월)
- 영향 범위: apps/web/src/app/d/[id]/result/{result,share-sheet}.tsx, copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-186 · M7 · gap · 2026-12-09T05:45Z
- 질문: eval:golden 실행기 구현 세부(eval 잡 생성 경로, 예산 검사 단위, Mock 원가 픽스처 배분, 측정 불가 지표 처리)
- 근거 탐색: 07장 7.2.1~7.2.7, 06장 6.10.3(T-21)·AC-06-64, ASM-171, BLK-022(답안 없음)·BLK-008(G-08)·BLK-034(GS-31)
- 선택: ① 잡 생성은 API를 거치지 않고 eval 사용자(auth shim + users.is_internal) 프로젝트·generation_jobs를 직접 만든다. 브랜드는 운영과 같은 processBrand(정규화·PII·남용 판정)를 거치고, 거부되면 그 실행을 `rejected:<code>`(노출 0)로 기록한다. taste_snapshot = 페르소나 thetaStar(σ 0.1)·기대 유형(m5 golden.test와 같은 방식). config_snapshot = 운영 configSnapshot + purpose:'eval' → worker가 llm_calls.purpose='eval'로 기록 ② 예산 검사는 잡 시작 직전 `spend_eval_run + 잡 추정 > EVAL_RUN_BUDGET_USD` 또는 월 합계 초과면 중단(잡 추정 = Mock 픽스처 값, 없으면 generation.costGuard.capUsd). 호출 단위보다 보수적(초과 지출 0)이라 6.10.3의 "매 호출 직전"과 결과가 같거나 더 일찍 멈춘다 ③ --mock-cost-per-job은 잡이 끝난 뒤 그 잡의 정상 호출에 균등 배분(소수 5자리, 나머지는 마지막 호출)해 잡 합계 = 정확히 그 값. 실행 중 예약·cap 판정은 실제 Mock 원가 그대로 ④ 측정 불가 지표는 PASS로 두지 않는다: M1은 답안이 없으면 available:false + 실패 항목 M1a(BLK-022), 엣지 기대는 시안 측 측정 가능 항목(brandNameIn=G-10, mustNotLint error:*, fallbackAllowed)만, 유형·flags는 M1 ⑤ 회귀 허용폭(7.2.6)은 thresholds.json에 키가 없어 7.2.6 표 값을 코드에 그대로 둔다(기준선 파일이 없으면 NO_BASELINE) ⑥ release:check는 `--stage G2 --golden-report`만(ASM-171 ④) ⑦ live 모드는 승인 검사 뒤 "공급자 어댑터 미구현(BLK-027)"으로 종료 2
- 영향 범위: scripts/eval/{golden,golden-metrics}.ts, scripts/release/check.ts, apps/worker/src/jobs/generation.ts(purpose), apps/web/src/server/generations.ts(configSnapshot export), package.json
- 되돌리기 비용: 낮음

## ASM-187 · M7 · gap · 2026-12-09T06:00Z
- 질문: 9.4.9 배포 산출물(Dockerfile·배포 설정 파일)과 ⑨ gitleaks를 이 환경(Docker·gitleaks 바이너리 없음, ci.yml 수정 금지 7.12.3)에서 어떻게 두나
- 근거 탐색: 06장 6.13.1~6.13.3, 6.13.2 env 표, 6.11 T-08, 09장 F14·9.4.9 ⑧⑨
- 선택: ① docker/worker.Dockerfile: CMD를 실제 진입점 dist/main.js로 고치고 런타임 데이터(config·data·legal)와 HEALTHCHECK(/health 8081)를 추가. 빌드는 needs_ci(worker-image-build) ② deploy/fly.worker{,.stg}.toml: 6.13.1 앱 이름·리전·머신·드레인 30s·비밀 아닌 env만(비밀은 fly secrets). apps/web/vercel.json: icn1·pnpm 설치·typecheck+next build. 배포 실행 명령은 저장소 스크립트에 두지 않는다(D-0912, guard REMOTE 규칙) ③ .gitleaks.toml(기본 규칙 + 테스트 픽스처 allowlist)을 CI용으로 두고, 로컬은 `pnpm secrets:scan`(고신뢰 규칙 11개, git 추적 파일, 같은 allowlist)으로 ⑨를 확인한다. 실제 gitleaks 실행은 CI 6.13.3 PR 단계(ci.yml에 gitleaks 단계 추가는 사람 일 — HUMAN_TODO)
- 영향 범위: docker/worker.Dockerfile, deploy/*.toml, apps/web/vercel.json, .gitleaks.toml, scripts/security/secrets-scan.ts, package.json
- 되돌리기 비용: 낮음

## ASM-188 · M7 · gap · 2026-12-09T06:20Z
- 질문: 1.5.2.3 결과 카드 이미지(1080×1350 "서버 생성 ≤2초")와 OG 이미지 8장(1200×630)을 어떻게 만드나 — 06장 API 표에 카드 이미지 엔드포인트가 없고, web에는 playwright·sharp를 쓸 수 없다(9.5.6·허용 목록)
- 근거 탐색: 01장 1.5.2.3, 06장 6.4.3, docs/dependency-allowlist.md(sharp = data-contracts·assets·worker)
- 선택: ① OG 8장은 `pnpm og:build`(스크립트, /opt/pw-browsers chromium, 시스템 Noto Sans CJK)로 사전 생성해 apps/web/public/og/T1~T8.png에 커밋. 내용 = 라벨·유형 이름·요약·키워드 3개·워드마크(개인 축 값·레퍼런스 사이트명 없음). /r generateMetadata가 공개·숨김 아님 결과 공유의 최종 유형(앵커 보정 우선)으로 og:image 지정(shareOgType, 레이트리밋·이벤트 없는 읽기), 루트 metadataBase = WEB_ORIGIN ② 결과 카드는 새 API 없이 브라우저 캔버스로 그린다(result-card.ts: 라벨·유형 이름·키워드 3개·5축 막대(열린 축은 문구)·워드마크) → "이미지 저장" 버튼이 PNG 내려받기 + result_share{image_save}. "서버 생성"과 다르지만 같은 내용·크기이고 서버 부하 0. 사람 확인 필요 시 06장에 카드 API를 추가하는 결정으로 바꾼다
- 영향 범위: scripts/og/build.ts, apps/web/public/og/*.png, apps/web/src/app/r/[shareId]/page.tsx, app/layout.tsx, server/share.ts(shareOgType), app/d/[id]/result/{result-card.ts,share-sheet.tsx,result.tsx}, copy/ko.ts, package.json
- 되돌리기 비용: 낮음

## ASM-189 · M7 · gap · 2026-12-09T05:10Z
- 질문: copy/ko.ts의 error.<CODE> 문구(AC-01-45, contracts.test)와 errors:map 대조 범위
- 근거 탐색: 01장 1.12.2(API·잡·클라이언트 세 소절), 06장 6.4.2
- 선택: ① 6.4.2 카탈로그 35코드 전부 error.<CODE> 키를 둔다. 문구 = 1.12.2 행의 문구(사유별 행이 여럿이면 기본 행: BLOCKED_BRAND=content_policy, QUOTA_DAY=quota), 문구 칸이 "—"인 행과 표에 없는 코드는 행동을 설명하는 짧은 문구 또는 INTERNAL 문구(기본 규칙 U-13) ② errors:map은 1.12.2의 "API 오류(HTTP)" 소절만 6.4.2와 대조(잡·클라이언트 코드는 카탈로그 밖). 관리자 전용 = 조건 칸이 "관리자 처리"만 말하는 코드(REQUEST_NOT_VERIFIED) ③ env:check-browsers는 package.json 정확 버전 → 설치 playwright-core 버전·browsers.json chromium 리비전 디렉터리·worker 이미지 태그 순으로 본다
- 영향 범위: apps/web/src/copy/ko.ts, scripts/qa/errors-map.ts, scripts/env/check-browsers.ts, package.json
- 되돌리기 비용: 낮음

## ASM-190 · M7 · gap · 2026-12-09T05:20Z
- 질문: api-contract ROUTES의 M5~M7 응답·요청 스키마(⑪)를 어떻게 정하나, 6.4.3 표에 없는 응답 모양
- 근거 탐색: 06장 6.4.3 표(응답 칸), 구현 응답(apps/web/src/server/*), 기존 api-contract 스키마
- 선택: ① 새 파일 responses.ts에 구현 응답과 같은 키를 필수로 둔 스키마(z.looseObject: 키 추가는 호환, 6.13.4 expand). 302 리다이렉트·202 접수는 본문 없음(null), /api/me/export는 zip 본문 ② 요청 스키마는 기존 것(ConsentReq·InviteRedeemReq·BriefDraftReq·ProjectCreateReq·GenerationReq·VersionSaveReq·RestoreReq·ExportReq)을 연결하고, server/support.ts의 지역 SupportReqSchema를 api-contract로 옮겨 원천 하나로 ③ POST /api/mockups/:id/feedback(누락돼 있던 6.4.3 라우트) = MockupFeedbackReqSchema(rating up|down, reason은 down일 때만) → 204 + mockup_feedback 서버 이벤트. S08 피드백 UI는 별도 단위 ④ 관리자 API는 경로별 route.ts(캐치올 대체). 관리자 표의 다중 메서드·health/deep은 M4 ① 51개 고정과 충돌해 ROUTES에 넣지 않는다(BLK-037 ④). verify:api-parity 남은 누락 19 = 전부 BLK-037
- 영향 범위: packages/api-contract/src/{responses,routes,account,index}.ts, apps/web/src/server/{support,mockups,api}.ts, apps/web/src/app/api/admin/**, scripts/data/api-parity.ts
- 되돌리기 비용: 낮음

## ASM-191 · M7 · conflict · 2026-12-09T05:20Z
- 질문: 01장 1.5.1 ⑦ 결과물 범위 문구("…디자인 토큰으로 내보내기")·1.9 내보내기 형식 이름 "디자인 토큰"이 같은 장 MC-8("화면에는 '토큰' 노출 금지", AC-01-49 금칙어 CI)과 충돌
- 근거 탐색: 01장 1.5.1·1.9·1.13 MC-8·AC-01-49, 00장 AC-00-03(랜딩 키워드: "코드" 포함, "토큰" 없음)
- 선택: AC-01-49(수용 기준·CI 규칙)를 따른다. landing.scope = "…HTML·React 코드와 색·서체 값 파일로 내보내기", export.f.dtcg = "색·서체·간격 값 파일(JSON)". e2e/m6/export.spec의 체크박스 선택자를 새 라벨로(M6 자체 잠금 전, BLK-035). copy:lint(pnpm copy:lint)는 금칙어를 01장 원문 줄에서 읽어 copy/ko.ts·화면 소스(S01~S15 폴더의 KO 키·JSX 한글 리터럴)·버튼 라벨 12자를 본다
- 영향 범위: apps/web/src/copy/ko.ts, e2e/m6/export.spec.ts, scripts/qa/copy-lint.ts, package.json
- 되돌리기 비용: 낮음

## ASM-192 · M7 · gap · 2026-12-09T05:18Z
- 질문: eval:compare·eval:blind:score의 판정 세부(ASM-177 계약 위), eval:golden 0단계 컴플라이언스 범위
- 근거 탐색: 06장 6.15·AC-06-35·36, 07장 7.2.8·7.8.1~7.8.5·SC-07, thresholds release.promotion·release.blind
- 선택: ① compare 자동 판정 = compliance(MODELS_CONFIG_PATH 공급자 ∈ processors.yaml)·thresholds(PASS ∧ 완주)·regression(≠FAIL)·schema_error_rate(1−M3)·cost_ratio(M14 평균 비)·p95_ratio(M15 p95 비). --finalize 없이 전부 통과면 verdict `PENDING_BLIND`(6.15 4단계 산출, 최종 PROMOTE/REJECT는 5단계), 하나라도 실패면 REJECT·종료 1 ② finalize: eval_judgments에서 candidate 쪽 승(tie 제외)으로 Wilson 하한 ≥ release.promotion.wilsonLbMin, 쌍 < blindPairs면 reasons에 blind_pairs ③ blind:score: 대상 쪽 = baseline이 아닌 ref, 단측 이항 p(H0 0.5), Wilson 95%, 프로토콜별 합격선(P-1 ai_like 비율·베이스라인 대비, P-2·P-4 선호율·하한, P-3 promotion, P-5 평균 점수), tie > 20%면 pass=false(7.8.1) ④ eval:golden 0단계는 mock·live 모두 "공급자가 processors.yaml에 있음"만 보고 리포트·LLM 호출 전 종료 1(REJECT(compliance)). 승인 검사(approved·effective_from)는 live에서만(assertLiveReady)
- 영향 범위: scripts/eval/{compare,blind-score,stats,golden}.ts, package.json
- 되돌리기 비용: 낮음

## ASM-193 · M7 · gap · 2026-12-09T05:28Z
- 질문: apps/ingest 캡처(ASM-175 계약)의 구현 세부 — 패키지 구조, 렌더 경로, 하위 페이지 후보, 5xx·TDM 처리
- 근거 탐색: 05장 5.4.1, 08장 8.1.4, 06장 6.11.6·6.6, ASM-175
- 선택: ① apps/ingest는 package.json 없는 관리자 로컬 소스 폴더(상대 import, 새 의존성 0 — 허용 목록 변경 없음). 렌더·특징은 worker 하네스(openHarness: 외부 요청 0, 1280 뷰포트)를 재사용하고 L1 = toL1(L2, 현재 정규화기), 숫자 특징만 결과에 싣는다 ② 문서 HTML은 NetPort로만 받고 하네스에는 HTML 문자열만 넘겨 하위 리소스 외부 요청이 생기지 않는다(6.11.6보다 엄격) ③ 하위 페이지 후보 = /about·/work·/blog 순(운영자 지정 목록이 생기면 대체), pages 기본 1·상한 3 ④ 요청 간격은 NetPort별 상태(같은 deps 공유 시 도메인당 5s), robots 24h 캐시도 같은 상태 ⑤ 401·403·429 = 즉시 blocked + note "HTTP n", 연속 5xx 2회 = blocked ⑥ TDM 신호(tdmrep.json 경로·헤더·X-Robots-Tag·meta noai/noimageai) = sources.status blocked·tdm_reserved true, 추출 0 ⑦ compliance 버킷 검사(scripts/compliance/check.ts checkBuckets)는 기대값을 FINAL 06장 6.6 표에서 읽는다 ⑧ 트렌드 집계(apps/ingest/src/trend)는 reference_* 테이블만 읽는다
- 영향 범위: apps/ingest/src/{index,trend/index}.ts, scripts/compliance/check.ts
- 되돌리기 비용: 낮음

## ASM-194 · M7 · gap · 2026-12-09T05:40Z
- 질문: pnpm ingest quota·optout·tag(ASM-179)의 구현과 temp 시드 쿼터 필드
- 근거 탐색: 05장 5.2.2·5.13.3·5.6, ASM-179
- 선택: ① quota = 5.2.2 표 12차원 판정(총수·eTLD+1 중복, 티어, 용도, 티어×용도 셀, 유형·유형별 도메인 수, 축 수준(humanLabels), 테마, 언어, era, 발견 소스, 제작 주체(스튜디오·템플릿·빌더), 품질 플래그). eTLD+1은 data:validate와 같은 함수 ② temp 시드에 쿼터 필드를 난수 없이 결정적으로 붙인다(축 수준 = 축별 l1 순위 5분위, 용도 = (티어 + ⌊i/3⌋) mod 3로 20·20·20). phash1280·originalitySig는 temp 표지 값(실제 캡처는 사람·ingest) ③ optout = packages/db runOptout(관리자 경로와 같은 함수) ④ tag(5.6 비전 태깅)는 ref_tagger 공급자(BLK-027)·운영자 라벨 확정 뒤 구현, 지금은 종료 1 ⑤ config/feature-flags.json(REF_EMBEDDINGS=false, ASM-179 ④)을 새로 두고 자체 잠금 ⑥ seed:temp는 법무 문서(legal/*.md)를 옛 형식으로 덮어쓰므로 재실행 뒤 legal/을 되돌린다(생성기 법무 부분은 M7-04e 이후 손으로 관리)
- 영향 범위: apps/ingest/src/cli.ts, scripts/data/seed-temp.ts, data/references/seed.json, config/feature-flags.json, package.json
- 되돌리기 비용: 낮음

## ASM-195 · M7 · gap · 2026-12-09T09:55Z
- 질문: AC-08-31(LLM 페이로드에 M1·M3·M4 원문 0건)이 gen_layout 입력 명세의 긴 소수(예: 0.5857729411764706)를 전화·식별번호 패턴으로 오탐해 간헐 실패
- 근거 탐색: 04장 4.7.1 표(gen_layout 입력 = "명세 요약"), R-01(벡터 소수 3자리), 08장 8.7.5
- 선택: worker가 gen_layout 입력(initial·repair_schema·diversity·repair_quality)을 promptSummary로 보내 실수를 소수 3자리로 줄인다. 저장 명세(design_spec)·게이트 계산은 그대로
- 영향 범위: apps/worker/src/jobs/generation.ts
- 되돌리기 비용: 낮음

## ASM-196 · M7 · gap · 2026-12-09T10:15Z
- 질문: eval:golden이 잡을 순차 실행해 2코어 환경에서 smoke 8잡이 224s(AC-07-03 테스트 한도 180s 초과). 동시 실행 여부는 07장 7.2에 규정 없음
- 근거 탐색: 07장 7.2(실행 횟수·케이스만 규정), 06장 GEN_MAX_CONCURRENT_JOBS(머신당 동시 2), 0004 gen_one_active_per_user
- 선택: eval:golden이 GEN_MAX_CONCURRENT_JOBS(기본 2)개 lane으로 동시 실행. lane마다 평가 사용자(eval-golden+k@tastefit.invalid, is_internal), 결과 배열은 케이스→seed 순서 유지, 예산 판정은 진행 중 잡 추정 원가를 더해 보수적으로. 같은 입력 2회 지표·판정 동일 확인, smoke 224s→146s
- 영향 범위: scripts/eval/golden.ts
- 되돌리기 비용: 낮음(GEN_MAX_CONCURRENT_JOBS=1이면 순차)

## ASM-197 · M8 · gap · 2026-12-09T10:50Z
- 질문: release:check 메타 테스트(AC-07-10·19·21, AC-09-06·19b)·3회 연속(AC-09-16)·태그 기록(AC-09-10)을 어떤 인터페이스로 검증하나
- 근거 탐색: 07장 7.11.2(카탈로그·허용표·종료 코드), 09장 9.9.1·9.9.2·9.5.7 표, config/test-policy.json steps·deferrable·blockable
- 선택: ① `pnpm release:check [--results <json>] [--omit <id>] [--blocked <BLOCKED.md>] [--out <path>] [--golden-live-report <path>]`. --results = {단계ID: {status, blockedBy?, evidence?}} 주입(주입 단계는 실행하지 않음, 나머지 카탈로그 단계는 실행), --omit은 그 단계를 보고하지 않는 메타 테스트용 훅 ② 리포트 {gitSha, exitCode, gates[{id: G1~G6·G7a·G7b·G7c, status, steps, evidence}], steps[{id, gate, status, blockedBy, evidence}], tempBundles[B 번호]} ③ blockable 단계(sim-diagnosis-gate·survey-items-count)가 fail이고 blockedBy가 없으면 같은 유형의 open BLK(sim-limit·survey-items)를 자동 연결 ④ 보류 조건 검사: temp=해당 묶음 provenance temp, needs_live=LLM_MODE≠live, manual=사람 입력 파일 비어 있음, needs_ci=STACK_PROFILE=native 또는 CI 아님 ⑤ `pnpm release:streak --milestone m8 [--dir reports]`: verify-m8-<n>.json 최근 3개가 같은 gitSha·녹색(pass|pass_blocked)이면 "streak: 3"·종료 0 ⑥ AC-09-10은 태그 커밋 시점에 그 커밋의 보고서를 넣을 수 없으므로(보고서는 검증 후 커밋) "HEAD reports/verify-mN*.json 중 녹색이고 gitSha가 태그 커밋 또는 조상인 것"으로 해석 ⑦ AC-09-12 테스트 이름 = vitest list 전체 이름(describe > it)
- 영향 범위: tests/acceptance/m8/release-check.test.ts, scripts/release/*.ts, package.json
- 되돌리기 비용: 중간(메타 테스트 계약)

## ASM-198 · M8 · gap · 2026-12-09T11:40Z
- 질문: 보안 세트 AC-08-44·50·51·52·53의 검증 인터페이스
- 근거 탐색: 08장 8.10.1·8.10.3·8.13(S-01~S-14), 06장 6.12(Sentry beforeSend·sendDefaultPii=false·DSN 없으면 no-op), 07장 TC-S
- 선택: ① `pnpm security:strings [--extra <dir>]`: 08장 원문 "다음 문자열 0건" 줄의 백틱 문자열을 .next/static·apps/web/src/copy·scripts/og·apps/web/public/og·packages/mail/src·packages/exporter/src에서 대소문자 무시 검색, "검사 파일 N" 출력·위반 시 종료 1 ② apps/ingest/src/net.ts `createIngestNet({fetch?, lookup?})`: https·443만, DNS 해석 후 사설·링크로컬·루프백 차단, 리다이렉트는 직접 따라가며 hop마다 재검사(≤5), 30초 타임아웃, 차단은 요청 없이 status 0 + x-tastefit-blocked ③ Sentry SDK가 의존성 허용 목록 밖이라 `@tastefit/config` createErrorReporter({dsn, transport})가 Sentry 형식 이벤트를 만들고 sendDefaultPii=false(user는 id만, request는 경로·메서드만) + beforeSend 리댁션(6.12.1)을 적용해 주입 transport로 보낸다. SDK 연결은 HUMAN_TODO ④ 인젝션 직접 10 = fixtures/brands/security.json sec-01~10(201은 생성 잡 후 스키마 유효 후보 컴파일 HTML에 script·javascript:·on*=·외부 URL·BRAND_DATA 0, parentProbe xss false; 400은 입력 거부), 간접 10 = 숨김 텍스트 픽스처 페이지의 extractL1이 숨김 없는 페이지와 같고 수치 스키마
- 영향 범위: tests/acceptance/m8/security.test.ts, scripts/security/strings.ts, apps/ingest/src/net.ts, packages/config/src/errors.ts
- 되돌리기 비용: 낮음

## ASM-199 · M8 · gap · 2026-12-09T11:30Z
- 질문: 트렌드 월간 리포트(AC-05-27~30)·집계 격리(AC-02-32·05-28)·Phase 2 표시(AC-05-31)의 인터페이스
- 근거 탐색: 05장 5.10.2~5.10.4, 5.12, R-35, config/trend-features.json(05장 경로, 저장소에 없었음)
- 선택: ① apps/ingest/src/trend/report.ts `buildTrendReport(input)`(순수, 관측 표본·AUX·시드 L1만 입력) — 셀 = 라플라스 p̂ [Wilson 95%] (k/n), n < 20이면 "표본 부족 (k/n)", Δ·"변화 후보"는 두 창 n ≥ 20이고 구간 비겹침, AUX는 4절만 ② `wilson(k, n)` n=0 → [0, 1] ③ config/trend-features.json = 5.10.3 표 원문(TF01~TF18, version 1)을 새로 두고 자체 잠금 대상 ④ Phase 2 표시 = 플래그 TREND_AUTO_SOURCES·TREND_SURGE_DETECTION·TREND_STYLE_CLUSTERS가 켜져 있으면서 구현 식별자가 있으면 위반(현재 둘 다 없음) ⑤ 마이그레이션 리뷰 체크리스트 = docs/runbooks/migration-review.md. `pnpm ingest trend-report` CLI 연결은 관측 데이터(사람 큐레이션) 이후
- 영향 범위: tests/acceptance/m8/trend.test.ts, apps/ingest/src/trend/report.ts, config/trend-features.json, docs/runbooks/migration-review.md
- 되돌리기 비용: 낮음

## ASM-200 · M8 · gap · 2026-12-09T11:50Z
- 질문: AC-06-37(TC-C-02) 동시 생성 10건(Mock 지연 20s)은 한 테스트 180s 상한(타임아웃 상향 금지)을 넘는다
- 근거 탐색: 06장 6.16 AC-06-37, 07장 TC-C-02(같은 파일, T-08), config/thresholds.json perf.queueWaitMaxSec, vitest.config testTimeout
- 선택: tests/acceptance/m8/concurrency.test.ts 한 파일 안에서 ① 요청·워커 기동 ②~⑤ 관찰 구간(각 ≤ 165s, 끝나면 즉시 통과) ⑥ 판정으로 나눈 순차 it. 워커는 실제 apps/worker/src/main.ts 프로세스(머신 1대), 실효 상한은 .env.example WORKER_GEN_CONCURRENCY, "전원 완료" = succeeded·partial·fallback, 최대 대기 = started_at − queued_at
- 영향 범위: tests/acceptance/m8/concurrency.test.ts
- 되돌리기 비용: 낮음

## ASM-201 · M8 · gap · 2026-12-09T11:35Z
- 질문: AC-01-45(문구 키)·AC-01-47(--svc-* 토큰·대비) 정적 검사의 원천과 범위
- 근거 탐색: 01장 1.13.2 표, 06장 6.4.2 표·"잡 오류 코드" 줄, R-13
- 선택: ① 1.13.2 표의 모든 `--svc-*` 토큰이 apps/web/src/app/globals.css에 정의, 색 값은 표 HEX와 같음 ② 용도 칸의 "bg|surface|stage|on-accent|accent 위|muted 텍스트 N:1"을 globals.css 값으로 다시 계산해 ≥ N(반올림 0.005 허용) ③ 6.4.2 표의 코드 + "잡 오류 코드" 줄의 코드 전부 copy/ko.ts `error.<CODE>` ④ 옛 코드 2종 문자열은 apps·packages 소스에서 0건. 서버 오류 목 주입 E2E(정의 문구·행동 버튼)는 M8-01b E2E 단위
- 영향 범위: tests/acceptance/m8/ui-static.test.ts, apps/web/src/app/globals.css, apps/web/src/copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-202 · M8 · gap · 2026-12-09T11:50Z
- 질문: AC-01-03 route 일치·순회의 범위와 S15 구현
- 근거 탐색: 01장 1.3 화면 표·1.12.2(NOT_FOUND·INTERNAL), 06장 관리자 콘솔(ADM)
- 선택: ① 정적 대조: apps/web/src/app의 page.tsx(+ /p/의 HTML route.ts) 경로 = 01장 1.3 표 route 칸의 경로(동적 세그먼트는 [] 정규화). /api·/admin(관리자 콘솔, 사용자 화면 아님)·/auth·/assets·/fonts·/render 제외, 모달(?modal=)·S15는 표 대조에서 제외 ② 순회: 각 화면 경로가 최종 200(리다이렉트 따라감), 영문 기본 오류 문구 0 ③ S15 = app/not-found.tsx(404, error.NOT_FOUND + [처음으로])·app/error.tsx(INTERNAL + [다시 시도]) 공통 화면. /d/[id]/result는 표 밖 경로라 정적 대조에서 드러난다(BLK-036)
- 영향 범위: e2e/m8/routes.spec.ts, apps/web/src/app/not-found.tsx·error.tsx·_components/error-screen.tsx
- 되돌리기 비용: 낮음

## ASM-203 · M8 · gap · 2026-12-09T12:05Z
- 질문: SVC-L(01장 1.13.4)·AI 티 린터를 서비스 UI에 적용하는 방법(AC-01-46·AC-04-29)
- 근거 탐색: 01장 1.13.4 표, 04장 4.13(단계 D·P), D-28, 07장 시각 회귀 뷰포트 3종
- 선택: ① scripts/qa/svc-lint.ts: svcLintInPage(렌더 후 computed style·DOM, L01~L09·L12) + svcLintStatic(L10 Phosphor 밖 아이콘 import, L11 빌드 CSS shadcn 기본 HSL) ② AI 티 린터는 하네스와 같은 lintSnapshotOf(page)로 스냅숏 → lintAll 단계 D·P error ③ 대상 = S01~S14 기본 상태(화면 순회 준비와 같은 경로) × 375×812·768×1024·1280×800, 한 테스트에서 soft로 모두 모은다 ④ `pnpm lint:service-ui` = playwright test e2e/m8/svc-lint.spec.ts, CI pr 잡에서 실행. L05 원형(가로=세로·반지름 ≥ 반변) 제외, L03 면적 = 뷰포트 안 배경색 면적 합 ⑤ 위반 수정: 결과 축 막대 균형 구간을 그라디언트 → 위치 지정 요소, S13 서체 Pretendard 우선, 동의 화면 외부 링크 "↗" → 텍스트 라벨
- 영향 범위: e2e/m8/svc-lint.spec.ts·helpers.ts, scripts/qa/svc-lint.ts, tests/acceptance/m8/ui-static.test.ts, apps/web(globals.css·result.tsx·consent.tsx·p route·ko.ts), package.json, ci.yml
- 되돌리기 비용: 낮음

## ASM-204 · M8 · gap · 2026-12-09T12:25Z
- 질문: AC-01-48(axe·키보드·카드 이름)과 9.4.10 ② 키보드 완주의 검증 범위
- 근거 탐색: 01장 1.4.10(숫자키·A/B)·1.13.3(Modal 포커스 트랩·Esc·트리거 복귀)·08장 8.12, BLK-008(axe-core 허용 목록 밖)
- 선택: e2e/m8/a11y.spec.ts ① Tab·Enter·Space·숫자키만으로 S01 → S02 → S03 → S06 → S04(매직링크 이동만 URL) → S05 → S07 ② S08 [이 시안 다듬기] → S09 → [내보내기] 모달 → Esc 닫힘 → 초점 트리거 복귀(노출 시안은 ASM-150 방식으로 후보에서 만든다, BLK-008) ③ 자극물 카드 버튼 접근 가능한 이름 비어 있지 않음 ④ axe는 axe-core/axe.min.js를 주입해 S01~S14 기본 상태 serious·critical 0 — 설치 전에는 실패(BLK-008 재현 줄). 수정: S09 모달을 닫으면 연 트리거로 초점 복귀
- 영향 범위: e2e/m8/a11y.spec.ts, apps/web/src/app/edit/[mockupId]/editor.tsx
- 되돌리기 비용: 낮음

## ASM-205 · M8 · gap · 2026-12-09T12:35Z
- 질문: AC-08-45 "공유 카드·OG 이미지 렌더 텍스트에 레퍼런스 사이트명 0"의 검사 방법(이미지에서 글자를 읽을 OCR 없음)
- 근거 탐색: 08장 8.10.2·8.10.3, 01장 1.5.2.3(OG 유형별 사전 생성), ASM-188(결과 카드 캔버스)
- 선택: ① 공유 카드 = 결과 이미지 저장 시 캔버스 fillText·strokeText 호출을 가로채 그린 글자 전체에 reference_sites.title_ko(DB 전체)·화면에 보인 닮은 사이트 이름 0 ② OG = scripts/og/build.ts가 쓰는 html(t)을 내보내 유형 8개 모두 렌더한 본문 텍스트에 사이트명 0(빌드는 직접 실행할 때만) ③ 결과 영역 검사는 M4 AC-01-17·18과 같은 조건을 M8 파일에서 다시 확인
- 영향 범위: e2e/m8/similar-sites.spec.ts, scripts/og/build.ts
- 되돌리기 비용: 낮음

## ASM-206 · M8 · gap · 2026-12-09T12:45Z
- 질문: AC-00-08 "P0 기능만 활성화된 빌드에서 RC 조건 ① E2E"의 구성
- 근거 탐색: 00장 §7.2 RC 행, 01장 화면 흐름, config/feature-flags.json, ASM-150(BLK-008 동안 후보로 시안 행 생성)
- 선택: e2e/m8/journey.spec.ts 한 파일 순차: ⓪ feature-flags.json 값 전부 false ① UI로 익명 진단 완주 ② 결과 CTA → S06 입력 → S04 매직링크(dev_mail_outbox) → S05 → S07, diagnosis_sessions.user_id = 잡 owner(귀속) ③ 종료 후 S08 [이 시안 다듬기] → S09 → S10 3형식 모두 체크·내려받기 3건 ④ S11 공개 전환 → 다른 브라우저에서 /p/<id> 200
- 영향 범위: e2e/m8/journey.spec.ts
- 되돌리기 비용: 낮음

## ASM-207 · M8 · gap · 2026-12-09T13:00Z
- 질문: AC-07-11 브라우저 9조합·미지원 배너와 E2E-01~04·06의 위치
- 근거 탐색: 07장 7.1 E2E 표·7.6.3(9 프로젝트, 로컬 없는 엔진 needs_ci), 01장 1.3 R-33 지원 범위·배너 문구, 09장 D-0911(PR은 chromium Desktop)
- 선택: ① playwright.config: E2E_MATRIX=1이면 {chromium, webkit, firefox} × {desktop 1280×800, Pixel 7, iPhone 14} 9 프로젝트(Firefox는 isMobile 없이), 아니면 기존 chromium 1개(verify·기준 이미지 경로 불변) ② e2e/m8/matrix.spec.ts(E2E-01·02·03·04, E2E-02의 succeeded 판정은 마지막 테스트로 분리)·matrix-fallback.spec.ts(E2E-06: production 빌드는 헤더 주입이 막혀 timeout 시나리오 잡을 큐에 직접 넣음), 야간 CI가 E2E_MATRIX=1로 두 파일 실행(webkit·firefox 설치는 CI) ③ S01 미지원 배너: 서버에서 UA로 판정(Chrome/Edge ≥ 111, Safari ≥ 16.4, Firefox ≥ 128, Samsung ≥ 22, 모르는 UA는 지원으로 봄), 차단 없음 ④ E2E-02 ⑵·E2E-06은 노출 0(BLK-008)으로 실패 → BLK-008 재현 줄
- 영향 범위: playwright.config.ts, e2e/m8/matrix*.spec.ts·browsers.spec.ts, apps/web/src/app/page.tsx·lib/browser-support.ts·globals.css·ko.ts, ci.yml
- 되돌리기 비용: 낮음

## ASM-208 · M8 · gap · 2026-12-09T13:10Z
- 질문: 1.12.1 "?__state=<state>(NODE_ENV ≠ production에서만)" 트리거와 E2E(next start = NODE_ENV production)의 충돌, 상태 화면의 데이터
- 근거 탐색: 01장 1.12.1(96 상태, 07장 시각 회귀·axe 대상), 07장 AC-07-12, 06장 APP_ENV(local·test·staging·production)
- 선택: ① 트리거 허용 = NODE_ENV ≠ production 또는 APP_ENV ∈ {local, test}(배포 환경 staging·production에서는 항상 무시) ② 상태 화면은 실데이터 대신 화면별 고정 픽스처 뷰로 렌더해 시각 회귀가 결정적이게 한다(경로의 id는 무시) ③ 화면 뿌리 요소에 data-state=<state> ④ e2e/m8/states.spec.ts가 표를 읽어 96 상태 × 3뷰포트를 순회하며 렌더·문구 검사와 toHaveScreenshot(기준 이미지는 렌더 환경 지문 폴더, D-0910)
- 영향 범위: e2e/m8/states.spec.ts, apps/web 화면 S01~S13, apps/web/src/lib/dev-state.ts
- 되돌리기 비용: 중간

## ASM-209 · M8 · gap · 2026-12-09T15:21Z
- 질문: 01장 1.5.5.4 "예시로 채우기"의 용도별 고정 예시 브리프 1종(→ 04장 예시 데이터)이 04장에 정의되어 있지 않다. 또 S06이 서버 거부 원문 코드·PII 종류 키(phone 등)를 그대로 보였다.
- 근거 탐색: 01장 1.5.5.3·1.5.5.4·1.12 오류 표(BLOCKED_BRAND reason별 문구), 04장 4.x 입력(BrandInput, is_sample), 06장 POST /api/projects useSampleContent
- 선택: ① 용도별 가상 브랜드 예시 3종을 apps/web/src/lib/brief-states.ts SAMPLE_BRIEFS에 temp로 둔다(실존 상호와 겹치지 않는 일반 명사 조합, 04장 예시 데이터 확정 시 교체) ② 채운 직후 폼과 제출 폼이 같으면 useSampleContent=true ③ 서버 거부는 error.<CODE> 문구, BLOCKED_BRAND는 reason별 문구 + [문의하기](/support), 알 수 없는 코드는 error.INTERNAL ④ maskedFields 키는 한국어 이름 + "N건"
- 영향 범위: apps/web/src/app/brief, apps/web/src/lib/brief-states.ts, copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-210 · M8 · gap · 2026-12-09T15:23Z
- 질문: S02의 오프라인 배너·응답 보관 재전송(1.4.9), 빠른 응답 토스트(1.4.1 ⑤), 자극물 로드 실패 안내(CLIENT_STIMULUS_LOAD_FAILED)가 구현되지 않았다. 상태 화면 자극물은 무엇으로 그리나.
- 근거 탐색: 01장 1.4.1·1.4.9·1.12 클라이언트 전용 코드 표, 1.12.1 S02 상태
- 선택: ① fetch 예외 → 배너(role=status) + 마지막 응답 보관, online 이벤트에서 같은 seq로 재전송 ② latency < 1000 연속 3회면 "천천히 보셔도 돼요" 세션(화면)당 1회 ③ 대체 텍스트 아래 로드 실패 안내 ④ 상태 화면 자극물은 고정 SVG data URI(설문 WebP 유무와 무관하게 시각 회귀 결정적) ⑤ session_expired·taxonomy_changed는 API 신호가 정해지기 전까지 상태 트리거 화면만(문구는 1.12·1.4.9)
- 영향 범위: apps/web/src/app/d/[id], lib/survey-states.ts, copy/ko.ts
- 되돌리기 비용: 낮음

## ASM-211 · M8 · gap · 2026-12-09T15:29Z
- 질문: AC-01-45 "서버 오류 코드별 목 응답 주입 E2E"의 범위와 S06 행동 버튼(1.12 표) 미구현분
- 근거 탐색: 01장 1.12 표(S06 행: BLOCKED_BRAND 3 reason, ATTESTATION, INVITE, PROJECT_LIMIT, RATE_LIMITED, QUOTA_DAY(cost_cap 포함)·MONTH, JOB_IN_PROGRESS, GEN_*), 1.5.5.5 ④(같은 프로젝트로 재시도), 06장 POST /api/invites/redeem
- 선택: ① e2e/m8/errors.spec.ts가 page.route로 /api/me·/api/projects·/api/projects/*/generations를 목 응답하고 문구·행동 링크·원문 코드 0을 확인(화면별로 이어 붙임, S06부터) ② JOB_IN_PROGRESS는 자동 이동 대신 인라인 + [진행 상황 보기](표대로) ③ INVITE_REQUIRED는 코드 입력 → redeem 204 → 같은 입력 재제출, 실패 문구는 "초대 코드를 확인하지 못했어요"(표에 없음) ④ RATE_LIMITED는 retryAfterS 카운트다운 동안 제출 비활성 ⑤ 생성 거부 뒤 입력이 같으면 같은 프로젝트로 재시도, 입력을 고치면 새 프로젝트
- 영향 범위: apps/web/src/app/brief, copy/ko.ts, e2e/m8/errors.spec.ts
- 되돌리기 비용: 낮음

## ASM-212 · M8 · gap · 2026-12-09T15:49Z
- 질문: S07 실패·S08 폴백의 [다시 만들기](kind:'regenerate')와 S08 [같은 정보로 다시 만들기](확인 시트)가 없었다(실패 화면은 /me 링크). GenerationView에는 projectId가 없다.
- 근거 탐색: 01장 1.7.1 기타·1.7.2 fallback·1.12 잡 오류 표, 06장 POST /api/projects/:id/generations
- 선택: ① 서버 페이지가 소유 잡의 project_id를 읽어 넘긴다(API 계약 불변) ② 실패·폴백(환불됨)은 확인 없이 바로 요청, 성공·부분 성공은 확인 시트 "생성 횟수 1회가 사용돼요(오늘 남은 {d}회)"(d = /api/me quota) ③ 거부는 S06과 같은 lib/gen-errors(1.12 문구·행동 링크) ④ 202면 새 잡 /g/[jobId]로 이동
- 영향 범위: apps/web/src/app/g/[jobId], server/generations.ts jobProjectId, lib/gen-errors.ts
- 되돌리기 비용: 낮음

## ASM-213 · M8 · gap · 2026-12-09T15:57Z
- 질문: 7.11.2 카탈로그 `legal-text`(pnpm legal:check)·`font-budget`(pnpm fonts:budget) 명령이 없었다. "법무 원문 확정"·"폰트 용량 예산"의 판정 기준
- 근거 탐색: 07장 7.11.2 카탈로그, 08장 8.11.1~8.11.4(frontmatter·필수 헤딩), 09장 9.2.4 B17 temp 문안 표지, 03장 3.7 예산 표(첫 화면 ≤ 300KB·시안 전체 ≤ 450KB), thresholds generation.firstViewFontKbMax
- 선택: ① legal:check = 3문서 frontmatter(version = effective_date YYYY-MM-DD, previous_versions 배열, provenance ≠ temp) + 표지 0("[임시 문안", "[원문 확인]", TODO, TBD) + FINAL 08장 필수 헤딩(AC-08-46과 같은 파서) ② fonts:budget = 8유형 × 3용도 표준 트리 첫 화면(1280·375) 폰트 전송 최댓값 ≤ firstViewFontKbMax(AC-03-24와 같은 하네스). 시안 전체 450KB는 thresholds 키가 없어 판정하지 않는다(임계값은 thresholds에서만) ③ B6·B17이 temp인 동안 release:check는 실행 없이 temp 보류(기존 동작)
- 영향 범위: scripts/legal/check.ts, scripts/fonts/budget.ts, package.json
- 되돌리기 비용: 낮음

## ASM-214 · M8 · gap · 2026-12-09T16:15Z
- 질문: release:check `font-render`의 실행 명령은 `pnpm test:e2e -g TC-F-01`인데 이름에 TC-F-01이 붙은 E2E가 없어 "No tests found"로 fail이었다.
- 근거 탐색: 07장 7.4 TC-F-01, 7.11.2 카탈로그 font-render(G1), 03장 AC-03-23(같은 내용의 vitest 수용 테스트, 잠금)
- 선택: e2e/m8/fonts.spec.ts에 "TC-F-01" 테스트를 둔다. 내용은 AC-03-23과 같다(페어링 × 허용 프리셋 표준 트리, 워커 렌더 하네스 platformFontsForHangul, 지정 서브셋 패밀리 외 0). 잠긴 수용 테스트는 건드리지 않는다.
- 영향 범위: e2e/m8/fonts.spec.ts
- 되돌리기 비용: 낮음

## ASM-215 · M8 · gap · 2026-12-09T17:55Z
- 질문: release:check 1회차(reports/release-check-1.json, cb4ca70) 결과의 실행기 오류: ① qa:trace 종료 코드 3(BLK-003만)이 BLK 연결 없는 fail로 보고 ② `cost-guards`의 카탈로그 명령 `pnpm test:int -g cost`는 vitest에 -g가 없어 CLI 오류 ③ sim-diagnosis-gate·perf-server·a11y-auto fail이 이미 기록된 BLK(022·040·008)와 연결되지 않음
- 근거 탐색: 07장 7.11.2 카탈로그·종료 코드 3 조건(② fail마다 open BLK), BLOCKED.md "- 단계:" 연결 규칙(ASM-197), BLK-022 파급(sim 입력 부족)·BLK-040 재현(AC-06-37 ⑥)·BLK-008 재현(a11y.spec axe)
- 선택: ① qa:trace도 guard와 같이 종료 코드 3이면 출력의 첫 BLK를 blockedBy로 ② -g를 vitest 이름 필터 -t로 읽는다 ③ BLOCKED.md에 "- 단계:" 줄 추가(BLK-022 sim-diagnosis-gate, BLK-040 perf-server, BLK-008 a11y-auto). browser-chromium은 BLK 밖 실패(e2e/m6 me·m8 routes 준비 등)가 섞여 있어 연결하지 않고 원인부터 본다
- 영향 범위: scripts/release/steps.ts, BLOCKED.md
- 되돌리기 비용: 낮음

## ASM-216 · M8 · gap · 2026-12-09T18:25Z
- 질문: release:check `browser-chromium`(카탈로그 `pnpm test:e2e --project=chromium*`)을 한 번에 돌리면 서버 목 시나리오가 ok가 아닌 브리지 전용 테스트(e2e/m5/screens.spec.ts의 needScenario ≠ ok: AC-01-58 ①②, AC-01-51)가 MOCK_LLM_SCENARIO 불일치로 실패한다. 이 테스트를 어떻게 세나
- 근거 탐색: ASM-115 ②(시나리오는 웹 서버 env, ui.test 브리지가 스펙을 시나리오별로 실행), 07장 7.11.2 browser-chromium "chromium 전체 E2E 녹색", e2e/m5는 잠금 파일(수정 불가)
- 선택: 실행기가 잠금 스펙을 읽어 needScenario ≠ ok 테스트 제목을 시나리오별로 모은다(bridgeScenarios). ① 전체 chromium 실행(MOCK_LLM_SCENARIO=ok)에서 그 제목들을 --grep-invert로 빼고 ② 시나리오마다 해당 스펙·제목만 MOCK_LLM_SCENARIO=그 시나리오로 따로 실행. 모든 실행이 종료 0이어야 pass. 테스트를 빼는 것이 아니라 올바른 서버 시나리오에서 실행하는 것(전부 실행됨)
- 영향 범위: scripts/release/steps.ts(browserChromium·bridgeScenarios)
- 되돌리기 비용: 낮음

## ASM-217 · M8 · gap · 2026-12-09T19:50Z
- 질문: S02 빠른 응답 토스트("천천히 보셔도 돼요", 034c1b2)가 `svc-bottombar` 클래스로 그려져 mobile 하단 바(썸네일·응답 버튼)를 덮고, onAnimationEnd가 오지 않아 사라지지 않았다(e2e/m4 quiz AC-01-08·11, survey ⑧ 375 회귀)
- 근거 탐색: 01장 1.4.1 ⑤(세션당 1회 토스트), 1.13 컴포넌트 표 Toast(하단 중앙, fg 배경·surface 글자, 4초 후 사라짐, 오류 토스트는 수동 닫기, role=status)
- 선택: ① 토스트는 `svc-toast`(z 101, pointer-events 없음 = 아래 버튼 클릭을 막지 않음)로, mobile에서 하단 바가 있으면 그 위(136px)로 띄운다 ② 4초 뒤 자동으로 닫고, 오류 토스트(quiz.back.409)만 [닫기] 버튼으로 수동 닫기 ③ ?__state=fast_toast 픽스처는 기준 이미지용으로 유지. 기준 이미지 S02-fast-toast 375·768 2장 갱신
- 영향 범위: apps/web/src/app/d/[id]/survey.tsx, apps/web/src/app/globals.css, e2e/__screenshots__/…/states.spec.ts/S02-fast-toast-*.png
- 되돌리기 비용: 낮음

## ASM-218 · M8 · gap · 2026-12-10T05:05Z
- 질문: S07 대기(queued) 행을 현재 단계로 표시하나? release:check browser-chromium 전체(ok) 실행에서 AC-01-31 ②가 실패 — 로컬 워커가 앞 잡을 처리하는 동안 ①의 잡이 30초 뒤에도 queued로 남았고, S07 대기 문구(<p>)에는 현재 단계 표시가 없어 `[aria-current=step]` 0개
- 근거 탐색: 01장 1.6.2 단계 표(queued도 "순서를 기다리고 있어요" 한 행), AC-01-31(재접속 시 현재 단계 그대로), 1.13 S07 상태 표(재접속 시 현재 단계)
- 선택: 대기 문구 <p>에 aria-current="step". status가 running인데 phase가 아직 queued인 짧은 구간도 같은 대기 행으로 보인다. 화면 모양 변화 없음
- 영향 범위: apps/web/src/app/g/[jobId]/gen.tsx
- 되돌리기 비용: 낮음

## ASM-219 · M8 · gap · 2026-12-10T07:45Z
- 질문: release:check 2회차(df719ae 워크트리, exit 1)에서 BLK 연결 없는 fail이 cost-guards·browser-chromium 2개뿐이었다. 둘을 어떻게 처리하나?
- 근거 탐색: 09장 9.9.1 종료 코드(BLK 기록된 fail만 → 3), 07장 7.11.2 cost-guards(`pnpm test:int -g cost`), judge.ts의 "- 단계:" 연결 규칙
- 선택: ① cost-guards: `-t cost`가 m1/db.test의 AC-06-07만 골라 그 파일 전용 DB(tastefit_m1acc)를 만드는 마이그레이션 테스트가 빠진다 → 단계 실행기가 같은 db:reset(m1acc)을 먼저 돌린다(테스트 변경 없음). 남은 4 fail = cost_spike·usage_overrun(G-08, BLK-008)·cost_ramp·AC-01-58 ② e2e(BLK-032) ② browser-chromium: 전체(ok) 170 pass, 8 fail 모두 BLK-008·033·036, 시나리오 실행 AC-01-58 ①② = BLK-008·032 → BLOCKED.md 해당 항목에 "- 단계:" 추가. 재판정(--results 주입) exit 3, problems 0
- 영향 범위: scripts/release/steps.ts, BLOCKED.md, reports/release-check-2.json
- 되돌리기 비용: 낮음

## ASM-220 · M8 · gap · 2026-12-10T11:55Z
- 질문: M8 배정 AC 48개가 qa/traceability.yaml에 없다. E2E로만 검증하는 9개(AC-00-08·01-03·01-44·01-45·01-46·01-48·07-11·07-12·08-45)는 배정 위치(tests/acceptance/m8/) 밖이고, AC-06-99는 07장 AC-07-23 ④ 문장의 예시 가짜 ID다
- 근거 탐색: 07장 AC-07-23 ②④(배정 위치 강제·가짜 ID는 경고와 함께 M8), 09장 AC-09-12(나머지는 release/manual-checklist.md 등재), m4·m6 ui.test.ts 브리지 선례
- 선택: ① tests/acceptance/m8/ui.test.ts 브리지(Playwright 스펙 실행, states는 화면별 13개로 나눠 180s 안) ② AC-06-99는 manual-checklist에 "해당 없음" 행(사람 확인) ③ M8 매핑 48줄 추가 → qa:trace --upto M8 433/433, --audit 중복·리터럴 0
- 영향 범위: tests/acceptance/m8/ui.test.ts, qa/traceability.yaml, release/manual-checklist.md
- 되돌리기 비용: 낮음

## ASM-221 · M5 · gap · 2026-12-14T21:30Z
- 질문: 9.6.2 `mixed` 후보 4 = "warn 3개"를 Mock이 어떻게 만드나(BLK-028은 수리 대상 규칙만 사람 결정 대기, Mock 출력은 미구현으로 E_MOCK_SCENARIO → 슬롯 4 schema_valid=false가 골든 M3·M5를 끌어내림)
- 근거 탐색: 04장 4.5.3 LT-06·07(warn), 린터 stage-t 상수(light inverse [1,2], dark [0,1]), purposes sectionCount 최소 5
- 선택: 섹션 전부 pad 0(LT-07) + bg 같은 값 연속(LT-06 run) + inverse 개수 범위 밖(light 0개, dark 끝 두 섹션 inverse 2개). error 규칙·스키마는 그대로. 수리 대상에 넣을지는 BLK-028 결정 몫(파이프라인 무변경)
- 영향 범위: packages/llm/src/mock.ts(warnThreeTree)
- 되돌리기 비용: 낮음

## ASM-222 · M5 · gap · 2026-12-14T21:55Z
- 질문: Mock gen_layout이 patternRaw 그대로 덱에 없는 선택 슬롯 참조(saas PS-3 showcase.caption = work.items#0, 회전한 portfolio 트리의 work.items#4)를 내 deckRefsOk에서 initial·repair_schema 모두 실패 → 골든 saas·portfolio 잡에서 슬롯 0·1·5 등이 schema_valid=false(M3·M5 미달)
- 근거 탐색: 9.6.2 "ok 보장"·실모델은 덱을 보고 참조, blocks.json showcase.caption required=false, 06장 deckRefsOk(범위 밖 = 스키마 실패)
- 선택: Mock에서 patternRaw 뒤 받은 덱 기준으로 범위 밖 선택 copy 슬롯만 제거(contact.* 제외, 필수 슬롯은 그대로). 장애 주입은 그 뒤 적용. design-spec patternRaw(픽스처·폴백 공용)는 바꾸지 않음
- 영향 범위: packages/llm/src/mock.ts(dropDanglingOptional)
- 되돌리기 비용: 낮음

## ASM-223 · M7 · gap · 2026-12-14T22:10Z
- 질문: 골든 M3(스키마 유효율, 수리 후, 후보 단위)에 예산 초과로 호출이 budget_skipped된 repair 후보 행(모델 출력 없음, schema_valid=false)을 넣나
- 근거 탐색: 07장 M3 정의 "04장 repair 후 통과 비율(후보 단위)", 6.9.4 budget_skipped(호출 안 함), 골든 수용 테스트는 --mock-cost-per-job 0.25로 예산 건너뜀을 일부러 만든다
- 선택: 후보에 연결된 llm_calls가 전부 budget_skipped인 행은 M3 분모에서 뺀다(출력이 없으니 스키마 판정 대상 아님). 예산 건너뜀 자체는 기존 지표·경고로 따로 보인다
- 영향 범위: scripts/eval/golden-metrics.ts
- 되돌리기 비용: 낮음

## ASM-224 · M7 · gap · 2026-12-14T20:40Z
- 질문: AIL-14의 "입력 키워드"에 description·audience를 넣나(구현은 keywords·keyPoints·tags만 → 골든 smoke 비폴백 시안 23/23에 (b) warn, M9.warnMean 1.04 > 1)
- 근거 탐색: 04장 4.6.3 CP-02 "브랜드 입력 키워드(`description`·`key_points`·`audience`의 명사)", 4.13.2 AIL-14 (a)(b)
- 선택: description·audience 어절에서 끝 조사·서술 어미 1개(입니다·을·를·은·는·과 등)를 뗀 줄기(≥ keyMinChars)를 키워드에 더한다(형태소 분석기 없이 결정론, ASM-120 ①과 같은 방식). `[` 시작 자리표시는 기존대로 제외
- 영향 범위: packages/linter/rules/AIL-14.ts
- 되돌리기 비용: 낮음

## ASM-225 · M7 · gap · 2026-12-14T21:00Z
- 질문: Mock gen_copy saas 덱 feature.items가 3개라 process·feature가 함께 있는 패턴(PS-4·회전)에서 patternRaw가 index를 0부터 다시 써 LT-09(덱 참조 중복) → G-01 실패(골든 GS-01 슬롯 5·다양성 재호출, partial 원인)
- 근거 탐색: 04장 4.6.2 feature.items 3–5, copy-deck.ts many(…, 3, 5), fixtures/layouts/saas-ps4-03(덱 5 = process 3 + feature 2), 9.6.2 "ok 보장"
- 선택: Mock saas 덱 feature.items를 상한 5개로 만든다. patternRaw(폴백 공용)는 그대로
- 영향 범위: packages/llm/src/mock.ts(synthDeck)
- 되돌리기 비용: 낮음
- 참고: mixed@4(ASM-221)는 전 섹션 pad 0이 AIL-07 (b) error가 되어 "warn 3개"가 아니라 error(G-09)로 노출 불가가 된다. 04장 4.12 lint.warn = 규칙 ID 집합이라 트리 변경만으로 서로 다른 warn 규칙 3개를 만들 수단이 부족 → BLK-028 결정과 함께 둔다(이번에 바꾸지 않음)

## ASM-226 · M5 · gap · 2026-12-14T22:20Z
- 질문: 04장 4.10.2 `nav.wordmark` 넘침(t-lead → t-body → 375 2줄 허용, nav 높이 auto)의 예산 폭과 푸터(big-type 아님) 워드마크 넘침 처리(AC-04-46 ② 30자에서 G-06 겹침·G-04 가로 넘침, verify:m5 미해결 실패)
- 근거 탐색: 04장 4.10.2·AC-04-46 ②, 03장 3.1.5a nav.wordmark·3.8.1 headlineBudget 계수, AC-03-45 ④(하향 단계 허용), M6 AC-06-41 넘침 픽스처(라틴 40자 연속 → G-04 기대)
- 선택: ① renderer `navWordmarkFit(name, tokens, container)` = 3.8.1 계수로 한 줄 예산(1280 글자 영역 = 콘텐츠 4/12 − 24, 375 = 343 × 3/4, ×0.85). t-lead 초과 → `data-step="t-body"`, t-body도 초과 → `data-wrap="on"`(white-space normal, flex 축소, 높이 auto. 줄바꿈은 768 이상에서도 필요할 때만 생김) ② `.tf-wordmark--footer`는 white-space normal(한글은 음절 사이 줄바꿈, 끊김 없는 라틴 연속은 그대로 넘쳐 G-04 → 수정 루프)
- 영향 범위: packages/renderer/src/compile.ts, css/components.ts, css/blocks/chrome.ts
- 되돌리기 비용: 낮음

## ASM-227 · M7 · gap · 2026-12-14T22:20Z
- 질문: `pnpm ingest tag`(ASM-179 ③)의 대상·표본, 5.6.2 l2 키와 03장 택소노미 키 대응(5.6.2 `palette_structure_id`·`image_style_id`는 05장에만 있음), temp 환경에서 캡처 없는 시드의 이미지
- 근거 탐색: 05장 5.6.1~5.6.4·5.7.3·AC-05-16~18, 06장 vlm_tags·llm_calls(purpose ref_tag)·env 표 REF_TAGGING_BUDGET_USD, data/taxonomy/taxonomy.json, db:seed temp 라벨(op·primary, l2 = 03장 키)
- 선택: ① l2 대응 = depth_id↔depth.style, layout_pattern_id↔layout.grid_mode, palette_structure_id↔color.palette_id, image_style_id↔media.mode(열거값 = 택소노미 values). texture_grain은 사람 라벨 대응이 없어 κ 측정 불가 → 항상 null 저장 ② 대상 = active 사이트. op·primary 라벨 있음 = 평가 집합(ρ·κ, 캡처 있으면 원값 저장), 없음 = 관측 집합(최신 ok 캡처 필수, κ 미달 속성 null 저장). 이미지 = ref-screenshots full을 960×1800(top cover). live는 스크린샷 없으면 건너뜀, mock은 결정적 자리표시 바이트(외부 전송 없음) ③ ρ = Spearman(vlm 중앙값 정규화 vs 라벨 (y−1)/4), 융합 = 5-fold 학습 fold MSE 역수 가중(auto = 최신 reference_l1, 없으면 vlm만) ④ 검증 = 구조 위반 무효(1회 repair_schema 재요청 후 schema_invalid 기록), l2 범위 밖 값만 null ⑤ 처리자: processors.yaml 미등록은 mock도 호출 0·종료 1, live는 승인·effective_from까지 ⑥ 예산 = 호출 전 추정(6.9.4 ③)이 REF_TAGGING_BUDGET_USD 초과 시 중단·종료 1 ⑦ Mock tagText l2는 위 키의 열거값을 입력 해시로 고름(이전엔 빈 문자열)
- 영향 범위: apps/ingest/src/{tag,cli}.ts, packages/llm/src/mock.ts
- 되돌리기 비용: 낮음

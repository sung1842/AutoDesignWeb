# 취향핏(TasteFit) 실행·배포 런북

09장 9.1.1·9.9.2가 정한 문서다. 클린 클론에서 로컬 전체 기동 → 익명 진단 → 생성(mock) → 내보내기까지 이 문서의 명령만으로 재현한다.
원격 배포·원격 DB 변경은 **사람이 수동 트리거하는 CI 잡**으로만 한다(06장 6.13.3, 09장 D-0912). 이 문서의 배포 절은 사람용 절차다.

## 1. 준비물

| 항목 | 버전·조건 |
|---|---|
| Node.js | `.nvmrc`(22) |
| pnpm | 9(corepack) |
| PostgreSQL | 16(native 프로파일, `initdb`·`pg_ctl` 경로에 있음). Docker가 있으면 supabase 프로파일 |
| Python 3 | fontTools(기본) + `brotli`(폰트 서브셋) |
| 브라우저 | Playwright chromium(`@playwright/test` 정확 버전과 같은 리비전, `pnpm env:check-browsers`) |

## 2. 클린 클론에서 로컬 기동(native 프로파일)

```bash
git clone https://github.com/sung1842/AutoDesignWeb.git tastefit && cd tastefit
corepack enable
pnpm install --frozen-lockfile
pip install --break-system-packages brotli
pnpm typecheck            # tsc -b: 패키지 dist 빌드(vitest·guard가 dist를 읽는다)
pnpm env:init             # .env.local에 로컬 비밀 4개 생성(LOCAL_JWT_SECRET 등). 실제 키는 넣지 않는다
pnpm db:native up         # /tmp/tastefit-pg(포트 54322) 기동
pnpm db:reset             # shim + 마이그레이션
pnpm db:seed              # 유형·프리셋·레퍼런스·고위험 브랜드
pnpm survey:build         # 진단 자극물 WebP → /tmp/tastefit-storage(새 컨테이너마다 필요, 약 7분)
pnpm dev:stack            # PG :54322 · web :3000 · preview :3001 · worker health :8081
```

- `pnpm env:init`은 비밀 4개만 쓴다. `pnpm dev:stack`은 `.env.example`의 비어 있지 않은 값을 기본값으로 깔지만, `db:seed`·`survey:build`를 따로 돌릴 때는 `.env.example`의 값 있는 비밀 아닌 줄(`DATABASE_URL_DIRECT` 등)을 `.env.local`에 덧붙인다.
- 얕은 클론이면 `git fetch --unshallow` 후 `PROGRESS.md` `tags:` 맵의 태그를 로컬에 만든다(원격 태그 푸시 불가, AD-020·AD-022).
- LLM은 항상 `LLM_MODE=mock`(기본). 실제 키로 로컬 테스트를 돌리지 않는다(09장 F14).

## 3. 사용자 흐름 확인(브라우저 :3000)

1. `/` → [진단 시작] → 문항 응답 → 결과(`/d/<id>/result`): 유형·5축·가이드·닮은 사이트, [결과 공유하기](링크 복사·이미지 저장).
2. [이 취향으로 내 사이트 시안 만들기] → 로그인(매직링크: local 드라이버는 메일 대신 `dev_mail_outbox` 테이블에 기록, 링크를 브라우저에 붙여 넣는다) → 동의 → 브리프 입력 → 생성(`/g/<jobId>`, Mock 공급자).
3. 시안 선택 → 편집(`/edit/<mockupId>`) → [내보내기] → HTML zip·React zip·디자인 토큰 내려받기.
4. 내 기록(`/me`): 진단 결과·프로젝트·한도·로그아웃·탈퇴.
5. 운영 콘솔(`/admin`): `ADMIN_EMAILS`에 있는 계정으로 로그인 → `/admin/mfa`에서 인증 앱 등록·코드 입력(aal2) → KPI·플래그·잡·신고·문의·사용자 등 ADM-01~13.

## 4. 검증 명령

```bash
pnpm guard                # 잠금·금지 패턴·의존성·테스트 수(BLOCKED 항목만 남으면 종료 코드 3)
pnpm verify:fast          # 빠른 단위·계약 검사
pnpm verify:m7            # 마일스톤 검증(수십 분~수 시간). 실행 중 커밋하지 말 것 → 워크트리에서
pnpm qa:trace --audit     # AC 배정·리터럴 감사
pnpm secrets:scan         # 비밀 유출 검사(CI는 .gitleaks.toml로 gitleaks)
pnpm eval:golden --mode mock --smoke     # 골든 스모크(8잡), 리포트 eval/reports/<reportId>.json
pnpm release:check --stage G2 --golden-report eval/reports/<reportId>.json
```

- verify는 작업 트리를 읽는다: `git worktree add /tmp/tf-verify <커밋>` 후 그 안에서 실행한다.
- 폰트 서브셋 캐시(`/tmp/tastefit-harness-fonts`)가 비어 있으면 2코어에서 렌더 테스트가 느리다. 큰 verify 전에 한 번 데운다.

## 5. 데이터·자산 재생성

| 명령 | 산출 |
|---|---|
| `pnpm seed:temp` | 사람 데이터가 없을 때 임시 시드(`provenance: temp`) |
| `pnpm data:validate` | 데이터 스키마·provenance 요약 |
| `pnpm survey:build` | 진단 자극물(manifest.lock) |
| `pnpm og:build` | 유형별 OG 이미지 8장(apps/web/public/og) |
| `pnpm assets:registry` | 자산 레지스트리(temp) |

## 6. 배포(사람 전용, 06장 6.13.3)

순서는 항상 **DB → worker → web**. 에이전트는 실행하지 않는다.

1. staging(수동 workflow_dispatch): Supabase 마이그레이션 적용 → worker 이미지(`docker/worker.Dockerfile`)를 Fly 앱 `tastefit-worker-stg`(`deploy/fly.worker.stg.toml`)로 배포 → `e2e:smoke`(live 1건)·선택 `eval:golden --smoke`.
2. prod(staging 성공 sha만): expand 마이그레이션만 포함됐는지 확인 → worker 롤링(`deploy/fly.worker.toml`, SIGTERM 후 30s 드레인) → web promote(`apps/web/vercel.json`, icn1) → `/api/health/deep`(관리자) 확인 → 진단만 스모크.
3. 비밀값은 Fly secrets·Vercel 환경 변수로만 넣는다(06장 6.13.2 표). `NODE_ENV=production`에서 `LLM_MODE=mock`·`MOCK_LLM_*`·`RETENTION_NOW`가 있으면 기동이 거부된다.
4. 롤백은 06장 6.13.5 절차(코드 먼저 되돌리고, contract 마이그레이션은 되돌리지 않는다).

## 7. 운영

- 킬 스위치·예산: `/admin/flags`(GEN_ENABLED·SHARE_ENABLED·SIGNUP_ENABLED·BETA_INVITE_ONLY·예산 값, 60초 안 반영, 감사 1행).
- 알림: `ALERT_WEBHOOK_URL`이 있으면 웹훅, 없으면 콘솔(worker 5분 주기 `runAlerts`).
- 보관 기간 잡: worker가 매일 18:00 UTC(03:00 KST) `retention:sweep`. 수동: `pnpm retention:sweep`.
- 개인정보 유출 사고: `docs/runbooks/privacy-incident.md`.
- 골든 live 실행·모델 승격은 사람 일(09장 9.9.3): 키 설정 후 `LLM_MODE=record pnpm eval:golden --mode live`.

## 8. 자주 막히는 곳

| 증상 | 조치 |
|---|---|
| `db:seed` 실패 "relation ... does not exist" | `pnpm db:reset` 먼저 |
| e2e quiz가 대체 텍스트로 실패 | `/tmp/tastefit-storage` 비어 있음 → `pnpm survey:build` |
| vitest·guard:count가 모듈을 못 찾음 | `pnpm typecheck`로 dist 빌드 |
| psql에서 행이 0개로 보임 | RLS: `set role service_role;` 후 조회 |
| 디스크 부족 | `/tmp/tastefit-*`·`.next`·`test-results` 정리 |

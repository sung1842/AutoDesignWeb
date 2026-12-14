# Supabase로 실행하기 (AD-039)

이 저장소의 기본 실행(테스트·verify)은 로컬 native Postgres다. 실서비스·배포는 아래 env로 Supabase를 쓴다.
비밀값은 저장소에 넣지 않는다(.env.local 또는 배포 환경 변수).

## env (배포 환경 / Supabase에 접속 가능한 PC)
```
APP_ENV=local            # 배포 시 staging|prod (그때 MAIL_DRIVER·TURNSTILE_DRIVER도 실제 드라이버 필요)
STACK_PROFILE=supabase
AUTH_DRIVER=supabase
STORAGE_DRIVER=supabase
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
STORAGE_PUBLIC_ORIGIN=https://<project-ref>.supabase.co
# 대시보드 Connect 버튼의 문자열. 비밀번호의 특수문자는 URL 인코딩(# → %23)
DATABASE_URL_POOLED=postgresql://postgres.<project-ref>:<비밀번호>@<pooler-host>:6543/postgres
DATABASE_URL_DIRECT=postgresql://postgres:<비밀번호>@db.<project-ref>.supabase.co:5432/postgres
```

## 처음 한 번
1. 스키마: `packages/db/supabase/migrations/*.sql`을 파일명 순서로 SQL Editor에서 실행(완료: 2026-12-14).
2. 버킷: `pnpm supabase:storage-setup` (버킷 7개 생성 + 왕복 점검, 완료: 2026-12-14).
3. 시드 데이터: `seed-supabase.sql`(db:seed + survey:build 결과)을 SQL Editor에서 실행.
4. Auth 설정(대시보드 Authentication):
   - URL Configuration: Site URL = 서비스 주소, Redirect URLs에 `<서비스 주소>/auth/callback` 추가.
   - 실제 사용자에게 매직링크를 보내려면 SMTP 설정 필요(기본 SMTP는 팀원 주소·시간당 몇 통만).
5. 점검: `pnpm supabase:auth-check` (GoTrue 토큰 흐름, 서명 검증, 로그아웃, 계정 삭제).

## 알려진 제약
- Claude 클라우드 작업 환경은 HTTPS만 나가므로 Postgres 직접 접속(web·worker 런타임)은 여기서 검증할 수 없다.

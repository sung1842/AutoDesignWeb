# 인증 공급자 메타데이터 실측(08장 AC-08-29·36·55, T-13·S-25)

- 상태: native 프로파일(shim) 기준 초안. 실제 GoTrue 테이블·컬럼 덤프는 CI(Supabase 로컬 스택)에서 채운다(needs_ci).
- 최소화 규칙: `auth.users.raw_user_meta_data`·`auth.identities.identity_data` 키 ⊆ {`email`, `email_verified`, `provider_id`, `sub`, `iss`} (06장 `minimize_auth_metadata`).
- 보관: `auth.audit_log_entries`·`auth.sessions` 90일(`auth_audit_90d`), 탈퇴 시 그 사용자 행 즉시 삭제(06장 6.2.5 ⑥b).

| 검사 | 프로파일 | 결과 | 날짜 |
|---|---|---|---|
| native shim 키 집합(AC-08-29) | native | pass(tests/acceptance/m7/privacy.test.ts) | 2026-12-04 |
| `gotrue-auth-tables`: GoTrue `auth` 스키마 실측 컬럼 덤프 | supabase | needs_ci(미실행) | — |
| `gotrue-google-metadata`: Google 가입 후 메타데이터 키 | supabase | needs_ci(미실행) | — |

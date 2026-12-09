# 개인정보 유출 사고 대응(08장 8.7.11)

`provenance: temp` — 연락처·신고 요건은 사람이 원문 확인 후 채운다(HUMAN_TODO).

## 연락처

| 역할 | 연락처 |
|---|---|
| 개인정보 보호책임자 | (사람 기입) |
| 정보주체 문의 창구 | `/support`(문의 종류: 개인정보) |
| 신고 기관 | 개인정보보호위원회·KISA(요건·기한 원문 확인 필요) |

## 절차

| 단계 | 기한 | 행동 |
|---|---|---|
| 탐지·차단 | 인지 즉시 | 키 회수·교체(Supabase service role·LLM 키·`PREVIEW_SIGNING_SECRET`·`LOCAL_JWT_SECRET`), 해당 경로 차단(`/admin/flags`: GEN_ENABLED·SHARE_ENABLED·SIGNUP_ENABLED false), 증거 보존(구조화 로그·`admin_audit_logs` 스냅샷) |
| 범위 파악 | 24시간 | 영향 테이블·행 수·정보주체 수 산정(06장 개인 데이터 테이블 목록 기준) |
| 정보주체 통지 | 인지 후 72시간 안 | 유출 항목·시점·경위·대응·피해 최소화 방법·문의처를 이메일과 사이트 공지로 통지 |
| 기관 신고 | 법정 요건 해당 시 72시간 안 | 개인정보보호위원회·KISA 신고 |
| 사후 | 14일 | 원인 분석 문서(`docs/postmortems/<날짜>.md`), 재발 방지 조치 |

## 키 교체 메모

- `CONSENT_HASH_KEY`는 교체하지 않는다(해시 연속성, 06장 S-21). 유출 시 사람이 영향과 재해시 방안을 결정한다.
- `PREVIEW_SIGNING_SECRET` 교체 중에는 `PREVIEW_SIGNING_SECRET_PREV`로 이전 키를 잠시 허용한다.

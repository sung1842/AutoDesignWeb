# 마이그레이션 리뷰 체크리스트 (05장 AC-05-31, 06장 6.3)

새 마이그레이션 파일을 합치기 전에 아래를 모두 확인한다.

- [ ] additive 변경만: 새 테이블·새 nullable 열·새 인덱스·새 뷰. 기존 열 삭제·이름 변경·타입 축소·NOT NULL 추가(기본값 없는)는 금지
- [ ] 05장 5.12(Phase 2 자동 수집·급등 감지·군집)를 받을 자리는 새 테이블(`trend_observations_auto`, `trend_signals`, `style_clusters` 등)과 기존 `sources`·`reference_*` 테이블의 nullable 열 추가만으로 수용한다 — MVP 테이블 구조를 바꾸지 않는다
- [ ] Phase 2 기능은 기능 플래그(`config/feature-flags.json`) off 또는 미구현 상태로 둔다(자동 SourceAdapter 스케줄·급등 감지·군집)
- [ ] RLS: 새 테이블은 `enable row level security` + 정책, 사용자 데이터와 트렌드 집계 테이블 사이 조인 없음(R-35)
- [ ] `pnpm db:migrate-check`·`pnpm db:schema-parity` 녹색, 빈 DB 2회 적용 녹색

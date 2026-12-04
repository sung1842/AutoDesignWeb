// 06장 6.6 보관 실행 규칙 레코드(S-20 원천, ASM-168). 08장 8.7.7 표의 행마다 1개. 배열 순서대로 실행한다
// (후보 삭제 → renders_orphan). $now = 주입 시계. table 규칙은 where로 1,000행씩 지우고, bucket·특수 규칙은 runner의 핸들러가 처리한다.
export interface RetentionRule {
  id: string;
  table?: string;
  bucket?: string;
  /** 파라미터화된 SQL 조건($now = 주입 시계). bucket 규칙은 설명용 조건. */
  where: string;
  storageColumns?: string[];
  batch: number;
}

const B = 1000;
export const RETENTION_RULES: RetentionRule[] = [
  { id: "brief_drafts_24h", table: "brief_drafts", where: "expires_at <= $now", batch: B },
  {
    id: "anon_survey_30d",
    table: "diagnosis_sessions",
    where: "user_id is null and last_active_at < $now - interval '30 days'",
    batch: B,
  },
  {
    id: "candidates_unexposed_30d",
    table: "candidates",
    where:
      "created_at < $now - interval '30 days' and not exists (select 1 from mockups m where m.candidate_id = candidates.id)",
    batch: B,
  },
  {
    id: "renders_orphan",
    bucket: "renders",
    where:
      "not exists (select 1 from candidates c where c.render_hash = $hash) and not exists (select 1 from mockup_versions v where v.render_hash = $hash) and not exists (select 1 from reports r where r.evidence->'objectPaths' ? $path)",
    batch: B,
  },
  {
    id: "exports_7d",
    table: "exports",
    bucket: "exports",
    where: "object_path is not null and created_at < $now - interval '7 days'",
    storageColumns: ["object_path"],
    batch: B,
  },
  {
    id: "llm_payloads_30d",
    table: "llm_calls",
    bucket: "llm-payloads",
    where: "payload_path is not null and created_at < $now - interval '30 days'",
    storageColumns: ["payload_path"],
    batch: B,
  },
  {
    id: "consents_archive_1y",
    table: "consents_archive",
    where: "archived_at < $now - interval '1 year'",
    batch: B,
  },
  { id: "sanctions_expired", table: "sanctions", where: "until < $now", batch: B },
  {
    id: "abuse_holds_expired",
    table: "abuse_holds",
    where:
      "until < $now and not exists (select 1 from reports r where r.id = any(abuse_holds.report_ids) and r.status in ('open','hidden'))",
    batch: B,
  },
  {
    id: "rights_unverified_7d",
    table: "rights_requests",
    where: "status = 'awaiting_verification' and received_at < $now - interval '7 days'",
    batch: B,
  },
  {
    id: "abuse_evidence_90d",
    bucket: "abuse-evidence",
    where:
      "exists (select 1 from reports r where r.id = $report_id and r.status in ('dismissed','actioned') and r.handled_at < $now - interval '90 days')",
    batch: B,
  },
  {
    id: "admin_audit_1y",
    table: "admin_audit_logs",
    where: "created_at < $now - interval '1 year'",
    batch: B,
  },
  {
    id: "auth_audit_90d",
    table: "auth.audit_log_entries",
    where: "created_at < $now - interval '90 days'",
    batch: B,
  },
  {
    id: "ref_shot_90d",
    table: "reference_captures",
    bucket: "ref-screenshots",
    where: "screenshot_deleted_at is null and captured_at < $now - interval '90 days'",
    storageColumns: ["screenshot_first_path", "screenshot_full_path"],
    batch: B,
  },
  {
    id: "idempotency_24h",
    table: "idempotency_keys",
    where: "created_at < $now - interval '24 hours'",
    batch: B,
  },
  {
    id: "rate_limits_48h",
    table: "rate_limits",
    where: "window_start < $now - interval '48 hours'",
    batch: B,
  },
  { id: "events_1y", table: "events", where: "ts < $now - interval '1 year'", batch: B },
  {
    id: "rights_closed_1y",
    table: "rights_requests",
    where: "closed_at is not null and closed_at < $now - interval '1 year'",
    batch: B,
  },
  {
    id: "reports_handled_1y",
    table: "reports",
    where:
      "handled_at is not null and status in ('dismissed','actioned') and handled_at < $now - interval '1 year'",
    batch: B,
  },
  {
    id: "support_closed_1y",
    table: "support_tickets",
    where: "closed_at is not null and closed_at < $now - interval '1 year'",
    batch: B,
  },
];

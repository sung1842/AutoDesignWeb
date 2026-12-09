import type { AdmKey } from "../../../copy/admin";

/** 00장 10.1 ADM-01~13 메뉴(경로는 e2e/m7/admin.spec PAGES와 같다). */
export const ADMIN_NAV: { href: string; key: AdmKey }[] = [
  { href: "/admin", key: "nav.home" },
  { href: "/admin/metrics", key: "nav.metrics" },
  { href: "/admin/flags", key: "nav.flags" },
  { href: "/admin/jobs", key: "nav.jobs" },
  { href: "/admin/reports", key: "nav.reports" },
  { href: "/admin/support", key: "nav.support" },
  { href: "/admin/users", key: "nav.users" },
  { href: "/admin/references", key: "nav.references" },
  { href: "/admin/survey-items", key: "nav.surveyItems" },
  { href: "/admin/eval-sets", key: "nav.evalSets" },
  { href: "/admin/blocked-brands", key: "nav.blockedBrands" },
  { href: "/admin/rights-requests", key: "nav.rightsRequests" },
  { href: "/admin/invites", key: "nav.invites" },
  { href: "/admin/audit-logs", key: "nav.auditLogs" },
];

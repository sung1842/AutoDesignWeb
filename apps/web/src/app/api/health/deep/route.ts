// GET /api/health/deep(06장 6.12, 관리자만 — 아니면 404): 로직은 src/server/admin.ts.
import { route } from "../../../../server/next";

export const dynamic = "force-dynamic";
export const GET = route;

// 06장 6.4.3 /api/admin/*(00장 10.1 ADM-01~13): 로직은 src/server/admin.ts(adminDispatch, 비관리자 404).
import { route } from "../../../../server/next";

export const dynamic = "force-dynamic";
export const GET = route;
export const POST = route;
export const PATCH = route;
export const DELETE = route;

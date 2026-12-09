// 06장 6.4.3 관리자 API(00장 10.1): 로직은 src/server/admin.ts(adminDispatch, 비관리자·없는 경로 404).
import { route } from "../../../../server/next";

export const dynamic = "force-dynamic";
export const GET = route;
export const POST = route;
export const DELETE = route;

// 6.11.4 GET {PREVIEW_ORIGIN}/render/{kind}/{id}: 로직은 src/server/preview-host.ts(ASM-129).
import { previewRoute } from "../../../../server/next";

export const dynamic = "force-dynamic";
export const GET = previewRoute;

// 6.11.4·6.6.1 자산 서빙(WEB_ORIGIN·preview 호스트 공통): 로직은 src/server/static-assets.ts(ASM-133).
import { assetRoute } from "../../../../server/next";

export const dynamic = "force-dynamic";
export const GET = assetRoute;
export const HEAD = assetRoute;

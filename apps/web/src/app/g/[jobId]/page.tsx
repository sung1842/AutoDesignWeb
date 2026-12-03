// S07 생성 대기 → S08 시안 비교(01장 1.6·1.7). 같은 경로에서 상태에 따라 바뀐다.
import { cookies } from "next/headers";
import { jobPurpose, jobVariantPlain } from "../../../server/generations";
import { makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { Gen } from "./gen";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const jar = await cookies();
  // v_fit 설명의 {용도 라벨}(1.15.3). 소유 잡이 아니면 null → 카드 API가 404를 보여 준다
  const c = makeCtx(new Request("http://local/", { headers: { cookie: jar.toString() } }));
  const purpose = await jobPurpose(c, appDeps(), jobId);
  const plain = await jobVariantPlain(c, appDeps(), jobId);
  return <Gen jobId={jobId} purpose={purpose} plain={plain} />;
}

// S02 진단 화면(01장 1.4).
import { forcedState } from "../../../lib/dev-state";
import { S02_STATES } from "../../../lib/survey-states";
import { Survey } from "./survey";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const forced = forcedState(await searchParams, S02_STATES);
  return <Survey id={id} forced={forced ?? undefined} />;
}

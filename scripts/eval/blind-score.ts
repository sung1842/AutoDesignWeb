// pnpm eval:blind:score <evalSetId> — 07장 7.8·AC-07-09(ASM-177 ③): 세트의 eval_judgments → JSON
// {protocol, n(tie 제외), ties, ratio, wilsonLow, wilsonHigh, pValue(단측 이항), pass, …}. 대상 쪽 = baseline이 아닌 ref.
// 합격선은 config/thresholds.json release.blind·release.promotion(7.8.2~7.8.5). tie > 20%면 pass=false·reason "ties"(7.8.1).
import { createDbPort, q } from "../../packages/db/src/index.js";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { binomUpperP, tally, wilson } from "./stats.js";

const TIE_MAX = 0.2; // 7.8.1 "tie 비율 > 20%면 판정 보류"
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

async function main(): Promise<number> {
  const id = process.argv[2] ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    process.stderr.write("eval:blind:score <evalSetId(uuid)>\n");
    return 2;
  }
  const url = process.env.DATABASE_URL_DIRECT;
  if (!url) {
    process.stderr.write("eval:blind:score: DATABASE_URL_DIRECT 필요\n");
    return 2;
  }
  const db = createDbPort(url);
  try {
    const set = (
      await db.withService((tx) => q(tx, "select protocol from eval_sets where id = $1", [id]))
    ).rows[0];
    if (!set) {
      process.stderr.write(`eval:blind:score: 세트 없음 ${id}\n`);
      return 2;
    }
    const protocol = String(set.protocol);
    const rows = (
      await db.withService((tx) =>
        q(
          tx,
          "select left_ref, right_ref, chosen, ai_like_left, ai_like_right, score from eval_judgments where eval_set_id = $1",
          [id],
        ),
      )
    ).rows as {
      left_ref: string;
      right_ref: string;
      chosen: string | null;
      ai_like_left: boolean | null;
      ai_like_right: boolean | null;
      score: number | null;
    }[];
    const t = tally(rows, (ref) => ref !== "baseline");
    const ratio = t.n ? t.wins / t.n : 0;
    const w = wilson(t.wins, t.n);
    const tieRate = rows.length ? t.ties / rows.length : 0;
    // P-1b "AI 같다" 판정률(쌍마다 각 쪽 체크)
    let aiSys = 0;
    let aiBase = 0;
    let aiN = 0;
    for (const r of rows) {
      if (r.ai_like_left === null || r.ai_like_right === null) continue;
      aiN++;
      const sysLeft = r.left_ref !== "baseline";
      if (sysLeft ? r.ai_like_left : r.ai_like_right) aiSys++;
      if (sysLeft ? r.ai_like_right : r.ai_like_left) aiBase++;
    }
    const aiLikeSystem = aiN ? aiSys / aiN : null;
    const aiLikeBaseline = aiN ? aiBase / aiN : null;
    const reasons: string[] = [];
    const B = (k: string): number => thresholdNumber(`release.blind.${k}`);
    if (protocol === "P-1") {
      if (aiLikeSystem === null) reasons.push("ai_like_missing");
      else {
        if (aiLikeSystem > B("aiLikeRateMax")) reasons.push("ai_like_rate");
        if (
          aiLikeBaseline !== null &&
          aiLikeSystem > aiLikeBaseline * B("aiLikeVsBaselineMaxRatio")
        )
          reasons.push("ai_like_vs_baseline");
      }
    } else if (protocol === "P-2") {
      if (ratio < B("baselinePrefMin")) reasons.push("ratio");
      if (w.low < B("baselinePrefLbMin")) reasons.push("wilson_low");
    } else if (protocol === "P-3") {
      if (t.n < thresholdNumber("release.promotion.blindPairs")) reasons.push("blind_pairs");
      if (w.low < thresholdNumber("release.promotion.wilsonLbMin")) reasons.push("wilson_low");
    } else if (protocol === "P-4") {
      if (ratio < B("personalPrefMin")) reasons.push("ratio");
      if (w.low < B("personalPrefLbMin")) reasons.push("wilson_low");
    } else if (protocol === "P-5") {
      const s = rows.map((r) => r.score).filter((x): x is number => typeof x === "number");
      const mean = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
      if (mean < B("makerMeanMin")) reasons.push("maker_mean");
    }
    if (tieRate > TIE_MAX) reasons.push("ties");
    const out = {
      evalSetId: id,
      protocol,
      n: t.n,
      wins: t.wins,
      ties: t.ties,
      ratio: r4(ratio),
      wilsonLow: r4(w.low),
      wilsonHigh: r4(w.high),
      pValue: r4(binomUpperP(t.wins, t.n)),
      aiLikeSystem: aiLikeSystem === null ? null : r4(aiLikeSystem),
      aiLikeBaseline: aiLikeBaseline === null ? null : r4(aiLikeBaseline),
      pass: reasons.length === 0,
      reasons,
    };
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    return 0;
  } finally {
    await db.close();
  }
}

main().then(
  (c) => process.exit(c),
  (e: unknown) => {
    process.stderr.write(`eval:blind:score 실패: ${String(e)}\n`);
    process.exit(2);
  },
);

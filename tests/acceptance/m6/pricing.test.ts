// M6 페이크 도어(9.4.8, 00장 9.6·D-007, 01장 S14): 가격 숫자 0, [출시 알림 받기] → paywall_interest(server) 1행.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KO } from "../../../apps/web/src/copy/ko.js";
import { paywallInterest } from "../../../apps/web/src/server/events.js";
import { makeCtx } from "../../../apps/web/src/server/http.js";
import { openPipe, type Pipe } from "../_support/pipe.js";

let P: Pipe;
beforeAll(async () => {
  P = await openPipe("tastefit_m6price");
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("S14 /pricing 페이크 도어", () => {
  it("D-007 요금 문구에 가격 숫자·통화 기호 0, 버튼 라벨 ≤ 12자", () => {
    const pricing = Object.entries(KO).filter(([k]) => k.startsWith("pricing."));
    expect(pricing.length).toBeGreaterThan(0);
    for (const [k, v] of pricing)
      expect(String(v), k).not.toMatch(/[₩$€]|\d[\d,]*\s*원|원\s*\/|USD|KRW/);
    expect(KO["pricing.cta"].length).toBeLessThanOrEqual(12);
    expect(KO["pricing.beta"]).toBe("지금은 무료 베타예요.");
  });
  it("[출시 알림 받기] → paywall_interest{placement:'pricing'} 서버 이벤트 1행(비로그인 anon)", async () => {
    const c = makeCtx(new Request("http://local/pricing"));
    const r = await paywallInterest(c, { db: P.db }, null, "pricing");
    expect(r.loggedIn).toBe(false);
    expect(c.issued).toMatch(/^[0-9a-f-]{36}$/);
    const ev = await P.rows(
      "select source, props, user_id from events where name = 'paywall_interest' and anon_id = $1",
      [c.issued],
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({
      source: "server",
      props: { placement: "pricing" },
      user_id: null,
    });
  });
});

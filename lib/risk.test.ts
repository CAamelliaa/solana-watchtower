import { describe, expect, it } from "vitest";
import { assessRisk } from "./risk";
import type { TokenRiskInput } from "./types";

// Clean baseline: nothing triggers. Every test changes ONE field from here.
function clean(overrides: Partial<TokenRiskInput> = {}): TokenRiskInput {
  return {
    address: "So11111111111111111111111111111111111111112",
    symbol: "TEST",
    name: "Test Token",
    dex: "Raydium",
    poolAddress: "testpool",
    priceUsd: 1.0,
    priceChange1hPct: 0,
    priceChange24hPct: 2,
    volume24hUsd: 100_000,
    volumeSpikeX: 1,
    liquidityUsd: 500_000,
    liquidityChange1hPct: 0,
    fdvUsd: 10_000_000,
    marketCapUsd: 9_000_000,
    poolAgeHours: 720,
    txCount24h: 1200,
    top10HoldersPct: 20,
    buyTaxPct: 0,
    sellTaxPct: 0,
    honeypotSuspected: false,
    ...overrides,
  };
}

describe("assessRisk — clean baseline", () => {
  it("scores 0 with no reasons when nothing triggers", () => {
    const r = assessRisk(clean());
    expect(r.score).toBe(0);
    expect(r.level).toBe("low");
    expect(r.reasons).toEqual([]);
  });
});

describe("assessRisk — rule 1: liquidity drop 1h", () => {
  it("adds 30 when liquidity falls 35% in 1h", () => {
    const r = assessRisk(clean({ liquidityChange1hPct: -35 }));
    expect(r.score).toBe(30);
    expect(r.level).toBe("medium");
    expect(r.reasons.map((x) => x.code)).toEqual(["liquidity_drop_1h"]);
    expect(r.reasons[0].triggeredValue).toBe(-35);
    expect(r.reasons[0].threshold).toBe(-30);
  });

  it("does not trigger at -29.9%", () => {
    expect(assessRisk(clean({ liquidityChange1hPct: -29.9 })).score).toBe(0);
  });

  it("triggers exactly at -30%", () => {
    expect(assessRisk(clean({ liquidityChange1hPct: -30 })).score).toBe(30);
  });
});

describe("assessRisk — rule 2: price drop 1h", () => {
  it("adds 25 when price falls 25% in 1h", () => {
    const r = assessRisk(clean({ priceChange1hPct: -25 }));
    expect(r.score).toBe(25);
    expect(r.reasons.map((x) => x.code)).toEqual(["price_drop_1h"]);
  });

  it("does not trigger at -19.9%", () => {
    expect(assessRisk(clean({ priceChange1hPct: -19.9 })).score).toBe(0);
  });
});

describe("assessRisk — rule 3: high tax", () => {
  it("adds 25 once when sell tax is 15%", () => {
    const r = assessRisk(clean({ sellTaxPct: 15 }));
    expect(r.score).toBe(25);
    expect(r.reasons).toHaveLength(1);
    expect(r.reasons[0].code).toBe("high_tax");
  });

  it("adds 25 once even when both buy and sell tax are high", () => {
    const r = assessRisk(clean({ buyTaxPct: 20, sellTaxPct: 20 }));
    expect(r.score).toBe(25);
    expect(r.reasons).toHaveLength(1);
  });

  it("does not trigger at exactly 10%", () => {
    expect(assessRisk(clean({ buyTaxPct: 10, sellTaxPct: 10 })).score).toBe(0);
  });
});

describe("assessRisk — rule 4: honeypot floor", () => {
  it("floors the score at 90 when honeypot is suspected and nothing else triggers", () => {
    const r = assessRisk(clean({ honeypotSuspected: true }));
    expect(r.score).toBe(90);
    expect(r.level).toBe("critical");
    expect(r.reasons.map((x) => x.code)).toEqual(["honeypot_suspected"]);
  });

  it("floors at 90 even when other rules already add points", () => {
    const r = assessRisk(
      clean({ honeypotSuspected: true, priceChange1hPct: -25 }),
    );
    // 25 (price) floored to 90, not 25 + 90.
    expect(r.score).toBe(90);
  });
});

describe("assessRisk — rule 5: holder concentration", () => {
  it("adds 15 when top-10 holders own 60%", () => {
    const r = assessRisk(clean({ top10HoldersPct: 60 }));
    expect(r.score).toBe(15);
    expect(r.reasons.map((x) => x.code)).toEqual(["holder_concentration"]);
  });

  it("does not trigger at exactly 50%", () => {
    expect(assessRisk(clean({ top10HoldersPct: 50 })).score).toBe(0);
  });
});

describe("assessRisk — rule 6: new pool", () => {
  it("adds 10 when the pool is 5 hours old", () => {
    const r = assessRisk(clean({ poolAgeHours: 5 }));
    expect(r.score).toBe(10);
    expect(r.reasons.map((x) => x.code)).toEqual(["new_pool"]);
  });

  it("does not trigger at exactly 24h", () => {
    expect(assessRisk(clean({ poolAgeHours: 24 })).score).toBe(0);
  });
});

describe("assessRisk — rule 7: volume spike", () => {
  it("adds 10 when 24h volume is 6x the previous 24h", () => {
    const r = assessRisk(clean({ volumeSpikeX: 6 }));
    expect(r.score).toBe(10);
    expect(r.reasons.map((x) => x.code)).toEqual(["volume_spike_24h"]);
  });

  it("does not trigger at 4.9x", () => {
    expect(assessRisk(clean({ volumeSpikeX: 4.9 })).score).toBe(0);
  });
});

describe("assessRisk — combined", () => {
  it("caps at 100 when every rule fires", () => {
    const r = assessRisk(
      clean({
        liquidityChange1hPct: -40,
        priceChange1hPct: -30,
        buyTaxPct: 15,
        sellTaxPct: 15,
        top10HoldersPct: 70,
        poolAgeHours: 2,
        volumeSpikeX: 8,
        honeypotSuspected: true,
      }),
    );
    // Raw sum 30+25+25+15+10+10 = 115, honeypot floor 90, cap 100.
    expect(r.score).toBe(100);
    expect(r.level).toBe("critical");
    expect(r.reasons).toHaveLength(7);
  });

  it("adds rules independently: liquidity + price = 55", () => {
    const r = assessRisk(
      clean({ liquidityChange1hPct: -35, priceChange1hPct: -25 }),
    );
    expect(r.score).toBe(55);
    expect(r.level).toBe("medium");
  });
});

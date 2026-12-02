import type { RiskAssessment, RiskLevel, RiskReason, TokenRiskInput } from "./types";

// Solana Watchtower risk engine — pure function, no I/O, no network, no LLM.
// Every point comes from a deterministic rule over CoinGecko /onchain numbers.
// The LLM layer (later) only turns `reasons` into plain language; it never
// changes the score or invents a number.
//
// Rules (v0.1, frozen for the hackathon submission):
//   1. Liquidity -30% or worse in 1h ............ +30
//   2. Price -20% or worse in 1h ............... +25
//   3. Buy tax >10% OR sell tax >10% ........... +25 (once, not per side)
//   4. Honeypot suspected ...................... floor: score is at least 90
//   5. Top-10 holders >50% ..................... +15
//   6. Pool age <24h ........................... +10
//   7. 24h volume spike >=5x ................... +10
//   Total is capped at 100.

export const RISK_RULES = {
  liquidityDrop1hPct: -30,
  priceDrop1hPct: -20,
  taxPct: 10,
  honeypotFloor: 90,
  top10HoldersPct: 50,
  poolAgeHours: 24,
  volumeSpikeX: 5,
  maxScore: 100,
} as const;

function levelFor(score: number): RiskLevel {
  if (score >= 90) return "critical";
  if (score >= 60) return "high";
  if (score >= 30) return "medium";
  return "low";
}

export function assessRisk(input: TokenRiskInput): RiskAssessment {
  const reasons: RiskReason[] = [];
  let score = 0;

  // 1. Liquidity drained in the last hour.
  if (input.liquidityChange1hPct <= RISK_RULES.liquidityDrop1hPct) {
    score += 30;
    reasons.push({
      code: "liquidity_drop_1h",
      label: "Liquidity dropped sharply in 1h",
      points: 30,
      triggeredValue: input.liquidityChange1hPct,
      threshold: RISK_RULES.liquidityDrop1hPct,
      detail: `Liquidity changed ${input.liquidityChange1hPct}% in 1h (threshold ${RISK_RULES.liquidityDrop1hPct}%).`,
    });
  }

  // 2. Price crashed in the last hour.
  if (input.priceChange1hPct <= RISK_RULES.priceDrop1hPct) {
    score += 25;
    reasons.push({
      code: "price_drop_1h",
      label: "Price dropped sharply in 1h",
      points: 25,
      triggeredValue: input.priceChange1hPct,
      threshold: RISK_RULES.priceDrop1hPct,
      detail: `Price changed ${input.priceChange1hPct}% in 1h (threshold ${RISK_RULES.priceDrop1hPct}%).`,
    });
  }

  // 3. High buy or sell tax (once, even if both sides are high).
  const maxTax = Math.max(input.buyTaxPct, input.sellTaxPct);
  if (maxTax > RISK_RULES.taxPct) {
    score += 25;
    reasons.push({
      code: "high_tax",
      label: "High buy/sell tax",
      points: 25,
      triggeredValue: maxTax,
      threshold: RISK_RULES.taxPct,
      detail: `Buy tax ${input.buyTaxPct}%, sell tax ${input.sellTaxPct}% (threshold >${RISK_RULES.taxPct}%).`,
    });
  }

  // 5. Top-10 holders concentrate supply. (Rule 4, the honeypot floor,
  // is applied after the sum, below.)
  if (input.top10HoldersPct > RISK_RULES.top10HoldersPct) {
    score += 15;
    reasons.push({
      code: "holder_concentration",
      label: "Top-10 holders concentrate supply",
      points: 15,
      triggeredValue: input.top10HoldersPct,
      threshold: RISK_RULES.top10HoldersPct,
      detail: `Top-10 holders own ${input.top10HoldersPct}% of supply (threshold >${RISK_RULES.top10HoldersPct}%).`,
    });
  }

  // 6. Very new pool — little track record.
  if (input.poolAgeHours < RISK_RULES.poolAgeHours) {
    score += 10;
    reasons.push({
      code: "new_pool",
      label: "Pool is very new",
      points: 10,
      triggeredValue: input.poolAgeHours,
      threshold: RISK_RULES.poolAgeHours,
      detail: `Pool age ${input.poolAgeHours}h (threshold <${RISK_RULES.poolAgeHours}h).`,
    });
  }

  // 7. Volume spiked — attention, not proof of danger on its own.
  if (input.volumeSpikeX >= RISK_RULES.volumeSpikeX) {
    score += 10;
    reasons.push({
      code: "volume_spike_24h",
      label: "24h volume spiked",
      points: 10,
      triggeredValue: input.volumeSpikeX,
      threshold: RISK_RULES.volumeSpikeX,
      detail: `24h volume is ${input.volumeSpikeX}x the previous 24h (threshold >=${RISK_RULES.volumeSpikeX}x).`,
    });
  }

  // 4. Honeypot suspected: floor the score at 90, whatever the sum says.
  if (input.honeypotSuspected) {
    reasons.push({
      code: "honeypot_suspected",
      label: "Honeypot / cannot-sell signal",
      points: 0,
      triggeredValue: true,
      threshold: true,
      detail: "Honeypot / cannot-sell signal reported — score floored at 90.",
    });
    score = Math.max(score, RISK_RULES.honeypotFloor);
  }

  // Cap at 100.
  score = Math.min(score, RISK_RULES.maxScore);

  const level = levelFor(score);
  const summary =
    reasons.length === 0
      ? `${input.symbol}: no risk rule triggered. Score ${score}/100 (${level}).`
      : `${input.symbol}: ${reasons.map((r) => r.label).join("; ")}. Score ${score}/100 (${level}).`;

  return { score, level, reasons, summary };
}

import { assessRisk, RISK_RULES } from "./risk";
import type { TokenRiskInput } from "./types";

// The frozen engine takes numbers. Missing numeric evidence is NaN here,
// never JSON null (null <= -20 is false, but null < 24 is true).
export function assessObservedRisk(input: TokenRiskInput) {
  const missing: string[] = [];
  const signals = {
    liquidity_drop_1h: input.liquidityChange1hPct,
    price_drop_1h: input.priceChange1hPct,
    holder_concentration: input.top10HoldersPct,
    new_pool: input.poolAgeHours,
    volume_spike_24h: input.volumeSpikeX,
  };
  for (const [rule, value] of Object.entries(signals)) if (!Number.isFinite(value)) missing.push(rule);
  if (input.honeypotSuspected == null) missing.push("honeypot_suspected");
  const buy = Number.isFinite(input.buyTaxPct);
  const sell = Number.isFinite(input.sellTaxPct);
  const knownTax = buy ? input.buyTaxPct : input.sellTaxPct;
  if ((!buy || !sell) && !(knownTax > RISK_RULES.taxPct)) missing.push("high_tax");
  // -Infinity is the identity of Math.max. It is never reported as an observed tax.
  const risk = assessRisk(buy !== sell ? { ...input,
    buyTaxPct: buy ? input.buyTaxPct : -Infinity, sellTaxPct: sell ? input.sellTaxPct : -Infinity,
  } : input);
  if (buy !== sell) {
    const reason = risk.reasons.find(r => r.code === "high_tax");
    if (reason) reason.detail = (buy ? "Buy" : "Sell") + " tax " + knownTax + "%; other side unavailable.";
  }
  if (missing.length) risk.summary = "Observed score ≥" + risk.score + "/100. Missing evidence for: " + missing.join(", ") + ".";
  return { ...risk, scoreIsLowerBound: missing.length > 0, unassessedRules: missing };
}

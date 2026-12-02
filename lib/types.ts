// Shared types for Solana Watchtower v0.1.
// All numbers come from CoinGecko /onchain (or the mock that mirrors it).
// No number is ever invented by the LLM layer — the risk engine only
// reads the fields below.

export interface TokenRiskInput {
  /** Token mint address on Solana. */
  address: string;
  symbol: string;
  name?: string;
  /** DEX / pool venue, e.g. "Raydium", "Orca", "Pump.fun". */
  dex?: string;
  poolAddress?: string;
  /** Current price in USD. */
  priceUsd: number;
  /** 1h price change in percent, e.g. -25 means -25%. */
  priceChange1hPct: number;
  /** 24h price change in percent. */
  priceChange24hPct: number;
  /** 24h trading volume in USD. */
  volume24hUsd: number;
  /** 24h volume vs the previous 24h, as a multiple. 5 = 5x spike. */
  volumeSpikeX: number;
  /** Current liquidity in USD. */
  liquidityUsd: number;
  /** 1h liquidity change in percent, e.g. -35 means -35%. */
  liquidityChange1hPct: number;
  fdvUsd: number;
  marketCapUsd: number;
  /** Pool age in hours. */
  poolAgeHours: number;
  txCount24h: number;
  /** Share of supply held by the top 10 holders, 0-100. */
  top10HoldersPct: number;
  /** Buy tax in percent. */
  buyTaxPct: number;
  /** Sell tax in percent. */
  sellTaxPct: number;
  /** CoinGecko / GeckoTerminal honeypot / cannot-sell signal. */
  honeypotSuspected: boolean | null;
  /** Live numbers unavailable upstream are NaN in memory and null in JSON. */
  missingFields?: string[];
  gtScore?: number | null;
  recentTradeCount?: number;
  hourlyWindowEnd?: string;
}

export interface RiskReason {
  code: string;
  label: string;
  /** Points added by this rule (0 for the honeypot floor note). */
  points: number;
  /** The value that triggered the rule, e.g. -35. */
  triggeredValue: number | boolean;
  /** The threshold it crossed, e.g. -30. */
  threshold: number | boolean;
  detail: string;
}

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface RiskAssessment {
  unassessedRules?: string[];
  scoreIsLowerBound?: boolean;
  score: number; // 0-100
  level: RiskLevel;
  reasons: RiskReason[];
  /** One-line human summary. Template-generated from reasons, not LLM. */
  summary: string;
}

type JsonNumbers<T> = { [K in keyof T]: T[K] extends number ? number | null : T[K] };
export interface TokenSnapshot extends JsonNumbers<TokenRiskInput> {
  scannedAt: string; // ISO timestamp
  risk: RiskAssessment;
}

export interface WatchlistEntry {
  address: string;
  symbol: string;
  name?: string;
  addedAt: string; // ISO timestamp
}

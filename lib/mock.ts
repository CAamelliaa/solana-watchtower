// Mock CoinGecko /onchain data for v0.1 — clearly marked MOCK everywhere.
// Shape mirrors the real endpoints so swapping in a real key is a one-file
// change in lib/coingecko.ts:
//   GET /onchain/networks/solana/tokens/{address}
//   GET /onchain/networks/solana/pools/{pool_address}
//   GET /onchain/networks/solana/tokens/{address}/pools
//   GET /onchain/networks/solana/pools/{pool_address}/trades
//   GET /onchain/tokens/solana/{address} (top holders / token info)
// Real values below are illustrative, NOT live prices. Do not present
// mock numbers as live market data.
import type { TokenRiskInput } from "./types";

export const MOCK_TOKENS: TokenRiskInput[] = [
  {
    address: "So11111111111111111111111111111111111111112",
    symbol: "wSOL",
    name: "Wrapped SOL",
    dex: "Raydium",
    poolAddress: "mock-pool-wsol-usdc",
    priceUsd: 72.19,
    priceChange1hPct: -0.4,
    priceChange24hPct: -1.4,
    volume24hUsd: 1_850_000_000,
    volumeSpikeX: 1.1,
    liquidityUsd: 420_000_000,
    liquidityChange1hPct: -0.2,
    fdvUsd: 39_000_000_000,
    marketCapUsd: 39_000_000_000,
    poolAgeHours: 8760,
    txCount24h: 980_000,
    top10HoldersPct: 12,
    buyTaxPct: 0,
    sellTaxPct: 0,
    honeypotSuspected: false,
  },
  {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin (Solana)",
    dex: "Orca",
    poolAddress: "mock-pool-usdc-sol",
    priceUsd: 1.0,
    priceChange1hPct: 0.01,
    priceChange24hPct: 0.0,
    volume24hUsd: 640_000_000,
    volumeSpikeX: 1.0,
    liquidityUsd: 310_000_000,
    liquidityChange1hPct: 0.1,
    fdvUsd: 72_000_000_000,
    marketCapUsd: 72_000_000_000,
    poolAgeHours: 8000,
    txCount24h: 410_000,
    top10HoldersPct: 28,
    buyTaxPct: 0,
    sellTaxPct: 0,
    honeypotSuspected: false,
  },
  {
    // Illustrative long-tail example: new Pump.fun token, several rules fire.
    address: "MockPump111111111111111111111111111111111111",
    symbol: "MOCKPUMP",
    name: "Mock Pump Token (demo)",
    dex: "Pump.fun",
    poolAddress: "mock-pool-pump",
    priceUsd: 0.00042,
    priceChange1hPct: -32,
    priceChange24hPct: -58,
    volume24hUsd: 180_000,
    volumeSpikeX: 7.2,
    liquidityUsd: 24_000,
    liquidityChange1hPct: -41,
    fdvUsd: 420_000,
    marketCapUsd: 410_000,
    poolAgeHours: 9,
    txCount24h: 3400,
    top10HoldersPct: 64,
    buyTaxPct: 0,
    sellTaxPct: 12,
    honeypotSuspected: false,
  },
];

export function findMockToken(address: string): TokenRiskInput | undefined {
  return MOCK_TOKENS.find(
    (t) => t.address.toLowerCase() === address.toLowerCase(),
  );
}

/** Generic mock for an address we have no fixture for — labelled as such. */
export function genericMockToken(address: string): TokenRiskInput {
  return {
    address,
    symbol: "UNKNOWN",
    name: "Unknown token (mock)",
    dex: "Unknown",
    poolAddress: "mock-pool-unknown",
    priceUsd: 0,
    priceChange1hPct: 0,
    priceChange24hPct: 0,
    volume24hUsd: 0,
    volumeSpikeX: 1,
    liquidityUsd: 0,
    liquidityChange1hPct: 0,
    fdvUsd: 0,
    marketCapUsd: 0,
    poolAgeHours: 0,
    txCount24h: 0,
    top10HoldersPct: 0,
    buyTaxPct: 0,
    sellTaxPct: 0,
    honeypotSuspected: false,
  };
}

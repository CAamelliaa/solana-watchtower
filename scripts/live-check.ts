// One-off live check — NOT part of the frontend bundle.
// Usage: npm run live-check
// Prints, for wSOL and USDC: price, liquidity, source (live/mock),
// missing fields, and the error when a live call fails.
// Cross-checks the price against the keyless /simple/price endpoint,
// which is a separate public endpoint and is NOT the /onchain data path.
// No key is read from anywhere except the COINGECKO_API_KEY env var;
// nothing here writes a key to any file.
// With no key, the app serves labelled mock data (source: "mock").
// With a key, a live failure throws instead of silently serving mock.
import { fetchOnchainToken } from "../lib/coingecko";

const TOKENS = [
  {
    label: "wSOL",
    address: "So11111111111111111111111111111111111111112",
    simplePriceId: "solana",
  },
  {
    label: "USDC",
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    simplePriceId: "usd-coin",
  },
] as const;

async function simplePriceUsd(id: string): Promise<number | undefined> {
  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd`,
      { signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) return undefined;
    const json = (await res.json()) as Record<string, { usd?: number }>;
    return json[id]?.usd;
  } catch {
    return undefined;
  }
}

async function main(): Promise<void> {
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      apiKeySet: Boolean(process.env.COINGECKO_API_KEY?.trim()),
      apiBase:
        process.env.COINGECKO_API_BASE?.trim() ||
        "https://pro-api.coingecko.com/api/v3 (default)",
    }),
  );
  for (const t of TOKENS) {
    const crossCheck = await simplePriceUsd(t.simplePriceId);
    try {
      const { source, token } = await fetchOnchainToken(t.address);
      console.log(
        JSON.stringify(
          {
            token: t.label,
            address: t.address,
            symbol: token.symbol,
            priceUsd: token.priceUsd,
            priceChange1hPct: token.priceChange1hPct,
            priceChange24hPct: token.priceChange24hPct,
            volume24hUsd: token.volume24hUsd,
            liquidityUsd: token.liquidityUsd,
            fdvUsd: token.fdvUsd,
            marketCapUsd: token.marketCapUsd,
            poolAgeHours: token.poolAgeHours,
            txCount24h: token.txCount24h,
            dex: token.dex,
            poolAddress: token.poolAddress,
            source,
            missingFields: token.missingFields ?? [],
            error: null,
            crossCheckSimplePriceUsd: crossCheck ?? null,
          },
          null,
          2,
        ),
      );
    } catch (err) {
      console.log(
        JSON.stringify(
          {
            token: t.label,
            address: t.address,
            source: "error",
            error: err instanceof Error ? err.message : String(err),
            crossCheckSimplePriceUsd: crossCheck ?? null,
          },
          null,
          2,
        ),
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

# Solana Watchtower

Watchtower for Solana long-tail tokens — an agent that researches, monitors,
decides and acts on CoinGecko data. Built for the **Long Tail hackathon**
(CoinGecko API + Superteam), **AI Agents** track.

> Without a CoinGecko key, the app serves labelled mock data. Set a Demo or
> Pro key on the server to switch the scan to live Solana data.

## What it does

- **Watchlist** — add Solana tokens by mint address (`/api/watchlist`).
- **Scan** — fetch price, 1h/24h change, volume, liquidity, FDV/market cap,
  pool age, tx count, top-10 holders, buy/sell tax and honeypot signals
  (`/api/scan`).
- **Brief** — `GET /api/brief` summarizes the watchlist in Chinese. Add
  `?address=<mint>` for one token. Each entry includes its observed score,
  level, triggered reasons and unassessed rules. Partial scores are lower bounds.
- **Risk engine** — deterministic 0–100 score from the numbers above, with
  one reason per triggered rule (`lib/risk.ts`). The agent layer only turns
  reasons into plain language; it never changes a score or invents a number.
- **Dashboard** — watchlist table + token detail (price, change, liquidity,
  risk score, reasons).

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # risk-engine tests (vitest)
npm run build
npm run live-check # wSOL + USDC vs CoinGecko; no key -> labelled mock
```

## CoinGecko API — which endpoints

Set `COINGECKO_API_KEY` in the server environment or in `.env.local`.
For an Analyst key use the default `https://pro-api.coingecko.com/api/v3`.
For a Demo key set `COINGECKO_API_BASE=https://api.coingecko.com/api/v3`.
The adapter chooses the corresponding authentication header. No key is needed
for an explicitly requested GeckoTerminal public diagnostic via
`fetchPublicOnchainToken(address)`. The public path is separate from app mode.

| Solana resource under `/onchain/networks/solana` | Used for |
| --- | --- |
| `/tokens/{mint}` | Mint identity, USD price, FDV, verified market cap |
| `/tokens/{mint}/pools` | Ranked pool selection, pool liquidity, age, changes and 24h buy/sell count |
| `/pools/{pool}/trades` | Recent swap sample count, independent of 24h transaction count |
| `/tokens/{mint}/info`, `/tokens/{mint}/top_holders` | GT score, holder concentration, available security fields |
| `/pools/{pool}/ohlcv/hour` | Two consecutive closed 24h USD-volume windows and quote-side price changes |

Within the returned pool list, selection prefers the first base-side pool,
then the first quote-side pool. Pool liquidity, volume, age and transaction
count refer to that pool. Price, FDV and market cap come from the token resource.
A new pool has no full-window price change until it is old enough.
One-hour liquidity change requires a nonzero same-pool observation from one hour
earlier (±1 minute) in the same server process. Restarting the process resets
that history. Missing numbers serialize to `null`, and `missingFields` names
unavailable inputs. Partial scores expose `scoreIsLowerBound` and
`unassessedRules`. The associated level applies only to the observed points.
An upstream failure surfaces as an error. Successful snapshots are cached for 30s.

For mainnet authenticity verification use `GET /api/verify?address=<mint>` and
optionally `&pool=<address>`. This checks the RPC genesis hash, initialized token
mint, indexed mint/pool relationship and pool program owner. It returns finalized
slots and Solscan links. Additional DEX deployments need a verified owner mapping.
`SOLANA_RPC_URL` overrides the public mainnet RPC URL.

**Key safety:** the key lives only in server-side `.env` (gitignored).
It is never imported by frontend code, never committed, never shown in
screenshots or the demo video. Any screen showing CoinGecko data carries
"Data by CoinGecko API".

## Where Solana is used

- Only Solana-network pools and tokens are scanned (`/onchain/networks/solana/...`).
- Each token shows its mint address, DEX venue (Raydium / Orca / Pump.fun…)
  and pool address. No other chain is supported in v0.1.

## How the risk score works

`lib/risk.ts` — pure function, no I/O. Input is one token snapshot, output
is `{ score 0–100, level, reasons[] }`, each reason carrying the triggered
value and the threshold it crossed.

| Rule | Points |
| --- | --- |
| Liquidity −30% or worse in 1h | +30 |
| Price −20% or worse in 1h | +25 |
| Buy tax >10% **or** sell tax >10% (once, not per side) | +25 |
| Honeypot / cannot-sell signal | floor: score is at least 90 |
| Top-10 holders >50% of supply | +15 |
| Pool age <24h | +10 |
| 24h volume ≥5× the previous 24h | +10 |

Total is capped at 100. Levels: 0–29 low, 30–59 medium, 60–89 high,
90–100 critical.

## What v0.1 does NOT do

- No auto-trading, no wallet connection, no login, no payments.
- No Telegram / X posting, no multi-chain, no external database
  (watchlist is a local JSON file, `data/watchlist.json`, gitignored).

## Submission (Long Tail)

- Deadline: **2026-12-15 23:59 UTC** (07:59 Beijing, 2026-12-16).
- Submit on Superteam Earn: public GitHub repo + demo video (≤3 min) +
  project name + CoinGecko API role + Solana usage + team names on X.
- Results: 2026-12-22.

import { promises as fs } from "fs";
import path from "path";
import { getApiKey } from "./onchain";
import type { WatchlistEntry } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const WATCHLIST_FILE = path.join(DATA_DIR, "watchlist.json");

// Seed: the three mock tokens, so /api/scan has something to show on
// first run without a real key.
const SEED: WatchlistEntry[] = [
  {
    address: "So11111111111111111111111111111111111111112",
    symbol: "wSOL",
    name: "Wrapped SOL",
    addedAt: new Date().toISOString(),
  },
  {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin (Solana)",
    addedAt: new Date().toISOString(),
  },
  {
    address: "MockPump111111111111111111111111111111111111",
    symbol: "MOCKPUMP",
    name: "Mock Pump Token (demo)",
    addedAt: new Date().toISOString(),
  },
];

function visible(entries: WatchlistEntry[]) {
  return getApiKey() ? entries.filter(e => e.address !== "MockPump111111111111111111111111111111111111") : entries;
}

export async function readWatchlist() {
  return visible(await readStoredWatchlist());
}

async function readStoredWatchlist(): Promise<WatchlistEntry[]> {
  try {
    const raw = await fs.readFile(WATCHLIST_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WatchlistEntry[]) : SEED;
  } catch {
    return SEED;
  }
}

async function writeWatchlist(entries: WatchlistEntry[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(WATCHLIST_FILE, JSON.stringify(entries, null, 2));
}

export async function addToWatchlist(
  entry: Omit<WatchlistEntry, "addedAt">,
): Promise<{ entries: WatchlistEntry[]; added: boolean }> {
  const entries = await readStoredWatchlist();
  const exists = entries.some(
    (e) => e.address.toLowerCase() === entry.address.toLowerCase(),
  );
  if (exists) return { entries: visible(entries), added: false };
  const next = [
    ...entries,
    { ...entry, addedAt: new Date().toISOString() },
  ];
  await writeWatchlist(next);
  return { entries: visible(next), added: true };
}

export async function removeFromWatchlist(
  address: string,
): Promise<{ entries: WatchlistEntry[]; removed: boolean }> {
  const entries = await readStoredWatchlist();
  const next = entries.filter(
    (e) => e.address.toLowerCase() !== address.toLowerCase(),
  );
  const removed = next.length !== entries.length;
  if (removed) await writeWatchlist(next);
  return { entries: visible(next), removed };
}

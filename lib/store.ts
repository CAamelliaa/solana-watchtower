import { promises as fs } from "fs";
import { randomUUID } from "node:crypto";
import path from "path";
import { checkAddress, DataError, getApiKey } from "./onchain";
import type { WatchlistEntry } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const WATCHLIST_FILE = path.join(DATA_DIR, "watchlist.json");
const MOCK_MINT = "MockPump111111111111111111111111111111111111";
let hasStoredWatchlist = false;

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
    address: MOCK_MINT,
    symbol: "MOCKPUMP",
    name: "Mock Pump Token (demo)",
    addedAt: new Date().toISOString(),
  },
];

function visible(entries: WatchlistEntry[]) {
  return getApiKey() ? entries.filter(e => e.address !== MOCK_MINT) : entries;
}

export async function readWatchlist() {
  return visible(await readStoredWatchlist());
}

async function readStoredWatchlist(): Promise<WatchlistEntry[]> {
  let raw: string;
  try {
    raw = await fs.readFile(WATCHLIST_FILE, "utf8");
    hasStoredWatchlist = true;
  } catch (error) {
    if (!hasStoredWatchlist && (error as NodeJS.ErrnoException).code === "ENOENT") return SEED;
    throw new DataError("WATCHLIST_READ_FAILED", "Could not read the watchlist.", 500);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new DataError("WATCHLIST_INVALID", "Watchlist contains invalid JSON.", 500);
  }
  if (!Array.isArray(parsed)) throw new DataError("WATCHLIST_INVALID", "Expected a watchlist array.", 500);
  for (const [i, entry] of parsed.entries()) {
    if (typeof entry?.address !== "string" || typeof entry.symbol !== "string" || !entry.symbol.trim()
        || typeof entry.addedAt !== "string" || !Number.isFinite(Date.parse(entry.addedAt))
        || (entry.name !== undefined && typeof entry.name !== "string")) {
      throw new DataError("WATCHLIST_INVALID", `Invalid fields in watchlist entry ${i + 1}.`, 500);
    }
    // v0.2 persisted the built-in mock row alongside user entries.
    if (entry.address === MOCK_MINT && entry.symbol === "MOCKPUMP") continue;
    try {
      checkAddress(entry.address);
    } catch {
      throw new DataError("WATCHLIST_INVALID", `Invalid mint in watchlist entry ${i + 1}.`, 500);
    }
  }
  return parsed;
}

async function writeWatchlist(entries: WatchlistEntry[]): Promise<void> {
  const temp = path.join(DATA_DIR, `.watchlist-${randomUUID()}.tmp`);
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(temp, JSON.stringify(entries, null, 2), { flag: "wx", mode: 0o600 });
    await fs.rename(temp, WATCHLIST_FILE);
    hasStoredWatchlist = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") await fs.rm(temp, { force: true }).catch(() => {});
    throw new DataError("WATCHLIST_WRITE_FAILED", "Could not save the watchlist.", 500);
  }
}

let pending: Promise<void> = Promise.resolve();

function mutate(update: (entries: WatchlistEntry[]) => WatchlistEntry[]) {
  const result = pending.then(async () => {
    const entries = await readStoredWatchlist();
    const next = update(entries);
    const changed = next !== entries;
    if (changed) await writeWatchlist(next);
    return { entries: visible(next), changed };
  });
  // A failed operation rejects its own caller, without blocking later updates.
  pending = result.then(() => {}, () => {});
  return result;
}

export async function addToWatchlist(
  entry: Omit<WatchlistEntry, "addedAt">,
): Promise<{ entries: WatchlistEntry[]; added: boolean }> {
  const address = entry.address.trim();
  checkAddress(address);
  const symbol = entry.symbol.trim();
  if (!symbol) throw new DataError("INVALID_SYMBOL", "Expected a nonempty watchlist symbol.", 400);
  const { entries, changed } = await mutate(list => {
    if (list.some(e => e.address === address)) return list;
    return [...list, { ...entry, address, symbol, addedAt: new Date().toISOString() }];
  });
  return { entries, added: changed };
}

export async function removeFromWatchlist(
  address: string,
): Promise<{ entries: WatchlistEntry[]; removed: boolean }> {
  const mint = address.trim();
  if (mint !== MOCK_MINT) checkAddress(mint);
  const { entries, changed } = await mutate(list => {
    const next = list.filter(e => e.address !== mint);
    return next.length === list.length ? list : next;
  });
  return { entries, removed: changed };
}

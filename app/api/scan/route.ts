import { NextResponse } from "next/server";
import { fetchOnchainToken, useMock } from "@/lib/coingecko";
import { DataError } from "@/lib/onchain";
import { assessObservedRisk } from "@/lib/observed-risk";
import { readWatchlist } from "@/lib/store";
import type { TokenSnapshot } from "@/lib/types";

async function scan(addresses?: string[]) {
  const scannedAt = new Date().toISOString();
  const results: TokenSnapshot[] = [];
  try {
    const mints = addresses ?? (await readWatchlist()).map(entry => entry.address);
    for (const address of mints) {
      const { token } = await fetchOnchainToken(address);
      results.push({ ...token, scannedAt, risk: assessObservedRisk(token) });
    }
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    return NextResponse.json({ code: e.code, error: e.message }, {
      status: e.status, headers: e.retryAfter ? { "Retry-After": String(e.retryAfter) } : {},
    });
  }
  return NextResponse.json({ source: useMock() ? "mock" : "live", scannedAt, count: results.length, results });
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address");
  if (address !== null && !address.trim()) {
    return NextResponse.json({ code: "INVALID_ADDRESS", error: "Expected a Solana mint address." }, { status: 400 });
  }
  return scan(address === null ? undefined : [address]);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const addresses: string[] = Array.isArray(body?.addresses)
    ? body.addresses.filter((a: unknown) => typeof a === "string" && a.trim()) : [];
  if (!addresses.length) return NextResponse.json({ error: 'JSON body {"addresses": ["<solana mint>"]} is required' }, { status: 400 });
  return scan(addresses);
}

import { NextResponse } from "next/server";
import { DataError } from "@/lib/onchain";
import {
  addToWatchlist,
  readWatchlist,
  removeFromWatchlist,
} from "@/lib/store";

function watchlistError(error: unknown) {
  if (!(error instanceof DataError)) throw error;
  const field = error.code === "INVALID_ADDRESS" ? "address" : undefined;
  return NextResponse.json({ code: error.code, error: error.message, field }, { status: error.status });
}

export async function GET() {
  try {
    return NextResponse.json({ entries: await readWatchlist() });
  } catch (error) {
    return watchlistError(error);
  }
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "JSON body required" }, { status: 400 });
  }
  const { address, symbol, name } = body as Record<string, unknown>;
  if (typeof address !== "string" || address.trim() === "") {
    return watchlistError(new DataError("INVALID_ADDRESS", "address (Solana mint) is required", 400));
  }
  if (typeof symbol !== "string" || symbol.trim() === "") {
    return NextResponse.json(
      { error: "symbol is required" },
      { status: 400 },
    );
  }
  try {
    const { entries, added } = await addToWatchlist({
      address, symbol: symbol.trim().toUpperCase(),
      name: typeof name === "string" ? name : undefined,
    });
    return NextResponse.json({ entries, added }, { status: added ? 201 : 200 });
  } catch (error) {
    return watchlistError(error);
  }
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const address = searchParams.get("address");
  if (!address) {
    return NextResponse.json(
      { error: "query param ?address= is required" },
      { status: 400 },
    );
  }
  try {
    const { entries, removed } = await removeFromWatchlist(address);
    return NextResponse.json({ entries, removed });
  } catch (error) {
    return watchlistError(error);
  }
}

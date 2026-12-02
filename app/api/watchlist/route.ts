import { NextResponse } from "next/server";
import {
  addToWatchlist,
  readWatchlist,
  removeFromWatchlist,
} from "@/lib/store";

export async function GET() {
  const entries = await readWatchlist();
  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "JSON body required" }, { status: 400 });
  }
  const { address, symbol, name } = body as Record<string, unknown>;
  if (typeof address !== "string" || address.trim() === "") {
    return NextResponse.json(
      { error: "address (Solana mint) is required" },
      { status: 400 },
    );
  }
  if (typeof symbol !== "string" || symbol.trim() === "") {
    return NextResponse.json(
      { error: "symbol is required" },
      { status: 400 },
    );
  }
  const { entries, added } = await addToWatchlist({
    address: address.trim(),
    symbol: symbol.trim().toUpperCase(),
    name: typeof name === "string" ? name : undefined,
  });
  return NextResponse.json({ entries, added }, { status: added ? 201 : 200 });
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
  const { entries, removed } = await removeFromWatchlist(address);
  return NextResponse.json({ entries, removed });
}

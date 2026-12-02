import { NextResponse } from "next/server";
import { DataError } from "@/lib/onchain";
import { verifySolanaToken } from "@/lib/solana";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await verifySolanaToken(params.get("address") ?? "", params.get("pool") ?? undefined));
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return NextResponse.json({ code: error.code, error: error.message }, {
      status: error.status, headers: error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {},
    });
  }
}

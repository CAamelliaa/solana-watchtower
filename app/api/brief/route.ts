import { NextResponse } from "next/server";
import { fetchOnchainToken, useMock } from "../../../lib/coingecko";
import { assessObservedRisk } from "../../../lib/observed-risk";
import { DataError } from "../../../lib/onchain";
import { readWatchlist } from "../../../lib/store";
import type { RiskReason } from "../../../lib/types";

const number = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 6, useGrouping: false });

function describe(reason: RiskReason): string {
  if (reason.code === "honeypot_suspected") return "检测到疑似无法卖出的信号";
  if (typeof reason.triggeredValue !== "number") return reason.label;
  const value = number.format(Math.abs(reason.triggeredValue));
  switch (reason.code) {
    case "liquidity_drop_1h": return `1小时流动性下降 ${value}%`;
    case "price_drop_1h": return `1小时跌 ${value}%`;
    case "high_tax": return `已知买卖税率最高为 ${value}%`;
    case "holder_concentration": return `前十大持有人合计持有 ${value}%`;
    case "new_pool": return `池子创建仅 ${value} 小时`;
    case "volume_spike_24h": return `24小时交易量为前一日的 ${value} 倍`;
    default: return reason.label;
  }
}

export async function GET(request: Request) {
  const scannedAt = new Date().toISOString();
  const address = new URL(request.url).searchParams.get("address");
  try {
    if (address !== null && !address.trim()) throw new DataError("INVALID_ADDRESS", "Expected a Solana mint address.", 400);
    const addresses = address === null ? (await readWatchlist()).map(entry => entry.address) : [address];
    const briefs = [];
    let source: "mock" | "live" = useMock() ? "mock" : "live";
    for (const mint of addresses) {
      const result = await fetchOnchainToken(mint);
      source = result.source;
      const { token } = result;
      const { score, level, reasons, unassessedRules, scoreIsLowerBound } = assessObservedRisk(token);
      const explanation = reasons.map(describe).join("、") || "无规则触发";
      const qualifier = scoreIsLowerBound ? "（部分规则未评估，分数为下限）" : "";
      briefs.push({
        address: token.address, symbol: token.symbol, score, level,
        summary: `${token.symbol} ${score}分（${level}），${explanation}${qualifier}`,
        reasons, unassessedRules,
      });
    }
    return NextResponse.json({ source, scannedAt, count: briefs.length, briefs });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return NextResponse.json({ code: error.code, error: error.message }, {
      status: error.status, headers: error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {},
    });
  }
}

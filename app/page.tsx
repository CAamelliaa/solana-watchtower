"use client";

import { useCallback, useEffect, useState } from "react";
import type { TokenSnapshot, WatchlistEntry } from "@/lib/types";

interface ScanResponse {
  source: "mock" | "live";
  scannedAt: string;
  count: number;
  results: TokenSnapshot[];
}

function metric(value: number | null | undefined, unit = "", prefix = "") {
  return typeof value === "number" && Number.isFinite(value)
    ? prefix + value.toLocaleString(undefined, { maximumSignificantDigits: 8 }) + unit : "—";
}

function score(t: TokenSnapshot) {
  return t.risk.unassessedRules?.length ? "≥" + t.risk.score + " · partial" : t.risk.score + " · " + t.risk.level;
}

export default function Home() {
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [selected, setSelected] = useState<TokenSnapshot | null>(null);
  const [address, setAddress] = useState("");
  const [symbol, setSymbol] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [scanRes, wlRes] = await Promise.all([
        fetch("/api/scan"),
        fetch("/api/watchlist"),
      ]);
      if (!scanRes.ok) throw new Error((await scanRes.json().catch(() => ({}))).error ?? `scan failed: ${scanRes.status}`);
      if (!wlRes.ok) throw new Error(`watchlist failed: ${wlRes.status}`);
      const scanJson = (await scanRes.json()) as ScanResponse;
      const wlJson = (await wlRes.json()) as { entries: WatchlistEntry[] };
      setScan(scanJson);
      setWatchlist(wlJson.entries);
      setSelected((prev) =>
        prev
          ? (scanJson.results.find((r) => r.address === prev.address) ?? null)
          : (scanJson.results[0] ?? null),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addToken() {
    if (!address.trim() || !symbol.trim()) return;
    setError("");
    const res = await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: address.trim(), symbol: symbol.trim() }),
    });
    if (!res.ok) {
      setError(`add failed: ${res.status}`);
      return;
    }
    setAddress("");
    setSymbol("");
    await load();
  }

  async function removeToken(addr: string) {
    await fetch(`/api/watchlist?address=${encodeURIComponent(addr)}`, {
      method: "DELETE",
    });
    await load();
  }

  return (
    <main>
      <h1>Solana Watchtower</h1>
      <p className="sub">
        Watchtower for Solana long-tail tokens — research, monitor, decide,
        act on CoinGecko data. Data by CoinGecko API.
      </p>

      {scan?.source === "mock" && (
        <div className="banner">
          MOCK DATA — v0.1 runs on mock CoinGecko /onchain data. No real API
          key is configured yet. Mock numbers are not live market data.
        </div>
      )}

      <div className="card">
        <button onClick={() => void load()} disabled={loading}>
          {loading ? "Scanning…" : "Scan now"}
        </button>{" "}
        <span className="sub">
          {scan
            ? `${scan.count} tokens · ${scan.source} · ${new Date(scan.scannedAt).toLocaleString()}`
            : "—"}
        </span>
        {error && <p className="error">{error}</p>}
      </div>

      <div className="card">
        <h2>Watchlist</h2>
        <table>
          <thead>
            <tr>
              <th>Token</th>
              <th>Price</th>
              <th>1h</th>
              <th>24h</th>
              <th>Liquidity</th>
              <th>Risk</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(scan?.results ?? []).map((t) => (
              <tr
                key={t.address}
                className={selected?.address === t.address ? "selected" : ""}
                onClick={() => setSelected(t)}
              >
                <td>
                  <strong>{t.symbol}</strong>
                  <br />
                  <span className="mono">{t.address.slice(0, 12)}…</span>
                </td>
                <td>{metric(t.priceUsd, "", "$")}</td>
                <td>{metric(t.priceChange1hPct, "%")}</td>
                <td>{metric(t.priceChange24hPct, "%")}</td>
                <td>{metric(t.liquidityUsd, "", "$")}</td>
                <td>
                  <span className={`badge ${t.risk.unassessedRules?.length ? "" : t.risk.level}`}>
                    {score(t)}
                  </span>
                </td>
                <td>
                  <button
                    className="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeToken(t.address);
                    }}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          <input
            placeholder="Solana mint address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            size={44}
          />
          <input
            placeholder="Symbol"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            size={10}
          />
          <button onClick={() => void addToken()}>Add token</button>
        </p>
        <p className="sub">
          Watchlist entries: {watchlist.length} · stored locally in
          data/watchlist.json
        </p>
      </div>

      {selected && (
        <div className="card">
          <h2>
            {selected.symbol} — {selected.name ?? ""}
          </h2>
          <p className="mono">{selected.address}</p>
          <p>
            DEX: {selected.dex ?? "—"} · Pool:{" "}
            <span className="mono">{selected.poolAddress ?? "—"}</span>
          </p>
          <div className="kv">
            <div>
              <span>Price</span>
              <strong>{metric(selected.priceUsd, "", "$")}</strong>
            </div>
            <div>
              <span>1h change</span>
              <strong>{metric(selected.priceChange1hPct, "%")}</strong>
            </div>
            <div>
              <span>24h change</span>
              <strong>{metric(selected.priceChange24hPct, "%")}</strong>
            </div>
            <div>
              <span>24h volume</span>
              <strong>{metric(selected.volume24hUsd, "", "$")}</strong>
            </div>
            <div>
              <span>Liquidity</span>
              <strong>{metric(selected.liquidityUsd, "", "$")}</strong>
            </div>
            <div>
              <span>Liquidity 1h</span>
              <strong>{metric(selected.liquidityChange1hPct, "%")}</strong>
            </div>
            <div>
              <span>FDV / MCap</span>
              <strong>
                {metric(selected.fdvUsd, "", "$")} / {metric(selected.marketCapUsd, "", "$")}
              </strong>
            </div>
            <div>
              <span>Pool age</span>
              <strong>{metric(selected.poolAgeHours, "h")}</strong>
            </div>
            <div>
              <span>Top-10 holders</span>
              <strong>{metric(selected.top10HoldersPct, "%")}</strong>
            </div>
            <div>
              <span>Buy / Sell tax</span>
              <strong>
                {metric(selected.buyTaxPct, "%")} / {metric(selected.sellTaxPct, "%")}
              </strong>
            </div>
          </div>
          <p>
            Risk:{" "}
            <span className={`badge ${selected.risk.unassessedRules?.length ? "" : selected.risk.level}`}>
              {score(selected)}
            </span>
          </p>
          <p>{selected.risk.summary}</p>
          {selected.risk.reasons.length > 0 ? (
            <ul>
              {selected.risk.reasons.map((r) => (
                <li key={r.code}>
                  <strong>
                    {r.label} (+{r.points})
                  </strong>{" "}
                  — {r.detail}
                </li>
              ))}
            </ul>
          ) : (
            <p>{selected.risk.unassessedRules?.length ? "No observed rule triggered." : "No risk rule triggered."}</p>
          )}
        </div>
      )}
    </main>
  );
}

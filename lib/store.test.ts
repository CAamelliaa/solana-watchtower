import { promises as fs } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ray = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";
const porki = "9mPrpJgi72rBbZNRjNZ84xDWGRBaiSJo3CsoDsi5pump";
let dir: string;
let file: string;
let store: typeof import("./store");

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(process.cwd(), "data", "test-"));
  await fs.mkdir(path.join(dir, "data"));
  file = path.join(dir, "data", "watchlist.json");
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.stubEnv("COINGECKO_API_KEY", "");
  vi.resetModules();
  store = await import("./store");
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});

it("retains both concurrent additions", async () => {
  await fs.writeFile(file, "[]");
  await Promise.all([
    store.addToWatchlist({ address: ray, symbol: "RAY" }),
    store.addToWatchlist({ address: porki, symbol: "PORKI" }),
  ]);
  expect((await store.readWatchlist()).map(e => e.address).sort()).toEqual([ray, porki].sort());
});

it("keeps the original JSON intact after a partial write and accepts later writes", async () => {
  await store.addToWatchlist({ address: ray, symbol: "RAY" });
  const original = await fs.readFile(file, "utf8");
  const write = fs.writeFile.bind(fs);
  vi.spyOn(fs, "writeFile").mockImplementationOnce(async (target) => {
    await write(target, "[{");
    throw new Error("simulated interrupted write");
  });
  await expect(store.addToWatchlist({ address: porki, symbol: "PORKI" })).rejects.toThrow();
  expect(await fs.readFile(file, "utf8")).toBe(original);
  expect(await fs.readdir(path.dirname(file))).toEqual(["watchlist.json"]);
  expect((await store.addToWatchlist({ address: porki, symbol: "PORKI" })).added).toBe(true);
});

it("returns the built-in seeds only when the file is missing", async () => {
  const seeds = await store.readWatchlist();
  expect(seeds.map(e => e.symbol)).toEqual(["wSOL", "USDC", "MOCKPUMP"]);
  await fs.writeFile(file, "[]");
  expect(await store.readWatchlist()).toEqual([]);
});

it("rejects corrupt JSON without replacing it on a subsequent mutation", async () => {
  await fs.writeFile(file, "{broken");
  await expect(store.readWatchlist()).rejects.toMatchObject({ code: "WATCHLIST_INVALID" });
  await expect(store.addToWatchlist({ address: ray, symbol: "RAY" })).rejects.toMatchObject({ code: "WATCHLIST_INVALID" });
  expect(await fs.readFile(file, "utf8")).toBe("{broken");
});

it("does not reseed a file that disappears after this process saved the list", async () => {
  await store.addToWatchlist({ address: ray, symbol: "RAY" });
  await fs.unlink(file);
  await expect(store.addToWatchlist({ address: porki, symbol: "PORKI" })).rejects.toMatchObject({ code: "WATCHLIST_READ_FAILED" });
  await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
});

it("returns 400 for explicit empty addresses and scans all entries when omitted", async () => {
  const scan = await import("../app/api/scan/route");
  const brief = await import("../app/api/brief/route");
  const routes = [["scan", scan.GET], ["brief", brief.GET]] as const;
  for (const [name, get] of routes) {
    const url = "http://localhost/api/" + name;
    for (const query of ["?address=", "?address=%20"]) {
      const empty = await get(new Request(url + query));
      expect(empty.status).toBe(400);
      expect(await empty.json()).toMatchObject({ code: "INVALID_ADDRESS" });
    }
    const all = await get(new Request(url));
    expect(all.status).toBe(200);
    expect(await all.json()).toMatchObject({ source: "mock", count: 3 });
  }
});

it("propagates a damaged watchlist as a storage error to scan and brief", async () => {
  const scan = await import("../app/api/scan/route");
  const brief = await import("../app/api/brief/route");
  await fs.writeFile(file, "{broken");
  for (const get of [scan.GET, brief.GET]) {
    const response = await get(new Request("http://localhost/"));
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "WATCHLIST_INVALID" });
  }
});

it("surfaces read errors other than a missing file", async () => {
  const denied = Object.assign(new Error("permission denied"), { code: "EACCES" });
  vi.spyOn(fs, "readFile").mockRejectedValueOnce(denied);
  await expect(store.readWatchlist()).rejects.toMatchObject({ code: "WATCHLIST_READ_FAILED" });
});

it.each([
  ["wrong root", {}],
  ["null member", [null]],
  ["invalid mint", [{ address: "bad", symbol: "X", addedAt: "2026-01-01T00:00:00Z" }]],
  ["empty symbol", [{ address: ray, symbol: "  ", addedAt: "2026-01-01T00:00:00Z" }]],
  ["invalid timestamp", [{ address: ray, symbol: "RAY", addedAt: "yesterday" }]],
  ["invalid name", [{ address: ray, symbol: "RAY", name: 7, addedAt: "2026-01-01T00:00:00Z" }]],
])("rejects persisted data with %s", async (_case, value) => {
  const raw = JSON.stringify(value);
  await fs.writeFile(file, raw);
  await expect(store.removeFromWatchlist(ray)).rejects.toMatchObject({ code: "WATCHLIST_INVALID" });
  expect(await fs.readFile(file, "utf8")).toBe(raw);
});

it("keeps case-distinct mints separate and deletes only the trimmed exact match", async () => {
  const other = ray.replace("4k", "4K");
  await fs.writeFile(file, "[]");
  await store.addToWatchlist({ address: "  " + ray + " ", symbol: "A" });
  await store.addToWatchlist({ address: other, symbol: "B" });
  expect((await store.readWatchlist()).map(e => e.address)).toEqual([ray, other]);
  expect((await store.addToWatchlist({ address: ray, symbol: "A" })).added).toBe(false);
  const result = await store.removeFromWatchlist(" " + ray + "  ");
  expect(result.removed).toBe(true);
  expect(result.entries.map(e => e.address)).toEqual([other]);
});

function addRequest(address: string) {
  return new Request("http://localhost/api/watchlist", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, symbol: "ray" }),
  });
}

it.each(["bad!", "111111111111111111111111111111111", "MockPump111111111111111111111111111111111111"])(
  "rejects user-submitted invalid mint %s with a field-specific 400", async address => {
    const { POST } = await import("../app/api/watchlist/route");
    const response = await POST(addRequest(address));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_ADDRESS", field: "address" });
    expect((await store.readWatchlist()).map(e => e.symbol)).toEqual(["wSOL", "USDC", "MOCKPUMP"]);
  },
);

it("persists a valid API addition while preserving the existing mock seed", async () => {
  const { POST } = await import("../app/api/watchlist/route");
  const response = await POST(addRequest(" " + ray + " "));
  expect(response.status).toBe(201);
  expect((await response.json()).added).toBe(true);
  expect((await store.readWatchlist()).map(e => e.symbol)).toEqual(["wSOL", "USDC", "MOCKPUMP", "RAY"]);
  vi.stubEnv("COINGECKO_API_KEY", "fixture");
  expect((await store.readWatchlist()).map(e => e.symbol)).toEqual(["wSOL", "USDC", "RAY"]);
});

it("returns a recognizable storage error at every watchlist API operation", async () => {
  const api = await import("../app/api/watchlist/route");
  await fs.writeFile(file, "{broken");
  const responses = [
    await api.GET(),
    await api.POST(addRequest(ray)),
    await api.DELETE(new Request("http://localhost/api/watchlist?address=" + ray)),
  ];
  for (const response of responses) {
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "WATCHLIST_INVALID" });
  }
  expect(await fs.readFile(file, "utf8")).toBe("{broken");
});

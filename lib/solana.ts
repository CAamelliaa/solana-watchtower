import { checkAddress, DataError, lookupPool, provider, readJson } from "./onchain";

const MAINNET = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);
// Mainnet deployments published by Raydium, Orca, Pump and Meteora.
const DEXES: Record<string, { name: string; id: string }> = {
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": { name: "Raydium AMM v4", id: "raydium" },
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C": { name: "Raydium CPMM", id: "raydium-cp" },
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK": { name: "Raydium CLMM", id: "raydium-clmm" },
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc": { name: "Orca Whirlpool", id: "orca" },
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": { name: "Pump.fun", id: "pump-fun" },
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA": { name: "PumpSwap", id: "pumpswap" },
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo": { name: "Meteora DLMM", id: "meteora" },
};

interface Account {
  owner: string;
  executable: boolean;
  data?: { parsed?: { type?: string; info?: { isInitialized?: boolean; decimals?: number } } };
}

export async function verifySolanaToken(mint: string, poolAddress?: string) {
  checkAddress(mint);
  if (poolAddress !== undefined) checkAddress(poolAddress);
  const url = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  async function rpc<T>(method: string, params: unknown[]) {
    const body = await readJson<{ result?: T; error?: { code: number } }>(url, method, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (body.error || body.result === undefined) throw new DataError("RPC_ERROR", method + " returned an RPC error " + (body.error?.code ?? "(invalid response)"));
    return body.result;
  }
  async function account(address: string, encoding: string) {
    const details = await rpc<{ value: Account | null; context: { slot: number } }>("getAccountInfo", [
      address, { commitment: "finalized", encoding, ...(encoding === "base64" ? { dataSlice: { offset: 0, length: 0 } } : {}) },
    ]);
    if (!("value" in details) || !Number.isSafeInteger(details.context?.slot)) throw new DataError("RPC_ERROR", "Invalid getAccountInfo response.");
    return details;
  }
  const genesisHash = await rpc<string>("getGenesisHash", []);
  if (genesisHash !== MAINNET) throw new DataError("WRONG_NETWORK", "RPC is not Solana mainnet-beta.", 422);
  const mintAccount = await account(mint, "jsonParsed");
  const value = mintAccount.value;
  if (!value) throw new DataError("MINT_NOT_FOUND", "Mint account does not exist on mainnet.", 404);
  const parsed = value.data?.parsed;
  if (value.executable || !TOKEN_PROGRAMS.has(value.owner) || parsed?.type !== "mint" || parsed.info?.isInitialized !== true) {
    throw new DataError("NOT_A_MINT", "Account is not an initialized SPL or Token-2022 mint.", 422);
  }
  const supplied = poolAddress ? await account(poolAddress, "base64") : undefined;
  if (supplied && !supplied.value) throw new DataError("POOL_NOT_FOUND", "Pool account does not exist on mainnet.", 404);
  const pool = await lookupPool(provider(), mint, poolAddress);
  const address = pool.attributes.address;
  const state = supplied ?? await account(address, "base64");
  if (!state.value) throw new DataError("POOL_NOT_FOUND", "Pool account does not exist on mainnet.", 404);
  const dex = DEXES[state.value.owner];
  if (!dex || state.value.executable) throw new DataError("DEX_UNVERIFIED", "Pool owner is not a supported DEX state program.", 422);
  if (dex.id !== pool.relationships?.dex?.data?.id) throw new DataError("DEX_MISMATCH", "Pool owner disagrees with the indexed DEX.", 422);
  return {
    address: mint, network: "solana-mainnet-beta", genesisHash, mintProgram: value.owner,
    decimals: parsed.info.decimals, mintSlot: mintAccount.context.slot,
    poolAddress: address, poolSlot: state.context.slot, poolProgram: state.value.owner, dex: dex.name,
    solscan: "https://solscan.io/token/" + mint, poolSolscan: "https://solscan.io/account/" + address,
  };
}

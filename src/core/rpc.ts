import {
  decodeAbiParameters,
  decodeFunctionResult,
  encodeFunctionData,
  hexToString,
  parseAbi,
  type Hex,
} from "viem";
import { KNOWN_TOKENS } from "./chains.js";
import type { TokenInfo } from "./types.js";

export interface RawTransaction {
  hash: `0x${string}`;
  from: `0x${string}`;
  to: `0x${string}` | null;
  value: Hex;
  input: Hex;
  gas: Hex;
  gasPrice?: Hex;
  maxFeePerGas?: Hex;
  maxPriorityFeePerGas?: Hex;
  nonce: Hex;
  blockNumber: Hex | null;
  transactionIndex: Hex | null;
  type?: Hex;
}

export interface RawLog {
  address: `0x${string}`;
  topics: Hex[];
  data: Hex;
  logIndex: Hex;
  blockNumber: Hex;
  transactionHash: `0x${string}`;
  removed?: boolean;
}

export interface RawReceipt {
  transactionHash: `0x${string}`;
  status: Hex;
  blockNumber: Hex;
  from: `0x${string}`;
  to: `0x${string}` | null;
  contractAddress: `0x${string}` | null;
  gasUsed: Hex;
  effectiveGasPrice?: Hex;
  logs: RawLog[];
}

export interface RawBlock {
  number: Hex;
  timestamp: Hex;
}

interface JsonRpcResponse<T> {
  jsonrpc: string;
  id: number;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
}

const ERC20_META_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function name() view returns (string)",
]);

const PANIC_CODES: Record<number, string> = {
  0x00: "Generic compiler panic",
  0x01: "Assertion failed (assert)",
  0x11: "Arithmetic overflow or underflow",
  0x12: "Division or modulo by zero",
  0x21: "Invalid enum conversion",
  0x22: "Incorrectly encoded storage byte array",
  0x31: "Pop on empty array",
  0x32: "Array index out of bounds",
  0x41: "Out of memory",
  0x51: "Zero-initialized function pointer call",
};

export function decodeRevertData(data: string): string | undefined {
  if (!data || !data.startsWith("0x") || data.length < 10) return undefined;
  const selector = data.slice(0, 10).toLowerCase();
  const payload = (`0x${data.slice(10)}`) as Hex;

  // Error(string)
  if (selector === "0x08c379a0") {
    try {
      const [reason] = decodeAbiParameters([{ type: "string" }], payload);
      return reason || "Reverted without message";
    } catch {
      return undefined;
    }
  }

  // Panic(uint256)
  if (selector === "0x4e487b71") {
    try {
      const [code] = decodeAbiParameters([{ type: "uint256" }], payload);
      const num = Number(code);
      const label = PANIC_CODES[num];
      return label
        ? `Panic(0x${num.toString(16)}): ${label}`
        : `Panic(0x${num.toString(16)})`;
    } catch {
      return undefined;
    }
  }

  return `Custom error ${selector}`;
}

export class EvmRpcClient {
  private readonly rpcs: string[];
  private readonly fetchFn: typeof fetch;
  private reqId = 1;
  private tokenCache = new Map<string, TokenInfo>();

  constructor(rpcs: string[], fetchFn: typeof fetch = fetch) {
    if (rpcs.length === 0) {
      throw new Error("At least one RPC URL is required");
    }
    this.rpcs = rpcs;
    this.fetchFn = fetchFn;
  }

  async call<T>(method: string, params: unknown[]): Promise<T> {
    let lastError: unknown;
    for (const url of this.rpcs) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          const res = await this.fetchFn(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "tx-explain/0.1.0",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: this.reqId++,
              method,
              params,
            }),
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} from ${url}`);
          }
          const json = (await res.json()) as JsonRpcResponse<T>;
          if (json.error) {
            const err = new Error(json.error.message || `RPC error ${json.error.code}`) as Error & {
              rpcData?: unknown;
              rpcCode?: number;
            };
            err.rpcData = json.error.data;
            err.rpcCode = json.error.code;
            throw err;
          }
          return json.result as T;
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastError = err;
        // If it's an execution revert from eth_call, don't retry other RPCs
        if (method === "eth_call" && err instanceof Error && (err as { rpcData?: unknown }).rpcData) {
          throw err;
        }
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error(`All RPC endpoints failed for ${method}`);
  }

  async getChainId(): Promise<number> {
    const hex = await this.call<Hex>("eth_chainId", []);
    return Number(BigInt(hex));
  }

  async getTransaction(hash: `0x${string}`): Promise<RawTransaction | null> {
    return this.call<RawTransaction | null>("eth_getTransactionByHash", [hash]);
  }

  async getReceipt(hash: `0x${string}`): Promise<RawReceipt | null> {
    return this.call<RawReceipt | null>("eth_getTransactionReceipt", [hash]);
  }

  async getBlock(blockNumberHex: Hex): Promise<RawBlock | null> {
    return this.call<RawBlock | null>("eth_getBlockByNumber", [blockNumberHex, false]);
  }

  async getRevertReason(tx: RawTransaction): Promise<string | undefined> {
    if (!tx.to || !tx.blockNumber) return undefined;
    try {
      const result = await this.call<Hex>("eth_call", [
        {
          from: tx.from,
          to: tx.to,
          value: tx.value,
          data: tx.input,
          gas: tx.gas,
        },
        tx.blockNumber,
      ]);
      return decodeRevertData(result);
    } catch (err) {
      const e = err as Error & { rpcData?: unknown };
      if (typeof e.rpcData === "string") {
        return decodeRevertData(e.rpcData) ?? e.message;
      }
      if (e.rpcData && typeof e.rpcData === "object" && "data" in e.rpcData) {
        const inner = (e.rpcData as { data?: unknown }).data;
        if (typeof inner === "string") {
          return decodeRevertData(inner) ?? e.message;
        }
      }
      if (e.message && /revert/i.test(e.message)) {
        return e.message.replace(/^execution reverted:?\s*/i, "").trim() || "Execution reverted";
      }
      return undefined;
    }
  }

  async getTokenInfo(chainId: number, address: `0x${string}`): Promise<TokenInfo> {
    const key = `${chainId}:${address.toLowerCase()}`;
    const cached = this.tokenCache.get(key);
    if (cached) return cached;

    const known = KNOWN_TOKENS[chainId]?.[address.toLowerCase()];
    if (known) {
      this.tokenCache.set(key, known);
      return known;
    }

    const [symbol, decimals, name] = await Promise.all([
      this.readStringOrBytes32(address, "symbol"),
      this.readDecimals(address),
      this.readStringOrBytes32(address, "name"),
    ]);

    const info: TokenInfo = {
      address,
      symbol: symbol || `${address.slice(0, 6)}...${address.slice(-4)}`,
      decimals: decimals ?? 18,
      name,
    };
    this.tokenCache.set(key, info);
    return info;
  }

  private async readStringOrBytes32(
    address: `0x${string}`,
    fn: "symbol" | "name"
  ): Promise<string | undefined> {
    try {
      const data = encodeFunctionData({ abi: ERC20_META_ABI, functionName: fn });
      const res = await this.call<Hex>("eth_call", [{ to: address, data }, "latest"]);
      if (!res || res === "0x") return undefined;
      try {
        const decoded = decodeFunctionResult({
          abi: ERC20_META_ABI,
          functionName: fn,
          data: res,
        });
        if (typeof decoded === "string" && decoded.trim()) {
          return decoded.replace(/\0/g, "").trim();
        }
      } catch {
        // bytes32 fallback (e.g. MKR)
        if (res.length === 66) {
          const str = hexToString(res, { size: 32 }).replace(/\0/g, "").trim();
          if (str && /^[\x20-\x7E]+$/.test(str)) return str;
        }
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private async readDecimals(address: `0x${string}`): Promise<number | undefined> {
    try {
      const data = encodeFunctionData({ abi: ERC20_META_ABI, functionName: "decimals" });
      const res = await this.call<Hex>("eth_call", [{ to: address, data }, "latest"]);
      if (!res || res === "0x") return undefined;
      const decoded = decodeFunctionResult({
        abi: ERC20_META_ABI,
        functionName: "decimals",
        data: res,
      });
      const num = Number(decoded);
      if (Number.isInteger(num) && num >= 0 && num <= 36) return num;
    } catch {
      return undefined;
    }
    return undefined;
  }
}

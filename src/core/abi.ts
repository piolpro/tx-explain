import {
  decodeAbiParameters,
  decodeEventLog,
  decodeFunctionData,
  parseAbi,
  parseAbiItem,
  type Abi,
  type AbiEvent,
  type AbiFunction,
  type Hex,
} from "viem";
import type { DecodedCall, DecodedEvent, DecodedParam } from "./types.js";

export const BUILTIN_FUNCTION_ABI = parseAbi([
  // ERC-20
  "function transfer(address to, uint256 amount) returns (bool)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transferFrom(address from, address to, uint256 amount) returns (bool)",
  "function increaseAllowance(address spender, uint256 addedValue) returns (bool)",
  "function decreaseAllowance(address spender, uint256 subtractedValue) returns (bool)",
  "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",

  // ERC-721 / ERC-1155
  "function safeTransferFrom(address from, address to, uint256 tokenId)",
  "function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)",
  "function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)",
  "function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] amounts, bytes data)",
  "function setApprovalForAll(address operator, bool approved)",

  // WETH
  "function deposit() payable",
  "function withdraw(uint256 wad)",

  // Uniswap V2 Router
  "function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)",
  "function swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, address[] path, address to, uint256 deadline) returns (uint256[] amounts)",
  "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)",
  "function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)",
  "function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)",
  "function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable",
  "function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)",

  // Uniswap V3 / Universal Router / Multicall
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
  "function execute(bytes commands, bytes[] inputs) payable",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
  "function multicall(uint256 deadline, bytes[] data) payable returns (bytes[] results)",
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
  "function exactInput((bytes path, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum) params) payable returns (uint256 amountOut)",

  // Permit2
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",

  // Aave V3
  "function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)",
  "function withdraw(address asset, uint256 amount, address to) returns (uint256)",
  "function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf)",
  "function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) returns (uint256)",

  // Lido
  "function submit(address _referral) payable returns (uint256)",
]);

export const BUILTIN_EVENT_ABI = parseAbi([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event Approval(address indexed owner, address indexed spender, uint256 value)",
  "event ApprovalForAll(address indexed owner, address indexed operator, bool approved)",
  "event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)",
  "event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)",
  "event Deposit(address indexed dst, uint256 wad)",
  "event Withdrawal(address indexed src, uint256 wad)",
  "event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)",
  "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
  "event Sync(uint112 reserve0, uint112 reserve1)",
  "event TokenExchange(address indexed buyer, int128 sold_id, uint256 tokens_sold, int128 bought_id, uint256 tokens_bought)",
  "event Approval(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration)",
]);

export function formatAbiValue(val: unknown): string {
  if (val === null || val === undefined) return String(val);
  if (typeof val === "bigint") return val.toString();
  if (typeof val === "string") {
    if (val.startsWith("0x") && val.length > 130) {
      return `${val.slice(0, 66)}... (${(val.length - 2) / 2} bytes)`;
    }
    return val;
  }
  if (typeof val === "boolean" || typeof val === "number") return String(val);
  if (Array.isArray(val)) {
    return `[${val.map(formatAbiValue).join(", ")}]`;
  }
  if (typeof val === "object") {
    const entries = Object.entries(val as Record<string, unknown>).map(
      ([k, v]) => `${k}: ${formatAbiValue(v)}`
    );
    return `{ ${entries.join(", ")} }`;
  }
  return String(val);
}

function functionSignature(item: AbiFunction): string {
  const inputs = item.inputs.map((i) => i.type).join(",");
  return `${item.name}(${inputs})`;
}

export interface SourcifyResult {
  abi: Abi;
  contractName?: string;
}

export async function fetchSourcifyAbi(
  chainId: number,
  address: `0x${string}`,
  fetchFn: typeof fetch = fetch
): Promise<SourcifyResult | undefined> {
  const url = `https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=abi,compilation`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetchFn(url, {
      headers: { "User-Agent": "tx-explain/0.1.0" },
      signal: controller.signal,
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      abi?: Abi;
      compilation?: { name?: string };
    };
    if (!Array.isArray(data.abi) || data.abi.length === 0) return undefined;
    return {
      abi: data.abi,
      contractName: data.compilation?.name,
    };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookup4byteFunction(
  selector: `0x${string}`,
  fetchFn: typeof fetch = fetch
): Promise<string[]> {
  // Primary: OpenChain signature database
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetchFn(
        `https://api.openchain.xyz/signature-database/v1/lookup?function=${selector}&filter=true`,
        { headers: { "User-Agent": "tx-explain/0.1.0" }, signal: controller.signal }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          result?: { function?: Record<string, Array<{ name: string }>> };
        };
        const items = json.result?.function?.[selector.toLowerCase()];
        if (Array.isArray(items) && items.length > 0) {
          return items.map((i) => i.name);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall through to 4byte.directory
  }

  // Fallback: 4byte.directory
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetchFn(
        `https://www.4byte.directory/api/v1/signatures/?hex_signature=${selector}`,
        { headers: { "User-Agent": "tx-explain/0.1.0" }, signal: controller.signal }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{ text_signature: string }>;
        };
        if (Array.isArray(json.results) && json.results.length > 0) {
          // 4byte returns newest first; oldest is usually the canonical one
          return json.results.map((r) => r.text_signature).reverse();
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Ignore
  }

  return [];
}

export async function lookup4byteEvent(
  topic0: `0x${string}`,
  fetchFn: typeof fetch = fetch
): Promise<string[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await fetchFn(
        `https://api.openchain.xyz/signature-database/v1/lookup?event=${topic0}&filter=true`,
        { headers: { "User-Agent": "tx-explain/0.1.0" }, signal: controller.signal }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          result?: { event?: Record<string, Array<{ name: string }>> };
        };
        const items = json.result?.event?.[topic0.toLowerCase()];
        if (Array.isArray(items) && items.length > 0) {
          return items.map((i) => i.name);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Ignore
  }
  return [];
}

function tryDecodeWithAbi(
  abi: Abi,
  input: Hex,
  source: "builtin" | "sourcify",
  contractName?: string
): DecodedCall | undefined {
  const selector = input.slice(0, 10).toLowerCase() as `0x${string}`;
  try {
    const decoded = decodeFunctionData({ abi, data: input });
    const fnItem = abi.find(
      (item): item is AbiFunction =>
        item.type === "function" &&
        item.name === decoded.functionName &&
        item.inputs.length === (decoded.args?.length ?? 0)
    );
    const args: DecodedParam[] = (decoded.args ?? []).map((val, idx) => {
      const inp = fnItem?.inputs[idx];
      return {
        name: inp?.name || `arg${idx}`,
        type: inp?.type || "unknown",
        value: formatAbiValue(val),
      };
    });
    return {
      selector,
      signature: fnItem ? functionSignature(fnItem) : `${decoded.functionName}()`,
      functionName: decoded.functionName,
      contractName,
      args,
      source,
    };
  } catch {
    return undefined;
  }
}

export async function decodeCalldata(
  input: Hex,
  chainId: number,
  to: `0x${string}` | null,
  options: { offline?: boolean; fetchFn?: typeof fetch; sourcifyResult?: SourcifyResult } = {}
): Promise<DecodedCall | undefined> {
  if (!input || input === "0x" || input.length < 10) return undefined;
  const selector = input.slice(0, 10).toLowerCase() as `0x${string}`;
  const fetchFn = options.fetchFn ?? fetch;

  // 1. Sourcify verified ABI (gives exact contract & parameter names)
  let sourcify = options.sourcifyResult;
  if (!sourcify && !options.offline && to) {
    sourcify = await fetchSourcifyAbi(chainId, to, fetchFn);
  }
  if (sourcify) {
    const fromSourcify = tryDecodeWithAbi(
      sourcify.abi,
      input,
      "sourcify",
      sourcify.contractName
    );
    if (fromSourcify) return fromSourcify;
  }

  // 2. Built-in common ABIs
  const fromBuiltin = tryDecodeWithAbi(
    BUILTIN_FUNCTION_ABI,
    input,
    "builtin",
    sourcify?.contractName
  );
  if (fromBuiltin) return fromBuiltin;

  // 3. 4byte / OpenChain lookup
  if (!options.offline) {
    const signatures = await lookup4byteFunction(selector, fetchFn);
    const calldataBody = (`0x${input.slice(10)}`) as Hex;
    for (const sig of signatures) {
      try {
        const parsed = parseAbiItem(`function ${sig}`) as AbiFunction;
        const decodedValues =
          parsed.inputs.length > 0
            ? decodeAbiParameters(parsed.inputs, calldataBody)
            : [];
        const args: DecodedParam[] = decodedValues.map((val, idx) => ({
          name: parsed.inputs[idx]?.name || `arg${idx}`,
          type: parsed.inputs[idx]?.type || "unknown",
          value: formatAbiValue(val),
        }));
        return {
          selector,
          signature: sig,
          functionName: parsed.name,
          contractName: sourcify?.contractName,
          args,
          source: "4byte",
        };
      } catch {
        // Signature did not match calldata encoding; try next candidate
      }
    }
    if (signatures.length > 0) {
      const fnName = signatures[0].split("(")[0];
      return {
        selector,
        signature: signatures[0],
        functionName: fnName,
        contractName: sourcify?.contractName,
        args: [],
        source: "4byte",
      };
    }
  }

  return {
    selector,
    signature: selector,
    functionName: selector,
    contractName: sourcify?.contractName,
    args: [],
    source: "unknown",
  };
}

export function tryDecodeEventWithAbi(
  abi: Abi,
  topics: Hex[],
  data: Hex,
  logIndex: number,
  address: `0x${string}`,
  source: "builtin" | "sourcify",
  addressLabel?: string
): DecodedEvent | undefined {
  if (topics.length === 0) return undefined;
  try {
    const decoded = decodeEventLog({
      abi,
      data,
      topics: topics as [Hex, ...Hex[]],
      strict: false,
    });
    const eventName = decoded.eventName ?? "UnknownEvent";
    const evItem = abi.find(
      (item): item is AbiEvent => item.type === "event" && item.name === eventName
    );
    const argsObj = (decoded.args ?? {}) as Record<string, unknown>;
    const args: DecodedParam[] = [];
    if (Array.isArray(decoded.args)) {
      decoded.args.forEach((v, idx) => {
        const inp = evItem?.inputs[idx];
        args.push({
          name: inp?.name || `arg${idx}`,
          type: inp?.type || "unknown",
          value: formatAbiValue(v),
        });
      });
    } else if (evItem) {
      for (const inp of evItem.inputs) {
        const key = inp.name;
        if (key && key in argsObj) {
          args.push({
            name: key,
            type: inp.type,
            value: formatAbiValue(argsObj[key]),
          });
        }
      }
    }
    const sig = evItem
      ? `${evItem.name}(${evItem.inputs.map((i) => i.type).join(",")})`
      : eventName;
    return {
      logIndex,
      address,
      addressLabel,
      name: eventName,
      signature: sig,
      args,
      source,
    };
  } catch {
    return undefined;
  }
}

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, encodeFunctionData, parseAbi, type Hex } from "viem";
import {
  decodeRevertData,
  explainTransaction,
  formatGwei,
  formatTerminalOutput,
  formatTokenAmount,
  parseTxInput,
  resolveChain,
} from "../src/index.js";
import { parseCliArgs } from "../src/cli/index.js";
import { createWebServer } from "../src/web/server.js";

const SAMPLE_HASH =
  "0x1111111111111111111111111111111111111111111111111111111111111111" as `0x${string}`;
const ALICE = "0x1111111111111111111111111111111111111111" as `0x${string}`;
const BOB = "0x2222222222222222222222222222222222222222" as `0x${string}`;
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as `0x${string}`;
const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" as `0x${string}`;
const UNI_ROUTER = "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" as `0x${string}`;

const TOPIC_TRANSFER =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as Hex;
const TOPIC_APPROVAL =
  "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925" as Hex;
const TOPIC_WETH_DEPOSIT =
  "0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c" as Hex;
const TOPIC_WETH_WITHDRAWAL =
  "0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65" as Hex;
const TOPIC_UNIV3_SWAP =
  "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67" as Hex;
const TOPIC_APPROVAL_FOR_ALL =
  "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31" as Hex;

function padAddr(addr: string): Hex {
  return `0x${addr.slice(2).toLowerCase().padStart(64, "0")}` as Hex;
}

function makeMockFetch(handlers: {
  rpc: Record<string, unknown>;
  sourcify?: Record<string, unknown>;
  openchain?: Record<string, unknown>;
}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.includes("sourcify.dev")) {
      if (handlers.sourcify) {
        return new Response(JSON.stringify(handlers.sourcify), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not found", { status: 404 });
    }

    if (url.includes("openchain.xyz")) {
      return new Response(
        JSON.stringify(handlers.openchain ?? { ok: true, result: { function: {}, event: {} } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("4byte.directory")) {
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const body = JSON.parse(String(init?.body ?? "{}")) as {
      id: number;
      method: string;
      params: unknown[];
    };
    const handler = handlers.rpc[body.method];
    const result = typeof handler === "function" ? handler(body.params) : handler;
    if (result && typeof result === "object" && "__rpcError" in result) {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: body.id, error: (result as { __rpcError: unknown }).__rpcError }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

describe("parseTxInput & chains", () => {
  it("parses raw tx hash", () => {
    const res = parseTxInput(SAMPLE_HASH);
    assert.equal(res.hash, SAMPLE_HASH);
    assert.equal(res.chain, undefined);
  });

  it("parses explorer URLs and detects chain", () => {
    const eth = parseTxInput(`https://etherscan.io/tx/${SAMPLE_HASH}`);
    assert.equal(eth.hash, SAMPLE_HASH);
    assert.equal(eth.chain, "ethereum");

    const base = parseTxInput(`https://basescan.org/tx/${SAMPLE_HASH}`);
    assert.equal(base.chain, "base");

    const arb = parseTxInput(`https://arbiscan.io/tx/${SAMPLE_HASH}`);
    assert.equal(arb.chain, "arbitrum");
  });

  it("rejects invalid tx input", () => {
    assert.throws(() => parseTxInput("not-a-hash"), /Invalid transaction hash/);
  });

  it("resolves chain aliases and rejects unknown chain", () => {
    assert.equal(resolveChain("eth").id, 1);
    assert.equal(resolveChain("arb").id, 42161);
    assert.equal(resolveChain("8453").key, "base");
    assert.throws(() => resolveChain("mars-chain"), /Unknown chain/);
  });
});

describe("formatting & revert decoding", () => {
  it("formats token amounts cleanly", () => {
    assert.equal(formatTokenAmount(1_500_000_000n, 6), "1,500");
    assert.equal(formatTokenAmount(1_234_567_890n, 6), "1,234.56");
    assert.equal(formatTokenAmount(500_000_000_000_000_000n, 18), "0.5");
    assert.equal(formatTokenAmount(12_345_000_000_000n, 18), "0.000012");
  });

  it("formats gwei cleanly", () => {
    assert.equal(formatGwei(15_250_000_000n), "15.25");
    assert.equal(formatGwei(105_000_000n), "0.105");
  });

  it("decodes Error(string), Panic(uint256), and custom errors", () => {
    const errPayload = encodeAbiParameters([{ type: "string" }], ["INSUFFICIENT_OUTPUT_AMOUNT"]);
    assert.equal(
      decodeRevertData(`0x08c379a0${errPayload.slice(2)}`),
      "INSUFFICIENT_OUTPUT_AMOUNT"
    );

    const panicPayload = encodeAbiParameters([{ type: "uint256" }], [0x11n]);
    assert.equal(
      decodeRevertData(`0x4e487b71${panicPayload.slice(2)}`),
      "Panic(0x11): Arithmetic overflow or underflow"
    );

    assert.equal(decodeRevertData("0xdeadbeef00000000"), "Custom error 0xdeadbeef");
  });
});

describe("parseCliArgs", () => {
  it("parses positional input and flags", () => {
    const parsed = parseCliArgs([SAMPLE_HASH, "--chain", "base", "--json", "--verbose"]);
    assert.equal(parsed.input, SAMPLE_HASH);
    assert.equal(parsed.chain, "base");
    assert.equal(parsed.json, true);
    assert.equal(parsed.verbose, true);
  });

  it("rejects unknown flags and invalid port", () => {
    assert.throws(() => parseCliArgs(["--bogus"]), /Unknown option/);
    assert.throws(() => parseCliArgs(["--serve", "--port", "99999"]), /Invalid port/);
  });
});

describe("explainTransaction", () => {
  it("explains a native ETH transfer", async () => {
    const fetchFn = makeMockFetch({
      rpc: {
        eth_getTransactionByHash: {
          hash: SAMPLE_HASH,
          from: ALICE,
          to: BOB,
          value: "0xde0b6b3a7640000", // 1 ETH
          input: "0x",
          gas: "0x5208",
          gasPrice: "0x3b9aca00",
          nonce: "0x1",
          blockNumber: "0x100",
          transactionIndex: "0x0",
        },
        eth_getTransactionReceipt: {
          transactionHash: SAMPLE_HASH,
          status: "0x1",
          blockNumber: "0x100",
          from: ALICE,
          to: BOB,
          contractAddress: null,
          gasUsed: "0x5208",
          effectiveGasPrice: "0x3b9aca00",
          logs: [],
        },
        eth_getBlockByNumber: { number: "0x100", timestamp: "0x67000000" },
      },
    });

    const exp = await explainTransaction(SAMPLE_HASH, { offline: true, fetchFn });
    assert.equal(exp.status, "success");
    assert.match(exp.summary, /^Sent 1 ETH to 0x2222\.\.\.2222$/);
    assert.equal(exp.actions.length, 1);
    assert.equal(exp.actions[0].type, "eth_transfer");
    assert.equal(exp.balanceChanges[0].delta, "1");
    assert.equal(exp.balanceChanges[0].direction, "out");

    const rendered = formatTerminalOutput(exp, { color: false });
    assert.match(rendered, /SUCCESS\s+Sent 1 ETH/);
  });

  it("explains an unlimited ERC-20 approval with warning", async () => {
    const maxUint = (1n << 256n) - 1n;
    const approveData = encodeFunctionData({
      abi: parseAbi(["function approve(address spender, uint256 amount)"]),
      functionName: "approve",
      args: [UNI_ROUTER, maxUint],
    });
    const fetchFn = makeMockFetch({
      rpc: {
        eth_getTransactionByHash: {
          hash: SAMPLE_HASH,
          from: ALICE,
          to: USDC,
          value: "0x0",
          input: approveData,
          gas: "0xc350",
          nonce: "0x2",
          blockNumber: "0x101",
          transactionIndex: "0x0",
        },
        eth_getTransactionReceipt: {
          transactionHash: SAMPLE_HASH,
          status: "0x1",
          blockNumber: "0x101",
          from: ALICE,
          to: USDC,
          contractAddress: null,
          gasUsed: "0xb540",
          effectiveGasPrice: "0x77359400",
          logs: [
            {
              address: USDC,
              topics: [TOPIC_APPROVAL, padAddr(ALICE), padAddr(UNI_ROUTER)],
              data: encodeAbiParameters([{ type: "uint256" }], [maxUint]),
              logIndex: "0x0",
              blockNumber: "0x101",
              transactionHash: SAMPLE_HASH,
            },
          ],
        },
        eth_getBlockByNumber: { number: "0x101", timestamp: "0x67000010" },
      },
    });

    const exp = await explainTransaction(SAMPLE_HASH, { offline: true, fetchFn });
    assert.equal(exp.actions[0].type, "erc20_approval");
    if (exp.actions[0].type === "erc20_approval") {
      assert.equal(exp.actions[0].unlimited, true);
      assert.equal(exp.actions[0].isRevoke, false);
    }
    assert.equal(exp.warnings.length, 1);
    assert.match(exp.warnings[0], /Unlimited USDC approval/);
  });

  it("explains an ERC-20 to ETH swap via Uniswap Universal Router", async () => {
    const pool = "0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640" as `0x${string}`;
    const fetchFn = makeMockFetch({
      rpc: {
        eth_getTransactionByHash: {
          hash: SAMPLE_HASH,
          from: ALICE,
          to: UNI_ROUTER,
          value: "0x0",
          input: "0x3593564c00",
          gas: "0x30d40",
          nonce: "0x3",
          blockNumber: "0x102",
          transactionIndex: "0x0",
        },
        eth_getTransactionReceipt: {
          transactionHash: SAMPLE_HASH,
          status: "0x1",
          blockNumber: "0x102",
          from: ALICE,
          to: UNI_ROUTER,
          contractAddress: null,
          gasUsed: "0x249f0",
          effectiveGasPrice: "0x3b9aca00",
          logs: [
            {
              address: USDC,
              topics: [TOPIC_TRANSFER, padAddr(ALICE), padAddr(pool)],
              data: encodeAbiParameters([{ type: "uint256" }], [1_000_000_000n]), // 1,000 USDC
              logIndex: "0x0",
              blockNumber: "0x102",
              transactionHash: SAMPLE_HASH,
            },
            {
              address: WETH,
              topics: [TOPIC_TRANSFER, padAddr(pool), padAddr(UNI_ROUTER)],
              data: encodeAbiParameters([{ type: "uint256" }], [500_000_000_000_000_000n]), // 0.5 WETH
              logIndex: "0x1",
              blockNumber: "0x102",
              transactionHash: SAMPLE_HASH,
            },
            {
              address: pool,
              topics: [TOPIC_UNIV3_SWAP, padAddr(UNI_ROUTER), padAddr(UNI_ROUTER)],
              data: encodeAbiParameters(
                [
                  { type: "int256" },
                  { type: "int256" },
                  { type: "uint160" },
                  { type: "uint128" },
                  { type: "int24" },
                ],
                [1_000_000_000n, -500_000_000_000_000_000n, 1n, 1n, 0]
              ),
              logIndex: "0x2",
              blockNumber: "0x102",
              transactionHash: SAMPLE_HASH,
            },
            {
              address: WETH,
              topics: [TOPIC_WETH_WITHDRAWAL, padAddr(UNI_ROUTER)],
              data: encodeAbiParameters([{ type: "uint256" }], [500_000_000_000_000_000n]),
              logIndex: "0x3",
              blockNumber: "0x102",
              transactionHash: SAMPLE_HASH,
            },
          ],
        },
        eth_getBlockByNumber: { number: "0x102", timestamp: "0x67000020" },
      },
    });

    const exp = await explainTransaction(SAMPLE_HASH, { offline: true, fetchFn });
    assert.equal(exp.actions[0].type, "swap");
    assert.equal(
      exp.summary,
      "Swapped 1,000 USDC for 0.5 ETH via Uniswap Universal Router"
    );
  });

  it("explains a WETH wrap", async () => {
    const fetchFn = makeMockFetch({
      rpc: {
        eth_getTransactionByHash: {
          hash: SAMPLE_HASH,
          from: ALICE,
          to: WETH,
          value: "0xde0b6b3a7640000",
          input: "0xd0e30db0",
          gas: "0xc350",
          nonce: "0x4",
          blockNumber: "0x103",
          transactionIndex: "0x0",
        },
        eth_getTransactionReceipt: {
          transactionHash: SAMPLE_HASH,
          status: "0x1",
          blockNumber: "0x103",
          from: ALICE,
          to: WETH,
          contractAddress: null,
          gasUsed: "0xafc8",
          effectiveGasPrice: "0x3b9aca00",
          logs: [
            {
              address: WETH,
              topics: [TOPIC_WETH_DEPOSIT, padAddr(ALICE)],
              data: encodeAbiParameters([{ type: "uint256" }], [1_000_000_000_000_000_000n]),
              logIndex: "0x0",
              blockNumber: "0x103",
              transactionHash: SAMPLE_HASH,
            },
          ],
        },
        eth_getBlockByNumber: { number: "0x103", timestamp: "0x67000030" },
      },
    });

    const exp = await explainTransaction(SAMPLE_HASH, { offline: true, fetchFn });
    assert.equal(exp.actions[0].type, "wrap");
    assert.equal(exp.summary, "Wrapped 1 ETH into WETH");
  });

  it("explains a reverted tx with Error(string) and 4byte call decoding", async () => {
    const errPayload = encodeAbiParameters([{ type: "string" }], ["Slippage too high"]);
    const calldata = `0x12345678${encodeAbiParameters([{ type: "uint256" }], [42n]).slice(2)}` as Hex;
    const fetchFn = makeMockFetch({
      rpc: {
        eth_getTransactionByHash: {
          hash: SAMPLE_HASH,
          from: ALICE,
          to: BOB,
          value: "0x0",
          input: calldata,
          gas: "0x30d40",
          nonce: "0x5",
          blockNumber: "0x104",
          transactionIndex: "0x0",
        },
        eth_getTransactionReceipt: {
          transactionHash: SAMPLE_HASH,
          status: "0x0",
          blockNumber: "0x104",
          from: ALICE,
          to: BOB,
          contractAddress: null,
          gasUsed: "0x10000",
          effectiveGasPrice: "0x3b9aca00",
          logs: [],
        },
        eth_getBlockByNumber: { number: "0x104", timestamp: "0x67000040" },
        eth_call: {
          __rpcError: {
            code: 3,
            message: "execution reverted",
            data: `0x08c379a0${errPayload.slice(2)}`,
          },
        },
      },
      openchain: {
        ok: true,
        result: {
          function: {
            "0x12345678": [{ name: "claimReward(uint256)" }],
          },
        },
      },
    });

    const exp = await explainTransaction(SAMPLE_HASH, { fetchFn });
    assert.equal(exp.status, "reverted");
    assert.equal(exp.revertReason, "Slippage too high");
    assert.equal(exp.decodedCall?.source, "4byte");
    assert.equal(exp.decodedCall?.functionName, "claimReward");
    assert.equal(exp.decodedCall?.args[0]?.value, "42");
    assert.match(exp.summary, /^Reverted: Called claimReward\(\)/);
  });

  it("explains ERC-721 transfer and ApprovalForAll warning", async () => {
    const nft = "0x3333333333333333333333333333333333333333" as `0x${string}`;
    const fetchFn = makeMockFetch({
      rpc: {
        eth_getTransactionByHash: {
          hash: SAMPLE_HASH,
          from: ALICE,
          to: nft,
          value: "0x0",
          input: "0xa22cb465",
          gas: "0x20000",
          nonce: "0x6",
          blockNumber: "0x105",
          transactionIndex: "0x0",
        },
        eth_getTransactionReceipt: {
          transactionHash: SAMPLE_HASH,
          status: "0x1",
          blockNumber: "0x105",
          from: ALICE,
          to: nft,
          contractAddress: null,
          gasUsed: "0x12000",
          effectiveGasPrice: "0x3b9aca00",
          logs: [
            {
              address: nft,
              topics: [TOPIC_APPROVAL_FOR_ALL, padAddr(ALICE), padAddr(BOB)],
              data: encodeAbiParameters([{ type: "bool" }], [true]),
              logIndex: "0x0",
              blockNumber: "0x105",
              transactionHash: SAMPLE_HASH,
            },
            {
              address: nft,
              topics: [
                TOPIC_TRANSFER,
                padAddr(ALICE),
                padAddr(BOB),
                `0x${(777n).toString(16).padStart(64, "0")}` as Hex,
              ],
              data: "0x",
              logIndex: "0x1",
              blockNumber: "0x105",
              transactionHash: SAMPLE_HASH,
            },
          ],
        },
        eth_getBlockByNumber: { number: "0x105", timestamp: "0x67000050" },
      },
    });

    const exp = await explainTransaction(SAMPLE_HASH, { offline: true, fetchFn });
    assert.equal(exp.actions.length, 2);
    assert.equal(exp.actions[0].type, "nft_approval_for_all");
    assert.equal(exp.actions[1].type, "nft_transfer");
    assert.match(exp.warnings[0], /full control over all NFTs/);
  });
});

describe("web server", () => {
  it("serves index.html and /api/chains", async () => {
    const server = createWebServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    try {
      const htmlRes = await fetch(`http://127.0.0.1:${addr.port}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /tx-explain/);

      const chainsRes = await fetch(`http://127.0.0.1:${addr.port}/api/chains`);
      assert.equal(chainsRes.status, 200);
      const chains = (await chainsRes.json()) as Array<{ key: string }>;
      assert.ok(chains.some((c) => c.key === "ethereum"));
      assert.ok(chains.some((c) => c.key === "base"));
    } finally {
      server.close();
    }
  });
});

it("keeps the first significant digits of dust transfers and gas prices", () => {
  assert.equal(formatTokenAmount(1n, 18), "0.000000000000000001");
  assert.equal(formatTokenAmount(-1n, 18), "-0.000000000000000001");
  assert.equal(formatGwei(1n), "0.000000001");
  assert.equal(formatTokenAmount(0n, 18), "0");
});

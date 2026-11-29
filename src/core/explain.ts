import { decodeAbiParameters, getAddress, type Hex } from "viem";
import {
  BUILTIN_EVENT_ABI,
  decodeCalldata,
  fetchSourcifyAbi,
  lookup4byteEvent,
  tryDecodeEventWithAbi,
} from "./abi.js";
import {
  getKnownLabel,
  parseTxInput,
  resolveChain,
  resolveChainById,
} from "./chains.js";
import { formatGwei, formatTokenAmount, labelAddr, shortAddr } from "./format.js";
import { EvmRpcClient, type RawLog } from "./rpc.js";
import type {
  BalanceDelta,
  ChainConfig,
  DecodedEvent,
  ExplainOptions,
  TokenInfo,
  TxAction,
  TxExplanation,
} from "./types.js";

const TOPIC_TRANSFER =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const TOPIC_APPROVAL =
  "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const TOPIC_APPROVAL_FOR_ALL =
  "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const TOPIC_TRANSFER_SINGLE =
  "0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62";
const TOPIC_TRANSFER_BATCH =
  "0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb";
const TOPIC_WETH_DEPOSIT =
  "0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c";
const TOPIC_WETH_WITHDRAWAL =
  "0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65";
const TOPIC_UNIV2_SWAP =
  "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";
const TOPIC_UNIV3_SWAP =
  "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";
const TOPIC_CURVE_EXCHANGE =
  "0x8b3e96f2b889fa771c53c981b40daf005f63f637f1869f707052d15a3dd97140";
const TOPIC_PERMIT2_APPROVAL =
  "0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec";

const UNLIMITED_THRESHOLD = 1n << 255n;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

function topicToAddress(topic: Hex): `0x${string}` {
  return getAddress(`0x${topic.slice(-40)}`);
}

function isSameAddr(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

function isSwapProtocolLabel(label?: string): boolean {
  if (!label) return false;
  return /uniswap|1inch|0x|cow|swap|router|kyber|paraswap|odos|sushi|curve|balancer/i.test(
    label
  );
}

export async function explainTransaction(
  input: string,
  options: ExplainOptions = {}
): Promise<TxExplanation> {
  const parsed = parseTxInput(input);
  const fetchFn = options.fetchFn ?? fetch;

  let chain: ChainConfig;
  let rpcs: string[];

  if (options.rpcUrl) {
    rpcs = [options.rpcUrl];
    const probe = new EvmRpcClient(rpcs, fetchFn);
    const chainId = await probe.getChainId();
    const matched = resolveChainById(chainId);
    chain = matched ?? {
      id: chainId,
      name: `Chain ${chainId}`,
      key: String(chainId),
      aliases: [],
      nativeSymbol: "ETH",
      nativeDecimals: 18,
      rpcs,
      explorerUrl: "https://etherscan.io",
      explorerHosts: [],
    };
  } else {
    chain = resolveChain(options.chain ?? parsed.chain);
    rpcs = chain.rpcs;
  }

  const rpc = new EvmRpcClient(rpcs, fetchFn);

  const [tx, receipt] = await Promise.all([
    rpc.getTransaction(parsed.hash),
    rpc.getReceipt(parsed.hash),
  ]);

  if (!tx) {
    throw new Error(
      `Transaction ${parsed.hash} not found on ${chain.name} (chainId ${chain.id}). Try passing --chain or --rpc.`
    );
  }
  if (!receipt) {
    throw new Error(
      `Transaction ${parsed.hash} is pending (no receipt yet) on ${chain.name}.`
    );
  }

  const from = getAddress(tx.from);
  const to = tx.to ? getAddress(tx.to) : null;
  const contractCreated = receipt.contractAddress
    ? getAddress(receipt.contractAddress)
    : undefined;
  const status: "success" | "reverted" =
    BigInt(receipt.status) === 1n ? "success" : "reverted";
  const blockNumber = Number(BigInt(receipt.blockNumber));
  const txValue = BigInt(tx.value);

  // Fetch block timestamp, Sourcify ABI for `to`, and revert reason (if reverted) in parallel
  const [block, toSourcify, revertReason] = await Promise.all([
    rpc.getBlock(receipt.blockNumber).catch(() => null),
    !options.offline && to
      ? fetchSourcifyAbi(chain.id, to, fetchFn)
      : Promise.resolve(undefined),
    status === "reverted" ? rpc.getRevertReason(tx) : Promise.resolve(undefined),
  ]);

  const timestamp = block ? Number(BigInt(block.timestamp)) : undefined;
  const timestampIso = timestamp
    ? new Date(timestamp * 1000).toISOString().replace(".000Z", "Z")
    : undefined;

  // Decode calldata
  const decodedCall =
    tx.input && tx.input !== "0x" && tx.input.length >= 10 && to
      ? await decodeCalldata(tx.input, chain.id, to, {
          offline: options.offline,
          fetchFn,
          sourcifyResult: toSourcify,
        })
      : undefined;

  const fromLabel = getKnownLabel(from);
  const toLabel = getKnownLabel(to) ?? toSourcify?.contractName;

  // Collect all unique ERC-20 token addresses from logs so we can resolve metadata in parallel
  const tokenAddresses = new Set<`0x${string}`>();
  for (const log of receipt.logs) {
    const t0 = log.topics[0]?.toLowerCase();
    if (
      (t0 === TOPIC_TRANSFER && log.topics.length === 3) ||
      (t0 === TOPIC_APPROVAL && log.topics.length === 3)
    ) {
      tokenAddresses.add(getAddress(log.address));
    } else if (t0 === TOPIC_PERMIT2_APPROVAL && log.topics.length >= 4) {
      tokenAddresses.add(topicToAddress(log.topics[2]));
    }
  }

  const tokenInfoMap = new Map<string, TokenInfo>();
  await Promise.all(
    Array.from(tokenAddresses).map(async (addr) => {
      const info = await rpc.getTokenInfo(chain.id, addr);
      tokenInfoMap.set(addr.toLowerCase(), info);
    })
  );

  // Parse logs into structured transfers, approvals, wraps, swaps, NFTs, and decoded events
  const decodedEvents: DecodedEvent[] = [];
  const erc20Transfers: Array<{
    token: TokenInfo;
    from: `0x${string}`;
    to: `0x${string}`;
    raw: bigint;
  }> = [];
  const erc20Approvals: Array<{
    token: TokenInfo;
    owner: `0x${string}`;
    spender: `0x${string}`;
    raw: bigint;
  }> = [];
  const nftTransfers: Array<{
    standard: "ERC-721" | "ERC-1155";
    contract: `0x${string}`;
    from: `0x${string}`;
    to: `0x${string}`;
    tokenId: string;
    amount?: string;
  }> = [];
  const nftApprovalsAll: Array<{
    contract: `0x${string}`;
    owner: `0x${string}`;
    operator: `0x${string}`;
    approved: boolean;
  }> = [];
  const wethDeposits: Array<{ dst: `0x${string}`; wad: bigint }> = [];
  const wethWithdrawals: Array<{ src: `0x${string}`; wad: bigint }> = [];
  let hasSwapLog = false;
  let swapProtocolHint: string | undefined;

  const wethLower = chain.wethAddress?.toLowerCase();

  for (const log of receipt.logs) {
    const logAddr = getAddress(log.address);
    const logIndex = Number(BigInt(log.logIndex));
    const t0 = log.topics[0]?.toLowerCase();
    const addrLabel =
      getKnownLabel(logAddr) ?? tokenInfoMap.get(logAddr.toLowerCase())?.symbol;

    // Decode into generic DecodedEvent list
    let ev: DecodedEvent | undefined;
    if (toSourcify && isSameAddr(logAddr, to)) {
      ev = tryDecodeEventWithAbi(
        toSourcify.abi,
        log.topics,
        log.data,
        logIndex,
        logAddr,
        "sourcify",
        addrLabel
      );
    }
    if (!ev) {
      ev = tryDecodeEventWithAbi(
        BUILTIN_EVENT_ABI,
        log.topics,
        log.data,
        logIndex,
        logAddr,
        "builtin",
        addrLabel
      );
    }
    if (!ev && t0 && !options.offline) {
      const sigs = await lookup4byteEvent(t0 as `0x${string}`, fetchFn);
      if (sigs.length > 0) {
        ev = {
          logIndex,
          address: logAddr,
          addressLabel: addrLabel,
          name: sigs[0].split("(")[0],
          signature: sigs[0],
          args: [],
          source: "4byte",
        };
      }
    }
    if (!ev) {
      ev = {
        logIndex,
        address: logAddr,
        addressLabel: addrLabel,
        name: t0 ? `${t0.slice(0, 10)}...` : "AnonymousLog",
        args: [],
        source: "unknown",
      };
    }
    decodedEvents.push(ev);

    if (!t0) continue;

    // Semantic log parsing
    if (t0 === TOPIC_TRANSFER && log.topics.length === 3 && log.data !== "0x") {
      try {
        const [raw] = decodeAbiParameters([{ type: "uint256" }], log.data);
        const token = tokenInfoMap.get(logAddr.toLowerCase()) ?? {
          address: logAddr,
          symbol: shortAddr(logAddr),
          decimals: 18,
        };
        erc20Transfers.push({
          token,
          from: topicToAddress(log.topics[1]),
          to: topicToAddress(log.topics[2]),
          raw,
        });
      } catch {
        // Ignore malformed transfer log
      }
    } else if (t0 === TOPIC_TRANSFER && log.topics.length === 4) {
      nftTransfers.push({
        standard: "ERC-721",
        contract: logAddr,
        from: topicToAddress(log.topics[1]),
        to: topicToAddress(log.topics[2]),
        tokenId: BigInt(log.topics[3]).toString(),
      });
    } else if (t0 === TOPIC_APPROVAL && log.topics.length === 3 && log.data !== "0x") {
      try {
        const [raw] = decodeAbiParameters([{ type: "uint256" }], log.data);
        const token = tokenInfoMap.get(logAddr.toLowerCase()) ?? {
          address: logAddr,
          symbol: shortAddr(logAddr),
          decimals: 18,
        };
        erc20Approvals.push({
          token,
          owner: topicToAddress(log.topics[1]),
          spender: topicToAddress(log.topics[2]),
          raw,
        });
      } catch {
        // Ignore
      }
    } else if (t0 === TOPIC_PERMIT2_APPROVAL && log.topics.length >= 4 && log.data !== "0x") {
      try {
        const [amount] = decodeAbiParameters(
          [{ type: "uint160" }, { type: "uint48" }],
          log.data
        );
        const tokenAddr = topicToAddress(log.topics[2]);
        const token = tokenInfoMap.get(tokenAddr.toLowerCase()) ?? {
          address: tokenAddr,
          symbol: shortAddr(tokenAddr),
          decimals: 18,
        };
        erc20Approvals.push({
          token,
          owner: topicToAddress(log.topics[1]),
          spender: topicToAddress(log.topics[3]),
          raw: amount,
        });
      } catch {
        // Ignore
      }
    } else if (t0 === TOPIC_APPROVAL_FOR_ALL && log.topics.length >= 3 && log.data !== "0x") {
      try {
        const [approved] = decodeAbiParameters([{ type: "bool" }], log.data);
        nftApprovalsAll.push({
          contract: logAddr,
          owner: topicToAddress(log.topics[1]),
          operator: topicToAddress(log.topics[2]),
          approved,
        });
      } catch {
        // Ignore
      }
    } else if (t0 === TOPIC_TRANSFER_SINGLE && log.topics.length >= 4 && log.data !== "0x") {
      try {
        const [id, value] = decodeAbiParameters(
          [{ type: "uint256" }, { type: "uint256" }],
          log.data
        );
        nftTransfers.push({
          standard: "ERC-1155",
          contract: logAddr,
          from: topicToAddress(log.topics[2]),
          to: topicToAddress(log.topics[3]),
          tokenId: id.toString(),
          amount: value.toString(),
        });
      } catch {
        // Ignore
      }
    } else if (t0 === TOPIC_TRANSFER_BATCH && log.topics.length >= 4 && log.data !== "0x") {
      try {
        const [ids, values] = decodeAbiParameters(
          [{ type: "uint256[]" }, { type: "uint256[]" }],
          log.data
        );
        for (let i = 0; i < ids.length; i++) {
          nftTransfers.push({
            standard: "ERC-1155",
            contract: logAddr,
            from: topicToAddress(log.topics[2]),
            to: topicToAddress(log.topics[3]),
            tokenId: ids[i].toString(),
            amount: (values[i] ?? 1n).toString(),
          });
        }
      } catch {
        // Ignore
      }
    } else if (
      t0 === TOPIC_WETH_DEPOSIT &&
      (!wethLower || logAddr.toLowerCase() === wethLower) &&
      log.topics.length >= 2 &&
      log.data !== "0x"
    ) {
      try {
        const [wad] = decodeAbiParameters([{ type: "uint256" }], log.data);
        wethDeposits.push({ dst: topicToAddress(log.topics[1]), wad });
      } catch {
        // Ignore
      }
    } else if (
      t0 === TOPIC_WETH_WITHDRAWAL &&
      (!wethLower || logAddr.toLowerCase() === wethLower) &&
      log.topics.length >= 2 &&
      log.data !== "0x"
    ) {
      try {
        const [wad] = decodeAbiParameters([{ type: "uint256" }], log.data);
        wethWithdrawals.push({ src: topicToAddress(log.topics[1]), wad });
      } catch {
        // Ignore
      }
    } else if (t0 === TOPIC_UNIV2_SWAP) {
      hasSwapLog = true;
      swapProtocolHint ??= "Uniswap V2";
    } else if (t0 === TOPIC_UNIV3_SWAP) {
      hasSwapLog = true;
      swapProtocolHint ??= "Uniswap V3";
    } else if (t0 === TOPIC_CURVE_EXCHANGE) {
      hasSwapLog = true;
      swapProtocolHint ??= "Curve";
    }
  }

  // Compute net balance deltas for `from`
  const tokenDeltas = new Map<string, { token: TokenInfo; delta: bigint }>();
  for (const t of erc20Transfers) {
    if (isSameAddr(t.from, from)) {
      const key = t.token.address.toLowerCase();
      const entry = tokenDeltas.get(key) ?? { token: t.token, delta: 0n };
      entry.delta -= t.raw;
      tokenDeltas.set(key, entry);
    }
    if (isSameAddr(t.to, from)) {
      const key = t.token.address.toLowerCase();
      const entry = tokenDeltas.get(key) ?? { token: t.token, delta: 0n };
      entry.delta += t.raw;
      tokenDeltas.set(key, entry);
    }
  }

  // Account for direct WETH Deposit/Withdrawal to/from `from`
  let nativeDelta = -txValue;
  if (wethLower) {
    const wethToken: TokenInfo = tokenInfoMap.get(wethLower) ?? {
      address: chain.wethAddress!,
      symbol: `W${chain.nativeSymbol}`,
      decimals: chain.nativeDecimals,
    };
    for (const d of wethDeposits) {
      if (isSameAddr(d.dst, from)) {
        const entry = tokenDeltas.get(wethLower) ?? { token: wethToken, delta: 0n };
        entry.delta += d.wad;
        tokenDeltas.set(wethLower, entry);
      }
    }
    for (const w of wethWithdrawals) {
      if (isSameAddr(w.src, from)) {
        const entry = tokenDeltas.get(wethLower) ?? { token: wethToken, delta: 0n };
        entry.delta -= w.wad;
        tokenDeltas.set(wethLower, entry);
        nativeDelta += w.wad;
      }
    }
  }

  // Build BalanceDelta list
  const balanceChanges: BalanceDelta[] = [];
  if (nativeDelta !== 0n) {
    balanceChanges.push({
      address: "native",
      symbol: chain.nativeSymbol,
      delta: formatTokenAmount(nativeDelta < 0n ? -nativeDelta : nativeDelta, chain.nativeDecimals),
      direction: nativeDelta > 0n ? "in" : "out",
    });
  }
  for (const { token, delta } of tokenDeltas.values()) {
    if (delta === 0n) continue;
    balanceChanges.push({
      address: token.address,
      symbol: token.symbol,
      delta: formatTokenAmount(delta < 0n ? -delta : delta, token.decimals),
      direction: delta > 0n ? "in" : "out",
    });
  }

  // Synthesize high-level plain-English actions
  const actions: TxAction[] = [];
  const warnings: string[] = [];

  if (status === "reverted") {
    warnings.push(
      revertReason
        ? `Transaction reverted: ${revertReason}`
        : "Transaction reverted (state changes were rolled back)"
    );
  }

  // 1. Contract deployment
  if (!to && contractCreated) {
    actions.push({
      type: "contract_deployment",
      deployer: from,
      contractAddress: contractCreated,
      text: `Deployed contract at ${contractCreated}`,
    });
  }

  // 2. Detect Swap
  let synthesizedSwap = false;
  const isSwapTx = hasSwapLog || isSwapProtocolLabel(toLabel);
  if (isSwapTx && status === "success") {
    const outflows: Array<{ symbol: string; amount: string; address?: `0x${string}` }> = [];
    const inflows: Array<{ symbol: string; amount: string; address?: `0x${string}` }> = [];

    if (txValue > 0n) {
      outflows.push({
        symbol: chain.nativeSymbol,
        amount: formatTokenAmount(txValue, chain.nativeDecimals),
      });
    }
    for (const { token, delta } of tokenDeltas.values()) {
      if (delta < 0n) {
        outflows.push({
          symbol: token.symbol,
          amount: formatTokenAmount(-delta, token.decimals),
          address: token.address,
        });
      } else if (delta > 0n) {
        inflows.push({
          symbol: token.symbol,
          amount: formatTokenAmount(delta, token.decimals),
          address: token.address,
        });
      }
    }

    // Router unwrapped WETH -> native ETH for user
    if (inflows.length === 0 && outflows.length > 0 && wethWithdrawals.length > 0) {
      const totalOutEth = wethWithdrawals.reduce((acc, w) => acc + w.wad, 0n);
      if (totalOutEth > 0n) {
        inflows.push({
          symbol: chain.nativeSymbol,
          amount: formatTokenAmount(totalOutEth, chain.nativeDecimals),
        });
        // Reflect received ETH in balanceChanges if not already counted
        if (!balanceChanges.some((b) => b.address === "native" && b.direction === "in")) {
          balanceChanges.push({
            address: "native",
            symbol: chain.nativeSymbol,
            delta: formatTokenAmount(totalOutEth, chain.nativeDecimals),
            direction: "in",
          });
        }
      }
    }

    // Handle swap where recipient != tx.from (e.g. router sent output to another address)
    if (inflows.length === 0 && outflows.length > 0 && erc20Transfers.length > 0) {
      const lastTransfer = erc20Transfers[erc20Transfers.length - 1];
      if (!isSameAddr(lastTransfer.from, from)) {
        inflows.push({
          symbol: lastTransfer.token.symbol,
          amount: formatTokenAmount(lastTransfer.raw, lastTransfer.token.decimals),
          address: lastTransfer.token.address,
        });
      }
    }

    if (outflows.length >= 1 && inflows.length >= 1) {
      const tokenIn = outflows[0];
      const tokenOut = inflows[0];
      const protocol = toLabel ?? swapProtocolHint;
      const via = protocol ? ` via ${protocol}` : "";
      actions.push({
        type: "swap",
        protocol,
        tokenIn,
        tokenOut,
        text: `Swapped ${tokenIn.amount} ${tokenIn.symbol} for ${tokenOut.amount} ${tokenOut.symbol}${via}`,
      });
      synthesizedSwap = true;
    }
  }

  // 3. Direct WETH Wrap / Unwrap (not part of a swap)
  if (!synthesizedSwap && wethLower && isSameAddr(to, wethLower)) {
    for (const d of wethDeposits) {
      const amt = formatTokenAmount(d.wad, chain.nativeDecimals);
      actions.push({
        type: "wrap",
        amount: amt,
        nativeSymbol: chain.nativeSymbol,
        wrappedSymbol: `W${chain.nativeSymbol}`,
        text: `Wrapped ${amt} ${chain.nativeSymbol} into W${chain.nativeSymbol}`,
      });
    }
    for (const w of wethWithdrawals) {
      const amt = formatTokenAmount(w.wad, chain.nativeDecimals);
      actions.push({
        type: "unwrap",
        amount: amt,
        nativeSymbol: chain.nativeSymbol,
        wrappedSymbol: `W${chain.nativeSymbol}`,
        text: `Unwrapped ${amt} W${chain.nativeSymbol} into ${chain.nativeSymbol}`,
      });
    }
  }

  // 4. ERC-20 Approvals
  for (const appr of erc20Approvals) {
    const unlimited = appr.raw >= UNLIMITED_THRESHOLD;
    const isRevoke = appr.raw === 0n;
    const spenderLabel = getKnownLabel(appr.spender);
    const spenderStr = labelAddr(appr.spender, spenderLabel);
    const formatted = unlimited
      ? "UNLIMITED"
      : formatTokenAmount(appr.raw, appr.token.decimals);

    let text: string;
    if (isRevoke) {
      text = `Revoked ${appr.token.symbol} approval for ${spenderStr}`;
    } else if (unlimited) {
      text = `Approved ${spenderStr} to spend UNLIMITED ${appr.token.symbol}`;
      warnings.push(
        `Unlimited ${appr.token.symbol} approval granted to ${spenderStr}`
      );
    } else {
      text = `Approved ${spenderStr} to spend ${formatted} ${appr.token.symbol}`;
    }

    actions.push({
      type: "erc20_approval",
      token: appr.token,
      owner: appr.owner,
      spender: appr.spender,
      spenderLabel,
      amount: formatted,
      rawAmount: appr.raw.toString(),
      unlimited,
      isRevoke,
      text,
    });
  }

  // 5. NFT Approvals (ApprovalForAll)
  for (const appr of nftApprovalsAll) {
    const opLabel = getKnownLabel(appr.operator);
    const colLabel = getKnownLabel(appr.contract);
    const opStr = labelAddr(appr.operator, opLabel);
    const colStr = colLabel ?? shortAddr(appr.contract);
    const text = appr.approved
      ? `Approved ${opStr} to manage all NFTs in ${colStr}`
      : `Revoked ${opStr} approval for all NFTs in ${colStr}`;
    if (appr.approved) {
      warnings.push(`Operator ${opStr} granted full control over all NFTs in ${colStr}`);
    }
    actions.push({
      type: "nft_approval_for_all",
      contract: appr.contract,
      collection: colLabel,
      owner: appr.owner,
      operator: appr.operator,
      operatorLabel: opLabel,
      approved: appr.approved,
      text,
    });
  }

  // 6. ERC-20 Transfers (skip internal routing hops if we already synthesized a swap)
  if (!synthesizedSwap) {
    for (const t of erc20Transfers) {
      const amt = formatTokenAmount(t.raw, t.token.decimals);
      const isMint = isSameAddr(t.from, ZERO_ADDR);
      const isBurn = isSameAddr(t.to, ZERO_ADDR);
      const fromStr = labelAddr(t.from, getKnownLabel(t.from));
      const toStr = labelAddr(t.to, getKnownLabel(t.to));
      let text: string;
      if (isMint) {
        text = `Minted ${amt} ${t.token.symbol} to ${toStr}`;
      } else if (isBurn) {
        text = `Burned ${amt} ${t.token.symbol} from ${fromStr}`;
      } else if (isSameAddr(t.from, from)) {
        text = `Transferred ${amt} ${t.token.symbol} to ${toStr}`;
      } else {
        text = `Transferred ${amt} ${t.token.symbol} from ${fromStr} to ${toStr}`;
      }
      actions.push({
        type: "erc20_transfer",
        token: t.token,
        from: t.from,
        to: t.to,
        amount: amt,
        rawAmount: t.raw.toString(),
        text,
      });
    }
  }

  // 7. NFT Transfers
  for (const nft of nftTransfers) {
    const colLabel = getKnownLabel(nft.contract);
    const colStr = colLabel ?? shortAddr(nft.contract);
    const toStr = labelAddr(nft.to, getKnownLabel(nft.to));
    const isMint = isSameAddr(nft.from, ZERO_ADDR);
    const qty = nft.amount && nft.amount !== "1" ? `${nft.amount}x ` : "";
    const text = isMint
      ? `Minted ${qty}${colStr} #${nft.tokenId} to ${toStr}`
      : `Transferred ${qty}${colStr} #${nft.tokenId} to ${toStr}`;
    actions.push({
      type: "nft_transfer",
      standard: nft.standard,
      contract: nft.contract,
      collection: colLabel,
      from: nft.from,
      to: nft.to,
      tokenId: nft.tokenId,
      amount: nft.amount,
      text,
    });
  }

  // 8. Plain native ETH transfer
  if (actions.length === 0 && to && txValue > 0n && (!tx.input || tx.input === "0x")) {
    const amt = formatTokenAmount(txValue, chain.nativeDecimals);
    const toStr = labelAddr(to, toLabel);
    actions.push({
      type: "eth_transfer",
      from,
      to,
      amount: amt,
      rawAmount: txValue.toString(),
      symbol: chain.nativeSymbol,
      text: `Sent ${amt} ${chain.nativeSymbol} to ${toStr}`,
    });
  }

  // 9. Fallback: generic contract call
  if (actions.length === 0 && to) {
    const targetStr = labelAddr(to, toLabel);
    const fnName = decodedCall ? decodedCall.functionName : "fallback";
    const valueNote =
      txValue > 0n
        ? ` with ${formatTokenAmount(txValue, chain.nativeDecimals)} ${chain.nativeSymbol}`
        : "";
    actions.push({
      type: "contract_call",
      target: to,
      targetLabel: toLabel,
      functionName: fnName,
      signature: decodedCall?.signature,
      value: txValue > 0n ? formatTokenAmount(txValue, chain.nativeDecimals) : undefined,
      text: `Called ${fnName}() on ${targetStr}${valueNote}`,
    });
  }

  // Build top-level plain-English summary
  let summary: string;
  if (actions.length === 1) {
    summary = actions[0].text;
  } else if (actions.length > 1) {
    summary = `${actions[0].text} (+${actions.length - 1} more action${actions.length - 1 === 1 ? "" : "s"})`;
  } else {
    summary = to
      ? `Empty transaction to ${labelAddr(to, toLabel)}`
      : "Empty transaction";
  }
  if (status === "reverted") {
    summary = `Reverted: ${summary}`;
  }

  // Gas computation
  const gasUsed = BigInt(receipt.gasUsed);
  const gasLimit = BigInt(tx.gas);
  const effectiveGasPrice = BigInt(
    receipt.effectiveGasPrice ?? tx.gasPrice ?? "0x0"
  );
  const feeWei = gasUsed * effectiveGasPrice;

  return {
    hash: tx.hash,
    chain: {
      id: chain.id,
      name: chain.name,
      key: chain.key,
      explorerUrl: chain.explorerUrl,
    },
    status,
    revertReason,
    blockNumber,
    timestamp,
    timestampIso,
    from,
    fromLabel,
    to,
    toLabel,
    contractCreated,
    value: formatTokenAmount(txValue, chain.nativeDecimals),
    nativeSymbol: chain.nativeSymbol,
    gas: {
      used: gasUsed.toString(),
      limit: gasLimit.toString(),
      effectivePriceGwei: formatGwei(effectiveGasPrice),
      feeNative: formatTokenAmount(feeWei, chain.nativeDecimals),
      nativeSymbol: chain.nativeSymbol,
    },
    summary,
    actions,
    balanceChanges,
    decodedCall,
    events: decodedEvents,
    warnings,
  };
}

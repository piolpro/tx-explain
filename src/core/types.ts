export interface ChainConfig {
  id: number;
  name: string;
  key: string;
  aliases: string[];
  nativeSymbol: string;
  nativeDecimals: number;
  rpcs: string[];
  explorerUrl: string;
  explorerHosts: string[];
  wethAddress?: `0x${string}`;
}

export interface TokenInfo {
  address: `0x${string}`;
  symbol: string;
  decimals: number;
  name?: string;
}

export interface DecodedParam {
  name: string;
  type: string;
  value: string;
}

export interface DecodedCall {
  selector: `0x${string}`;
  signature: string;
  functionName: string;
  contractName?: string;
  args: DecodedParam[];
  source: "builtin" | "sourcify" | "4byte" | "unknown";
}

export interface DecodedEvent {
  logIndex: number;
  address: `0x${string}`;
  addressLabel?: string;
  name: string;
  signature?: string;
  args: DecodedParam[];
  source: "builtin" | "sourcify" | "4byte" | "unknown";
}

export type TxAction =
  | {
      type: "eth_transfer";
      from: `0x${string}`;
      to: `0x${string}`;
      amount: string;
      rawAmount: string;
      symbol: string;
      text: string;
    }
  | {
      type: "erc20_transfer";
      token: TokenInfo;
      from: `0x${string}`;
      to: `0x${string}`;
      amount: string;
      rawAmount: string;
      text: string;
    }
  | {
      type: "erc20_approval";
      token: TokenInfo;
      owner: `0x${string}`;
      spender: `0x${string}`;
      spenderLabel?: string;
      amount: string;
      rawAmount: string;
      unlimited: boolean;
      isRevoke: boolean;
      text: string;
    }
  | {
      type: "nft_transfer";
      standard: "ERC-721" | "ERC-1155";
      contract: `0x${string}`;
      collection?: string;
      from: `0x${string}`;
      to: `0x${string}`;
      tokenId: string;
      amount?: string;
      text: string;
    }
  | {
      type: "nft_approval_for_all";
      contract: `0x${string}`;
      collection?: string;
      owner: `0x${string}`;
      operator: `0x${string}`;
      operatorLabel?: string;
      approved: boolean;
      text: string;
    }
  | {
      type: "wrap";
      amount: string;
      nativeSymbol: string;
      wrappedSymbol: string;
      text: string;
    }
  | {
      type: "unwrap";
      amount: string;
      nativeSymbol: string;
      wrappedSymbol: string;
      text: string;
    }
  | {
      type: "swap";
      protocol?: string;
      tokenIn: { symbol: string; amount: string; address?: `0x${string}` };
      tokenOut: { symbol: string; amount: string; address?: `0x${string}` };
      text: string;
    }
  | {
      type: "contract_deployment";
      deployer: `0x${string}`;
      contractAddress: `0x${string}`;
      text: string;
    }
  | {
      type: "contract_call";
      target: `0x${string}`;
      targetLabel?: string;
      functionName: string;
      signature?: string;
      value?: string;
      text: string;
    };

export interface BalanceDelta {
  address: `0x${string}` | "native";
  symbol: string;
  delta: string;
  direction: "in" | "out";
}

export interface TxExplanation {
  hash: `0x${string}`;
  chain: {
    id: number;
    name: string;
    key: string;
    explorerUrl: string;
  };
  status: "success" | "reverted";
  revertReason?: string;
  blockNumber: number;
  timestamp?: number;
  timestampIso?: string;
  from: `0x${string}`;
  fromLabel?: string;
  to: `0x${string}` | null;
  toLabel?: string;
  contractCreated?: `0x${string}`;
  value: string;
  nativeSymbol: string;
  gas: {
    used: string;
    limit: string;
    effectivePriceGwei: string;
    feeNative: string;
    nativeSymbol: string;
  };
  summary: string;
  actions: TxAction[];
  balanceChanges: BalanceDelta[];
  decodedCall?: DecodedCall;
  events: DecodedEvent[];
  warnings: string[];
}

export interface ExplainOptions {
  chain?: string;
  rpcUrl?: string;
  offline?: boolean;
  fetchFn?: typeof fetch;
}

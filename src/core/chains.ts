import type { ChainConfig, TokenInfo } from "./types.js";

export const CHAINS: ChainConfig[] = [
  {
    id: 1,
    name: "Ethereum",
    key: "ethereum",
    aliases: ["eth", "mainnet", "1"],
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    rpcs: [
      "https://ethereum-rpc.publicnode.com",
      "https://rpc.ankr.com/eth",
    ],
    explorerUrl: "https://etherscan.io",
    explorerHosts: ["etherscan.io", "www.etherscan.io"],
    wethAddress: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  },
  {
    id: 8453,
    name: "Base",
    key: "base",
    aliases: ["8453"],
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    rpcs: [
      "https://base-rpc.publicnode.com",
      "https://mainnet.base.org",
    ],
    explorerUrl: "https://basescan.org",
    explorerHosts: ["basescan.org", "www.basescan.org"],
    wethAddress: "0x4200000000000000000000000000000000000006",
  },
  {
    id: 42161,
    name: "Arbitrum One",
    key: "arbitrum",
    aliases: ["arb", "arb1", "arbitrum-one", "42161"],
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    rpcs: [
      "https://arbitrum-one-rpc.publicnode.com",
      "https://arb1.arbitrum.io/rpc",
    ],
    explorerUrl: "https://arbiscan.io",
    explorerHosts: ["arbiscan.io", "www.arbiscan.io"],
    wethAddress: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
  },
  {
    id: 10,
    name: "Optimism",
    key: "optimism",
    aliases: ["op", "10"],
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    rpcs: [
      "https://optimism-rpc.publicnode.com",
      "https://mainnet.optimism.io",
    ],
    explorerUrl: "https://optimistic.etherscan.io",
    explorerHosts: ["optimistic.etherscan.io"],
    wethAddress: "0x4200000000000000000000000000000000000006",
  },
  {
    id: 137,
    name: "Polygon",
    key: "polygon",
    aliases: ["matic", "pol", "137"],
    nativeSymbol: "POL",
    nativeDecimals: 18,
    rpcs: [
      "https://polygon-bor-rpc.publicnode.com",
    ],
    explorerUrl: "https://polygonscan.com",
    explorerHosts: ["polygonscan.com", "www.polygonscan.com"],
    wethAddress: "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270",
  },
  {
    id: 56,
    name: "BNB Smart Chain",
    key: "bsc",
    aliases: ["bnb", "56"],
    nativeSymbol: "BNB",
    nativeDecimals: 18,
    rpcs: [
      "https://bsc-rpc.publicnode.com",
    ],
    explorerUrl: "https://bscscan.com",
    explorerHosts: ["bscscan.com", "www.bscscan.com"],
    wethAddress: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
  },
  {
    id: 43114,
    name: "Avalanche C-Chain",
    key: "avalanche",
    aliases: ["avax", "43114"],
    nativeSymbol: "AVAX",
    nativeDecimals: 18,
    rpcs: [
      "https://avalanche-c-chain-rpc.publicnode.com",
    ],
    explorerUrl: "https://snowtrace.io",
    explorerHosts: ["snowtrace.io", "subnets.avax.network"],
    wethAddress: "0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7",
  },
  {
    id: 11155111,
    name: "Sepolia",
    key: "sepolia",
    aliases: ["11155111"],
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    rpcs: [
      "https://ethereum-sepolia-rpc.publicnode.com",
    ],
    explorerUrl: "https://sepolia.etherscan.io",
    explorerHosts: ["sepolia.etherscan.io"],
    wethAddress: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14",
  },
  {
    id: 84532,
    name: "Base Sepolia",
    key: "base-sepolia",
    aliases: ["84532"],
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    rpcs: [
      "https://base-sepolia-rpc.publicnode.com",
      "https://sepolia.base.org",
    ],
    explorerUrl: "https://sepolia.basescan.org",
    explorerHosts: ["sepolia.basescan.org"],
    wethAddress: "0x4200000000000000000000000000000000000006",
  },
];

export function resolveChain(chainKey?: string): ChainConfig {
  if (!chainKey) return CHAINS[0];
  const norm = chainKey.trim().toLowerCase();
  const found = CHAINS.find(
    (c) => c.key === norm || c.aliases.includes(norm) || String(c.id) === norm
  );
  if (!found) {
    const supported = CHAINS.map((c) => c.key).join(", ");
    throw new Error(`Unknown chain "${chainKey}". Supported chains: ${supported}`);
  }
  return found;
}

export function resolveChainById(chainId: number): ChainConfig | undefined {
  return CHAINS.find((c) => c.id === chainId);
}

const TX_HASH_RE = /^0x[a-fA-F0-9]{64}$/;

export function parseTxInput(input: string): { hash: `0x${string}`; chain?: string } {
  const trimmed = input.trim();
  if (TX_HASH_RE.test(trimmed)) {
    return { hash: trimmed as `0x${string}` };
  }
  try {
    const url = new URL(trimmed);
    const match = url.pathname.match(/\/tx\/(0x[a-fA-F0-9]{64})/i);
    if (match) {
      const host = url.hostname.toLowerCase();
      const chain = CHAINS.find((c) => c.explorerHosts.includes(host));
      return {
        hash: match[1] as `0x${string}`,
        chain: chain?.key,
      };
    }
  } catch {
    // Not a URL
  }
  throw new Error(
    `Invalid transaction hash or explorer URL: "${input}". Expected a 66-char 0x hash or block explorer /tx/0x... link.`
  );
}

// Well-known addresses (lowercase -> label)
export const KNOWN_LABELS: Record<string, string> = {
  // Tokens (Ethereum mainnet)
  "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": "WETH",
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": "USDC",
  "0xdac17f958d2ee523a2206206994597c13d831ec7": "USDT",
  "0x6b175474e89094c44da98b954eedeac495271d0f": "DAI",
  "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": "WBTC",
  "0xae7ab96520de3a18e5e111b5eaab095312d7fe84": "Lido stETH",
  "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0": "Lido wstETH",
  "0x514910771af9ca656af840dff83e8264ecf986ca": "LINK",
  "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984": "UNI",
  "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9": "AAVE",
  "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2": "MKR",
  "0x4200000000000000000000000000000000000006": "WETH",
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": "USDC (Base)",

  // DEX Routers & Aggregators
  "0x7a250d5630b4cf539739df2c5dacb4c659f2488d": "Uniswap V2 Router",
  "0xe592427a0aece92de3edee1f18e0157c05861564": "Uniswap V3 SwapRouter",
  "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45": "Uniswap SwapRouter02",
  "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad": "Uniswap Universal Router",
  "0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b": "Uniswap Universal Router (v1)",
  "0x66a9893cc07d91d95644aedd05d03f95e1dba8af": "Uniswap Universal Router (v4)",
  "0x000000000022d473030f116ddee9f6b43ac78ba3": "Uniswap Permit2",
  "0x1111111254eeb25477b68fb85ed929f73a960582": "1inch Aggregation Router v5",
  "0x111111125421ca6dc452d289314280a0f8842a65": "1inch Aggregation Router v6",
  "0xdef1c0ded9bec7f1a1670819833240f027b25eff": "0x Exchange Proxy",
  "0x9008d19f58aabd9ed0d60971565aa8510560ab41": "CoW Protocol Settlement",
  "0x881d40237659c251811cec9c364ef91dc08d300c": "MetaMask Swap Router",
  "0x3328f7f4a1d1c57c35df56bbf0c9dcafca309c49": "Banana Gun Router",
  "0x80a64c6d7f12c47b7c66c5b4e20e72bc1fcd5d9e": "Maestro Router",

  // DeFi & Infra
  "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2": "Aave V3 Pool",
  "0x7d2768de32b0b80b7a3454c06bdac94a69ddc7a9": "Aave V2 LendingPool",
  "0x0000000000000068f116a894984e2db1123eb395": "OpenSea Seaport 1.6",
  "0x00000000000000adc04c56bf30ac9d3c0aaf14dc": "OpenSea Seaport 1.5",
  "0x283af0b28c62c092c9727f1ee09c02ca627eb7f5": "ENS ETH Registrar",
  "0x253553366da8546fc250f225fe3d25d0c782303b": "ENS Registrar Controller",
  "0x0000000000000000000000000000000000000000": "Zero Address (Burn/Mint)",
  "0x000000000000000000000000000000000000dead": "Dead Address (Burn)",
};

// Well-known token metadata cache by chainId -> lowercase address
export const KNOWN_TOKENS: Record<number, Record<string, TokenInfo>> = {
  1: {
    "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": {
      address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
      symbol: "WETH",
      decimals: 18,
      name: "Wrapped Ether",
    },
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": {
      address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      symbol: "USDC",
      decimals: 6,
      name: "USD Coin",
    },
    "0xdac17f958d2ee523a2206206994597c13d831ec7": {
      address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      symbol: "USDT",
      decimals: 6,
      name: "Tether USD",
    },
    "0x6b175474e89094c44da98b954eedeac495271d0f": {
      address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
      symbol: "DAI",
      decimals: 18,
      name: "Dai Stablecoin",
    },
    "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": {
      address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599",
      symbol: "WBTC",
      decimals: 8,
      name: "Wrapped BTC",
    },
    "0xae7ab96520de3a18e5e111b5eaab095312d7fe84": {
      address: "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84",
      symbol: "stETH",
      decimals: 18,
      name: "Liquid staked Ether 2.0",
    },
    "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0": {
      address: "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0",
      symbol: "wstETH",
      decimals: 18,
      name: "Wrapped liquid staked Ether 2.0",
    },
    "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2": {
      address: "0x9f8F72aA9304c8B593d555F12eF6589cC3A579A2",
      symbol: "MKR",
      decimals: 18,
      name: "Maker",
    },
  },
  8453: {
    "0x4200000000000000000000000000000000000006": {
      address: "0x4200000000000000000000000000000000000006",
      symbol: "WETH",
      decimals: 18,
      name: "Wrapped Ether",
    },
    "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": {
      address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      symbol: "USDC",
      decimals: 6,
      name: "USD Coin",
    },
  },
};

export function getKnownLabel(address?: string | null): string | undefined {
  if (!address) return undefined;
  return KNOWN_LABELS[address.toLowerCase()];
}

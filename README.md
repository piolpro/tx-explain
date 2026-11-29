# tx-explain

Plain-language EVM transaction explainer CLI and lightweight web UI.

Give it any Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche, or Sepolia transaction hash (or block explorer link) and get a human-readable summary of what actually happened: native transfers, ERC-20 transfers, DEX swaps, token approvals (with unlimited-approval warnings), WETH wraps/unwraps, NFT transfers, revert reasons, and decoded contract calls via Sourcify and OpenChain/4byte.

No API keys required — uses public RPCs, Sourcify v2, and OpenChain 4byte out of the box.

## Quick start

Run directly with `npx` (Node 20+):

```bash
npx github:piolpro/tx-explain#v0.1.0 0x194d77a4b4f45bd88bf8ef19c05047cba82ce9ae97eb0cc415d431eced3a084e
```

Or install globally from the tagged release:

```bash
npm install -g github:piolpro/tx-explain#v0.1.0
tx-explain https://etherscan.io/tx/0x3038a6d91cc609d7ec6965acf80022d5e5497bc36e1256fa2b707faeb46806ed
```

Launch the built-in local web UI:

```bash
tx-explain --serve --port 3000
```

## Real Ethereum mainnet examples

### 1. Uniswap v4 swap (with Permit2 approval)

```text
$ tx-explain 0x194d77a4b4f45bd88bf8ef19c05047cba82ce9ae97eb0cc415d431eced3a084e

SUCCESS  Swapped 500.0014 USDT for 117,188 INX via Uniswap Universal Router (v4) (+1 more action)

Tx:       0x194d77a4b4f45bd88bf8ef19c05047cba82ce9ae97eb0cc415d431eced3a084e
Chain:    Ethereum (chainId 1)  •  Block #26521380 (2026-11-29T14:02:11Z)
From:     0x8Bb8...0AFE
To:       Uniswap Universal Router (v4) (0x66a9...A8Af)
Fee:      0.000146 ETH (197,185 gas @ 0.745 gwei)
Explorer: https://etherscan.io/tx/0x194d77a4b4f45bd88bf8ef19c05047cba82ce9ae97eb0cc415d431eced3a084e

What happened
  • Swapped 500.0014 USDT for 117,188 INX via Uniswap Universal Router (v4)
  • Approved Uniswap Universal Router (v4) (0x66a9...A8Af) to spend 500.5014 USDT

Net balance changes (0x8Bb8...0AFE)
  -500.0014 USDT
  +117,188 INX

Contract call [sourcify]
  UniversalRouter.execute(bytes,bytes[],uint256)
    commands (bytes): 0x0a100e
    inputs (bytes[]): [...]
    deadline (uint256): 1795961109
```

### 2. Unlimited ERC-20 approval

```text
$ tx-explain 0x76f9e84902dcebbbe21084d7df0f8332698779028b95b525f33c42a4fa855b63

SUCCESS  Approved 0x700E...56a6 to spend UNLIMITED PEPE

Tx:       0x76f9e84902dcebbbe21084d7df0f8332698779028b95b525f33c42a4fa855b63
Chain:    Ethereum (chainId 1)  •  Block #26521380 (2026-11-29T14:02:11Z)
From:     0x2025...C79f
To:       PepeToken (0x6982...1933)
Fee:      0.000095 ETH (46,673 gas @ 2.05 gwei)
Explorer: https://etherscan.io/tx/0x76f9e84902dcebbbe21084d7df0f8332698779028b95b525f33c42a4fa855b63

! Unlimited PEPE approval granted to 0x700E...56a6

What happened
  • Approved 0x700E...56a6 to spend UNLIMITED PEPE

Contract call [sourcify]
  PepeToken.approve(address,uint256)
    spender (address): 0x700E0841CE0892969d2f9Cf523C6298B3eF056a6
    amount (uint256): 115792089237316195423570985008687907853269984665640564039457584007913129639935
```

### 3. USDC transfer

```text
$ tx-explain 0x3038a6d91cc609d7ec6965acf80022d5e5497bc36e1256fa2b707faeb46806ed

SUCCESS  Transferred 8,010 USDC to 0xbcd2...1666

Tx:       0x3038a6d91cc609d7ec6965acf80022d5e5497bc36e1256fa2b707faeb46806ed
Chain:    Ethereum (chainId 1)  •  Block #26521380 (2026-11-29T14:02:11Z)
From:     0x1DaE...2B1b
To:       USDC (0xA0b8...eB48)
Fee:      0.000005 ETH (57,472 gas @ 0.103 gwei)
Explorer: https://etherscan.io/tx/0x3038a6d91cc609d7ec6965acf80022d5e5497bc36e1256fa2b707faeb46806ed

What happened
  • Transferred 8,010 USDC to 0xbcd2...1666

Net balance changes (0x1DaE...2B1b)
  -8,010 USDC

Contract call [builtin]
  FiatTokenProxy.transfer(address,uint256)
    to (address): 0xbcd2D87146058712a18f2498EC5DA1Ab2Cf31666
    amount (uint256): 8010000000
```

### 4. Native ETH transfer

```text
$ tx-explain 0xd9e4a1cf363cec5f074723dcb0b6bf1258da589269a93776445a04a134bada60

SUCCESS  Sent 0.0109 ETH to 0xd284...806c

Tx:       0xd9e4a1cf363cec5f074723dcb0b6bf1258da589269a93776445a04a134bada60
Chain:    Ethereum (chainId 1)  •  Block #26521380 (2026-11-29T14:02:11Z)
From:     0x22aB...E5F8
To:       0xd284...806c
Value:    0.0109 ETH
Fee:      0.000002 ETH (21,000 gas @ 0.101 gwei)
Explorer: https://etherscan.io/tx/0xd9e4a1cf363cec5f074723dcb0b6bf1258da589269a93776445a04a134bada60
```

## CLI options

```text
Usage:
  tx-explain <tx-hash | explorer-url> [options]
  tx-explain --serve [--port 3000]

Options:
  -c, --chain <name>   Chain name or ID (ethereum, base, arbitrum, optimism, polygon, bsc, avalanche, sepolia, base-sepolia)
  -r, --rpc <url>      Custom JSON-RPC URL (auto-detects chain ID)
      --json           Output structured JSON instead of formatted text
  -v, --verbose        Show all decoded event logs
      --no-color       Disable ANSI colors
      --offline        Skip Sourcify and 4byte lookups (use built-in ABIs + RPC only)
      --serve          Start the local web UI
  -p, --port <port>    Port for --serve [default: 3000]
      --chains         List supported built-in chains
  -V, --version        Show version
  -h, --help           Show help
```

## Programmatic usage

```ts
import { explainTransaction } from "tx-explain";

const result = await explainTransaction(
  "0x194d77a4b4f45bd88bf8ef19c05047cba82ce9ae97eb0cc415d431eced3a084e",
  { chain: "ethereum" }
);

console.log(result.summary);
// "Swapped 500.0014 USDT for 117,188 INX via Uniswap Universal Router (v4) (+1 more action)"
```

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

## License

MIT

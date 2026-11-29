# Changelog

## v0.1.0 (2026-11-29)

- Initial release of `tx-explain` CLI, programmatic TypeScript/ESM library, and local web UI (`--serve`).
- Multi-chain EVM support out of the box with zero API keys (Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche, Sepolia, Base Sepolia) plus `--rpc` custom endpoints.
- Direct block explorer URL parsing (Etherscan, Basescan, Arbiscan, Optimistic Etherscan, Polygonscan, BscScan, Snowtrace).
- Plain-language decoding for native transfers, ERC-20 transfers, ERC-20/Permit2 approvals (with unlimited-approval warnings and revoke detection), ERC-721/ERC-1155 NFT transfers and `ApprovalForAll`, WETH wraps/unwraps, DEX swaps (Uniswap V2/V3/v4 Universal Router, Curve, aggregators), contract deployments, and revert reasons (`Error(string)`, `Panic(uint256)`).
- Contract call and event decoding via built-in ABIs, Sourcify v2 verified ABIs, and OpenChain / 4byte.directory signature lookup.
- `--json` structured output and `--verbose` decoded log inspection.

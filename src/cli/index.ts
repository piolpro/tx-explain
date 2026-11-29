#!/usr/bin/env node
import { CHAINS } from "../core/chains.js";
import { explainTransaction } from "../core/explain.js";
import { formatTerminalOutput } from "../core/format.js";
import { startWebServer } from "../web/server.js";

const VERSION = "0.1.0";

function printHelp(): void {
  const chainList = CHAINS.map((c) => c.key).join(", ");
  console.log(`tx-explain v${VERSION} — plain-language EVM transaction explainer

Usage:
  tx-explain <tx-hash | explorer-url> [options]
  tx-explain --serve [--port 3000]

Options:
  -c, --chain <name>   Chain name or ID (${chainList}) [default: ethereum]
  -r, --rpc <url>      Custom JSON-RPC URL (auto-detects chain ID)
      --json           Output structured JSON instead of formatted text
  -v, --verbose        Show all decoded event logs
      --no-color       Disable ANSI colors
      --offline        Skip Sourcify and 4byte lookups (use built-in ABIs + RPC only)
      --serve          Start the local web UI
  -p, --port <port>    Port for --serve [default: 3000]
      --chains         List supported built-in chains
  -V, --version        Show version
  -h, --help           Show this help

Examples:
  tx-explain 0xabc...
  tx-explain https://etherscan.io/tx/0xabc...
  tx-explain 0xabc... --chain base --verbose
  tx-explain 0xabc... --json | jq .summary
  tx-explain --serve --port 3000`);
}

export interface CliArgs {
  input?: string;
  chain?: string;
  rpcUrl?: string;
  json: boolean;
  verbose: boolean;
  noColor: boolean;
  offline: boolean;
  serve: boolean;
  port: number;
  listChains: boolean;
  help: boolean;
  version: boolean;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    json: false,
    verbose: false,
    noColor: false,
    offline: false,
    serve: false,
    port: 3000,
    listChains: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      args.help = true;
    } else if (a === "-V" || a === "--version") {
      args.version = true;
    } else if (a === "--json") {
      args.json = true;
    } else if (a === "-v" || a === "--verbose") {
      args.verbose = true;
    } else if (a === "--no-color") {
      args.noColor = true;
    } else if (a === "--offline") {
      args.offline = true;
    } else if (a === "--serve") {
      args.serve = true;
    } else if (a === "--chains") {
      args.listChains = true;
    } else if (a === "-c" || a === "--chain") {
      args.chain = argv[++i];
      if (!args.chain) throw new Error("Missing value for --chain");
    } else if (a === "-r" || a === "--rpc") {
      args.rpcUrl = argv[++i];
      if (!args.rpcUrl) throw new Error("Missing value for --rpc");
    } else if (a === "-p" || a === "--port") {
      const val = argv[++i];
      const num = Number(val);
      if (!val || !Number.isInteger(num) || num < 1 || num > 65535) {
        throw new Error(`Invalid port: ${val}`);
      }
      args.port = num;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!args.input) {
      args.input = a;
    } else {
      throw new Error(`Unexpected extra argument: ${a}`);
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }
  if (args.version) {
    console.log(VERSION);
    return;
  }
  if (args.listChains) {
    for (const c of CHAINS) {
      console.log(`${c.key.padEnd(14)} chainId=${String(c.id).padEnd(9)} ${c.name} (${c.rpcs[0]})`);
    }
    return;
  }
  if (args.serve) {
    await startWebServer(args.port);
    return;
  }
  if (!args.input) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const explanation = await explainTransaction(args.input, {
    chain: args.chain,
    rpcUrl: args.rpcUrl,
    offline: args.offline,
  });

  if (args.json) {
    console.log(JSON.stringify(explanation, null, 2));
    return;
  }

  const useColor =
    !args.noColor && !process.env.NO_COLOR && Boolean(process.stdout.isTTY);
  console.log(
    formatTerminalOutput(explanation, {
      color: useColor,
      verbose: args.verbose,
    })
  );
}

// Only execute CLI when run directly (not when imported in tests)
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("/cli/index.js") ||
    process.argv[1].endsWith("\\cli\\index.js") ||
    process.argv[1].endsWith("tx-explain"));

if (isDirectRun) {
  main().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${msg}`);
    process.exitCode = 1;
  });
}

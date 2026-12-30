import { formatUnits } from "viem";
import type { TxExplanation } from "./types.js";

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function labelAddr(addr: string, label?: string): string {
  if (label) return `${label} (${shortAddr(addr)})`;
  return shortAddr(addr);
}

export function formatTokenAmount(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const str = formatUnits(abs, decimals);
  const [intPart, fracPart = ""] = str.split(".");

  // Format integer part with thousands separators
  const intFormatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (!fracPart || /^0+$/.test(fracPart)) {
    return (negative ? "-" : "") + intFormatted;
  }

  // Pick smart precision: 2-4 decimals for >= 1, up to 6 significant digits for < 1
  let trimmed: string;
  if (intPart !== "0") {
    const maxDecimals = intPart.length >= 4 ? 2 : 4;
    trimmed = fracPart.slice(0, maxDecimals).replace(/0+$/, "");
  } else {
    const firstNonZero = fracPart.search(/[1-9]/);
    if (firstNonZero === -1) {
      trimmed = "";
    } else if (firstNonZero >= 6) {
      trimmed = fracPart.slice(0, firstNonZero + 3).replace(/0+$/, "");
    } else {
      trimmed = fracPart.slice(0, Math.min(firstNonZero + 4, 6)).replace(/0+$/, "");
    }
  }

  const out = trimmed ? `${intFormatted}.${trimmed}` : intFormatted;
  return (negative ? "-" : "") + out;
}

export function formatGwei(wei: bigint): string {
  const gwei = Number(formatUnits(wei, 9));
  if (gwei === 0) return "0";
  if (gwei < 0.0001) return formatUnits(wei, 9);
  if (gwei < 0.01) return gwei.toFixed(4);
  if (gwei < 1) return gwei.toFixed(3);
  return gwei.toFixed(2);
}

interface Colors {
  reset: string;
  bold: string;
  dim: string;
  green: string;
  red: string;
  yellow: string;
  cyan: string;
  magenta: string;
  white: string;
}

const ANSI: Colors = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  white: "\x1b[37m",
};

const NO_ANSI: Colors = {
  reset: "",
  bold: "",
  dim: "",
  green: "",
  red: "",
  yellow: "",
  cyan: "",
  magenta: "",
  white: "",
};

export function formatTerminalOutput(
  exp: TxExplanation,
  options: { color?: boolean; verbose?: boolean } = {}
): string {
  const c = options.color === false ? NO_ANSI : ANSI;
  const lines: string[] = [];

  const statusBadge =
    exp.status === "success"
      ? `${c.green}${c.bold}SUCCESS${c.reset}`
      : `${c.red}${c.bold}REVERTED${c.reset}`;

  lines.push("");
  lines.push(`${statusBadge}  ${c.bold}${exp.summary}${c.reset}`);
  if (exp.revertReason) {
    lines.push(`${c.red}Reason: ${exp.revertReason}${c.reset}`);
  }
  lines.push("");

  // Metadata
  const timeStr = exp.timestampIso ? ` (${exp.timestampIso})` : "";
  lines.push(`${c.dim}Tx:${c.reset}       ${exp.hash}`);
  lines.push(`${c.dim}Chain:${c.reset}    ${exp.chain.name} (chainId ${exp.chain.id})  •  Block #${exp.blockNumber}${timeStr}`);
  lines.push(`${c.dim}From:${c.reset}     ${labelAddr(exp.from, exp.fromLabel)}`);
  if (exp.to) {
    lines.push(`${c.dim}To:${c.reset}       ${labelAddr(exp.to, exp.toLabel)}`);
  } else if (exp.contractCreated) {
    lines.push(`${c.dim}Created:${c.reset}  ${exp.contractCreated}`);
  }
  if (exp.value !== "0") {
    lines.push(`${c.dim}Value:${c.reset}    ${exp.value} ${exp.nativeSymbol}`);
  }
  lines.push(
    `${c.dim}Fee:${c.reset}      ${exp.gas.feeNative} ${exp.gas.nativeSymbol} (${Number(exp.gas.used).toLocaleString("en-US")} gas @ ${exp.gas.effectivePriceGwei} gwei)`
  );
  lines.push(`${c.dim}Explorer:${c.reset} ${exp.chain.explorerUrl}/tx/${exp.hash}`);

  // Warnings
  if (exp.warnings.length > 0) {
    lines.push("");
    for (const w of exp.warnings) {
      lines.push(`${c.yellow}${c.bold}!${c.reset} ${c.yellow}${w}${c.reset}`);
    }
  }

  // Actions
  if (exp.actions.length > 0) {
    lines.push("");
    lines.push(`${c.cyan}${c.bold}What happened${c.reset}`);
    for (const act of exp.actions) {
      lines.push(`  • ${act.text}`);
    }
  }

  // Net balance changes
  if (exp.balanceChanges.length > 0) {
    lines.push("");
    lines.push(`${c.cyan}${c.bold}Net balance changes (${shortAddr(exp.from)})${c.reset}`);
    for (const delta of exp.balanceChanges) {
      const color = delta.direction === "in" ? c.green : c.red;
      const sign = delta.direction === "in" ? "+" : "-";
      lines.push(`  ${color}${sign}${delta.delta} ${delta.symbol}${c.reset}`);
    }
  }

  // Decoded Call
  if (exp.decodedCall) {
    lines.push("");
    const sourceTag = `${c.dim}[${exp.decodedCall.source}]${c.reset}`;
    const contractPrefix = exp.decodedCall.contractName
      ? `${exp.decodedCall.contractName}.`
      : "";
    lines.push(
      `${c.cyan}${c.bold}Contract call${c.reset} ${sourceTag}`
    );
    lines.push(`  ${c.magenta}${contractPrefix}${exp.decodedCall.signature}${c.reset}`);
    if (exp.decodedCall.args.length > 0) {
      for (const arg of exp.decodedCall.args) {
        lines.push(`    ${c.dim}${arg.name} (${arg.type}):${c.reset} ${arg.value}`);
      }
    }
  }

  // Verbose events
  if (options.verbose && exp.events.length > 0) {
    lines.push("");
    lines.push(`${c.cyan}${c.bold}Decoded logs (${exp.events.length})${c.reset}`);
    for (const ev of exp.events) {
      const addr = labelAddr(ev.address, ev.addressLabel);
      lines.push(
        `  #${ev.logIndex} ${c.magenta}${ev.name}${c.reset} ${c.dim}on ${addr} [${ev.source}]${c.reset}`
      );
      for (const arg of ev.args) {
        lines.push(`      ${c.dim}${arg.name}:${c.reset} ${arg.value}`);
      }
    }
  }

  lines.push("");
  return lines.join("\n");
}

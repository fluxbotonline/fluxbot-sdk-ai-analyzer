import { Connection, PublicKey } from '@solana/web3.js';
import { getMint } from '@solana/spl-token';
// (metadata parsing omitted for now to keep analyzer lightweight)

export type SolTokenAnalysis = {
  mint: string;
  tokenProgram: string;
  decimals: number;
  supplyUi: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  largestAccounts?: Array<{ address: string; amountUi: string }>;
  holderConcentrationTop1Bps?: number;
  meta?: {
    name?: string;
    symbol?: string;
    uri?: string;
    updateAuthority?: string;
  };
  activity?: {
    recentSignaturesChecked: number;
  };
  score?: {
    value: number; // 0..100
    level: 'LOW' | 'MEDIUM' | 'HIGH';
    reasons: string[];
  };
};

function bps(n: number) {
  return Math.max(0, Math.min(10_000, Math.round(n)));
}

function uiAmount(raw: bigint, decimals: number): string {
  const s = raw.toString();
  if (decimals === 0) return s;
  const pad = decimals + 1;
  const ss = s.padStart(pad, '0');
  const i = ss.length - decimals;
  return `${ss.slice(0, i)}.${ss.slice(i)}`.replace(/\.0+$/, '').replace(/(\.\d+?)0+$/, '$1');
}

export async function analyzeSolToken(params: {
  rpcUrl: string;
  mint: string;
  commitment?: 'processed' | 'confirmed' | 'finalized';
  signaturesLimit?: number;
}): Promise<SolTokenAnalysis> {
  const conn = new Connection(params.rpcUrl, params.commitment ?? 'confirmed');
  const mintPk = new PublicKey(params.mint);

  const mintAccInfo = await conn.getAccountInfo(mintPk);
  if (!mintAccInfo) {
    throw new Error(`Mint account not found: ${params.mint}`);
  }

  const mintInfo = await getMint(conn, mintPk);
  const decimals = mintInfo.decimals;
  const supplyUi = uiAmount(mintInfo.supply, decimals);

  // Largest accounts (quick holder signal)
  const largest = await conn.getTokenLargestAccounts(mintPk);
  const largestAccounts = (largest.value || []).slice(0, 10).map((x) => ({
    address: x.address.toBase58(),
    amountUi: x.uiAmountString ?? String(x.uiAmount ?? '')
  }));

  // Concentration top1 (best-effort)
  let top1Bps: number | undefined = undefined;
  try {
    const top = largest.value?.[0];
    if (top?.amount && mintInfo.supply > 0n) {
      const topAmt = BigInt(top.amount);
      const ratio = Number((topAmt * 10_000n) / mintInfo.supply);
      top1Bps = bps(ratio);
    }
  } catch {
    // ignore
  }

  // Metadata (optional)
  // Intentionally omitted to keep the analyzer lightweight and dependency-free.
  // You can add Metaplex metadata parsing later when you have a stable metadata decoder.
  const meta: SolTokenAnalysis['meta'] | undefined = undefined;

  // Quick activity check (signatures on mint address)
  const sigLimit = params.signaturesLimit ?? 50;
  let recentSignaturesChecked = 0;
  try {
    const sigs = await conn.getSignaturesForAddress(mintPk, { limit: sigLimit });
    recentSignaturesChecked = sigs.length;
  } catch {
    // ignore
  }

  // Risk score (simple, fast)
  const reasons: string[] = [];
  let score = 85;

  if (mintInfo.mintAuthority) {
    score -= 25;
    reasons.push('Mint authority is still present (supply can be inflated).');
  } else {
    reasons.push('Mint authority is disabled (good).');
  }

  if (mintInfo.freezeAuthority) {
    score -= 10;
    reasons.push('Freeze authority is present (accounts can be frozen).');
  } else {
    reasons.push('Freeze authority is disabled (good).');
  }

  if (typeof top1Bps === 'number') {
    if (top1Bps >= 6000) {
      score -= 25;
      reasons.push(`High holder concentration: top holder ≈ ${(top1Bps / 100).toFixed(2)}%.`);
    } else if (top1Bps >= 3500) {
      score -= 15;
      reasons.push(`Medium holder concentration: top holder ≈ ${(top1Bps / 100).toFixed(2)}%.`);
    } else {
      reasons.push(`Lower holder concentration: top holder ≈ ${(top1Bps / 100).toFixed(2)}%.`);
    }
  }

  if (recentSignaturesChecked === 0) {
    score -= 10;
    reasons.push('No recent on-chain activity found for this mint (may be inactive/new).');
  }

  score = Math.max(0, Math.min(100, score));
  const level: 'LOW' | 'MEDIUM' | 'HIGH' = score >= 75 ? 'LOW' : score >= 50 ? 'MEDIUM' : 'HIGH';

  return {
    mint: mintPk.toBase58(),
    tokenProgram: mintAccInfo.owner.toBase58(),
    decimals,
    supplyUi,
    mintAuthority: mintInfo.mintAuthority?.toBase58?.() ?? null,
    freezeAuthority: mintInfo.freezeAuthority?.toBase58?.() ?? null,
    largestAccounts,
    holderConcentrationTop1Bps: top1Bps,
    meta,
    activity: { recentSignaturesChecked },
    score: { value: score, level, reasons }
  };
}

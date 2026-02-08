#!/usr/bin/env node
import { analyzeSolToken } from './analyze/solToken';

function getArg(name: string) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`);
}

async function main() {
  const cmd = process.argv[2];

  if (!cmd || ['-h', '--help', 'help'].includes(cmd)) {
    console.log(`FluxBot CLI\n\nCommands:\n  analyze-sol --mint <MINT> [--rpc <RPC_URL>] [--json]\n\nExamples:\n  fluxbot analyze-sol --mint So11111111111111111111111111111111111111112 --rpc https://api.mainnet-beta.solana.com\n`);
    process.exit(0);
  }

  if (cmd === 'analyze-sol') {
    const mint = getArg('mint');
    if (!mint) {
      console.error('Missing --mint');
      process.exit(1);
    }
    const rpc = getArg('rpc') ?? 'https://api.mainnet-beta.solana.com';

    const res = await analyzeSolToken({ rpcUrl: rpc, mint });

    if (hasFlag('json')) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log('FluxBot — Solana Token Analysis');
      console.log('mint:', res.mint);
      if (res.meta?.name || res.meta?.symbol) console.log('name/symbol:', `${res.meta?.name ?? ''} ${res.meta?.symbol ?? ''}`.trim());
      console.log('tokenProgram:', res.tokenProgram);
      console.log('decimals:', res.decimals);
      console.log('supply:', res.supplyUi);
      console.log('mintAuthority:', res.mintAuthority ?? 'disabled');
      console.log('freezeAuthority:', res.freezeAuthority ?? 'disabled');
      if (typeof res.holderConcentrationTop1Bps === 'number') {
        console.log('top holder:', (res.holderConcentrationTop1Bps / 100).toFixed(2) + '%');
      }
      if (res.score) {
        console.log('risk:', `${res.score.level} (score ${res.score.value}/100)`);
        for (const r of res.score.reasons) console.log('-', r);
      }
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

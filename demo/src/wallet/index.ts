/** The one place a run makes its wallet: which kind, on which network, from which seed, all named by the environment. */
import { type GivenSeeds, takeSeeds } from './keys.ts';
import { type Network, networkOf } from './networks.ts';
import { type DustMode, referenceWallet } from './reference.ts';
import type { HarnessWallet, WalletKind } from './types.ts';
import type { RunOptions } from './umbradb.ts';

export interface Run {
  readonly name: string;
  readonly network: Network;
  readonly wallet: HarnessWallet;
}

export const kindOf = (): WalletKind => (process.env['UMBRA_KIND'] === 'reference' ? 'reference' : 'umbradb');

const optionsOf = (): RunOptions => {
  const text = (name: string): string | undefined => process.env[name] || undefined;
  const threads = text('UMBRA_THREADS');
  return {
    ...(threads === undefined ? {} : { threads: Number(threads) }),
    ...(text('UMBRA_AUTO_READ') === '1' ? { dustAutoRead: true } : {}),
    ...(text('UMBRA_HISTORY_BEFORE') === '1' ? { historyBeforeSession: true } : {}),
    ...(text('UMBRA_NO_HISTORY') === '1' ? { history: false } : {}),
    ...(text('UMBRA_VERBOSE') === '1' ? { onLog: (line) => console.error(line) } : {}),
  };
};

export const openWallet = async (given: GivenSeeds = takeSeeds(), saved?: Uint8Array): Promise<Run> => {
  const network = networkOf(process.env['UMBRA_NETWORK'] ?? 'preprod');
  const wallet =
    kindOf() === 'reference'
      ? await referenceWallet(network, given.seeds, (process.env['UMBRA_DUST_MODE'] ?? 'projections') as DustMode)
      : await (await import('./umbradb.ts')).umbradbWallet(network, given.seeds, saved, optionsOf());
  return { name: given.name, network, wallet };
};

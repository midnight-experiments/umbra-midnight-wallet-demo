/** The servers of a run. `UMBRA_NETWORK` picks one; `UMBRA_URL` replaces UmbraDB's address (a proxy that can be cut). */
import type { DefaultConfiguration } from '@midnightntwrk/wallet-sdk';
import type { Destination } from '../calls/types.ts';

export interface Network {
  readonly networkId: string;
  readonly umbradbUrl: string;
  readonly nodeHttpUrl: string;
  readonly nodeWsUrl: string;
  /** Where transactions are proved: a proof server of this machine, or what the page's configuration names. */
  readonly proverUrl?: string;
  readonly provers?: DefaultConfiguration['provers'];
  /** Read by the reference wallet alone. */
  readonly indexerHttpUrl?: string;
  readonly indexerWsUrl?: string;
}

export const networks = {
  preprod: {
    networkId: 'preprod',
    umbradbUrl: 'http://127.0.0.1:10620',
    nodeHttpUrl: 'https://rpc.preprod.shielded.tools',
    nodeWsUrl: 'wss://rpc.preprod.shielded.tools',
    proverUrl: 'http://127.0.0.1:10851',
    indexerHttpUrl: 'https://indexer.preprod.shielded.tools/api/v4/graphql',
    indexerWsUrl: 'wss://indexer.preprod.shielded.tools/api/v4/graphql/ws',
  },
  localnet: {
    networkId: 'undeployed',
    umbradbUrl: 'http://127.0.0.1:10853',
    nodeHttpUrl: 'http://127.0.0.1:10850',
    nodeWsUrl: 'ws://127.0.0.1:10850',
    proverUrl: 'http://127.0.0.1:10851',
  },
} as const satisfies Record<string, Network>;

export const networkOf = (name: string): Network => {
  const network = (networks as Readonly<Record<string, Network>>)[name];
  if (network === undefined) throw new Error(`UMBRA_NETWORK must be one of ${Object.keys(networks).join(', ')}`);
  return { ...network, umbradbUrl: process.env['UMBRA_URL'] ?? network.umbradbUrl };
};

const hostOf = (address: string): string => {
  const url = new URL(address);
  return `${url.hostname}:${url.port !== '' ? url.port : /^(https|wss):$/.test(url.protocol) ? '443' : '80'}`;
};

/** The hosts a wallet of `kind` may reach: an `umbradb` wallet never the indexer. */
export const hostsOf = (network: Network, kind: 'umbradb' | 'reference'): Readonly<Record<string, Destination>> => ({
  [hostOf(network.nodeHttpUrl)]: 'node',
  [hostOf(network.nodeWsUrl)]: 'node',
  ...(network.proverUrl === undefined ? {} : { [hostOf(network.proverUrl)]: 'prover' }),
  ...(kind === 'umbradb'
    ? { [hostOf(network.umbradbUrl)]: 'umbradb' }
    : network.indexerHttpUrl !== undefined && network.indexerWsUrl !== undefined
      ? { [hostOf(network.indexerHttpUrl)]: 'indexer', [hostOf(network.indexerWsUrl)]: 'indexer' }
      : {}),
});

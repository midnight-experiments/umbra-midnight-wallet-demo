/** The servers of a run on Preprod. `UMBRA_URL` names another UmbraDB. */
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

/** Preprod's public servers, with UmbraDB as it is deployed. */
const preprod: Network = {
  networkId: 'preprod',
  umbradbUrl: 'https://preprod.umbradb.com',
  nodeHttpUrl: 'https://rpc.preprod.shielded.tools',
  nodeWsUrl: 'wss://rpc.preprod.shielded.tools',
  // The SDK wants an address; a sync proves nothing, so nothing has to answer there.
  proverUrl: 'http://127.0.0.1:6300',
  indexerHttpUrl: 'https://indexer.preprod.shielded.tools/api/v4/graphql',
  indexerWsUrl: 'wss://indexer.preprod.shielded.tools/api/v4/graphql/ws',
};

export const networkOf = (): Network => ({ ...preprod, umbradbUrl: process.env['UMBRA_URL'] ?? preprod.umbradbUrl });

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

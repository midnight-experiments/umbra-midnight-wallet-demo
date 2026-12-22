/**
 * The servers a build of the page talks to, read once from the build's environment: by the page itself and by
 * `vite.config.ts`, which lets the page reach these and no other. Preprod's public servers unless told otherwise.
 */
export interface Addresses {
  readonly networkId: string;
  readonly umbradbUrl: string;
  readonly nodeHttpUrl: string;
  readonly nodeWsUrl: string;
  readonly indexerHttpUrl: string;
  readonly indexerWsUrl: string;
  /** Empty: transactions are proved in the page. A proof server learns the private inputs of each proof. */
  readonly proverUrl: string;
}

const socketOf = (url: string): string => url.replace(/^http/, 'ws');

export const addressesFrom = (given: Readonly<Record<string, unknown>>): Addresses => {
  const text = (name: string, fallback: string): string => {
    const value = given[`VITE_${name}`];
    return typeof value === 'string' && value !== '' ? value.replace(/\/+$/, '') : fallback;
  };
  const node = text('NODE_URL', 'https://rpc.preprod.shielded.tools');
  const indexer = text('INDEXER_URL', 'https://indexer.preprod.shielded.tools/api/v4/graphql');
  return {
    networkId: text('NETWORK_ID', 'preprod'),
    umbradbUrl: text('UMBRADB_URL', 'https://preprod.umbradb.com'),
    nodeHttpUrl: node,
    nodeWsUrl: socketOf(node),
    indexerHttpUrl: indexer,
    indexerWsUrl: `${socketOf(indexer)}/ws`,
    proverUrl: text('PROOF_SERVER_URL', ''),
  };
};

/** What both kinds share: the SDK's configuration, the keystore and an empty history store. */
import {
  createKeystore,
  type DefaultConfiguration,
  InMemoryTransactionHistoryStorage,
  mergeWalletEntries,
  PublicKey,
  type UnshieldedKeystore,
  WalletEntrySchema,
  type WalletSeeds,
} from '@midnightntwrk/wallet-sdk';
import type { Network } from './networks.ts';

export interface Setup {
  readonly configuration: DefaultConfiguration;
  readonly seeds: WalletSeeds;
  readonly keystore: UnshieldedKeystore;
  readonly publicKey: PublicKey;
}

/** A proof server learns a proof's private inputs, so a run takes one of this machine alone. */
const provingOf = ({ provers, proverUrl }: Network): Pick<DefaultConfiguration, 'provers' | 'provingServerUrl'> => {
  if (provers !== undefined) return { provers };
  const url = new URL(proverUrl ?? '');
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error('the proof server must be local');
  return { provingServerUrl: url };
};

export const setupOf = (
  network: Network,
  seeds: WalletSeeds,
  indexer: DefaultConfiguration['indexerClientConnection'],
): Setup => {
  const keystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, network.networkId);
  return {
    configuration: {
      networkId: network.networkId,
      costParameters: { feeBlocksMargin: 5 },
      relayURL: new URL(network.nodeWsUrl),
      ...provingOf(network),
      indexerClientConnection: indexer,
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
    },
    seeds,
    keystore,
    publicKey: PublicKey.fromKeyStore(keystore),
  };
};

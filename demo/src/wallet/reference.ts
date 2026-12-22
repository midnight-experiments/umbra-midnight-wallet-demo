/**
 * midnight-wallet as it is: the SDK's three wallets on the midnight-indexer. Its Dust mode is named in every report:
 * `events` replays the chain's Dust events (the SDK's default), `projections` is the SDK's fast sync. Both start at the
 * ledger 9 fork, as the state before it is dropped there.
 */
import {
  CustomForkingDustWallet,
  type DefaultDustConfiguration,
  dustVariantConfigurations,
  DustWallet,
  dustWalletProbes,
  ShieldedWallet,
  UnshieldedWallet,
  WalletFacade,
  type WalletSeeds,
} from '@midnightntwrk/wallet-sdk';
import { V1Builder } from '@midnightntwrk/wallet-sdk/dust/v1';
import { SyncService, V2Builder } from '@midnightntwrk/wallet-sdk/dust/v2';
import type { Network } from './networks.ts';
import { setupOf } from './setup.ts';
import type { HarnessWallet } from './types.ts';

export type DustMode = 'events' | 'projections';

const fastSyncDust = (given: DefaultDustConfiguration) => {
  const { v1, v2, migration } = dustVariantConfigurations(given);
  return CustomForkingDustWallet(
    { ...given, ...dustWalletProbes(given) },
    { builder: new V1Builder().withDefaults(), configuration: v1 },
    {
      builder: new V2Builder()
        .withDefaults()
        .withSync(SyncService.makeEventLessSyncService, SyncService.makeEventLessSyncCapability)
        .withStartAuxDefaults()
        .withMigration(migration),
      configuration: { ...v2, anonymityLevel: 7 },
    },
  );
};

export const referenceWallet = async (
  network: Network,
  seeds: WalletSeeds,
  dustMode: DustMode,
): Promise<HarnessWallet> => {
  if (network.indexerHttpUrl === undefined || network.indexerWsUrl === undefined)
    throw new Error(`no midnight-indexer is named for ${network.networkId}: the reference wallet needs one`);
  const { configuration, keystore, publicKey } = setupOf(network, seeds, {
    indexerHttpUrl: network.indexerHttpUrl,
    indexerWsUrl: network.indexerWsUrl,
  });
  const facade = await WalletFacade.init({
    configuration,
    shielded: (config) => ShieldedWallet(config).startWithSeed(seeds.shielded),
    unshielded: (config) => UnshieldedWallet(config).startWithPublicKey(publicKey),
    dust: (config) => {
      const fromFork = { ...config, skipLedgerV8DustHistory: true };
      return (dustMode === 'events' ? DustWallet(fromFork) : fastSyncDust(fromFork)).startWithSeed(seeds.dust);
    },
  });
  return {
    kind: 'reference',
    facade,
    seeds,
    keystore,
    history: configuration.txHistoryStorage,
    heights: () => Promise.resolve({ unshielded: undefined, shielded: undefined, dust: undefined }),
    details: () => ({ dustMode }),
    stop: () => facade.stop(),
  };
};

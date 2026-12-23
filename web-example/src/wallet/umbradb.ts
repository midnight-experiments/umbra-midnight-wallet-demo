/** midnight-wallet on UmbraDB: the SDK's facade with this repository's package, and no midnight-indexer. */
import {
  type DefaultConfiguration,
  DefaultForkSchedule,
  InMemoryTransactionHistoryStorage,
  mergeWalletEntries,
  WalletEntrySchema,
  WalletFacade,
  type WalletSeeds,
} from '@midnightntwrk/wallet-sdk';
import {
  connect,
  indexerPlaceholder,
  type PrivateCallReport,
  type RequestRecord,
  restoreUmbraWallet,
  umbraWallet,
} from '@midnightntwrk/wallet-sdk-umbradb-sync';
import { firstValueFrom } from 'rxjs';
import type { Network } from './networks.ts';
import { setupOf } from './setup.ts';
import type { HarnessWallet } from './types.ts';

/** The package's options a run sets, and where its log lines go as they come. */
export type RunOptions = Partial<
  Pick<Parameters<typeof connect>[0], 'threads' | 'dustAutoRead' | 'historyBeforeSession' | 'history' | 'onLog'>
> & { readonly webGpuScan?: boolean };

export const umbradbWallet = async (network: Network, seeds: WalletSeeds, saved?: Uint8Array, options: RunOptions = {}): Promise<HarnessWallet> => {
  const lines: string[] = [];
  const privateCalls: PrivateCallReport[] = [];
  const told = new Map<string, number>();
  const started = performance.now();
  const connection = await connect({
    umbradbUrl: network.umbradbUrl,
    nodeRpcUrl: network.nodeHttpUrl,
    networkId: network.networkId,
    ledger9From: DefaultForkSchedule.v9,
    ...options,
    onLog: (line) => {
      lines.push(`${((performance.now() - started) / 1000).toFixed(2)} ${line}`);
      options.onLog?.(line);
    },
    onPrivateCall: (call) => void privateCalls.push(call),
    onRequest: ({ route, tells }: RequestRecord) => void told.set(`${route}: ${tells}`, (told.get(`${route}: ${tells}`) ?? 0) + 1),
  });
  const connectedMs = Math.round(performance.now() - started);
  try {
    const restored = saved === undefined ? undefined : await restoreUmbraWallet(connection, saved);
    const { configuration: plain, keystore, publicKey } = setupOf(network, seeds, indexerPlaceholder);
    const configuration: DefaultConfiguration = {
      ...plain,
      txHistoryStorage:
        restored === undefined
          ? plain.txHistoryStorage
          : InMemoryTransactionHistoryStorage.restore(restored.history, WalletEntrySchema, mergeWalletEntries),
    };
    const created = umbraWallet(connection);
    const { save, transactionLifecycleService, fetchBlockData } = restored ?? created;
    const facade = await WalletFacade.init({
      configuration,
      transactionLifecycleService,
      fetchBlockData,
      ...(restored === undefined
        ? {
            shielded: (config) => created.shielded(config).startWithSeed(seeds.shielded),
            unshielded: (config) => created.unshielded(config).startWithPublicKey(publicKey),
            dust: (config) => created.dust(config).startWithSeed(seeds.dust),
          }
        : { shielded: restored.shielded, unshielded: restored.unshielded, dust: restored.dust }),
    });
    return {
      kind: 'umbradb',
      facade,
      seeds,
      keystore,
      history: configuration.txHistoryStorage,
      heights: async () => {
        const { shielded, dust } = await firstValueFrom(facade.state());
        const height = (progress: unknown): number => Number((progress as { appliedIndex: bigint }).appliedIndex);
        return { unshielded: connection.blocks.height, shielded: height(shielded.progress), dust: height(dust.progress) };
      },
      details: () => ({
        connectedMs,
        options: connection.options,
        ended: connection.ended?.message,
        privateCalls,
        told: Object.fromEntries(told),
        lines,
      }),
      save,
      stop: async () => {
        await facade.stop();
        await connection.close();
      },
    };
  } catch (error) {
    await connection.close();
    throw error;
  }
};

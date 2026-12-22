/**
 * midnight-js's counter (`counter/counter.compact`, with its compiled output), built into transactions by midnight-js and
 * proved by the proof server; the wallet balances, signs and submits them. Everything crosses as bytes: midnight-js and
 * the wallet SDK are installed apart, each with its own copy of the ledger.
 */
import { join } from 'node:path';
import { createUnprovenCallTxFromInitialStates, createUnprovenDeployTx } from '@midnight-ntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState, type WitnessContext } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { ZswapChainState } from '@midnightntwrk/ledger-v9';
import {
  SerializedContractState,
  SerializedLedgerParameters,
  SerializedZswapChainState,
} from '@midnight-ntwrk/midnight-js-types';
import { Contract, type Ledger, ledger } from './counter/managed/contract/index.js';

interface Calls {
  readonly calls: number;
}
const folder = join(import.meta.dirname, 'counter/managed');
const compiled = CompiledContract.make<Contract<Calls>>('Counter', Contract<Calls>).pipe(
  CompiledContract.withWitnesses({
    privateIncrement: ({ privateState }: WitnessContext<Ledger, Calls>): [Calls, []] => [{ calls: privateState.calls + 1 }, []],
  }),
  CompiledContract.withCompiledFileAssets(folder),
);

export interface Keys {
  readonly coinPublicKey: string;
  readonly encryptionPublicKey: string;
}

export const counterOf = (proverUrl: string, networkId: string, keys: Keys) => {
  const zkConfigProvider = new NodeZkConfigProvider<'increment' | 'decrement' | 'reset'>(folder);
  const prover = httpClientProofProvider(proverUrl, zkConfigProvider);
  const config = { networkId, ttlSeconds: 3_600 };
  const walletProvider = { getCoinPublicKey: () => keys.coinPublicKey, getEncryptionPublicKey: () => keys.encryptionPublicKey };
  return {
    /** The deploy transaction, proved, without a fee. */
    deploy: async (): Promise<{ readonly address: string; readonly transaction: Uint8Array }> => {
      const made = await createUnprovenDeployTx({ zkConfigProvider, walletProvider, config } as never, { compiledContract: compiled, initialPrivateState: { calls: 0 } } as never) as never as {
        readonly public: { readonly contractAddress: string };
        readonly private: { readonly unprovenTx: Parameters<typeof prover.proveTx>[0] };
      };
      return { address: made.public.contractAddress, transaction: (await prover.proveTx(made.private.unprovenTx)).serialize() };
    },
    /** A call of `increment` on the state read, proved, without a fee. */
    increment: async (address: string, state: Uint8Array, parameters: Uint8Array): Promise<Uint8Array> => {
      const made = await createUnprovenCallTxFromInitialStates(
        zkConfigProvider as never,
        {
          compiledContract: compiled,
          circuitId: 'increment',
          contractAddress: address,
          coinPublicKey: keys.coinPublicKey,
          initialContractState: SerializedContractState.fromBytes('v9', state),
          // The counter holds no coin, so its calls read nothing of the shielded state.
          initialZswapChainState: SerializedZswapChainState.fromBytes('v9', new ZswapChainState().serialize()),
          ledgerParameters: SerializedLedgerParameters.fromBytes('v9', parameters),
          initialPrivateState: { calls: 0 },
          config,
        } as never,
        keys.encryptionPublicKey,
      ) as never as { readonly private: { readonly unprovenTx: Parameters<typeof prover.proveTx>[0] } };
      return (await prover.proveTx(made.private.unprovenTx)).serialize();
    },
    round: (state: Uint8Array): bigint => ledger(ContractState.deserialize(state).data).round,
  };
};

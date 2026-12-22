/** Test chain only: an account to pay, made from `passport/deposit.compact`, and its deposits as its owner finds them. */
import { join } from 'node:path';
import { createUnprovenDeployTx } from '@midnight-ntwrk/midnight-js-contracts';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { LedgerParameters, Transaction, ZswapOutput } from '@midnightntwrk/ledger-v9';
import { openCoin } from './passport/coin-note.ts';
import { Contract, ledger } from './passport/managed/contract/index.js';

const folder = join(import.meta.dirname, 'passport/managed');
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

// A deploy proves nothing.
const noProver = { check: () => Promise.reject(new Error('nothing to prove')), prove: () => Promise.reject(new Error('nothing to prove')), lookupKey: () => Promise.resolve(undefined) };
const costModel = LedgerParameters.initialParameters().transactionCostModel.runtimeCostModel;

export const deployAccount = async (networkId: string, accountKey: Uint8Array, keys: { readonly coinPublicKey: string; readonly encryptionPublicKey: string }) => {
  const providers = {
    zkConfigProvider: new NodeZkConfigProvider(folder),
    walletProvider: { getCoinPublicKey: () => keys.coinPublicKey, getEncryptionPublicKey: () => keys.encryptionPublicKey },
    config: { networkId, ttlSeconds: 3_600 },
  };
  const compiledContract = CompiledContract.make<Contract<undefined>>('Passport', Contract<undefined>).pipe(
    CompiledContract.withVacantWitnesses,
    CompiledContract.withCompiledFileAssets(folder),
  );
  const made = (await createUnprovenDeployTx(providers as never, { compiledContract, args: [accountKey] } as never)) as never as {
    readonly public: { readonly contractAddress: string };
    readonly private: { readonly unprovenTx: { serialize: () => Uint8Array } };
  };
  const unproven = Transaction.deserialize('signature', 'pre-proof', 'pre-binding', made.private.unprovenTx.serialize());
  return { address: made.public.contractAddress, transaction: (await unproven.prove(noProver, costModel)).serialize() };
};

/** The account's unshielded balances as its contract counts them and as the ledger does, and its shielded coins. */
export const holdings = async (address: string, bytes: Uint8Array, own: CryptoKey) => {
  const state = ContractState.deserialize(bytes);
  const account = ledger(state.data);
  const notes = [...account.inbox].sort(([a], [b]) => Number(a - b));
  return {
    round: account.round,
    counted: [...account.unshielded_balances].map(([color, amount]) => ({ type: hex(color), amount })),
    held: [...state.balance].map(([type, amount]) => ({ type: (type as { readonly raw?: string }).raw ?? JSON.stringify(type), amount })),
    coins: await Promise.all(
      notes.map(async ([, note]) => {
        const { nonce, color, value } = await openCoin(own, note);
        const coin = { nonce: hex(nonce), type: hex(color), value };
        // What the chain must hold if the note tells the truth: the commitment of this coin, owned by this contract.
        return { type: coin.type, value, commitment: ZswapOutput.newContractOwned(coin, 0, address).commitment };
      }),
    ),
  };
};

/**
 * A deposit into a Midnight Passport account: the call of its contract, built by midnight-js from the account's state on
 * the chain, proved, and handed over as bytes for a wallet to pay. Anybody may deposit; the account's owner signs nothing.
 *
 * The call is proved before the wallet adds its coins: proving pads the call, the wallet's signature covers the padding,
 * and the node refuses a transaction signed before (error 175).
 */
import { createUnprovenCallTxFromInitialStates } from '@midnight-ntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { LedgerParameters, type ProvingProvider, Transaction, ZswapChainState } from '@midnightntwrk/ledger-v9';
import {
  createVerifierKey,
  SerializedContractState,
  SerializedLedgerParameters,
  SerializedZswapChainState,
  ZKConfigProvider,
} from '@midnight-ntwrk/midnight-js-types';
import { sealCoin } from './passport/coin-note.ts';
import { Contract, ledger } from './passport/managed/contract/index.js';

export type DepositCircuit = 'deposit_unshielded' | 'deposit_shielded';

export interface Deposit {
  /** The account's contract address, 64 hex digits. */
  readonly address: string;
  readonly part: 'unshielded' | 'shielded';
  /** The token type, 64 hex digits. */
  readonly type: string;
  readonly amount: bigint;
}
/** What the chain says at one height, and who calls. */
export interface Caller {
  readonly state: Uint8Array;
  readonly parameters: Uint8Array;
  readonly networkId: string;
  readonly coinPublicKey: string;
  readonly encryptionPublicKey: string;
  /** The verifier key the proof will be made for. */
  readonly verifierKey: (circuit: DepositCircuit) => Promise<Uint8Array>;
  readonly prover: ProvingProvider;
}

class VerifierKeys extends ZKConfigProvider<DepositCircuit> {
  readonly #read: Caller['verifierKey'];
  constructor(read: Caller['verifierKey']) {
    super();
    this.#read = read;
  }
  override getVerifierKey = async (circuit: DepositCircuit) => createVerifierKey(await this.#read(circuit));
  override getProverKey = (): Promise<never> => Promise.reject(new Error('building a call reads no proving key'));
  override getZKIR = (): Promise<never> => Promise.reject(new Error('building a call reads no circuit'));
  override getArtifactRuntimeVersion = (): Promise<string> => Promise.resolve('0.21.0');
}

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
const isSame = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, at) => byte === b[at]);

/** The proved transaction, still without coins and fee. Throws, before anything is proved, when the contract is not an account this page can pay. */
export const depositCall = async ({ address, part, type, amount }: Deposit, caller: Caller): Promise<Uint8Array> => {
  const circuit: DepositCircuit = `deposit_${part}`;
  const state = ContractState.deserialize(caller.state);
  const deployed = state.operation(circuit)?.verifierKey;
  if (deployed === undefined) throw new Error('This contract is not a Passport account: it takes no deposits');
  if (!isSame(deployed, await caller.verifierKey(circuit)))
    throw new Error('This Passport account runs another version of its contract than the one this page can pay');
  const account = ledger(state.data);
  if (!account.booted) throw new Error('This Passport account is not set up yet: its owner has to finish first');

  const color = bytesOf(type);
  const coin = { nonce: crypto.getRandomValues(new Uint8Array(32)), color, value: amount };
  const made = await createUnprovenCallTxFromInitialStates(
    new VerifierKeys(caller.verifierKey) as never,
    {
      compiledContract: CompiledContract.make<Contract<undefined>>('Passport', Contract<undefined>).pipe(
        CompiledContract.withVacantWitnesses,
        CompiledContract.withCompiledFileAssets(''),
      ),
      circuitId: circuit,
      contractAddress: address,
      coinPublicKey: caller.coinPublicKey,
      initialContractState: SerializedContractState.fromBytes('v9', caller.state),
      // A deposit adds a coin and spends none of the account's, so it reads nothing of the shielded state.
      initialZswapChainState: SerializedZswapChainState.fromBytes('v9', new ZswapChainState().serialize()),
      ledgerParameters: SerializedLedgerParameters.fromBytes('v9', caller.parameters),
      config: { networkId: caller.networkId, ttlSeconds: 3_600 },
      args: part === 'shielded' ? [coin, await sealCoin(account.enc_key, coin)] : [color, amount],
    } as never,
    caller.encryptionPublicKey,
  ) as never as { readonly private: { readonly unprovenTx: { serialize: () => Uint8Array } } };
  const unproven = Transaction.deserialize('signature', 'pre-proof', 'pre-binding', made.private.unprovenTx.serialize());
  const { runtimeCostModel } = LedgerParameters.deserialize(caller.parameters).transactionCostModel;
  return (await unproven.prove(caller.prover, runtimeCostModel)).serialize();
};

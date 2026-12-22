/** The page's side of a deposit into a Passport account: the account as the wallet's own server has it, and the keys. */
import type { ProvingProvider } from '@midnightntwrk/ledger-v9';
import { WasmProver } from '@midnightntwrk/wallet-sdk/prover-client/effect';
import { Effect } from 'effect';
import type { WalletKind } from '../src/wallet/types.ts';
import type { DepositCircuit } from '../contract/passport.ts';
import type { Addresses } from './addresses.ts';

type KeyMaterialProvider = Parameters<typeof WasmProver.create>[0]['keyMaterialProvider'];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.replace(/^0x/, '').match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

const file = async (url: string): Promise<Uint8Array> => {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`The page does not have ${new URL(url).pathname}`);
  return new Uint8Array(await answer.arrayBuffer());
};
export const verifierKeyFrom = (keysUrl: string) => (circuit: DepositCircuit): Promise<Uint8Array> => file(`${keysUrl}passport/${circuit}.verifier`);

/** The page's prover for a deposit: the keys of its two circuits, and from `wallet` those of the network and the public parameters. */
export const depositProver = async (wallet: KeyMaterialProvider, keysUrl: string): Promise<ProvingProvider> => {
  const prover = await Effect.runPromise(
    WasmProver.create({
      keyMaterialProvider: {
        getParams: (k) => wallet.getParams(k),
        lookupKey: async (location) => {
          // A contract's circuit is asked for as `contract:<address>/<circuit>?vk=<hash of its verifier key>`.
          const circuit = /^contract:[0-9a-f]{64}\/(deposit_(?:un)?shielded)\?/.exec(location)?.[1];
          // The coin of a shielded deposit has a proof of the network's own.
          if (circuit === undefined) return wallet.lookupKey(location);
          const [proverKey, verifierKey, ir] = await Promise.all([file(`${keysUrl}passport/${circuit}.prover`), file(`${keysUrl}passport/${circuit}.verifier`), file(`${keysUrl}passport/${circuit}.bzkir`)]);
          return { proverKey, verifierKey, ir };
        },
      },
    }),
  );
  return prover.asV9ProvingProvider();
};

/** An account's address as pasted: 64 hex digits, with `0x` before them or not. */
export const accountAddress = (text: string): string | undefined => /^(?:0x)?([0-9a-f]{64})$/i.exec(text.trim())?.[1]?.toLowerCase();

const json = async (address: string, init?: RequestInit): Promise<unknown> => {
  const answer = await fetch(address, init);
  if (answer.status === 404) return undefined;
  if (!answer.ok) throw new Error(`${new URL(address).host} answered HTTP ${answer.status}`);
  return answer.json();
};

/** The contract's state and the chain's parameters, from UmbraDB for its wallets and from the midnight-indexer for the classic one. */
export const readAccount = async (kind: WalletKind, { umbradbUrl, indexerHttpUrl }: Addresses, address: string) => {
  const read = async (): Promise<readonly [state: string | undefined, parameters: string | undefined]> => {
    if (kind === 'umbradb') {
      const [contract, chain] = (await Promise.all([json(`${umbradbUrl}/contracts/state?address=0x${address}`), json(`${umbradbUrl}/chain/parameters`)])) as [{ state: { bytes: string } } | undefined, { parameters: string } | undefined];
      return [contract?.state.bytes, chain?.parameters];
    }
    const query = `query Passport { contractAction(address: "${address}") { state } block { ledgerParameters } }`;
    const { data } = (await json(indexerHttpUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }) })) as {
      data?: { contractAction?: { state: string }; block?: { ledgerParameters: string } };
    };
    return [data?.contractAction?.state, data?.block?.ledgerParameters];
  };
  const [state, parameters] = await read();
  if (state === undefined) throw new Error('No contract has this address on this network. A new account can take some seconds to show');
  if (parameters === undefined) throw new Error("The server did not give the chain's parameters");
  return { state: bytesOf(state), parameters: bytesOf(parameters) };
};

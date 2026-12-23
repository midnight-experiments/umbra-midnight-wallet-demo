/** What a run asks of a wallet, through the facade alone, so both kinds do it the same way. */
import {
  type BalancingRecipe,
  type FacadeState,
  type ShieldedAddress,
  Token,
  type UnshieldedAddress,
} from '@midnightntwrk/wallet-sdk';
import * as rx from 'rxjs';
import type { HarnessWallet } from './types.ts';

export type { FacadeState };
export const night: string = Token.night;

/** The first state that passes `test`; rejects after `limitMs`, saying what was waited for. */
export const waitFor = (
  wallet: HarnessWallet,
  what: string,
  test: (state: FacadeState) => boolean,
  limitMs = 90_000,
): Promise<FacadeState> =>
  rx.firstValueFrom(
    wallet.facade.state().pipe(
      rx.filter(test),
      rx.timeout({ first: limitMs, with: () => rx.throwError(() => new Error(`not within ${limitMs / 1000} s: ${what}`)) }),
    ),
  );

export interface Sent {
  readonly identifier: string;
  /** Milliseconds: until the transaction was built, proved, and its submission returned. */
  readonly ms: { readonly built: number; readonly proved: number; readonly submitted: number };
}

/** @param sign Whether the recipe still wants its signatures: a registration is signed as it is built. */
const send = async (wallet: HarnessWallet, build: () => Promise<BalancingRecipe>, sign = true): Promise<Sent> => {
  const started = performance.now();
  const since = (): number => Math.round(performance.now() - started);
  const recipe = await build();
  const { built, finalized } = await (async () => {
    const signed = sign ? await wallet.facade.signRecipe(recipe, wallet.keystore.signDataAsync) : recipe;
    const built = since();
    return { built, finalized: await wallet.facade.finalizeRecipe(signed) };
  })().catch(async (error: unknown) => {
    // Nothing was sent: the coins the recipe reserved are free again.
    await wallet.facade.revert(recipe);
    throw error;
  });
  const proved = since();
  const identifier = await wallet.facade.submitTransaction(finalized);
  return { identifier, ms: { built, proved, submitted: since() } };
};

const ttl = (minutes = 60): Date => new Date(Date.now() + minutes * 60_000);

export const sendUnshielded = (from: HarnessWallet, to: UnshieldedAddress, type: string, amount: bigint, minutes?: number): Promise<Sent> =>
  send(from, () =>
    from.facade.transferTransaction([{ type: 'unshielded', outputs: [{ amount, type, receiverAddress: to }] }], { ttl: ttl(minutes) }),
  );

export const sendShielded = (from: HarnessWallet, to: ShieldedAddress, type: string, amount: bigint, minutes?: number): Promise<Sent> =>
  send(from, () =>
    from.facade.transferTransaction([{ type: 'shielded', outputs: [{ amount, type, receiverAddress: to }] }], { ttl: ttl(minutes) }),
  );

/** Pays for a contract's transaction, proved and given as bytes: the tokens it takes, and its fee. */
export const payFor = (from: HarnessWallet, transaction: () => Promise<Uint8Array>, minutes?: number): Promise<Sent> =>
  send(from, async () => from.facade.balanceUnboundTransaction(from.facade.adoptTransaction(await transaction(), 'Unbound'), { ttl: ttl(minutes) }));

/** Registers every NIGHT output not registered yet, once the Dust it will have made pays the fee. */
export const registerForDust = async (wallet: HarnessWallet): Promise<Sent> => {
  const state = await waitFor(wallet, 'NIGHT to register', (held) =>
    held.unshielded.availableCoins.some(({ utxo, meta }) => utxo.type === night && !meta.registeredForDustGeneration),
  );
  const outputs = state.unshielded.availableCoins.filter(({ utxo, meta }) => utxo.type === night && !meta.registeredForDustGeneration);
  const { fee } = await wallet.facade.estimateRegistration(outputs);
  await wallet.facade.waitForGeneratedDust(outputs, fee);
  return send(
    wallet,
    () => wallet.facade.registerNightUtxosForDustGeneration(outputs, wallet.keystore.getPublicKey(), wallet.keystore.signDataAsync),
    false,
  );
};

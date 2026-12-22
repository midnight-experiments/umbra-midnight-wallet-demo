// Deploys a contract and calls it, on the test chain, or on Preprod with UMBRA_PREPROD_SENDS=approved: midnight-js builds and proves the two transactions, the wallet
// synced from UmbraDB pays, signs and submits them, and the contract's state is read back from UmbraDB.
//   (cd contract && npm install --ignore-scripts)
//   UMBRA_NETWORK=localnet UMBRA_SEED_FILE=state/localnet/genesis.seed UMBRA_LABEL=contract-1 node src/launch.ts contract
// Writes `reports/<UMBRA_LABEL>.json`, with the wallet's values at the end when UMBRA_DUST_AT names the time to value Dust at,
// so `compare-entries.ts` can hold the two entries against midnight-wallet's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { callReport, setStep } from '../calls/log.ts';
import { callSummary } from '../calls/summary.ts';
import { json } from '../json.ts';
import { type FacadeState, waitFor } from '../wallet/act.ts';
import { digest } from '../wallet/digest.ts';
import { openWallet } from '../wallet/index.ts';
import { snapshotOf } from '../wallet/snapshot.ts';

if (process.env['UMBRA_NETWORK'] !== 'localnet' && process.env['UMBRA_PREPROD_SENDS'] !== 'approved')
  throw new Error('this run sends transactions: UMBRA_NETWORK=localnet, or UMBRA_PREPROD_SENDS=approved on Preprod');
const label = process.env['UMBRA_LABEL'] ?? 'contract';
const settled = (state: FacadeState): boolean =>
  state.isSynced && state.shielded.pendingCoins.length + state.unshielded.pendingCoins.length + state.dust.pendingCoins.length === 0;

setStep('first sync');
const { wallet, network } = await openWallet();
const { facade, keystore } = wallet;
await facade.start(wallet.seeds);
const synced = await waitFor(wallet, 'the first sync', settled);
const { counterOf } = await import('../../contract/counter.ts');
const counter = counterOf(network.proverUrl ?? '', network.networkId, {
  coinPublicKey: synced.shielded.coinPublicKey.toHexString(),
  encryptionPublicKey: synced.shielded.encryptionPublicKey.toHexString(),
});

const read = async (path: string): Promise<Record<string, unknown> | undefined> => {
  const answer = await fetch(`${network.umbradbUrl}${path}`);
  return answer.ok ? ((await answer.json()) as Record<string, unknown>) : undefined;
};
const bytesOf = (hex: unknown): Uint8Array => Uint8Array.from(Buffer.from(String(hex).replace(/^0x/, ''), 'hex'));
const stateOf = async (address: string): Promise<Uint8Array | undefined> => {
  const answer = await read(`/contracts/state?address=0x${address}`);
  return answer === undefined ? undefined : bytesOf((answer['state'] as { readonly bytes: string }).bytes);
};
/** The state once `test` passes: UmbraDB serves finalized blocks. */
const stateWhen = async (address: string, test: (round: bigint) => boolean): Promise<Uint8Array> => {
  for (let tries = 0; tries < 120; tries++) {
    const state = await stateOf(address);
    if (state !== undefined && test(counter.round(state))) return state;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('the contract state did not come within 60 s');
};

/** The wallet pays for a proved transaction, submits it, and is asked for its entry. */
const pay = async (transaction: Uint8Array) => {
  const started = performance.now();
  const recipe = await facade.balanceUnboundTransaction(facade.adoptTransaction(transaction, 'Unbound'), { ttl: new Date(Date.now() + 3_600_000) });
  const finalized = await facade.finalizeRecipe(await facade.signRecipe(recipe, keystore.signDataAsync));
  const identifier = await facade.submitTransaction(finalized);
  const submittedMs = Math.round(performance.now() - started);
  await waitFor(wallet, 'the fee settled', settled);
  for (let tries = 0; tries < 60; tries++) {
    const entry = (await facade.getAllFromTxHistory()).find(({ identifiers }) => identifiers.includes(identifier));
    if (entry !== undefined && 'lifecycle' in entry && entry.lifecycle.status === 'finalized' && entry.dust !== undefined)
      return { identifier, submittedMs, entry: { status: entry.status, dustSpent: entry.dust.spentUtxos.length } };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { identifier, submittedMs, entry: undefined };
};

setStep('deploy');
const { address, transaction } = await counter.deploy();
const deployed = await pay(transaction);
const first = await stateWhen(address, () => true);
setStep('call');
const parameters = bytesOf((await read('/chain/parameters'))?.['parameters']);
const called = await pay(await counter.increment(address, first, parameters));
const second = await stateWhen(address, (round) => round > counter.round(first));
const dustAt = process.env['UMBRA_DUST_AT'];
const snapshot = dustAt === undefined ? undefined : await snapshotOf(wallet, await waitFor(wallet, 'the end', settled), new Date(dustAt), digest);
const steps = [
  { step: 'deploy', identifier: deployed.identifier },
  { step: 'call', identifier: called.identifier },
];
setStep('stopping');
const details = wallet.details();
await wallet.stop();
const calls = callSummary(callReport());
const checks = {
  'the deploy has an entry with its fee': deployed.entry?.status === 'SUCCESS',
  'the call has an entry with its fee': called.entry?.status === 'SUCCESS',
  'the counter reads 0 after the deploy': counter.round(first) === 0n,
  'the counter reads 1 after the call': counter.round(second) === 1n,
  'no call to another host': calls.foreign === 0 && calls.unlabelled === 0,
};
const passed = Object.values(checks).every(Boolean);
mkdirSync('reports', { recursive: true });
writeFileSync(`reports/${label}.json`, json({ label, at: new Date().toISOString(), passed, checks, steps, address, deployed, called, dustAt, snapshot, details, calls }));
console.log(json({ passed, checks, deployed, called, foreign: calls.foreign, unlabelled: calls.unlabelled }));
process.exitCode = passed ? 0 : 1;
setTimeout(() => process.exit(3), 5_000).unref();

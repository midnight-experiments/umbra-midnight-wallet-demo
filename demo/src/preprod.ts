// The sends of the acceptance table on Preprod, between test wallets A and B and one new wallet N, one sender at a time:
//   UMBRA_PREPROD_SENDS=approved node --no-warnings src/preprod.ts <label>
// B to N: NIGHT, which makes Dust while the others send. A to B and back: NIGHT, an unshielded token, a shielded token. N
// registers its NIGHT for Dust and sends it back whole, paying from the new Dust. So every amount returns and only fees
// are spent. Each wallet runs in a process of its
// own (`wallet-process`); the words of A and B reach theirs alone. The first failure ends the run: nothing more is sent.
// N's seed stays in `state/preprod/N.seed` until N holds no NIGHT, so a run cut short loses nothing.
// Writes `reports/<label>.json`, and the values of A and B at the end as `<label>-A.json` and `<label>-B.json`, in the
// form `compare.ts` reads.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { type Ask, type FromWallet, type LiveState, safeText, type SnapshotAnswer } from './server/protocol.ts';

if (process.env['UMBRA_PREPROD_SENDS'] !== 'approved') throw new Error('sends on Preprod need an approval: UMBRA_PREPROD_SENDS=approved');
const label = process.argv[2] ?? 'preprod';
const night = '0'.repeat(64);
const unshieldedToken = 'cfd8dcfb10345d0469fc1d0d360dff3ea45443db005913bfdfc387427ed1d1bd';
const shieldedToken = 'ccfdc19774aea0e419bc53a6e65e0d13792e858dde64c7383ca4586aebb96975';
const amounts = { night: 1_000_000n, unshielded: 1_000n, shielded: 1_000n, toNew: 500_000_000n } as const;
const dustAt = readFileSync('state/dust-at', 'utf8').trim();
const digestKey = readFileSync('state/digest.key', 'utf8').trim();
const seedFile = 'state/preprod/N.seed';

interface Addresses {
  readonly unshielded: string;
  readonly shielded: string;
}
interface Sent {
  readonly identifier: string;
  readonly ms: Readonly<Record<string, number>>;
}

class Wallet {
  readonly name: string;
  readonly #process: ChildProcess;
  readonly #answers = new Map<number, { readonly resolve: (value: never) => void; readonly reject: (error: Error) => void }>();
  #asked = 0;
  #error: string | undefined;
  state: LiveState | undefined;

  constructor(name: 'A' | 'B' | 'N') {
    this.name = name;
    const launch = [process.execPath, '--no-warnings', 'src/launch.ts', 'wallet-process'];
    // `with-wallet.sh` clears the variable that names the message channel, which is the fourth of `stdio`.
    const [command, ...args] =
      name === 'N'
        ? launch
        : [`${homedir()}/todo/Umbra/resources/00100-android-native-wallet/with-wallet.sh`, `PSS_MNEMONIC_${name}`, '/usr/bin/env', 'NODE_CHANNEL_FD=3', ...launch];
    this.#process = spawn(command as string, args, {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: {
        ...process.env,
        UMBRA_KIND: 'umbradb',
        UMBRA_NETWORK: 'preprod',
        UMBRA_DIGEST_KEY: digestKey,
        ...(name === 'N' ? { UMBRA_SEED_FILE: seedFile, UMBRA_LABEL: 'N' } : {}),
      },
    });
    this.#process.on('message', (message: FromWallet) => {
      if (message.kind === 'state') this.state = message.state;
      else if (message.kind === 'failed') this.#error = message.error;
      else {
        const waiting = this.#answers.get(message.id);
        this.#answers.delete(message.id);
        if (message.error === undefined) waiting?.resolve(message.value as never);
        else waiting?.reject(new Error(message.error));
      }
    });
    this.#process.on('exit', () => {
      this.#error ??= 'the process ended';
      for (const { reject } of this.#answers.values()) reject(new Error(`${name}: ${this.#error}`));
    });
  }

  ask<T>(ask: Ask): Promise<T> {
    if (this.#error !== undefined) return Promise.reject(new Error(`${this.name}: ${this.#error}`));
    const id = ++this.#asked;
    return new Promise<T>((resolve, reject) => {
      this.#answers.set(id, { resolve: resolve as (value: never) => void, reject });
      this.#process.send({ id, ask });
    });
  }

  /** The first state that passes `test`; the process tells one a second. */
  async until(what: string, test: (state: LiveState) => boolean, limitMs = 180_000): Promise<LiveState> {
    for (const started = Date.now(); Date.now() - started < limitMs; ) {
      if (this.#error !== undefined) throw new Error(`${this.name}: ${this.#error}`);
      if (this.state !== undefined && test(this.state)) return this.state;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`${this.name}: not within ${limitMs / 1000} s: ${what}`);
  }

  settled(): Promise<LiveState> {
    return this.until('synced, nothing reserved', settled);
  }

  kill(): void {
    this.#process.kill();
  }
}
const settled = ({ synced, pending }: LiveState): boolean => synced && pending.unshielded + pending.shielded + pending.dust === 0;
const held = ({ balances }: LiveState, part: 'unshielded' | 'shielded', type: string): bigint => BigInt(balances[part][type] ?? '0');

interface Step {
  readonly step: string;
  readonly ok: boolean;
  readonly identifier?: string;
  readonly ms?: Readonly<Record<string, number>>;
  readonly checks?: Readonly<Record<string, boolean>>;
  readonly entries?: Readonly<Record<string, unknown>>;
  readonly error?: string;
}
const steps: Step[] = [];
const step = async (name: string, run: () => Promise<Omit<Step, 'step' | 'ok'>>): Promise<void> => {
  let done: Step;
  try {
    const result = await run();
    done = { step: name, ok: Object.values(result.checks ?? {}).every(Boolean), ...result };
  } catch (error) {
    done = { step: name, ok: false, error: safeText(error) };
  }
  steps.push(done);
  console.log(JSON.stringify({ ...done, entries: undefined }));
  if (!done.ok) throw new Error(`stopped at: ${name}`);
};

interface Entry {
  readonly identifiers: readonly string[];
  readonly status: string;
  readonly lifecycle: { readonly status: string };
  readonly dust?: { readonly spentUtxos: readonly unknown[]; readonly receivedUtxos: readonly unknown[] };
}
const snapshot = (wallet: Wallet): Promise<SnapshotAnswer> => wallet.ask<SnapshotAnswer>({ do: 'snapshot', dustAt });
/** The wallet's finalized entry of a transaction, once it is written; `paid`: with the Dust it spent, written a moment later. */
const entryOf = async (wallet: Wallet, identifier: string, paid = false): Promise<Entry | undefined> => {
  for (let tries = 0; tries < 60; tries++) {
    const { history } = await snapshot(wallet);
    const entry = history.map((line) => JSON.parse(line) as Entry).find(({ identifiers }) => identifiers.includes(identifier));
    if (entry?.lifecycle.status === 'finalized' && (!paid || (entry.dust?.spentUtxos.length ?? 0) > 0)) return entry;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return undefined;
};

const send = async (from: Wallet, to: Wallet, address: Addresses, part: 'unshielded' | 'shielded', type: string, amount: bigint) => {
  const [before, there] = await Promise.all([from.settled(), to.settled()]);
  if (held(before, part, type) < amount) throw new Error(`${from.name} holds less than the amount`);
  const started = performance.now();
  const sent = await from.ask<Sent>({ do: 'send', part, to: address[part], type, amount: amount.toString() });
  const since = (): number => Math.round(performance.now() - started);
  const [[seen, receiver], [paid, sender]] = await Promise.all([
    to.until('the receiver shows it', (state) => settled(state) && held(state, part, type) !== held(there, part, type)).then((state) => [state, since()] as const),
    from.until('the sender shows it, nothing reserved', (state) => settled(state) && held(state, part, type) !== held(before, part, type)).then((state) => [state, since()] as const),
  ]);
  const [mine, theirs] = await Promise.all([entryOf(from, sent.identifier, true), entryOf(to, sent.identifier)]);
  return {
    identifier: sent.identifier,
    ms: { ...sent.ms, sender, receiver },
    checks: {
      'the receiver got exactly the amount': held(seen, part, type) === held(there, part, type) + amount,
      'the sender paid exactly the amount': held(paid, part, type) === held(before, part, type) - amount,
      'nothing is reserved': settled(paid) && settled(seen),
      'the sender has the entry, with the Dust it spent': mine?.status === 'SUCCESS' && (mine.dust?.spentUtxos.length ?? 0) > 0,
      'the receiver has the entry, without a fee': theirs?.status === 'SUCCESS' && (theirs.dust?.spentUtxos.length ?? 0) === 0,
    },
    entries: { [from.name]: mine, [to.name]: theirs },
  };
};

mkdirSync('state/preprod', { recursive: true, mode: 0o700 });
if (existsSync(seedFile)) throw new Error(`${seedFile} is left from a run cut short: its NIGHT must be returned first`);
writeFileSync(seedFile, Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'), { mode: 0o600 });
const wallets = { A: new Wallet('A'), B: new Wallet('B'), N: new Wallet('N') } as const;
const { A, B, N } = wallets;
const at = new Date().toISOString();
const values: Record<string, unknown> = {};
let returned = false;
try {
  const states = await Promise.all(Object.values(wallets).map((wallet) => wallet.settled()));
  console.log(JSON.stringify({ synced: states.map(({ syncedMs }) => syncedMs) }));
  values['start'] = { A: A.state?.balances, B: B.state?.balances, N: N.state?.balances };
  const [toA, toB, toN] = (await Promise.all([A, B, N].map((wallet) => wallet.ask<Addresses>({ do: 'addresses' })))) as [Addresses, Addresses, Addresses];

  await step('NIGHT, B to N', () => send(B, N, toN, 'unshielded', night, amounts.toNew));
  await step('NIGHT, A to B', () => send(A, B, toB, 'unshielded', night, amounts.night));
  await step('NIGHT, B to A', () => send(B, A, toA, 'unshielded', night, amounts.night));
  await step('unshielded token, A to B', () => send(A, B, toB, 'unshielded', unshieldedToken, amounts.unshielded));
  await step('unshielded token, B to A', () => send(B, A, toA, 'unshielded', unshieldedToken, amounts.unshielded));
  await step('shielded token, A to B', () => send(A, B, toB, 'shielded', shieldedToken, amounts.shielded));
  await step('shielded token, B to A', () => send(B, A, toA, 'shielded', shieldedToken, amounts.shielded));
  await step('N registers its NIGHT for Dust', async () => {
    const before = await N.settled();
    const started = performance.now();
    const sent = await N.ask<Sent>({ do: 'register' });
    const after = await N.until('N holds Dust', (state) => settled(state) && state.coins.dust > 0);
    const shown = Math.round(performance.now() - started);
    const [entry, { coins }] = await Promise.all([entryOf(N, sent.identifier), snapshot(N)]);
    return {
      identifier: sent.identifier,
      ms: { ...sent.ms, shown },
      checks: {
        'N held no Dust before': before.coins.dust === 0,
        'the NIGHT reads registered': coins.unshielded.length > 0 && coins.unshielded.every((line) => line.endsWith(' true')),
        'the NIGHT is all there': held(after, 'unshielded', night) === amounts.toNew,
        'N has the entry': entry?.status === 'SUCCESS',
      },
      entries: { N: entry },
    };
  });
  await step('NIGHT, N to B, paid from the new Dust', async () => {
    const first = await N.settled();
    await N.until('the Dust grows', (state) => settled(state) && BigInt(state.balances.dust) > BigInt(first.balances.dust), 30_000);
    // The fee was about 0.46 Dust in the proof of concept's run; the balance is in units of 10^-15.
    await N.until('enough Dust for the fee', (state) => BigInt(state.balances.dust) > 600_000_000_000_000n, 1_200_000);
    return send(N, B, toB, 'unshielded', night, amounts.toNew);
  });
  returned = held(await N.settled(), 'unshielded', night) === 0n;
  for (const wallet of [A, B]) {
    const { state } = wallet;
    writeFileSync(
      `reports/${label}-${wallet.name}.json`,
      JSON.stringify({ label: `${label}-${wallet.name}`, wallet: wallet.name, kind: 'umbradb', network: 'preprod', at: new Date().toISOString(), ms: { synced: state?.syncedMs }, dustAt, snapshot: await snapshot(wallet) }, undefined, 1),
    );
  }
  values['end'] = { A: A.state?.balances, B: B.state?.balances, N: N.state?.balances };
} catch (error) {
  console.error(safeText(error));
}
await new Promise((resolve) => setTimeout(resolve, 1_200));
const last = Object.fromEntries(Object.values(wallets).map(({ name, state }) => [name, { calls: state?.calls, details: state?.details }]));
const clean = Object.values(wallets).every(({ state }) => state !== undefined && state.calls.foreign === 0 && state.calls.unlabelled === 0);
const passed = returned && clean && steps.every(({ ok }) => ok);
writeFileSync(`reports/${label}.json`, JSON.stringify({ label, at, passed, amounts: Object.fromEntries(Object.entries(amounts).map(([name, value]) => [name, value.toString()])), steps, values, wallets: last }, undefined, 1));
if (returned) rmSync(seedFile);
console.log(JSON.stringify({ passed, returned, clean, steps: steps.map(({ step, ok }) => `${ok ? 'ok' : 'FAILED'} ${step}`) }, undefined, 1));
await Promise.all(Object.values(wallets).map((wallet) => wallet.ask({ do: 'stop' }).catch(() => wallet.kill())));
process.exitCode = passed ? 0 : 1;
setTimeout(() => {
  for (const wallet of Object.values(wallets)) wallet.kill();
  process.exit();
}, 5_000).unref();

/** The page: a card a wallet, each wallet in a worker of its own. Every value of a wallet is put here as text. */
import { generateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import type { WalletKind } from '../src/wallet/types.ts';
import { addressesFrom } from './addresses.ts';
import type { Ask, Balance, FromWorker, LiveState, Opened, PartName, Start } from './messages.ts';
import { type Cell, chip, copyOnClick, shortAddress, shortHex, showRows, withChips } from './shown.ts';

const find = <E extends HTMLElement>(selector: string, from: ParentNode = document): E => from.querySelector(selector) as E;
const kinds: Readonly<Record<WalletKind, string>> = { umbradb: 'midnight-wallet-umbradb', reference: 'midnight-wallet (classic)' };
const partNames: Readonly<Record<PartName, string>> = { unshielded: 'Unshielded', shielded: 'Shielded', dust: 'Dust' };
const parts: readonly PartName[] = ['unshielded', 'shielded', 'dust'];

const body = (selector: string, card: HTMLElement): HTMLTableSectionElement => find<HTMLTableSectionElement>(`${selector} tbody`, card);
type Tone = 'wait' | 'ok' | 'off' | 'bad';
const showStatus = (card: HTMLElement, text: string, tone: Tone): void => {
  const status = find('.status', card);
  if (status.textContent !== text) status.textContent = text;
  status.dataset['tone'] = tone;
};
const bytes = (count: number): string => (count < 1e3 ? `${count} B` : count < 1e6 ? `${(count / 1e3).toFixed(1)} kB` : `${(count / 1e6).toFixed(1)} MB`);
const grouped = (amount: string): string => BigInt(amount).toLocaleString('en-US');

/** Dust in DUST, two decimals, never more than there is. One DUST is 10^15 Specks. */
const dustText = (specks: string): string => {
  const hundredths = BigInt(specks) / 10n ** 13n;
  if (hundredths === 0n && specks !== '0') return 'under 0.01';
  return `${(hundredths / 100n).toLocaleString('en-US')}.${String(hundredths % 100n).padStart(2, '0')}`;
};
// NIGHT is counted in Stars, a millionth each, as every other token is in its own smallest unit.
const tokenCell = ({ isNight, type }: Balance): Cell => (isNight ? { text: 'NIGHT', note: 'in Stars' } : { copy: type, what: 'token' });
const optionText = (balance: Balance): string => `${balance.isNight ? 'NIGHT' : shortHex(balance.type)} · ${partNames[balance.part]} · ${grouped(balance.available)}`;

const cardOf = (title: string, kind: WalletKind): HTMLElement => {
  const card = find<HTMLTemplateElement>('#card').content.firstElementChild?.cloneNode(true) as HTMLElement;
  find('h2', card).textContent = title;
  find('.kind', card).textContent = kinds[kind];
  find('#wallets').prepend(card);
  return card;
};

const showOpened = (card: HTMLElement, { addresses, isSaved }: Opened): void => {
  for (const part of parts) find(`[data-address=${part}]`, card).replaceChildren(chip(addresses[part], `${part} address`, shortAddress(addresses[part])));
  find('.addresses', card).hidden = false;
  card.dataset['from'] = isSaved === true ? 'From the saved copy' : 'First sync';
  find('[data-do=save]', card).hidden = isSaved === undefined;
  find('[data-do=forget]', card).hidden = isSaved !== true;
  find('[data-do=stop]', card).hidden = false;
};

/** The tokens that can be sent now. The choice stays as the balances move. */
const showTokens = (select: HTMLSelectElement, balances: readonly Balance[]): void => {
  const options = balances
    .filter(({ available }) => available !== '0')
    .map((balance) => ({ value: `${balance.part} ${balance.type}`, text: optionText(balance) }));
  const now = options.map(({ value, text }) => `${value}\n${text}`).join('\n');
  if (select.dataset['shown'] === now) return;
  const chosen = select.value;
  select.dataset['shown'] = now;
  find<HTMLFieldSetElement>('fieldset', select.form as HTMLFormElement).disabled = options.length === 0;
  select.replaceChildren(...(options.length === 0 ? [new Option('Nothing to send', '')] : options.map(({ value, text }) => new Option(text, value, false, value === chosen))));
  nameAmount(select);
};
/** The unit of the amount goes with the token: one Star is a millionth of a NIGHT. */
const nameAmount = (select: HTMLSelectElement): void => {
  const isNight = select.selectedOptions[0]?.text.startsWith('NIGHT') === true;
  find('.amount-label', select.form as HTMLFormElement).textContent = isNight ? 'Amount, in Stars' : 'Amount, in the smallest unit';
};

/** The one form pays an address, or a Passport account, whose contract has an address of another kind. */
const showReceiver = (form: HTMLFormElement, isPassport: boolean): void => {
  form.dataset['to'] = isPassport ? 'passport' : 'address';
  find('.send-title', form).textContent = isPassport ? 'Send to a Passport' : 'Send';
  find('.to-label', form).textContent = isPassport ? 'Passport account' : 'To';
  find('.other-send', form).textContent = isPassport ? 'Send to an address instead' : 'Send to a Passport instead';
  const to = find<HTMLInputElement>('[name=to]', form);
  to.value = '';
  to.placeholder = isPassport ? 'Contract address, 64 characters' : 'Address';
};

/**
 * How far the first sync of the midnight-indexer's wallet is, which reads every event; UmbraDB's is over in seconds. Dust starts
 * at an event far from the first, so each part counts from the first one seen.
 */
const percentRead = (card: HTMLElement, state: LiveState['parts']): number => {
  const done = (['shielded', 'dust'] as const).map((part) => {
    const [applied, target] = [Number(state[part].applied), Number(state[part].target)];
    if (applied > 0) card.dataset[`${part}First`] ??= String(applied);
    const first = Number(card.dataset[`${part}First`] ?? 0);
    return first > 0 && target > first ? Math.min(1, (applied - first) / (target - first)) : 0;
  });
  return Math.floor(100 * Math.min(...done));
};

const showState = (card: HTMLElement, state: LiveState, kind: WalletKind): void => {
  const { synced, syncedMs, balances, calls, history } = state;
  const isReading = !synced && syncedMs === undefined && kind === 'reference';
  const percent = percentRead(card, state.parts);
  showStatus(card, synced ? 'Synced' : isReading ? `Syncing, ${percent}%` : 'Syncing', synced ? 'ok' : 'wait');
  find('.took', card).textContent = syncedMs === undefined ? '' : `${card.dataset['from']} ${(syncedMs / 1000).toFixed(1)} s`;
  find('.reading', card).hidden = !isReading;
  find<HTMLProgressElement>('.reading', card).value = percent;
  find('.ready', card).hidden = false;
  find('.none', card).hidden = balances.length > 0;
  find('.none', card).textContent = synced ? 'No tokens yet. Send some to one of the addresses above.' : 'Balances show once they are read.';
  showRows(body('.balances', card), balances.map((balance) => [tokenCell(balance), { text: partNames[balance.part], badge: true }, grouped(balance.amount)]), [2]);
  find('.dust-amount', card).textContent = dustText(state.specks);
  showTokens(find<HTMLSelectElement>('[name=token]', card), balances);
  showRows(body('.parts', card), parts.map((part) => [partNames[part], ...[state.parts[part].applied, state.parts[part].target, state.parts[part].coins, state.parts[part].reserved].map((count) => grouped(String(count || 0)))]), [1, 2, 3, 4]);
  const count = calls.table.reduce((sum, line) => sum + line.count, 0);
  find('.calls b', card).textContent = `${count}${calls.unlabelled === 0 ? '' : `, without a label ${calls.unlabelled}`}${calls.foreign === 0 ? '' : `, refused ${calls.foreign}`}`;
  showRows(body('.calls', card), calls.table.map((line) => [line.step, line.destination, line.call, line.tells, line.count, bytes(line.bytesUp), bytes(line.bytesDown)]), [4, 5, 6]);
  find('.history b', card).textContent = String(history.length);
  showRows(body('.history', card), history.map((entry) => [{ copy: entry.hash, what: 'transaction' }, entry.at === undefined ? '' : new Date(entry.at).toLocaleString(), entry.status, entry.parts.map((part) => partNames[part]).join(', ')]));
};

/** The form comes first and with an introduction, and below the wallets once there is one. */
const placeStart = (): void => {
  const isFirst = find('#wallets').childElementCount === 0;
  find('#start-panel').classList.toggle('first', isFirst);
  find('#start-title').textContent = isFirst ? 'Start a wallet' : 'Start another wallet';
};

const sending = {
  address: {
    unshielded: 'Sending: the proof is made in this page and takes 10 to 25 seconds…',
    shielded: 'Sending: the proofs are made in this page and take about two minutes…',
  },
  passport: {
    unshielded: 'Sending to the Passport: the proofs are made in this page and take about half a minute…',
    shielded: 'Sending to the Passport: the proofs are made in this page, one after another, and take three to five minutes…',
  },
} as const;

let started = 0;
const startWallet = (words: string, kind: WalletKind): void => {
  const card = cardOf(`Wallet ${++started}`, kind);
  placeStart();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: `wallet ${started}` });
  const answer = find('.answer', card);
  const waiting = new Map<number, { readonly resolve: (text: string) => void; readonly reject: (error: Error) => void }>();
  let asked = 0;
  const ask = (what: Ask): Promise<string> =>
    new Promise((resolve, reject) => {
      waiting.set(++asked, { resolve, reject });
      worker.postMessage({ id: asked, ask: what });
    });
  const fail = (error: string): void => {
    find('.error', card).textContent = error;
    find('.error', card).hidden = false;
  };
  const end = (status: string, tone: Tone): void => {
    worker.terminate();
    showStatus(card, status, tone);
    find('.reading', card).hidden = true;
    for (const control of card.querySelectorAll<HTMLButtonElement>('button:not(.chip), input, select')) control.disabled = true;
    for (const button of card.querySelectorAll<HTMLElement>('.actions [data-do]')) button.hidden = true;
    find<HTMLButtonElement>('.close', card).disabled = false;
    find('.close', card).hidden = false;
  };
  find('.close', card).addEventListener('click', () => {
    card.remove();
    placeStart();
    find('#words').focus();
  });
  const act = async (button: HTMLButtonElement, what: Ask, doing: string): Promise<void> => {
    button.disabled = true;
    answer.hidden = false;
    answer.className = 'answer callout';
    answer.textContent = doing;
    const began = Date.now();
    const passed = document.createElement('span');
    // A screen reader would say every second of it.
    passed.ariaHidden = 'true';
    answer.append(passed);
    const clock = setInterval(() => {
      const seconds = Math.round((Date.now() - began) / 1000);
      passed.textContent = ` ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} so far…`;
    }, 1_000);
    try {
      const text = await ask(what).finally(() => clearInterval(clock));
      answer.replaceChildren(...withChips(text, 'transaction'));
      answer.className = 'answer callout good';
      // The token menu can have moved on to another token: an amount left there would be sent of that one.
      if (what.do === 'send' || what.do === 'deposit') find<HTMLInputElement>('[name=amount]', card).value = '';
      if (what.do === 'stop') return end('Stopped', 'off');
    } catch (error) {
      answer.textContent = (error as Error).message;
      answer.className = 'answer callout bad';
    }
    button.disabled = false;
  };

  const start: Start = { do: 'start', words, kind, keysUrl: new URL('keys/', document.baseURI).href };
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if (data.is === 'ready') worker.postMessage(start);
    else if (data.is === 'opened') showOpened(card, data.opened);
    else if (data.is === 'state') showState(card, data.state, kind);
    else if (data.is === 'answer') {
      const { resolve, reject } = waiting.get(data.id) ?? {};
      waiting.delete(data.id);
      if (data.error === undefined) resolve?.(data.text ?? '');
      else reject?.(new Error(data.error));
    } else {
      fail(data.error);
      if (find('.addresses', card).hidden) end('Not started', 'bad');
    }
  };
  worker.onerror = ({ message }) => fail(`The wallet's worker failed: ${message}`);

  const doing = { register: 'Registering: waits for the Dust its fee needs…', save: 'Saving…', forget: 'Deleting…', stop: 'Stopping…' } as const;
  for (const button of card.querySelectorAll<HTMLButtonElement>('[data-do]')) {
    const what = button.dataset['do'] as keyof typeof doing;
    button.addEventListener('click', () => void act(button, { do: what }, doing[what]));
  }
  const send = find<HTMLFormElement>('.send', card);
  find('[name=token]', send).addEventListener('change', ({ target }) => nameAmount(target as HTMLSelectElement));
  send.addEventListener('submit', (event) => {
    event.preventDefault();
    const given = new FormData(send);
    const [part, type] = String(given.get('token')).split(' ') as ['unshielded' | 'shielded', string];
    const isPassport = send.dataset['to'] === 'passport';
    void act(find<HTMLButtonElement>('.primary', send), { do: isPassport ? 'deposit' : 'send', part, type, to: String(given.get('to')), amount: String(given.get('amount')) }, sending[isPassport ? 'passport' : 'address'][part]);
  });
  const other = find('.other-send', send);
  // A proof server is not given the deposit's proving keys: a build that uses one has no deposits.
  other.hidden = addressesFrom(import.meta.env).proverUrl !== '';
  other.addEventListener('click', () => {
    showReceiver(send, send.dataset['to'] !== 'passport');
    find('[name=to]', send).focus();
  });
};

const form = find<HTMLFormElement>('#start');
const wordsField = find<HTMLInputElement>('#words');
const showWords = (isShown: boolean): void => {
  wordsField.type = isShown ? 'text' : 'password';
  find('#show-words').textContent = isShown ? 'Hide' : 'Show';
  find('#show-words').setAttribute('aria-pressed', String(isShown));
};
find('#show-words').addEventListener('click', () => showWords(wordsField.type === 'password'));
/** A new wallet's words go into the field as if typed, and stand on the page until the wallet starts. */
const showNewWords = (words: string): void => {
  wordsField.value = words;
  find('#new-words ol').replaceChildren(...words.split(' ').filter(Boolean).map((word) => Object.assign(document.createElement('li'), { textContent: word })));
  find('#new-words').hidden = words === '';
  find('#own-words').hidden = words !== '';
};
find('#new-wallet').addEventListener('click', () => {
  showWords(false);
  showNewWords(generateMnemonic(wordlist, 256));
  find('#new-words-title').focus();
});
find('#use-own').addEventListener('click', () => {
  showNewWords('');
  wordsField.focus();
});
find('#copy-words').addEventListener('click', ({ currentTarget }) => {
  const button = currentTarget as HTMLElement;
  const say = (text: string): void => {
    button.textContent = text;
    setTimeout(() => (button.textContent = 'Copy the words'), 1_500);
  };
  navigator.clipboard.writeText(wordsField.value).then(() => say('Copied'), () => say('The browser refused'));
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const given = new FormData(form);
  form.reset();
  showWords(false);
  showNewWords('');
  startWallet(String(given.get('words')), given.get('kind') === 'reference' ? 'reference' : 'umbradb');
  scrollTo({ top: 0 });
});
copyOnClick();

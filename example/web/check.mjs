/**
 * Drives the built page in the installed Chrome (or Firefox: BROWSER=firefox), with a throwaway profile, and prints what it shows:
 *   PUPPETEER=<folder of puppeteer-core> node web/check.mjs <url> <file with the words, or "new"> <step>...
 * Steps: start (UmbraDB), classic, register, send-unshielded=<amount>, send-shielded=<amount>, passport-unshielded=<amount>,
 * passport-shielded=<amount> (to the account PASSPORT names), save, forget, stop, wait=<s>, reload, shot=<file>. A send goes to the wallet's own address, so it works on any chain; the page itself decides which.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { default: puppeteer } = await import(require.resolve(process.env.PUPPETEER ?? 'puppeteer-core'));
const [url, file, ...steps] = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), 'umbra-page-'));
const isFirefox = process.env.BROWSER === 'firefox';
const browser = await puppeteer.launch({
  ...(isFirefox
    ? { browser: 'firefox', executablePath: '/Applications/Firefox.app/Contents/MacOS/firefox' }
    : {
        executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        args: ['--enable-unsafe-webgpu', '--disable-sync', '--disable-background-networking', ...(process.env.CHROME_ARGS?.split(' ') ?? [])],
      }),
  headless: true, userDataDir: profile, defaultViewport: { width: Number(process.env.WIDTH ?? 1100), height: 1000 }, protocolTimeout: 0,
});
const started = performance.now();
const say = (what, more) => console.log(((performance.now() - started) / 1000).toFixed(1), what, JSON.stringify(more ?? ''));
let failed = false;
try {
  const words = file === 'new' ? await newWords() : readFileSync(file, 'utf8').trim();
  const page = await browser.newPage();
  page.on('console', (line) => !/disconnected from/.test(line.text()) && say(`console ${line.type()}`, line.text().slice(0, 300)));
  page.on('pageerror', (error) => say('page error', String(error).slice(0, 300)));
  await page.goto(url);
  const shown = () => page.$eval('article', (card) => {
    const text = (selector) => card.querySelector(selector).textContent;
    const cells = (selector) => [...card.querySelectorAll(selector)].map((row) => [...row.children].map((cell) => (cell.textContent.length > 26 ? `${cell.textContent.slice(0, 10)}…` : cell.textContent)).join(' '));
    return { title: text('h2'), status: text('.status'), error: text('.error'), answer: text('.answer'), addresses: [...card.querySelectorAll('[data-address]')].map((place) => place.textContent), balances: cells('.balances tbody tr'), took: text('.took'), dust: text('.dust-amount'), sync: cells('.parts tbody tr'), tokens: [...card.querySelectorAll('[name=token] option')].map((option) => option.textContent), history: text('.history b'), calls: text('.calls b') };
  });
  const answered = async (limit) => {
    await page.waitForFunction(() => {
      const answer = document.querySelector('article .answer');
      return !answer.hidden && !/…$/.test(answer.textContent);
    }, { timeout: limit });
    failed ||= await page.$eval('article .answer', (answer) => answer.classList.contains('bad'));
  };
  const settled = (limit) => page.waitForFunction(() => {
    const card = document.querySelector('article');
    return /^(?:Synced|Not)/.test(card.querySelector('.status').textContent) && [...card.querySelectorAll('.parts tbody tr')].every((row) => row.lastChild.textContent === '0');
  }, { timeout: limit });
  for (const step of steps) {
    const [name, value] = step.split('=');
    const at = performance.now();
    if (name === 'start' || name === 'classic') {
      await page.$eval(`[name=kind][value=${name === 'start' ? 'umbradb' : 'reference'}]`, (choice) => choice.click());
      await page.type('[name=words]', words);
      await page.click('#start .primary');
      await page.waitForSelector('article');
      await settled(Number(process.env.LIMIT ?? 60) * 1000);
    } else if (/^(?:send|passport)-/.test(name)) {
      const [to, part] = name.split('-');
      await settled(60_000);
      if ((await page.$eval('.send', (form) => form.dataset.to === 'passport')) !== (to === 'passport')) await page.click('.other-send');
      await page.$eval('.send', (form, [part, amount, account]) => {
        form.elements.token.value = [...form.elements.token.options].find((option) => option.value.startsWith(part)).value;
        form.elements.amount.value = amount;
        form.elements.to.value = account ?? document.querySelector(`[data-address=${part}] .chip`).dataset.value;
        form.requestSubmit();
      }, [part, value, to === 'passport' ? process.env.PASSPORT : null]);
      await answered(400_000);
      say('answered', await page.$eval('.answer', (answer) => answer.textContent));
      await settled(60_000);
    } else if (name === 'wait') await new Promise((resolve) => setTimeout(resolve, Number(value) * 1000));
    else if (name === 'reload') await page.reload();
    else if (name === 'shot') await page.screenshot({ path: value, fullPage: true });
    else {
      await page.click(`article [data-do=${name}]`);
      await answered(400_000);
      if (name === 'register') await settled(60_000);
    }
    say(`${step}: ${((performance.now() - at) / 1000).toFixed(1)} s`, name === 'reload' || name === 'shot' ? '' : await shown());
  }
} catch (error) {
  failed = true;
  say('stopped', String(error).slice(0, 300));
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;

/** A phrase nobody holds: an empty wallet. */
async function newWords() {
  const { generateMnemonic } = await import('@scure/bip39');
  const { wordlist } = await import('@scure/bip39/wordlists/english.js');
  return generateMnemonic(wordlist, 256);
}

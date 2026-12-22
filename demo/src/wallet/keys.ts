/**
 * The seeds of a run's wallet, taken from the environment and removed from it at once. Nothing here is printed or
 * written; an error says which variable is wrong and never what it held.
 *
 * - PSS_MNEMONIC_A, PSS_MNEMONIC_B: a test wallet's words, given by `with-wallet.sh`.
 * - UMBRA_SEED_FILE: a file of the test chain's folder holding a 32-byte seed in hex (its genesis wallets, or one made
 *   for a test).
 * - UMBRA_EMPTY=1: a fresh random seed, for a wallet that owns nothing.
 */
import { readFileSync } from 'node:fs';
import { WalletSeeds } from '@midnightntwrk/wallet-sdk';
import { mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

export interface GivenSeeds {
  readonly name: string;
  readonly seeds: WalletSeeds;
}

const fromMaster = (name: string, master: Uint8Array): GivenSeeds => {
  try {
    return { name, seeds: WalletSeeds.fromMasterSeed(master) };
  } finally {
    master.fill(0);
  }
};

/** A test chain wallet's seed, from a file of the harness's own state folder. */
export const seedsFromFile = (name: string, file: string): GivenSeeds => {
  const hex = readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`${file} does not hold 32 bytes of hex`);
  return fromMaster(name, Uint8Array.from(Buffer.from(hex, 'hex')));
};

export const takeSeeds = (): GivenSeeds => {
  for (const name of ['A', 'B']) {
    const variable = `PSS_MNEMONIC_${name}`;
    const words = process.env[variable]?.trim().toLowerCase().split(/\s+/).join(' ');
    delete process.env[variable];
    if (words === undefined || words === '') continue;
    if (!validateMnemonic(words, wordlist)) throw new Error(`${variable} is not a valid BIP-39 phrase`);
    return fromMaster(name, mnemonicToSeedSync(words));
  }
  const file = process.env['UMBRA_SEED_FILE'];
  if (file !== undefined) return seedsFromFile(process.env['UMBRA_LABEL'] ?? 'test chain', file);
  if (process.env['UMBRA_EMPTY'] === '1') return fromMaster('empty', crypto.getRandomValues(new Uint8Array(32)));
  throw new Error('no wallet given: PSS_MNEMONIC_A, PSS_MNEMONIC_B, UMBRA_SEED_FILE or UMBRA_EMPTY=1');
};

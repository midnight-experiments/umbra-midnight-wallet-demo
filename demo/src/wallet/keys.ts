/**
 * The seeds of a run's wallet, taken from the environment and removed from it at once. Nothing here is printed or
 * written; an error says which variable is wrong and never what it held.
 *
 * - UMBRA_MNEMONIC: a wallet's words.
 * - UMBRA_EMPTY=1: a fresh random seed, for a wallet that owns nothing.
 */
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

export const takeSeeds = (): GivenSeeds => {
  const words = process.env['UMBRA_MNEMONIC']?.trim().toLowerCase().split(/\s+/).join(' ');
  delete process.env['UMBRA_MNEMONIC'];
  if (words !== undefined && words !== '') {
    if (!validateMnemonic(words, wordlist)) throw new Error('UMBRA_MNEMONIC is not a valid BIP-39 phrase');
    return fromMaster('from its words', mnemonicToSeedSync(words));
  }
  if (process.env['UMBRA_EMPTY'] === '1') return fromMaster('empty', crypto.getRandomValues(new Uint8Array(32)));
  throw new Error('no wallet given: UMBRA_MNEMONIC or UMBRA_EMPTY=1');
};

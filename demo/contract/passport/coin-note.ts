/**
 * The note that goes with a shielded deposit: the coin, encrypted to the account's key (MIP-0012, InboxEntry v1). The
 * owner finds the coin through it and through nothing else, and the contract cannot check it.
 *
 *   version 01, suite 01 | X25519 key of this note, 32 | IV, 12 | AES-256-GCM tag, 16 | nonce 32, type 32, value 16, encrypted
 */
export interface Coin {
  readonly nonce: Uint8Array;
  readonly color: Uint8Array;
  readonly value: bigint;
}

const header = Uint8Array.of(1, 1);
const info = new TextEncoder().encode('midnight:custody:inbox:v1');

export const noteKey = async (own: CryptoKey, peer: Uint8Array, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> => {
  const { subtle } = crypto;
  const shared = await subtle.deriveBits({ name: 'X25519', public: await subtle.importKey('raw', Uint8Array.from(peer), { name: 'X25519' }, false, []) }, own, 256);
  const derived = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, derived, { name: 'AES-GCM', length: 256 }, false, [use]);
};

export const sealCoin = async (accountKey: Uint8Array, { nonce, color, value }: Coin): Promise<Uint8Array> => {
  const own = (await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])) as CryptoKeyPair;
  const key = await noteKey(own.privateKey, accountKey, 'encrypt').catch((cause: unknown) => {
    throw new Error("The note for the account's owner cannot be encrypted: the account's key, or this browser, does not allow it", { cause });
  });
  const plain = new Uint8Array(80);
  plain.set(nonce, 0);
  plain.set(color, 32);
  plain.set(Uint8Array.from(value.toString(16).padStart(32, '0').match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)), 64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, plain));
  const note = new Uint8Array(192);
  note.set(header, 0);
  note.set(new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey)), 2);
  note.set(iv, 34);
  note.set(sealed.subarray(80), 46);
  note.set(sealed.subarray(0, 80), 62);
  return note;
};

/** The coin of a note, for the holder of the account's key: the tests. */
export const openCoin = async (own: CryptoKey, note: Uint8Array): Promise<Coin> => {
  const key = await noteKey(own, note.slice(2, 34), 'decrypt');
  const sealed = Uint8Array.of(...note.slice(62, 142), ...note.slice(46, 62));
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: note.slice(34, 46), additionalData: header }, key, sealed));
  return { nonce: plain.slice(0, 32), color: plain.slice(32, 64), value: BigInt(`0x${[...plain.slice(64)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`) };
};

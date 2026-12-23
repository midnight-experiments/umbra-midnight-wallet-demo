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

const noteKey = async (own: CryptoKey, peer: Uint8Array): Promise<CryptoKey> => {
  const { subtle } = crypto;
  const shared = await subtle.deriveBits({ name: 'X25519', public: await subtle.importKey('raw', Uint8Array.from(peer), { name: 'X25519' }, false, []) }, own, 256);
  const derived = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, derived, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
};

export const sealCoin = async (accountKey: Uint8Array, { nonce, color, value }: Coin): Promise<Uint8Array> => {
  const own = (await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])) as CryptoKeyPair;
  const key = await noteKey(own.privateKey, accountKey).catch((cause: unknown) => {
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

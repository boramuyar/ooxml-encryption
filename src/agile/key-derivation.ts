import { concatBytes, padEnd, uint32LE } from "../binary/bytes.js";
import { utf16leEncode } from "../binary/text.js";
import { digest, type HashAlgorithm } from "../crypto/webcrypto.js";

export async function derivePasswordHash(
  password: string,
  salt: Uint8Array,
  hashAlgorithm: HashAlgorithm,
  spinCount: number,
): Promise<Uint8Array> {
  let hash = await digest(hashAlgorithm, concatBytes([salt, utf16leEncode(password)]));
  for (let i = 0; i < spinCount; i += 1) {
    hash = await digest(hashAlgorithm, concatBytes([uint32LE(i), hash]));
  }
  return hash;
}

export async function deriveBlockKey(
  passwordHash: Uint8Array,
  blockKey: Uint8Array,
  hashAlgorithm: HashAlgorithm,
  keyBytes: number,
): Promise<Uint8Array> {
  const hash = await digest(hashAlgorithm, concatBytes([passwordHash, blockKey]));
  return resizeHash(hash, keyBytes);
}

export async function deriveIv(
  salt: Uint8Array,
  blockKey: Uint8Array,
  hashAlgorithm: HashAlgorithm,
  blockSize: number,
): Promise<Uint8Array> {
  const hash = await digest(hashAlgorithm, concatBytes([salt, blockKey]));
  return resizeHash(hash, blockSize);
}

export function deriveIvFromSalt(salt: Uint8Array, blockSize: number): Uint8Array {
  return resizeHash(salt, blockSize);
}

export function zeroPadToBlock(bytes: Uint8Array, blockSize: number): Uint8Array {
  return padEnd(bytes, blockSize, 0);
}

function resizeHash(hash: Uint8Array, length: number): Uint8Array {
  if (hash.length >= length) return hash.slice(0, length);
  const output = new Uint8Array(length);
  output.set(hash);
  output.fill(0x36, hash.length);
  return output;
}

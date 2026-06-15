import { concatBytes } from "../binary/bytes.js";

export type HashAlgorithm = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";

const aesBlockSize = 16;

export async function digest(algorithm: HashAlgorithm, bytes: Uint8Array): Promise<Uint8Array> {
  const result = await subtle().digest(algorithm, toCryptoBytes(bytes));
  return new Uint8Array(result);
}

export async function hmac(algorithm: HashAlgorithm, keyBytes: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  const key = await subtle().importKey("raw", toCryptoBytes(keyBytes), { name: "HMAC", hash: algorithm }, false, ["sign"]);
  const result = await subtle().sign("HMAC", key, toCryptoBytes(bytes));
  return new Uint8Array(result);
}

export async function aesCbcEncrypt(keyBytes: Uint8Array, iv: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  const key = await importAesKey(keyBytes, ["encrypt"]);
  const result = await subtle().encrypt({ name: "AES-CBC", iv: toCryptoBytes(iv) }, key, toCryptoBytes(bytes));
  return new Uint8Array(result);
}

export async function aesCbcDecrypt(keyBytes: Uint8Array, iv: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  const key = await importAesKey(keyBytes, ["decrypt"]);
  const result = await subtle().decrypt({ name: "AES-CBC", iv: toCryptoBytes(iv) }, key, toCryptoBytes(bytes));
  return new Uint8Array(result);
}

export async function aesCbcEncryptBlockPadded(keyBytes: Uint8Array, iv: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length % aesBlockSize !== 0) throw new Error("AES-CBC raw input must be block aligned");
  if (bytes.length === 0) return new Uint8Array();
  const encrypted = await aesCbcEncrypt(keyBytes, iv, bytes);
  return encrypted.slice(0, encrypted.length - aesBlockSize);
}

export async function aesCbcDecryptBlockPadded(keyBytes: Uint8Array, iv: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length % aesBlockSize !== 0) throw new Error("AES-CBC raw input must be block aligned");
  if (bytes.length === 0) return new Uint8Array();

  const key = await importAesKey(keyBytes, ["encrypt", "decrypt"]);
  const lastCipherBlock = bytes.slice(bytes.length - aesBlockSize);
  const syntheticPlainBlock = new Uint8Array(aesBlockSize);
  syntheticPlainBlock.fill(aesBlockSize);
  for (let i = 0; i < syntheticPlainBlock.length; i += 1) syntheticPlainBlock[i] = syntheticPlainBlock[i]! ^ lastCipherBlock[i]!;

  const syntheticEncrypted = new Uint8Array(await subtle().encrypt(
    { name: "AES-CBC", iv: toCryptoBytes(new Uint8Array(aesBlockSize)) },
    key,
    toCryptoBytes(syntheticPlainBlock),
  ));
  const combined = concatBytes([bytes, syntheticEncrypted.slice(0, aesBlockSize)]);
  const decrypted = await subtle().decrypt({ name: "AES-CBC", iv: toCryptoBytes(iv) }, key, toCryptoBytes(combined));
  return new Uint8Array(decrypted);
}

export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 0) throw new RangeError("Random byte length must be non-negative");
  const output = new Uint8Array(length);
  globalCrypto().getRandomValues(output);
  return output;
}

async function importAesKey(keyBytes: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
  return subtle().importKey("raw", toCryptoBytes(keyBytes), "AES-CBC", false, usages);
}

function toCryptoBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

function subtle(): SubtleCrypto {
  const crypto = globalCrypto();
  if (!crypto.subtle) throw new Error("WebCrypto subtle API is unavailable");
  return crypto.subtle;
}

function globalCrypto(): Crypto {
  if (!globalThis.crypto) throw new Error("WebCrypto is unavailable");
  return globalThis.crypto;
}

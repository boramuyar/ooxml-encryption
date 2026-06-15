import test from "node:test";
import assert from "node:assert/strict";

import { decryptWorkbook, encryptWorkbook, OoxmlEncryptionError } from "../dist/index.js";
import { readOleStreams } from "../dist/ole/reader.js";
import { BLOCK_KEYS } from "../dist/agile/constants.js";
import { deriveBlockKey, deriveIv, derivePasswordHash } from "../dist/agile/key-derivation.js";
import { parseEncryptionInfo } from "../dist/agile/xml.js";
import { aesCbcDecryptBlockPadded, digest, hmac } from "../dist/crypto/webcrypto.js";

test("Agile XML parser reads supported attributes and rejects Standard metadata", async () => {
  const encrypted = readOleStreams(await encryptFixture(), ["EncryptionInfo"]);
  const info = parseEncryptionInfo(encrypted.get("EncryptionInfo"));

  assert.equal(info.keyData.cipherAlgorithm, "AES");
  assert.equal(info.keyData.cipherChaining, "ChainingModeCBC");
  assert.equal(info.keyData.hashAlgorithm, "SHA512");
  assert.equal(info.keyData.keyBits, 256);
  assert.equal(info.passwordKey.spinCount, 100000);

  assert.throws(
    () => parseEncryptionInfo(new Uint8Array([3, 0, 2, 0, 0, 0, 0, 0])),
    (error) => error instanceof OoxmlEncryptionError && error.code === "unsupportedEncryptionType",
  );
  assert.throws(
    () => parseEncryptionInfo(new Uint8Array([4, 0, 4, 0, 0x41, 0, 0, 0, 0x3c, 0x2f, 0x3e])),
    (error) => error instanceof OoxmlEncryptionError && error.code === "unsupportedEncryptionType",
  );
});

test("Agile password derivation returns stable bytes", async () => {
  const salt = Uint8Array.from({ length: 16 }, (_, index) => index + 1);
  const passwordHash = await derivePasswordHash("P@ss", salt, "SHA-512", 2);
  const verifierKey = await deriveBlockKey(passwordHash, Uint8Array.from([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]), "SHA-512", 32);

  assert.equal(toHex(passwordHash), "b2c2f607d841f51b5786f2ea1995b353d2fa1d6274ab3e52d1deb6863775cd6b2f333820db4e3ccb02f88c4c0f8b03c672cd4283582c1060d77415e08733934b");
  assert.equal(toHex(verifierKey), "1f0ebc16d6fc740518164324bb265ce3e891da5bd9b61660ae8708c07ed9ac4a");
});

test("password verifier fields use the password saltValue as the IV", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([1, 2, 3]), "password");
  const info = parseEncryptionInfo(readOleStreams(encrypted, ["EncryptionInfo"]).get("EncryptionInfo"));
  const passwordHash = await derivePasswordHash("password", info.passwordKey.saltValue, "SHA-512", info.passwordKey.spinCount);
  const verifierKey = await deriveBlockKey(passwordHash, BLOCK_KEYS.encryptedVerifierHashInput, "SHA-512", 32);
  const verifierInput = (await aesCbcDecryptBlockPadded(
    verifierKey,
    info.passwordKey.saltValue,
    info.passwordKey.encryptedVerifierHashInput,
  )).slice(0, info.passwordKey.saltSize);
  const verifierHashKey = await deriveBlockKey(passwordHash, BLOCK_KEYS.encryptedVerifierHashValue, "SHA-512", 32);
  const decryptedVerifierHash = (await aesCbcDecryptBlockPadded(
    verifierHashKey,
    info.passwordKey.saltValue,
    info.passwordKey.encryptedVerifierHashValue,
  )).slice(0, info.passwordKey.hashSize);

  assert.deepEqual(decryptedVerifierHash, await digest("SHA-512", verifierInput));
});

test("data integrity HMAC covers the complete EncryptedPackage stream", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([4, 5, 6]), "password");
  const streams = readOleStreams(encrypted, ["EncryptionInfo", "EncryptedPackage"]);
  const info = parseEncryptionInfo(streams.get("EncryptionInfo"));
  const encryptedPackage = streams.get("EncryptedPackage");
  const passwordHash = await derivePasswordHash("password", info.passwordKey.saltValue, "SHA-512", info.passwordKey.spinCount);
  const keyValueKey = await deriveBlockKey(passwordHash, BLOCK_KEYS.encryptedKeyValue, "SHA-512", 32);
  const packageKey = (await aesCbcDecryptBlockPadded(
    keyValueKey,
    info.passwordKey.saltValue,
    info.passwordKey.encryptedKeyValue,
  )).slice(0, 32);
  const hmacKeyIv = await deriveIv(info.keyData.saltValue, BLOCK_KEYS.encryptedHmacKey, "SHA-512", 16);
  const hmacValueIv = await deriveIv(info.keyData.saltValue, BLOCK_KEYS.encryptedHmacValue, "SHA-512", 16);
  const hmacKey = (await aesCbcDecryptBlockPadded(packageKey, hmacKeyIv, info.dataIntegrity.encryptedHmacKey)).slice(0, info.keyData.hashSize);
  const expectedHmac = (await aesCbcDecryptBlockPadded(packageKey, hmacValueIv, info.dataIntegrity.encryptedHmacValue)).slice(0, info.keyData.hashSize);

  assert.deepEqual(expectedHmac, await hmac("SHA-512", hmacKey, encryptedPackage));
});

test("encryptWorkbook followed by decryptWorkbook returns original bytes", async () => {
  const workbook = Uint8Array.from({ length: 5000 }, (_, index) => (index * 17) & 0xff);

  const encrypted = await encryptWorkbook(workbook, "open sesame");
  const decrypted = await decryptWorkbook(encrypted, "open sesame");

  assert.deepEqual(decrypted, workbook);
});

test("decryptWorkbook rejects wrong passwords", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([1, 2, 3, 4]), "correct");

  await assert.rejects(
    () => decryptWorkbook(encrypted, "wrong"),
    (error) => error instanceof OoxmlEncryptionError && error.code === "invalidPassword",
  );
});

test("encrypted output contains EncryptionInfo and EncryptedPackage OLE streams", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([9, 8, 7]), "password");
  const streams = readOleStreams(encrypted, ["EncryptionInfo", "EncryptedPackage"]);

  assert.ok(streams.get("EncryptionInfo").length > 0);
  assert.ok(streams.get("EncryptedPackage").length > 8);
});

test("encrypted output writes Agile XML immediately after the 8-byte EncryptionInfo header", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([9, 8, 7]), "password");
  const encryptionInfo = readOleStreams(encrypted, ["EncryptionInfo"]).get("EncryptionInfo");

  assert.equal(encryptionInfo[8], "<".charCodeAt(0));
});

test("encrypted output includes Office DataSpaces streams", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([9, 8, 7]), "password");
  const streams = readOleStreams(encrypted, ["DataSpaceMap", "StrongEncryptionDataSpace", "\u0006Primary", "Version"]);

  assert.equal(streams.get("DataSpaceMap").length, 112);
  assert.equal(streams.get("StrongEncryptionDataSpace").length, 64);
  assert.equal(streams.get("\u0006Primary").length, 200);
  assert.equal(streams.get("Version").length, 76);
});

test("encrypted output writes the Office-compatible primary transform stream tail", async () => {
  const encrypted = await encryptWorkbook(new Uint8Array([9, 8, 7]), "password");
  const primary = readOleStreams(encrypted, ["\u0006Primary"]).get("\u0006Primary");

  assert.deepEqual(
    Array.from(primary.slice(170)),
    [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0],
  );
});

async function encryptFixture() {
  return encryptWorkbook(new Uint8Array([1, 2, 3]), "password");
}

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

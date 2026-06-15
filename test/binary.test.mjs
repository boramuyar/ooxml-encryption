import test from "node:test";
import assert from "node:assert/strict";

import {
  constantTimeEqual,
  pkcs7Pad,
  pkcs7Unpad,
  readUInt16LE,
  readUInt32LE,
  readUInt64LE,
  writeUInt16LE,
  writeUInt32LE,
  writeUInt64LE,
} from "../dist/binary/bytes.js";
import { decodeBase64, encodeBase64 } from "../dist/binary/base64.js";
import { utf16leEncode } from "../dist/binary/text.js";

test("UTF-16LE encodes passwords byte-for-byte", () => {
  assert.deepEqual(Array.from(utf16leEncode("P@ss")), [0x50, 0x00, 0x40, 0x00, 0x73, 0x00, 0x73, 0x00]);
});

test("base64 round-trips arbitrary binary bytes", () => {
  const input = new Uint8Array([0x00, 0x01, 0xff, 0x80, 0x7f, 0x00]);

  assert.deepEqual(decodeBase64(encodeBase64(input)), input);
});

test("PKCS#7 padding round-trips and rejects invalid padding", () => {
  const input = new Uint8Array([1, 2, 3, 4, 5]);
  const padded = pkcs7Pad(input, 8);

  assert.deepEqual(pkcs7Unpad(padded, 8), input);
  assert.throws(() => pkcs7Unpad(new Uint8Array([1, 2, 3, 9]), 4), /Invalid PKCS#7 padding/);
});

test("constant-time equality compares byte arrays", () => {
  assert.equal(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])), true);
  assert.equal(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])), false);
  assert.equal(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 0])), false);
});

test("little-endian integer helpers read and write fixed-width values", () => {
  const bytes = new Uint8Array(16);

  writeUInt16LE(bytes, 0, 0x1234);
  writeUInt32LE(bytes, 2, 0x89abcdef);
  writeUInt64LE(bytes, 6, 0x0102030405060708n);

  assert.equal(readUInt16LE(bytes, 0), 0x1234);
  assert.equal(readUInt32LE(bytes, 2), 0x89abcdef);
  assert.equal(readUInt64LE(bytes, 6), 0x0102030405060708n);
});

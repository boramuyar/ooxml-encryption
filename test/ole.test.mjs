import test from "node:test";
import assert from "node:assert/strict";

import { OoxmlEncryptionError } from "../dist/index.js";
import { readOleStreams } from "../dist/ole/reader.js";
import { writeOleStreams } from "../dist/ole/writer.js";

const FREE_SECT = 0xffffffff;
const END_OF_CHAIN = 0xfffffffe;
const FAT_SECT = 0xfffffffd;

test("writer output can be read back byte-for-byte for required streams", () => {
  const expectedEncryptionInfo = new Uint8Array([1, 2, 3, 4, 5]);
  const expectedEncryptedPackage = bytesFromLength(9000);

  const ole = writeOleStreams(new Map([
    ["EncryptionInfo", expectedEncryptionInfo],
    ["EncryptedPackage", expectedEncryptedPackage],
  ]));
  const streams = readOleStreams(ole, ["EncryptionInfo", "EncryptedPackage"]);

  assert.deepEqual(streams.get("EncryptionInfo"), expectedEncryptionInfo);
  assert.deepEqual(streams.get("EncryptedPackage"), expectedEncryptedPackage);
});

test("reader extracts a small EncryptionInfo stream stored in a mini stream", () => {
  const expected = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd, 0xee]);

  const streams = readOleStreams(miniStreamFixture("EncryptionInfo", expected), ["EncryptionInfo"]);

  assert.deepEqual(streams.get("EncryptionInfo"), expected);
});

test("reader follows a FAT chain spanning multiple sectors", () => {
  const expectedEncryptedPackage = bytesFromLength(3000);

  const ole = writeOleStreams(new Map([
    ["EncryptionInfo", new Uint8Array([9])],
    ["EncryptedPackage", expectedEncryptedPackage],
  ]));
  const streams = readOleStreams(ole, ["EncryptedPackage"]);

  assert.deepEqual(streams.get("EncryptedPackage"), expectedEncryptedPackage);
});

test("reader reports invalid CFB signatures", () => {
  assert.throws(
    () => readOleStreams(new Uint8Array(512), ["EncryptionInfo"]),
    (error) => error instanceof OoxmlEncryptionError && error.code === "invalidOleContainer",
  );
});

function bytesFromLength(length) {
  const output = new Uint8Array(length);
  for (let i = 0; i < output.length; i += 1) output[i] = i & 0xff;
  return output;
}

function miniStreamFixture(streamName, streamBytes) {
  const file = new Uint8Array(512 + 4 * 512);
  file.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  writeU16(file, 0x18, 0x003e);
  writeU16(file, 0x1a, 0x0003);
  writeU16(file, 0x1c, 0xfffe);
  writeU16(file, 0x1e, 9);
  writeU16(file, 0x20, 6);
  writeU32(file, 0x28, 0);
  writeU32(file, 0x2c, 1);
  writeU32(file, 0x30, 1);
  writeU32(file, 0x38, 4096);
  writeU32(file, 0x3c, 2);
  writeU32(file, 0x40, 1);
  writeU32(file, 0x44, FREE_SECT);
  writeU32(file, 0x48, 0);
  for (let i = 0; i < 109; i += 1) writeU32(file, 0x4c + i * 4, i === 0 ? 0 : FREE_SECT);

  const fatOffset = sectorOffset(0);
  for (let i = 0; i < 128; i += 1) writeU32(file, fatOffset + i * 4, FREE_SECT);
  writeU32(file, fatOffset, FAT_SECT);
  writeU32(file, fatOffset + 4, END_OF_CHAIN);
  writeU32(file, fatOffset + 8, END_OF_CHAIN);
  writeU32(file, fatOffset + 12, END_OF_CHAIN);

  writeDirectoryEntry(file, sectorOffset(1), "Root Entry", 5, 3, 64, 1);
  writeDirectoryEntry(file, sectorOffset(1) + 128, streamName, 2, 0, streamBytes.length, FREE_SECT);

  const miniFatOffset = sectorOffset(2);
  for (let i = 0; i < 128; i += 1) writeU32(file, miniFatOffset + i * 4, FREE_SECT);
  writeU32(file, miniFatOffset, END_OF_CHAIN);

  file.set(streamBytes, sectorOffset(3));
  return file;
}

function writeDirectoryEntry(file, offset, name, type, startSector, size, childId) {
  const encodedName = `${name}\0`;
  for (let i = 0; i < encodedName.length; i += 1) writeU16(file, offset + i * 2, encodedName.charCodeAt(i));
  writeU16(file, offset + 64, encodedName.length * 2);
  file[offset + 66] = type;
  file[offset + 67] = 1;
  writeU32(file, offset + 68, FREE_SECT);
  writeU32(file, offset + 72, FREE_SECT);
  writeU32(file, offset + 76, childId);
  writeU32(file, offset + 116, startSector);
  writeU32(file, offset + 120, size);
  writeU32(file, offset + 124, 0);
}

function sectorOffset(sectorId) {
  return 512 + sectorId * 512;
}

function writeU16(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function writeU32(bytes, offset, value) {
  const unsigned = value >>> 0;
  bytes[offset] = unsigned & 0xff;
  bytes[offset + 1] = (unsigned >>> 8) & 0xff;
  bytes[offset + 2] = (unsigned >>> 16) & 0xff;
  bytes[offset + 3] = (unsigned >>> 24) & 0xff;
}

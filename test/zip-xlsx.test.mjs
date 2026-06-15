import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";

import { OoxmlEncryptionError, readCellA1 } from "../dist/index.js";

test("readCellA1 reads shared-string Sheet!A1", async () => {
  const workbook = workbookZip({ value: "RANDOM-SHARED-123", mode: "shared" });

  assert.equal(await readCellA1(workbook), "RANDOM-SHARED-123");
});

test("readCellA1 reads inline-string Sheet!A1", async () => {
  const workbook = workbookZip({ value: "INLINE-456", mode: "inline" });

  assert.equal(await readCellA1(workbook), "INLINE-456");
});

test("readCellA1 defaults to the first worksheet", async () => {
  const workbook = workbookZip({ value: "DEFAULT-FIRST", mode: "inline", sheetName: "Sheet1" });

  assert.equal(await readCellA1(workbook, {}), "DEFAULT-FIRST");
});

test("readCellA1 inflates deflated workbook entries through the injected inflater", async () => {
  const workbook = workbookZip({ value: "DEFLATED-VALUE", mode: "inline", method: 8 });

  assert.equal(await readCellA1(workbook, { inflateRaw: async (input) => inflateRawSync(input) }), "DEFLATED-VALUE");
});

test("readCellA1 reports a missing requested sheet", async () => {
  const workbook = workbookZip({ value: "NO-SHEET", mode: "inline", sheetName: "Other" });

  await assert.rejects(
    () => readCellA1(workbook, { sheetName: "Sheet" }),
    (error) => error instanceof OoxmlEncryptionError && error.code === "unsupportedWorkbookStructure",
  );
});

test("readCellA1 requires an inflater for deflated entries", async () => {
  const workbook = workbookZip({ value: "NEEDS-INFLATE", mode: "inline", method: 8 });

  await assert.rejects(
    () => readCellA1(workbook),
    (error) => error instanceof OoxmlEncryptionError && error.code === "decompressionUnavailable",
  );
});

function workbookZip({ value, mode, method = 0, sheetName = "Sheet" }) {
  const sheetXml = mode === "shared"
    ? '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>'
    : `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c></row></sheetData></worksheet>`;
  const entries = new Map([
    ["xl/workbook.xml", `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/worksheets/sheet1.xml", sheetXml],
  ]);
  if (mode === "shared") {
    entries.set("xl/sharedStrings.xml", `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>${escapeXml(value)}</t></si></sst>`);
  }
  return zip(entries, method);
}

function zip(entries, method) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, text] of entries) {
    const nameBytes = encoder.encode(name);
    const plain = encoder.encode(text);
    const compressed = method === 8 ? deflateRawSync(plain) : plain;
    const local = new Uint8Array(30 + nameBytes.length + compressed.length);
    writeU32(local, 0, 0x04034b50);
    writeU16(local, 4, 20);
    writeU16(local, 8, method);
    writeU32(local, 18, compressed.length);
    writeU32(local, 22, plain.length);
    writeU16(local, 26, nameBytes.length);
    local.set(nameBytes, 30);
    local.set(compressed, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    writeU32(central, 0, 0x02014b50);
    writeU16(central, 4, 20);
    writeU16(central, 6, 20);
    writeU16(central, 10, method);
    writeU32(central, 20, compressed.length);
    writeU32(central, 24, plain.length);
    writeU16(central, 28, nameBytes.length);
    writeU32(central, 42, offset);
    central.set(nameBytes, 46);
    centralParts.push(central);
    offset += local.length;
  }

  const centralOffset = offset;
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 8, entries.size);
  writeU16(eocd, 10, entries.size);
  writeU32(eocd, 12, centralSize);
  writeU32(eocd, 16, centralOffset);
  return concat([...localParts, ...centralParts, eocd]);
}

function concat(parts) {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function escapeXml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function writeU16(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function writeU32(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

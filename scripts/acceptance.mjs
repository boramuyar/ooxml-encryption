import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";

import { decryptWorkbook, encryptWorkbook, OoxmlEncryptionError, readCellA1 } from "../dist/index.js";

const inflateRawAsync = promisify(inflateRaw);

async function main() {
  const inputFile = await findInputWorkbook();
  const extension = extname(inputFile);
  const password = basename(inputFile, extension);
  const encrypted = new Uint8Array(await readFile(inputFile));
  const decrypted = await decryptWorkbook(encrypted, password);
  const a1Value = await readCellA1(decrypted, { inflateRaw: inflateRawAdapter });
  const finalEncrypted = await encryptWorkbook(decrypted, a1Value);

  await writeFile("final.xlsx", finalEncrypted);
  console.log(`inputWorkbook: ${inputFile}`);
  console.log(`sheetA1Password: ${a1Value}`);
  console.log("wrote: final.xlsx");
}

async function findInputWorkbook() {
  const files = await readdir(".");
  const workbooks = files.filter((file) => {
    const lower = file.toLowerCase();
    return (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) && lower !== "final.xlsx";
  });

  if (workbooks.length === 0) throw new AcceptanceError("noInputWorkbook", "Place one encrypted <password>.xlsx or <password>.xlsm file in the project root.");
  if (workbooks.length > 1) throw new AcceptanceError("multipleInputWorkbooks", `Expected one input workbook, found ${workbooks.length}: ${workbooks.join(", ")}`);
  return workbooks[0];
}

async function inflateRawAdapter(input) {
  return new Uint8Array(await inflateRawAsync(input));
}

class AcceptanceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AcceptanceError";
    this.code = code;
  }
}

main().catch((error) => {
  if (error instanceof AcceptanceError || error instanceof OoxmlEncryptionError) {
    console.error(`${error.code}: ${error.message}`);
  } else {
    console.error(error?.stack ?? String(error));
  }
  process.exitCode = 1;
});

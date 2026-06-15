# API Reference

All functions are asynchronous and operate on `Uint8Array`. The library is
ESM-only.

```ts
import {
  decryptWorkbook,
  encryptWorkbook,
  readCellA1,
  OoxmlEncryptionError,
} from "ooxml-encryption";
```

---

## `decryptWorkbook`

```ts
function decryptWorkbook(input: Uint8Array, password: string): Promise<Uint8Array>;
```

Decrypts an encrypted OOXML workbook.

- **`input`** — the encrypted file bytes (an OLE compound file, as produced by
  Excel's "Encrypt with Password").
- **`password`** — the password to open the file. Case-sensitive.
- **Returns** — the decrypted OOXML package: ordinary `.xlsx`/`.xlsm` ZIP bytes.

The integrity of the encrypted package is verified (HMAC) as part of decryption.

**Throws** `OoxmlEncryptionError` with code:

- `invalidPassword` — the password is wrong (or the package failed its integrity check).
- `invalidOleContainer` — `input` is not a valid OLE compound file.
- `missingOleStream` — the required `EncryptionInfo` / `EncryptedPackage` streams are absent.
- `unsupportedEncryptionType` — the file does not use Agile encryption (e.g. legacy Standard encryption).
- `unsupportedAgileParameters` — Agile encryption with parameters this library does not support.

```ts
const workbook = await decryptWorkbook(encryptedBytes, "open-sesame");
```

---

## `encryptWorkbook`

```ts
function encryptWorkbook(input: Uint8Array, password: string): Promise<Uint8Array>;
```

Encrypts OOXML package bytes with a password.

- **`input`** — decrypted OOXML package bytes (a `.xlsx`/`.xlsm` ZIP). This is
  exactly what `decryptWorkbook` returns, or any valid workbook ZIP.
- **`password`** — the password required to open the resulting file.
- **Returns** — an encrypted OLE compound file that opens in Excel with `password`.

Output always uses **AES-256 in CBC mode**, **SHA-512**, and a **100,000-round**
password-key derivation, with randomly generated salts and keys per call. These
match modern Office defaults, so encrypting the same workbook twice yields
different (but equally valid) bytes.

The input bytes are preserved exactly, so a `decrypt → encrypt` round-trip does
not alter workbook content, including embedded VBA in `.xlsm` files.

```ts
const protectedFile = await encryptWorkbook(workbook, "new-password");
```

---

## `readCellA1`

```ts
function readCellA1(input: Uint8Array, options?: ReadCellA1Options): Promise<string>;

interface ReadCellA1Options {
  sheetName?: string;
  inflateRaw?: InflateRaw;
}

type InflateRaw = (input: Uint8Array) => Uint8Array | Promise<Uint8Array>;
```

Reads the value of cell **A1** from **decrypted** workbook bytes, without a full
spreadsheet parser. Supports shared strings, inline strings, and cached formula
string results.

- **`input`** — decrypted OOXML package bytes (the output of `decryptWorkbook`).
- **`options.sheetName`** — worksheet to read. When omitted, the first worksheet
  is used.
- **`options.inflateRaw`** — a raw-DEFLATE inflater. Required whenever the target
  worksheet (or `sharedStrings.xml`) is stored compressed inside the ZIP, which
  is almost always the case. Use `node:zlib`'s `inflateRaw` in Node, or
  `DecompressionStream("deflate-raw")` in browsers (see the README for both).
- **Returns** — the cell's text value.

**Throws** `OoxmlEncryptionError` with code:

- `decompressionUnavailable` — a ZIP entry is compressed but no `inflateRaw` was provided.
- `unsupportedWorkbookStructure` — A1 (or a part needed to resolve it) is missing, empty, or of an unsupported cell type.

```ts
const a1 = await readCellA1(workbook, { inflateRaw });
```

---

## `OoxmlEncryptionError`

```ts
class OoxmlEncryptionError extends Error {
  readonly name: "OoxmlEncryptionError";
  readonly code: OoxmlEncryptionErrorCode;
}

type OoxmlEncryptionErrorCode =
  | "invalidOleContainer"
  | "missingOleStream"
  | "unsupportedEncryptionType"
  | "unsupportedAgileParameters"
  | "invalidPassword"
  | "decompressionUnavailable"
  | "unsupportedWorkbookStructure"
  | "noInputWorkbook"
  | "multipleInputWorkbooks";
```

Every failure thrown by the library is an `OoxmlEncryptionError` carrying a
machine-readable `code`. Branch on `code` rather than parsing `message`.

| Code | Meaning |
| --- | --- |
| `invalidPassword` | Wrong password, or the encrypted package failed its integrity check. |
| `invalidOleContainer` | Input is not a valid OLE compound file. |
| `missingOleStream` | A required encryption stream is missing from the container. |
| `unsupportedEncryptionType` | The file is not Agile-encrypted (e.g. legacy Standard encryption). |
| `unsupportedAgileParameters` | Agile encryption with unsupported parameters. |
| `decompressionUnavailable` | `readCellA1` needed to inflate a ZIP entry but no `inflateRaw` was supplied. |
| `unsupportedWorkbookStructure` | `readCellA1` could not locate or parse the requested cell. |
| `noInputWorkbook` / `multipleInputWorkbooks` | Used by the bundled acceptance CLI, not the core API. |

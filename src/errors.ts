export type OoxmlEncryptionErrorCode =
  | "invalidOleContainer"
  | "missingOleStream"
  | "unsupportedEncryptionType"
  | "unsupportedAgileParameters"
  | "invalidPassword"
  | "decompressionUnavailable"
  | "unsupportedWorkbookStructure"
  | "noInputWorkbook"
  | "multipleInputWorkbooks";

export class OoxmlEncryptionError extends Error {
  readonly code: OoxmlEncryptionErrorCode;

  constructor(code: OoxmlEncryptionErrorCode, message: string) {
    super(message);
    this.name = "OoxmlEncryptionError";
    this.code = code;
  }
}

export function ooxmlError(code: OoxmlEncryptionErrorCode, message: string): OoxmlEncryptionError {
  return new OoxmlEncryptionError(code, message);
}

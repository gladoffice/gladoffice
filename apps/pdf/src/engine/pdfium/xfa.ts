// SPDX-License-Identifier: Apache-2.0
/** Read the catalog through PDFium; page text containing /XFA is not an XFA form. */
export function detectXfaForm(
  module: { FPDF_GetFormType(document: number): number },
  document: number,
): boolean {
  try {
    // FORMTYPE: 0 none, 1 AcroForm, 2 full XFA, 3 foreground XFA.
    const type = module.FPDF_GetFormType(document);
    return type === 2 || type === 3;
  } catch {
    // Older PDFium builds may not expose this optional inspection API.
    return false;
  }
}

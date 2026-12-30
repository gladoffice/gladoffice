// SPDX-License-Identifier: Apache-2.0
/**
 * The MathType and Equation Editor reader loads only for a document that has such equations
 * (quality.md, Budgets). The ProgID check is mtef.ts's own, kept light here so that a check does
 * not pull the reader in (tests/glad/ole-equations.test.ts compares them).
 */
export const isMathTypeProgId = (progId: string | undefined): boolean =>
  progId !== undefined && /^equation(?:\.(?:2|3|dsmt[347]))?$/i.test(progId)

/** null, which leaves the equation's preview picture, also when the reader cannot be fetched */
export const oleBytesToOmml = (bytes: Uint8Array): Promise<string | null> =>
  import('../mtef').then((mtef) => mtef.oleBytesToOmml(bytes)).catch(() => null)

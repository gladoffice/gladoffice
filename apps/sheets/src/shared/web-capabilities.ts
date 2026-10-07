// SPDX-License-Identifier: Apache-2.0
/** Web editors use local BYOK settings and never offer a hosted-account login. */
export function hostedAccountUiAllowed(scope: object = globalThis): boolean {
  return !('gladofficeWeb' in scope)
}

// SPDX-License-Identifier: Apache-2.0
// Apart from the registry, which plain Node reads too (tools/check-web-build.mjs).
import { contentRoute, knownSites } from '@gladoffice/platform/known-sites'
import { homePageCards } from './shell-registry'

/**
 * the page cards this device has now, each with the address it opens: the one website it
 * knows opens at once (docs/spec/shell.md, Website content card)
 */
export function pageCards() {
  const sites = knownSites()
  const [only] = sites.length === 1 ? sites : []
  return homePageCards
    .filter((card) => !('needs' in card) || sites.length)
    .map((card) => ({
      ...card,
      href: 'needs' in card && only ? contentRoute(only) : card.route,
    }))
}

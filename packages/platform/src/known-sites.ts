// SPDX-License-Identifier: Apache-2.0
// The websites whose content was opened, or which were published with it, on this device: the first
// thing the content manager offers (docs/spec/site-content.md, 1, A).
import { isRepository } from './github-place'
import { readLocalPref, writeLocalPref } from './local-pref'

/** never in a settings backup (apps/web/src/settings/transfer-keys.ts) */
const KEY = 'gladoffice.content.sites'
const MOST = 20

export interface KnownSite {
  repository: string
  branch?: string | undefined
  /** what the website calls itself, once it was opened */
  name?: string | undefined
  address?: string | undefined
  /** when it was last opened or published */
  at: number
}

/** the last one first */
export function knownSites(): KnownSite[] {
  try {
    const all = JSON.parse(readLocalPref(KEY) ?? '[]') as KnownSite[]
    return all.filter((each) => isRepository(each.repository) && Number.isFinite(each.at))
  } catch {
    return []
  }
}

/** the address of its list in the content manager */
export const contentRoute = ({ repository, branch }: Pick<KnownSite, 'repository' | 'branch'>) =>
  `#/content?${new URLSearchParams({ repository, ...(branch ? { branch } : {}) })}`

const same = (a: Pick<KnownSite, 'repository' | 'branch'>, b: typeof a) =>
  a.repository.toLowerCase() === b.repository.toLowerCase() && a.branch === b.branch

/** what is not said about one that is known already stays */
export function rememberSite({ repository, branch, name, address }: Omit<KnownSite, 'at'>): void {
  const all = knownSites()
  const known = all.find((each) => same(each, { repository, branch }))
  const said = { ...(branch ? { branch } : {}), ...(name ? { name, address } : {}) }
  const now = { ...known, repository, ...said, at: Date.now() }
  writeLocalPref(KEY, JSON.stringify([now, ...all.filter((each) => each !== known)].slice(0, MOST)))
}

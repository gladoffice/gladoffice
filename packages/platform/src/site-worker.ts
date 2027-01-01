// SPDX-License-Identifier: Apache-2.0
// What a website of a GitHub repository is called at Cloudflare and in its workflow, so that no two
// folders of a repository meet (docs/spec/publish-site.md, 7).
import type { GithubSite } from './github-place'
import { sha256Hex } from './sha256'
import { isSiteName } from './site-place'

/** the folder in one word behind a name: `a/b` is `-a-b`, so `a-b` is `-a--b` */
export const folderSuffix = ({ folder }: Pick<GithubSite, 'folder'>): string =>
  folder ? `-${folder.replaceAll('-', '--').replaceAll('/', '-')}` : ''

const LONGEST = 63

/**
 * The Worker's name for a site: its repository's, as Cloudflare suggests it, and its folder's. One
 * that is too long, or whose folder has signs a Worker's may not have, ends in a hash instead.
 */
export function siteWorkerName(site: Pick<GithubSite, 'repository' | 'folder'>): string {
  const own = site.repository.slice(site.repository.indexOf('/') + 1).toLowerCase()
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const base = plain(own).replace(/^-|-$/g, '') || 'website'
  const name = base + folderSuffix(site)
  if (isSiteName(name)) return name
  // both are ASCII
  const bytes = Uint8Array.from(`${own}/${site.folder ?? ''}`, (char) => char.charCodeAt(0))
  const hash = `-${sha256Hex(bytes).slice(0, 8)}`
  return (
    plain(name)
      .slice(0, LONGEST - hash.length)
      .replace(/-$/, '') + hash
  )
}

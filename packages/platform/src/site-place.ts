// SPDX-License-Identifier: Apache-2.0
// Where a published website is (docs/spec/publish-site.md, 4). No globals: the document model,
// the desktop app's main process and the CLI read it alike.

import { cleanGithub, type GithubSite } from './github-place'

/** the Worker a document's website was published as */
export interface SitePlace {
  /** the Cloudflare account's id */
  account: string
  name: string
}

/** a website at Cloudflare; `address` once the publish ended */
export interface CloudflareSite extends SitePlace {
  address?: string
}

/** what a document keeps of its website: where it was last published, one entry for each target */
export interface PublishedSites {
  cloudflare?: CloudflareSite
  github?: GithubSite
}

/** a name that is one label of an address */
export const isSiteName = (name: string): boolean =>
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)

export const isAccountId = (id: string): boolean => /^[0-9a-f]{32}$/.test(id)

const ADDRESS = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/

function cleanCloudflare(raw: unknown): CloudflareSite | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { account, name, address } = raw as Record<string, unknown>
  if (typeof account !== 'string' || !isAccountId(account)) return undefined
  if (typeof name !== 'string' || !isSiteName(name)) return undefined
  const at = typeof address === 'string' && ADDRESS.test(address) ? { address } : {}
  return { account, name, ...at }
}

/** a document's entries, each well-formed or gone; undefined when none is left */
export function cleanPublished(raw: unknown): PublishedSites | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { cloudflare: worker, github: repository } = raw as Record<string, unknown>
  const cloudflare = cleanCloudflare(worker)
  const github = cleanGithub(repository)
  if (!cloudflare && !github) return undefined
  return { ...(cloudflare ? { cloudflare } : {}), ...(github ? { github } : {}) }
}

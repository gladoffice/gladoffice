// SPDX-License-Identifier: Apache-2.0
// Where this build can publish a website, the first one chosen (docs/spec/publish-site.md, 1).
import { canPublishSite } from '@gladoffice/platform/publish-site'
import type { PublishedSites } from '@gladoffice/platform/site-place'
import { CloudflareTarget } from './cloudflare.svelte'
import type { PublishTarget } from './target'

/** `published`: the document's entries; `name`: the document's name as a part of an address */
export function publishTargets(published: PublishedSites, name: string): PublishTarget[] {
  return canPublishSite() ? [new CloudflareTarget(published.cloudflare, name)] : []
}

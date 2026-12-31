// SPDX-License-Identifier: Apache-2.0
// Where this build can publish a website, the first one chosen (docs/spec/publish-site.md, 1).
import { canPublishSite, githubFromTheDesktop } from '@gladoffice/platform/publish-site'
import type { PublishedSites } from '@gladoffice/platform/site-place'
import { CloudflareTarget } from './cloudflare.svelte'
import { githubOnTheWeb } from './github-web'
import { GithubTarget } from './github.svelte'
import type { PublishTarget } from './target'

/**
 * `published`: the entries of the document `id`; `name`: the document's name as a part of an
 * address. The one the document was published to comes first.
 */
export function publishTargets(
  published: PublishedSites,
  id: string,
  name: string,
): PublishTarget[] {
  if (!canPublishSite()) return [new GithubTarget(published.github, id, githubOnTheWeb, true)]
  const targets = [
    new CloudflareTarget(published.cloudflare, name),
    new GithubTarget(published.github, id, githubFromTheDesktop, false, name || undefined),
  ]
  return published.github && !published.cloudflare ? targets.reverse() : targets
}

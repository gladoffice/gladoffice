// SPDX-License-Identifier: Apache-2.0
// GitHub from the web app: the page itself sends, as GitHub's API answers web pages, and keeps the
// token as an AI key is kept there (docs/spec/publish-site.md, 7).
import {
  localPrefKept,
  readLocalPref,
  removeLocalPref,
  writeLocalPref,
} from '@gladoffice/platform/local-pref'
import type { GithubHost } from '@gladoffice/platform/publish-site'

/** never in a settings backup (apps/web/src/settings/transfer-keys.ts) */
const KEY = 'gladoffice.publish.githubToken'

let held: string | undefined
let running: AbortController | undefined
const sent = new Set<string>()

const kept = () => held ?? readLocalPref(KEY) ?? undefined

export const githubOnTheWeb: GithubHost = {
  status: async () => ({ token: !!kept(), session: !!held }),
  async publish(zip, { site, document, published, token: given, remember }, onSent) {
    const token = given ?? kept()
    if (!token) return { failed: 'token' }
    const [{ publishToGithub }, { PublishError, siteFiles }] = await Promise.all([
      import('@gladoffice/cloud-storage/github-site'),
      import('@gladoffice/cloud-storage/site'),
    ])
    running = new AbortController()
    try {
      const done = await publishToGithub({
        files: siteFiles(zip),
        site,
        document,
        published,
        token,
        sent,
        fetch: (input, init) => fetch(input, init),
        signal: running.signal,
        onProgress: (done, total) => onSent({ done, total }),
      })
      if (given) {
        held = given
        if (remember) {
          writeLocalPref(KEY, given)
          if (localPrefKept(KEY)) held = undefined
        } else removeLocalPref(KEY)
      }
      return done
    } catch (error) {
      if (!(error instanceof PublishError)) throw error
      return { failed: error.reason, ...(error.detail ? { detail: error.detail } : {}) }
    } finally {
      running = undefined
    }
  },
  cancel: () => running?.abort(),
  async forget() {
    held = undefined
    removeLocalPref(KEY)
  },
}

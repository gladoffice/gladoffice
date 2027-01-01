// SPDX-License-Identifier: Apache-2.0
// GitHub from the web app: the page itself sends, as GitHub's API answers web pages, and keeps the
// token as an AI key is kept there (docs/spec/publish-site.md, 7).
import {
  forgetGithubToken,
  githubToken,
  githubTokenHeld,
  keepGithubToken,
} from '@gladoffice/platform/github-token'
import type { GithubHost } from '@gladoffice/platform/publish-site'

let running: AbortController | undefined
const sent = new Set<string>()

export const githubOnTheWeb: GithubHost = {
  status: async () => ({ token: !!githubToken(), session: githubTokenHeld() }),
  async publish(zip, { site, document, token: given, remember }, onSent) {
    const token = given ?? githubToken()
    if (!token) return { failed: 'token' }
    const { signal } = (running = new AbortController())
    const [{ publishToGithub }, { PublishError, siteFiles }] = await Promise.all([
      import('@gladoffice/cloud-storage/github-site'),
      import('@gladoffice/cloud-storage/site'),
    ])
    try {
      const done = await publishToGithub({
        files: siteFiles(zip),
        site,
        document,
        token,
        sent,
        fetch: (input, init) => fetch(input, init),
        signal,
        onProgress: (done, total) => onSent({ done, total }),
      })
      if (given) keepGithubToken(given, remember)
      return done
    } catch (error) {
      if (!(error instanceof PublishError)) throw error
      return { failed: error.reason, ...(error.detail ? { detail: error.detail } : {}) }
    } finally {
      running = undefined
    }
  },
  cancel: () => running?.abort(),
  forget: async () => forgetGithubToken(),
}

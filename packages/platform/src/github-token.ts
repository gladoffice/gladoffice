// SPDX-License-Identifier: Apache-2.0
// The web app's token for GitHub, of Publish and of the content of websites alike: for this visit, or in
// this browser when the person asks for it (docs/spec/publish-site.md, 7).
import { localPrefKept, readLocalPref, removeLocalPref, writeLocalPref } from './local-pref'

/** never in a settings backup (apps/web/src/settings/transfer-keys.ts) */
const KEY = 'gladoffice.publish.githubToken'

let held: string | undefined

export const githubToken = (): string | undefined => held ?? readLocalPref(KEY) ?? undefined
/** it ends with this visit */
export const githubTokenHeld = (): boolean => !!held

/** keeps a token that GitHub took */
export function keepGithubToken(token: string, remember = false): void {
  held = token
  if (remember) {
    writeLocalPref(KEY, token)
    if (localPrefKept(KEY)) held = undefined
  } else removeLocalPref(KEY)
}

export function forgetGithubToken(): void {
  held = undefined
  removeLocalPref(KEY)
}

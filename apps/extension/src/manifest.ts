// SPDX-License-Identifier: Apache-2.0
// The Chrome-family and Firefox manifests, from one source (docs/spec/browser-bridge.md,
// Extension). Store builds run the content script on GladOffice's site only; development
// builds add localhost and, for Chrome, the public key that fixes the unpacked id.
import {
  CHROME_DEV_EXTENSION_KEY,
  DEV_PAGE_MATCHES,
  FIREFOX_EXTENSION_ID,
  PAGE_MATCHES,
} from '@gladoffice/bridge-protocol'

export type Target = 'chrome' | 'firefox'
interface ManifestOptions {
  version: string
  dev: boolean
}

const NAME = 'GladOffice Bridge'
export const ICON_SIZES = [16, 32, 48, 128] as const
const icons = (sizes: readonly number[]) =>
  Object.fromEntries(sizes.map((size) => [String(size), `icons/icon-${size}.png`]))

export function manifest(target: Target, { version, dev }: ManifestOptions) {
  return {
    manifest_version: 3,
    name: dev ? `${NAME} (development)` : NAME,
    version,
    description: '__MSG_extDescription__',
    default_locale: 'en',
    icons: icons(ICON_SIZES),
    // storage: the local agent settings of the options page (docs/spec/ai-acp.md)
    permissions: ['nativeMessaging', 'storage'],
    background:
      target === 'chrome' ? { service_worker: 'background.js' } : { scripts: ['background.js'] },
    content_scripts: [
      {
        matches: [...PAGE_MATCHES, ...(dev ? DEV_PAGE_MATCHES : [])],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
    action: { default_title: NAME, default_popup: 'popup.html', default_icon: icons([16, 32]) },
    options_ui: { page: 'options.html', open_in_tab: true },
    ...(target === 'chrome'
      ? { minimum_chrome_version: '116', ...(dev ? { key: CHROME_DEV_EXTENSION_KEY } : {}) }
      : {
          browser_specific_settings: {
            gecko: {
              id: FIREFOX_EXTENSION_ID,
              strict_min_version: '140.0',
              // Mozilla counts what native messaging hands to a program as transmission
              data_collection_permissions: { required: ['websiteContent'] },
            },
          },
        }),
  }
}

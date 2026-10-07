// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setGskProxyUrl } from '@gladoffice/ai-search'
import { gladofficeUserDataDir } from './gui'
import { packagedResourcesDir } from './resources'

/**
 * The cloud commands (search / image / media) reuse the editors' provider
 * routing: LegacyCloud when signed in (~/.gladoffice/auth.json) and cloud tools
 * are on, otherwise the BYOK provider chosen in the app's AI settings. That
 * settings file lives in the shell's Electron userData directory, which gladoffice
 * has to locate without Electron.
 */
export function aiSettingsPath(env: NodeJS.ProcessEnv): string {
  return env.GLADOFFICE_AI_SETTINGS || join(gladofficeUserDataDir(env), 'ai-settings.json')
}

/** First http(s) proxy in the usual environment variables, as the app's main process reads them. */
export function proxyUrlFromEnv(env: NodeJS.ProcessEnv): string | null {
  return (
    [
      env.HTTPS_PROXY,
      env.https_proxy,
      env.HTTP_PROXY,
      env.http_proxy,
      env.ALL_PROXY,
      env.all_proxy,
    ].find((v) => v && /^https?:\/\//.test(v)) ?? null
  )
}

let prepared = false

/** Once per process: proxy for fetch and the gsk children, and the packaged gsk CLI location. */
export async function prepareCloud(env: NodeJS.ProcessEnv): Promise<void> {
  if (prepared) return
  prepared = true
  const proxy = proxyUrlFromEnv(env)
  if (proxy) {
    setGskProxyUrl(proxy)
    const { EnvHttpProxyAgent, setGlobalDispatcher } = await import('undici')
    // Preserve the selected external proxy, but keep NO_PROXY destinations
    // (including local MCP servers) direct. Use the caller's environment only.
    setGlobalDispatcher(
      new EnvHttpProxyAgent({
        httpProxy: proxy,
        httpsProxy: proxy,
        noProxy: env.no_proxy ?? env.NO_PROXY ?? '',
      }),
    )
  }
  const packaged = packagedResourcesDir()
  if (packaged && !env.GSK_CLI_PATH) {
    const entry = join(packaged, 'gsk', 'node_modules', '@legacyCloud', 'cli', 'dist', 'index.js')
    if (existsSync(entry)) process.env.GSK_CLI_PATH = entry
  }
}

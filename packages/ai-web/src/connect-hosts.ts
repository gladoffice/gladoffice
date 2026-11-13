// SPDX-License-Identifier: Apache-2.0
/**
 * The hosts a page of the app may connect to besides its own sites (docs/spec/architecture.md,
 * Connections narrowed at startup): the one list of AI provider API hosts, local http, and the hosts the user added in this browser. Read
 * synchronously at startup by `apps/web/src/connect-meta.ts`; no imports, so it stays tiny.
 */

/** API hosts only: never a provider's web app or user-content host */
export const PROVIDER_API_ORIGINS: readonly string[] = [
  'https://api.anthropic.com',
  'https://api.openai.com',
  'https://generativelanguage.googleapis.com',
  'https://api.deepseek.com',
  'https://openrouter.ai',
  // Alibaba Cloud Model Studio (Qwen), OpenAI-compatible mode: the legacy hosts (Beijing,
  // Singapore, Hong Kong) and the workspace hosts of every region,
  // `{WorkspaceId}.<region>.maas.aliyuncs.com` (Alibaba's API-only domain)
  'https://dashscope.aliyuncs.com',
  'https://dashscope-intl.aliyuncs.com',
  'https://cn-hongkong.dashscope.aliyuncs.com',
  'https://*.maas.aliyuncs.com',
  // Moonshot (Kimi): China and international
  'https://api.moonshot.cn',
  'https://api.moonshot.ai',
  // Zhipu (GLM): BigModel open platform and Z.ai
  'https://open.bigmodel.cn',
  'https://api.z.ai',
  // SiliconFlow: China and international
  'https://api.siliconflow.cn',
  'https://api.siliconflow.com',
]

/** a local model server; a CSP source cannot name an IPv6 address such as [::1] */
export const CONNECT_LOOPBACK: readonly string[] = ['http://localhost:*', 'http://127.0.0.1:*']

/** where the hosts the user added are kept, in this browser */
export const ADDED_HOSTS_KEY = 'gladoffice-connect-hosts'
/** the sources this page's meta policy allows (absent: the page is not narrowed) */
export const APPLIED_SOURCES_KEY = '__gladofficeConnectSources'
const MAX_ADDED = 20

const LOOPBACK = new Set(['localhost', '127.0.0.1'])
const HOST_SOURCE = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/

/** an HTTPS origin or a local http one, from a host or an address; null for anything else */
function originOf(text: string): string | null {
  const value = text.trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  if (url.username || url.password) return null
  // a CSP host source: never a bare `*`, nor a character (such as a decoded `;`) that would
  // widen the list or end the directive
  if (!HOST_SOURCE.test(url.hostname)) return null
  if (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname)))
    return url.origin
  return null
}

/** the hosts in what the user typed (one per line or comma), and what was not a host */
export function parseHosts(text: string): { origins: string[]; invalid: string[] } {
  const origins: string[] = []
  const invalid: string[] = []
  for (const part of text.split(/[\n,]/)) {
    const value = part.trim()
    if (!value) continue
    const origin = originOf(value)
    if (!origin) invalid.push(value)
    else if (!origins.includes(origin)) origins.push(origin)
  }
  return { origins, invalid }
}

/** the hosts the user added, valid ones only (an unreadable store: none) */
export function readAddedHosts(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(ADDED_HOSTS_KEY) ?? '[]') as unknown
    if (!Array.isArray(saved)) return []
    return saved
      .filter((v): v is string => typeof v === 'string' && originOf(v) === v)
      .slice(0, MAX_ADDED)
  } catch {
    return []
  }
}

export function writeAddedHosts(origins: readonly string[]): void {
  try {
    localStorage.setItem(ADDED_HOSTS_KEY, JSON.stringify(origins.slice(0, MAX_ADDED)))
  } catch {
    /* storage blocked: nothing is added */
  }
}

/**
 * whether a CSP source list (origins, `'self'`, `http://host:*`, `https://*.domain`) lets the
 * page reach `address`; `*.` matches one or more leading labels, as CSP does
 */
export function connectAllows(sources: readonly string[], address: string): boolean {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return false
  }
  if (sources.includes(url.origin)) return true
  if (sources.includes(`${url.protocol}//${url.hostname}:*`)) return true
  return sources.some((source) => {
    const wild = /^(https?:)\/\/\*\.([a-z0-9.-]+)$/.exec(source)
    return (
      !!wild && wild[1] === url.protocol && !url.port && url.hostname.endsWith(`.${wild[2]}`)
    )
  })
}

/** the sources this page's meta policy allows, or undefined where it is not narrowed */
export const appliedSources = (): readonly string[] | undefined =>
  (globalThis as { [APPLIED_SOURCES_KEY]?: string[] })[APPLIED_SOURCES_KEY]

// SPDX-License-Identifier: Apache-2.0
// The one Trusted Types policy of GladOffice's own code (docs/spec/architecture.md, Trusted
// Types). Every HTML sink in our code goes through `trustedHtml`, every script URL through
// `trustedScriptUrl`. The HTML rule passes its input through unchanged: it funnels the sinks
// into one reviewed name, it does not sanitise. Values from documents are escaped or
// sanitised before they get here.

/** The policy's name, listed in the site's `trusted-types` directive (public/_headers). */
export const POLICY_NAME = 'svelte-html'

interface Policy {
  createHTML(input: string): unknown
  createScriptURL(input: string): unknown
}

interface PolicyFactory {
  createPolicy(
    name: string,
    rules: { createHTML(input: string): string; createScriptURL(input: string): string },
  ): Policy
}

/**
 * Whether `url` may run as a script or worker, as the site's `worker-src 'self' blob:`
 * allows: the page's own origin or a `blob:` URL made by this page.
 */
export function isAllowedScriptUrl(url: string, base = globalThis.location?.href): boolean {
  let parsed: URL
  try {
    parsed = new URL(url, base)
  } catch {
    return false
  }
  const origin = base ? new URL(base).origin : undefined
  if (parsed.protocol === 'blob:') return !origin || new URL(parsed.pathname).origin === origin
  return parsed.origin === origin
}

function checkScriptUrl(url: string): string {
  if (!isAllowedScriptUrl(url))
    throw new TypeError(`Refused script URL from another origin: ${url}`)
  return url
}

let policy: Policy | null | undefined

/** The policy, created once on first use; null where the browser has no Trusted Types. */
export function htmlPolicy(): Policy | null {
  if (policy === undefined) {
    const factory = (globalThis as { trustedTypes?: PolicyFactory }).trustedTypes
    policy =
      typeof factory?.createPolicy === 'function'
        ? factory.createPolicy(POLICY_NAME, {
            createHTML: (html) => html,
            createScriptURL: checkScriptUrl,
          })
        : null
  }
  return policy
}

/**
 * `html` as a TrustedHTML for an HTML sink (`innerHTML`, `srcdoc`, `DOMParser`, Svelte's
 * `{@html}`); the plain string where Trusted Types do not exist. Typed as a string, as the
 * DOM typings take strings. Nothing is escaped here.
 */
export function trustedHtml(html: string | null | undefined): string {
  const value = html ?? ''
  const current = htmlPolicy()
  return current ? (current.createHTML(value) as string) : value
}

/** `url` as a TrustedScriptURL for a worker or service worker; throws for another origin. */
export function trustedScriptUrl(url: string | URL): string {
  const value = String(url)
  const current = htmlPolicy()
  return current ? (current.createScriptURL(value) as string) : checkScriptUrl(value)
}

let defaultInstalled = false
let cleanHtml: ((html: string) => string) | undefined

/**
 * Lets a library's own HTML sinks take markup in this document: from now on the `default`
 * policy passes it through `clean`, a DOMPurify call. For a library that writes markup from a
 * document into the page itself (Mermaid); called as it loads.
 */
export function cleanLibraryHtml(clean: (html: string) => string): void {
  cleanHtml = clean
}

/**
 * The narrow `default` policy (architecture.md, Trusted Types step 4): the browser calls it
 * for a plain string handed to a sink. A script URL, which is what Vite's bundled
 * `new Worker(new URL(…, import.meta.url))` and the libraries' workers hand over, passes only
 * from the page's own origin or its `blob:` URLs, as `worker-src` allows. HTML without a `<`
 * is text and makes no element (a library that clears a node, or decodes entities); any other
 * is refused unless a library's cleaner was set (`cleanLibraryHtml`). It has no
 * `createScript`: no script text is ever made trusted. Called first by each page entry and by
 * what starts a worker inside a worker, once per document or worker.
 */
export function installDefaultPolicy(): void {
  if (defaultInstalled) return
  defaultInstalled = true
  const factory = (globalThis as { trustedTypes?: PolicyFactory & { defaultPolicy?: unknown } })
    .trustedTypes
  if (typeof factory?.createPolicy !== 'function') return
  // another bundle's copy of this module in the same document made it already: a second
  // `default` throws (WebKit), and the first one is the same narrow policy
  if (factory.defaultPolicy) return
  ;(factory.createPolicy as (name: string, rules: object) => unknown)('default', {
    createHTML: (html: string) => (html.includes('<') ? (cleanHtml?.(html) ?? null) : html),
    createScriptURL: checkScriptUrl,
  })
}

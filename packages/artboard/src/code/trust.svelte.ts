// SPDX-License-Identifier: Apache-2.0
/**
 * Which scripts run on this device (docs/spec/code-layer.md, 4): those whose SHA-256 the
 * user trusted, by writing them here (Insert, Apply, their own AI) or by agreeing to run
 * them. Kept per device, never in a file: a file could claim anything.
 */
import { fromBase64 } from '@gladoffice/platform/base64'
import { contentDigest } from '@gladoffice/platform/content-digest'
import type { ArtboardDocument, CodeElement } from '../types'
import { forEachElement } from '../utils/pages'

export const TRUST_KEY = 'gladoffice.code.trusted'
/** the most digests kept; the oldest go first */
export const TRUST_MAX = 1000

/** read by `isTrusted`, so a view asks again when the record changes */
const record = $state({ revision: 0 })

/** the script's bytes as written: its digest names it */
export const scriptBytes = (src: string): Uint8Array => fromBase64(src.slice(src.indexOf(',') + 1))

/** the SHA-256 of `src`'s script, in hex */
export const codeDigest = (src: string): Promise<string> => contentDigest(scriptBytes(src))

function load(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(TRUST_KEY) ?? 'null') as {
      v?: unknown
      digests?: unknown
    } | null
    if (stored?.v !== 1 || !Array.isArray(stored.digests)) return []
    return stored.digests.filter(
      (d): d is string => typeof d === 'string' && /^[0-9a-f]{64}$/.test(d),
    )
  } catch {
    // no storage, or a damaged record: nothing is trusted
    return []
  }
}

export function isTrusted(digest: string): boolean {
  void record.revision
  return load().includes(digest)
}

/** Trusts `digests` on this device, as the latest. */
export function trust(digests: readonly string[]): void {
  const fresh = new Set(digests)
  const kept = [...load().filter((d) => !fresh.has(d)), ...fresh].slice(-TRUST_MAX)
  try {
    localStorage.setItem(TRUST_KEY, JSON.stringify({ v: 1, digests: kept }))
  } catch {
    // storage full or off: the code asks again next time
  }
  record.revision++
}

/** whether this device trusts the element's script: an export runs only such code */
export const trustedCode = async (el: { src: string }): Promise<boolean> =>
  isTrusted(await codeDigest(el.src))

/** Trusts the script of `src`, which the user or their own AI just wrote. */
export async function trustScript(src: string): Promise<void> {
  trust([await codeDigest(src)])
}

/** the code elements of `doc` whose script this device has not trusted (the trust prompt) */
export async function untrustedCode(
  doc: ArtboardDocument,
): Promise<{ page: string; id: string; digest: string }[]> {
  const found: { page: string; el: CodeElement }[] = []
  for (const page of [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)])
    forEachElement(page, (el) => {
      if (el.type === 'code') found.push({ page: page.id, el })
    })
  const digests = await Promise.all(found.map(({ el }) => codeDigest(el.src)))
  const trusted = new Set(load())
  return found
    .map(({ page, el }, i) => ({ page, id: el.id, digest: digests[i]! }))
    .filter(({ digest }) => !trusted.has(digest))
}

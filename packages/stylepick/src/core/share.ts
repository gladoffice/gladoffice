// SPDX-License-Identifier: Apache-2.0
/**
 * Share codes for the cart (`bc1.`, SPEC section 6) and design profiles (`bd1.`, design SPEC
 * section 10): prefix + base64url(deflate-raw(compact JSON)). Only the decoded value must
 * round-trip; the encoded string may differ between platforms.
 */

async function pipe(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream))
  return new Uint8Array(await out.arrayBuffer())
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url')
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export async function encodeShare(prefix: string, value: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(value))
  return prefix + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')))
}

export async function decodeShare<T>(prefix: string, code: string): Promise<T> {
  const body = code.startsWith('#') ? code.slice(1) : code
  if (!body.startsWith(prefix)) throw new Error(`share code must start with ${prefix}`)
  const bytes = await pipe(
    fromBase64Url(body.slice(prefix.length)),
    new DecompressionStream('deflate-raw'),
  )
  return JSON.parse(new TextDecoder().decode(bytes)) as T
}

export const PROFILE_PREFIX = 'bd1.'

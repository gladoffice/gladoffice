// SPDX-License-Identifier: Apache-2.0
/** a picture from the document itself, a same-origin path, or an empty frame; never remote */
const IMAGE_SRC = /^(data:image\/[a-z0-9.+-]+[;,]|blob:|\/(?![/\\])|$)/i
const HERE = 'https://gladoffice.invalid'

export function safeImageSrc(src: unknown): boolean {
  if (typeof src !== 'string' || !IMAGE_SRC.test(src)) return false
  // the URL parser drops tabs and newlines, so `/\t/host` would name another host
  if (/\p{Cc}/u.test(src)) return false
  return !src.startsWith('/') || new URL(src, HERE).origin === HERE
}

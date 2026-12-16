// SPDX-License-Identifier: Apache-2.0
// Constants of the browser bridge (docs/spec/browser-bridge.md).

/** The `v` of every message. A receiver answers another version with `bye`. */
export const PROTOCOL_VERSION = 1

const MiB = 1024 * 1024
/** The largest message, as UTF-8 JSON text, on every hop. */
export const MAX_MESSAGE_BYTES = 96 * MiB
/** The largest file inside a message (base64 in a call's input or a result's reply). */
export const MAX_FILE_BYTES = 64 * MiB

/** The native messaging host name the extension connects to (hop C). */
export const NATIVE_HOST_NAME = 'com.gladoffice.bridge'
/** Chrome's limit for one message from the native host to the extension. */
export const NATIVE_MAX_FRAME_BYTES = 1 * MiB
/** A message whose JSON text is longer than this is sent as chunks on hop C (both ways). */
export const CHUNK_THRESHOLD_BYTES = 512 * 1024
/** The most UTF-8 bytes a chunk's `data` takes inside the chunk's own JSON. */
export const CHUNK_DATA_BYTES = 512 * 1024
/** Partly received chunked messages a receiver keeps at once. */
export const MAX_PENDING_CHUNKED = 8

/** Firefox add-on id (`browser_specific_settings.gecko.id`, native host `allowed_extensions`). */
export const FIREFOX_EXTENSION_ID = 'bridge@gladoffice.com'
/**
 * The public key (DER, base64) in the Chrome-family development manifest's `key`. It fixes
 * the unpacked extension's id to `CHROME_DEV_EXTENSION_ID`; no private key is kept.
 */
export const CHROME_DEV_EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjiT1pnh+Mhy2/rE8wenz0spGk8Jfv6jkiSVWniD5nXpKEhgX7EFv/npRwXGx42RJhg6fVso0lcYNV7tx4CvfM5qfpDjXGQ4bbDg9I0mqQZBJLTTW+0bF3QLWLpxyIOg+L0wiQ94iXiV4XSZgAD96U043yBS2zwg66blfTz3q8D8kUYIjw1BU3T2YVVLbNfz8zgTL3v5WZ8I4YRodn/1PeIVG/6yDJqjkG9DA0hpdO1CEytRmFBYb4L8YKz/s5+Wwe7bH/528QvjGb00ljT0ALSJUNhOJRq5uUQGuf3EbJg4abfWVV2x/kOBCC32o6+0hd4KKYCn2nVJm6yV7SP8rbQIDAQAB'
export const CHROME_DEV_EXTENSION_ID = 'bgobfhhpjjahljghaadkafhnbkeimjhb'
/**
 * Ids the stores assign on the first upload (Chrome Web Store, Edge Add-ons). Empty until
 * the owner publishes; each one is added here and to the native host manifests.
 */
export const CHROME_STORE_EXTENSION_IDS: readonly string[] = []
/** Every Chrome-family extension id the native host accepts. */
export const CHROME_EXTENSION_IDS: readonly string[] = [
  CHROME_DEV_EXTENSION_ID,
  ...CHROME_STORE_EXTENSION_IDS,
]
/** `allowed_origins` of the Chrome-family native host manifest. */
export const chromeAllowedOrigins = (): string[] =>
  CHROME_EXTENSION_IDS.map((id) => `chrome-extension://${id}/`)

/** Where the content script runs (store builds). */
export const PAGE_MATCHES: readonly string[] = ['https://gladoffice.com/*']
/** Added by development builds of the extension. */
export const DEV_PAGE_MATCHES: readonly string[] = ['http://localhost/*', 'http://127.0.0.1/*']
/**
 * The exact origins whose pages the background admits (browser-bridge.md, Page origins):
 * Firefox match patterns cannot name a port, so any page on localhost gets the content script.
 */
export const PAGE_ORIGINS: readonly string[] = ['https://gladoffice.com']
/** Added by development builds: the dev server (4173) and the test preview (4174). */
export const DEV_PAGE_ORIGINS: readonly string[] = [
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:4174',
  'http://127.0.0.1:4174',
]
/** A `--dev-origin` a development build may add: localhost or 127.0.0.1, over http, with a port. */
export const isDevPageOrigin = (origin: string): boolean =>
  /^http:\/\/(localhost|127\.0\.0\.1):[1-9]\d{0,4}$/.test(origin)

/** The marker property of a hop D `window.postMessage` envelope. */
export const PAGE_MARK = 'gladofficeBridge'

/** Who serves a local endpoint (hop B). */
export const ENDPOINT_KINDS = ['web', 'desktop'] as const
export type EndpointKind = (typeof ENDPOINT_KINDS)[number]

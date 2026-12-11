// SPDX-License-Identifier: Apache-2.0
// Collects one build's release assets (docs/spec/desktop.md, Release assets;
// docs/spec/desktop-electron.md, Updates): the packages electron-builder wrote under the names
// in release-assets.json (its artifactName), electron-updater's feeds, which must name only
// those assets, and, with the updater key in the environment, a `.minisig` for each package
// the app installs itself. The names carry no version, so .../releases/latest/download/<name>
// never changes.
//
//   TAURI_SIGNING_PRIVATE_KEY=… TAURI_SIGNING_PRIVATE_KEY_PASSWORD=… \
//     node scripts/release-assets.mjs <electron-builder output dir> <out dir>
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { createHash, createPrivateKey, createPublicKey, scryptSync, sign } from 'node:crypto'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RELEASE_ASSETS = Object.freeze(
  Object.fromEntries(
    Object.entries(
      JSON.parse(readFileSync(new URL('../release-assets.json', import.meta.url), 'utf8')),
    ).filter(([key]) => !key.startsWith('$')),
  ),
)

/** The packages the app downloads and installs itself, so each needs a signature. */
export const UPDATE_PACKAGES = ['linux-appimage', 'windows-setup']

/** electron-updater's feed files, one per system; a prerelease's channel has its own. */
const FEEDS = /^(?:latest|alpha|beta)(?:-linux|-mac)?\.yml$/

/** [from, to] pairs for the assets present in `dir`. */
export function releaseCopies(dir, outDir) {
  const names = readdirSync(dir)
  const assets = Object.values(RELEASE_ASSETS).filter((name) => names.includes(name))
  if (!assets.length) throw new Error(`No desktop packages in ${dir}`)
  const copies = assets.map((name) => [join(dir, name), join(outDir, name)])
  for (const feed of names.filter((name) => FEEDS.test(name))) {
    // electron-builder writes `url:` and `path:` lines; each must be an asset of this build
    const named = [...readFileSync(join(dir, feed), 'utf8').matchAll(/(?:url|path): (\S+)/g)]
    for (const [, file] of named)
      if (!assets.includes(file)) throw new Error(`${feed} names ${file}, which is not an asset`)
    copies.push([join(dir, feed), join(outDir, feed)])
  }
  return copies
}

// A minisign secret key (the format Tauri's signer wrote the updater key in): the algorithm,
// the key derivation and checksum names, the scrypt salt and limits, then the key number and
// the Ed25519 key, encrypted by XOR with the scrypt output.
const KEY_BYTES = 158
const SECRET = 54
const SECRET_BYTES = 104
// the DER head of a PKCS #8 Ed25519 key, before its 32-byte seed
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex')

/** libsodium's scrypt parameters for minisign's opslimit and memlimit (pickparams). */
export function scryptParams(opslimit, memlimit) {
  const ops = Math.max(opslimit, 32768)
  const r = 8
  const logN = (maxN) => {
    let log = 1
    while (log < 63 && 2 ** log <= Math.floor(maxN / 2)) log++
    return log
  }
  if (ops < Math.floor(memlimit / 32)) return { N: 2 ** logN(Math.floor(ops / (r * 4))), r, p: 1 }
  const log = logN(Math.floor(memlimit / (r * 128)))
  const maxrp = Math.min(Math.floor(Math.floor(ops / 4) / 2 ** log), 0x3fffffff)
  return { N: 2 ** log, r, p: Math.floor(maxrp / r) }
}

/**
 * The updater key from its secret: the key file's text, or that text in base64 as Tauri's
 * signer printed it. A wrong password is caught by the public half the key carries.
 */
export function readSecretKey(secret, password = '') {
  const text = secret.trimStart().startsWith('untrusted comment:')
    ? secret
    : Buffer.from(secret.trim(), 'base64').toString('utf8')
  const bytes = Buffer.from(text.trim().split('\n')[1] ?? '', 'base64')
  if (bytes.length !== KEY_BYTES || bytes.toString('latin1', 0, 2) !== 'Ed')
    throw new Error('The updater key is not a minisign secret key')
  const sealed = bytes.subarray(SECRET)
  let open = sealed
  if (bytes.toString('latin1', 2, 4) === 'Sc') {
    const { N, r, p } = scryptParams(
      Number(bytes.readBigUInt64LE(38)),
      Number(bytes.readBigUInt64LE(46)),
    )
    const stream = scryptSync(password, bytes.subarray(6, 38), SECRET_BYTES, {
      N,
      r,
      p,
      maxmem: 256 * N * r + 1024 * 1024,
    })
    open = Buffer.from(sealed.map((byte, at) => byte ^ stream[at]))
  }
  const privateKey = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519, open.subarray(8, 40)]),
    format: 'der',
    type: 'pkcs8',
  })
  const derived = Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url')
  if (!derived.equals(open.subarray(40, 72))) throw new Error('The updater key password is wrong')
  return { keyId: open.subarray(0, 8), privateKey }
}

/** The key's public half, as minisign writes it and the app compiles it in. */
export function publicKeyOf({ keyId, privateKey }) {
  const key = Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url')
  return Buffer.concat([Buffer.from('Ed'), keyId, key]).toString('base64')
}

/**
 * A minisign signature of `bytes`, prehashed (BLAKE2b-512), as `minisign -S` makes it. Its
 * trusted comment names the release's version, which the app checks against the version the
 * feed offers, so an older signed package cannot be served as a newer one.
 */
export function minisign(bytes, name, version, { keyId, privateKey }, now = new Date()) {
  const hash = createHash('blake2b512').update(bytes).digest()
  const signature = sign(null, hash, privateKey)
  const trusted = `timestamp:${Math.floor(now.getTime() / 1000)}\tfile:${name}\tversion:${version}\thashed`
  const global = sign(null, Buffer.concat([signature, Buffer.from(trusted)]), privateKey)
  return [
    'untrusted comment: signature from the GladOffice updater key',
    Buffer.concat([Buffer.from('ED'), keyId, signature]).toString('base64'),
    `trusted comment: ${trusted}`,
    global.toString('base64'),
    '',
  ].join('\n')
}

/** Writes `<package>.minisig` beside each update package in `dir`; answers their names. */
export function signUpdates(dir, version, key) {
  const signed = []
  for (const kind of UPDATE_PACKAGES) {
    const file = join(dir, RELEASE_ASSETS[kind])
    if (!existsSync(file)) continue
    writeFileSync(`${file}.minisig`, minisign(readFileSync(file), basename(file), version, key))
    signed.push(`${basename(file)}.minisig`)
  }
  return signed
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, outDir] = process.argv.slice(2)
  if (!dir || !outDir) {
    console.error('Usage: node scripts/release-assets.mjs <electron-builder output dir> <out dir>')
    process.exit(2)
  }
  mkdirSync(outDir, { recursive: true })
  for (const [from, to] of releaseCopies(dir, outDir)) {
    copyFileSync(from, to)
    console.log(`${from} -> ${to}`)
  }
  // a pull request's build has no key and stays unsigned
  const secret = process.env.TAURI_SIGNING_PRIVATE_KEY
  if (secret) {
    const key = readSecretKey(secret, process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '')
    const { version } = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    )
    for (const name of signUpdates(outDir, version, key)) console.log(`signed: ${name}`)
  } else console.log('No updater key: the update packages are not signed.')
}

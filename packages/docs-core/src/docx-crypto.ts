// SPDX-License-Identifier: Apache-2.0
// Password-encrypted Word files (MS-OFFCRYPTO ECMA-376 agile and standard
// encryption) for the Docs app and the CLI: WebCrypto for AES, @noble/hashes for the
// iterated password hash and the HMAC (docs/spec/docs-encrypted-files.md).
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { ENCRYPTED_PACKAGE } from '@gladoffice/platform/magic'
export { isEncryptedPackage } from '@gladoffice/platform/magic'
import * as CFB from 'cfb'
import { hmac } from '@noble/hashes/hmac.js'
import { sha1 } from '@noble/hashes/legacy.js'
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { inSlices } from '@gladoffice/platform/slices'
import { nextTask } from '@gladoffice/platform/yield-to-main'

type DocxCryptoFailure = 'wrong-password' | 'unsupported' | 'damaged'
export class DocxCryptoError extends Error {
  constructor(
    readonly reason: DocxCryptoFailure,
    message: string,
  ) {
    super(message)
    this.name = 'DocxCryptoError'
  }
  /** told, never offered for a bug report (`isInputError`); a damaged file is */
  get input(): boolean {
    return this.reason === 'unsupported'
  }
}

/** An opened encrypted document: its package, and how to encrypt a new one alike. */
export interface DecryptedDocx {
  plain: Uint8Array
  /** The package encrypted under the same password, in a copy of the source container. */
  encrypt(plain: Uint8Array): Promise<Uint8Array>
}

const SEGMENT = 4096
/**
 * Segments between two returns to the event loop, about 5 ms: Chromium answers WebCrypto calls in
 * a row within one task, 0.9 s at 40 MB.
 */
const SEGMENTS_A_TASK = 64
const NS_ENCRYPTION = 'http://schemas.microsoft.com/office/2006/encryption'
const NS_PASSWORD = 'http://schemas.microsoft.com/office/2006/keyEncryptor/password'
const NS_CERTIFICATE = 'http://schemas.microsoft.com/office/2006/keyEncryptor/certificate'
const BLOCK = {
  verifierInput: [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79],
  verifierValue: [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e],
  keyValue: [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6],
  integrityKey: [0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6],
  integrityValue: [0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33],
}
const HASHES = { SHA1: sha1, SHA256: sha256, SHA384: sha384, SHA512: sha512 }
type HashName = keyof typeof HASHES

const concat = (...parts: ArrayLike<number>[]) => {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
const le32 = (value: number) => new Uint8Array(new Uint32Array([value]).buffer)
const utf16 = (text: string) => {
  const units = new Uint16Array(text.length)
  for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i)
  return new Uint8Array(units.buffer)
}
/** Truncate, or pad with `fill` (0x36 for keys, MS-OFFCRYPTO 2.3.4.11). */
const resize = (bytes: Uint8Array, size: number, fill = 0x36) =>
  bytes.length >= size
    ? bytes.slice(0, size)
    : concat(bytes, new Uint8Array(size - bytes.length).fill(fill))
const padTo = (bytes: Uint8Array, block: number) =>
  bytes.length % block ? resize(bytes, bytes.length + block - (bytes.length % block), 0) : bytes
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index])
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size))
/** A Node Buffer as an array of its own bytes: its `slice` shares memory, which holds others too. */
const plainArray = (bytes: Uint8Array) =>
  new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer

async function aesKey(raw: Uint8Array): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey('raw', buffer(raw), 'AES-CBC', false, [
      'encrypt',
      'decrypt',
    ])
  } catch (error) {
    throw Object.assign(new DocxCryptoError('unsupported', 'This AES key size is unavailable.'), {
      cause: error,
    })
  }
}
/** AES-CBC without padding; `data` is a whole number of blocks. */
async function cbcEncrypt(key: CryptoKey, iv: Uint8Array, data: Uint8Array) {
  const out = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: buffer(iv) }, key, buffer(data))
  return new Uint8Array(out, 0, data.length)
}
/** WebCrypto insists on PKCS#7: append a block that decrypts to a full padding block. */
async function cbcDecrypt(key: CryptoKey, iv: Uint8Array, data: Uint8Array) {
  if (!data.length || data.length % 16) throw new DocxCryptoError('damaged', 'Bad cipher length.')
  const last = data.slice(-16)
  const pad = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-CBC', iv: buffer(last) }, key, new ArrayBuffer(0)),
  )
  const out = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: buffer(iv) },
    key,
    buffer(concat(data, pad)),
  )
  return new Uint8Array(out)
}
/** AES-ECB from one CBC pass: each block XORs back the previous ciphertext block. */
async function ecbDecrypt(key: CryptoKey, data: Uint8Array) {
  const out = await cbcDecrypt(key, new Uint8Array(16), data)
  for (let i = 16; i < out.length; i++) out[i] ^= data[i - 16]
  return out
}

function hashOf(name: string | null): (data: Uint8Array) => Uint8Array {
  if (name && Object.hasOwn(HASHES, name)) return HASHES[name as HashName]
  throw new DocxCryptoError('unsupported', `Unsupported hash ${name}.`)
}
/** H0 = H(salt + password), Hn = H(LE32(n - 1) + Hn-1) (MS-OFFCRYPTO 2.3.4.11). */
function iterate(
  hash: (data: Uint8Array) => Uint8Array,
  salt: Uint8Array,
  password: string | undefined,
  spin: number,
) {
  if (password === undefined) throw new DocxCryptoError('wrong-password', 'No password.')
  return inSlices(rounds(hash, salt, password, spin))
}
function* rounds(
  hash: (data: Uint8Array) => Uint8Array,
  salt: Uint8Array,
  password: string,
  spin: number,
): Generator<void, Uint8Array> {
  let h = hash(concat(salt, utf16(password)))
  const input = new Uint8Array(4 + h.length)
  const view = new DataView(input.buffer)
  for (let i = 0; i < spin; i++) {
    view.setUint32(0, i, true)
    input.set(h, 4)
    h = hash(input)
    if (i % 100 === 99) yield
  }
  return h
}

/** The HMAC of a whole package, a second's work at 40 MB: in slices. */
const packageMac = (...from: Parameters<typeof macSteps>) => inSlices(macSteps(...from))
function* macSteps(
  hash: Parameters<typeof hmac>[0],
  key: Uint8Array,
  pkg: Uint8Array,
): Generator<void, Uint8Array> {
  const mac = hmac.create(hash, key)
  for (let at = 0; at < pkg.length; at += 2 ** 16) {
    mac.update(pkg.subarray(at, at + 2 ** 16))
    yield
  }
  return mac.digest()
}

interface Streams {
  container: CFB.CFB$Container
  info: Uint8Array
  pkg: Uint8Array
}
/**
 * The encrypted package, and the compound file for cfb with nothing in the package's sectors:
 * cfb makes a stream number by number, which held the page for 1.6 s at 40 MB (MS-CFB 2.2-2.6).
 * Nothing for a small package or an odd file, which cfb then reads whole and judges.
 */
function takePackage(bytes: Uint8Array): { pkg: Uint8Array; rest: Uint8Array } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at: number) => view.getInt32(at, true)
  try {
    const sectorSize = 1 << view.getUint16(30, true)
    if (sectorSize !== 512 && sectorSize !== 4096) return undefined
    const perSector = sectorSize / 4
    const sectors = Math.ceil(bytes.length / sectorSize)
    const place = (sector: number) => (sector + 1) * sectorSize
    // the sectors of the allocation table: 109 in the header, more in sectors of their own
    const table = Array.from({ length: 109 }, (_, index) => word(76 + index * 4))
    for (let more = word(68); more >= 0 && table.length < sectors;)
      for (let index = 0; index < perSector; index++) {
        const value = word(place(more) + index * 4)
        if (index < perSector - 1) table.push(value)
        else more = value
      }
    const next = (sector: number) =>
      word(place(table[Math.floor(sector / perSector)]!) + (sector % perSector) * 4)
    const utf16le = new TextDecoder('utf-16le')
    let entry = 0
    for (
      let dir = word(48), left = sectors;
      dir >= 0 && left > 0 && !entry;
      dir = next(dir), left--
    )
      for (let at = place(dir); at < place(dir + 1); at += 128)
        if (utf16le.decode(bytes.subarray(at, at + 34)) === `${ENCRYPTED_PACKAGE}\0`) entry = at
    const size = entry && view.getUint32(entry + 120, true)
    if (size < 4096 || size > bytes.length) return undefined
    const pkg = new Uint8Array(size)
    const taken = new Uint8Array(sectors)
    // neighbouring sectors are copied at once: a file has 80 000 of them at 40 MB
    for (let at = 0, first = word(entry + 116); at < size;) {
      let last = first
      let end = at + sectorSize
      let following = -1
      for (taken[last] = 1; end < size; end += sectorSize) {
        following = next(last)
        if (following !== last + 1) break
        taken[++last] = 1
      }
      const part = bytes.subarray(place(first), place(first) + Math.min(end, size) - at)
      if (first < 0 || part.length < Math.min(end, size) - at) return undefined
      pkg.set(part, at)
      at = end
      first = following
    }
    const none = new Uint8Array()
    // all that cfb asks of an array
    const rest = {
      0: bytes[0],
      1: bytes[1],
      length: bytes.length,
      slice: (from: number, to?: number) =>
        taken[from / sectorSize - 1] ? none : bytes.slice(from, to),
    }
    return { pkg, rest: rest as unknown as Uint8Array }
  } catch {
    return undefined
  }
}

function readStreams(bytes: Uint8Array): Streams {
  const taken = takePackage(bytes)
  let container: CFB.CFB$Container
  try {
    container = CFB.read(taken?.rest ?? bytes, { type: 'array' })
  } catch (error) {
    throw Object.assign(new DocxCryptoError('damaged', 'The compound file cannot be read.'), {
      cause: error,
    })
  }
  const stream = (name: string) => {
    const entry = CFB.find(container, `/${name}`)
    return entry?.content ? new Uint8Array(entry.content as ArrayLike<number>) : null
  }
  const info = stream('EncryptionInfo')
  const pkg = taken?.pkg ?? stream(ENCRYPTED_PACKAGE)
  if (!info || !pkg) throw new DocxCryptoError('unsupported', 'No encrypted package.')
  return { container, info, pkg }
}

interface KeyData {
  saltSize: number
  blockSize: number
  keyBits: number
  hashSize: number
  hashAlgorithm: string
}
/** What re-encryption needs: no password, only the intermediate key and its encryptors. */
interface AgileProfile {
  keyData: KeyData
  secretKey: Uint8Array
  /** the `<keyEncryptors>` element, kept as written */
  keyEncryptors: string
}

const attr = (element: Element, name: string) => element.getAttribute(name)
const num = (element: Element, name: string) => {
  const value = Number(attr(element, name))
  if (!Number.isInteger(value) || value <= 0)
    throw new DocxCryptoError('unsupported', `Bad ${name}.`)
  return value
}
function keyDataOf(element: Element): KeyData {
  if (
    attr(element, 'cipherAlgorithm') !== 'AES' ||
    attr(element, 'cipherChaining') !== 'ChainingModeCBC'
  )
    throw new DocxCryptoError('unsupported', 'Only AES-CBC is supported.')
  return {
    saltSize: num(element, 'saltSize'),
    blockSize: num(element, 'blockSize'),
    keyBits: num(element, 'keyBits'),
    hashSize: num(element, 'hashSize'),
    hashAlgorithm: attr(element, 'hashAlgorithm') ?? '',
  }
}

/** The password key for one block key (MS-OFFCRYPTO 2.3.4.11). */
const passwordKey = (data: KeyData, h: Uint8Array, block: number[]) =>
  aesKey(resize(hashOf(data.hashAlgorithm)(concat(h, block)), data.keyBits / 8))
const blockIv = (data: KeyData, salt: Uint8Array, block: ArrayLike<number>) =>
  resize(hashOf(data.hashAlgorithm)(concat(salt, block)), data.blockSize)

async function decryptAgile(streams: Streams, password: string | undefined) {
  const xml = new TextDecoder().decode(streams.info.subarray(8))
  const doc = new DOMParser().parseFromString(trustedHtml(xml), 'application/xml')
  const keyDataNode = doc.getElementsByTagNameNS(NS_ENCRYPTION, 'keyData')[0]
  const integrity = doc.getElementsByTagNameNS(NS_ENCRYPTION, 'dataIntegrity')[0]
  const encryptors = doc.getElementsByTagNameNS(NS_ENCRYPTION, 'keyEncryptors')[0]
  const passwordNode = doc.getElementsByTagNameNS(NS_PASSWORD, 'encryptedKey')[0]
  if (!keyDataNode || !encryptors || !passwordNode)
    throw new DocxCryptoError('unsupported', 'No password key encryptor.')
  const keyData = keyDataOf(keyDataNode)
  const pw = keyDataOf(passwordNode)
  const hash = hashOf(pw.hashAlgorithm)
  const salt = fromBase64(attr(passwordNode, 'saltValue') ?? '')
  const iv = resize(salt, pw.blockSize)
  const h = await iterate(hash, salt, password, num(passwordNode, 'spinCount'))
  const input = await cbcDecrypt(
    await passwordKey(pw, h, BLOCK.verifierInput),
    iv,
    fromBase64(attr(passwordNode, 'encryptedVerifierHashInput') ?? ''),
  )
  const expected = await cbcDecrypt(
    await passwordKey(pw, h, BLOCK.verifierValue),
    iv,
    fromBase64(attr(passwordNode, 'encryptedVerifierHashValue') ?? ''),
  )
  if (!equal(hash(input.slice(0, pw.saltSize)), expected.slice(0, pw.hashSize)))
    throw new DocxCryptoError('wrong-password', 'The password is incorrect.')
  const secretKey = (
    await cbcDecrypt(
      await passwordKey(pw, h, BLOCK.keyValue),
      iv,
      fromBase64(attr(passwordNode, 'encryptedKeyValue') ?? ''),
    )
  ).slice(0, keyData.keyBits / 8)
  const key = await aesKey(secretKey)
  const keySalt = fromBase64(attr(keyDataNode, 'saltValue') ?? '')
  if (integrity) {
    const hmacKey = await cbcDecrypt(
      key,
      blockIv(keyData, keySalt, BLOCK.integrityKey),
      fromBase64(attr(integrity, 'encryptedHmacKey') ?? ''),
    )
    const hmacValue = await cbcDecrypt(
      key,
      blockIv(keyData, keySalt, BLOCK.integrityValue),
      fromBase64(attr(integrity, 'encryptedHmacValue') ?? ''),
    )
    const keyHash = hashOf(keyData.hashAlgorithm) as Parameters<typeof hmac>[0]
    const actual = await packageMac(keyHash, hmacKey.slice(0, keyData.hashSize), streams.pkg)
    if (!equal(actual, hmacValue.slice(0, keyData.hashSize)))
      throw new DocxCryptoError('damaged', 'The encrypted package fails its integrity check.')
  }
  const size = packageSize(streams.pkg)
  const parts: Uint8Array[] = []
  const body = streams.pkg.subarray(8)
  for (
    let offset = 0, index = 0;
    offset < body.length && offset < size;
    offset += SEGMENT, index++
  ) {
    if (index % SEGMENTS_A_TASK === SEGMENTS_A_TASK - 1) await nextTask()
    const segment = body.subarray(offset, Math.min(body.length, offset + SEGMENT))
    parts.push(await cbcDecrypt(key, blockIv(keyData, keySalt, le32(index)), padTo(segment, 16)))
  }
  const plain = concat(...parts).slice(0, size)
  const profile: AgileProfile = {
    keyData,
    secretKey,
    keyEncryptors: new XMLSerializer().serializeToString(encryptors),
  }
  return { plain, profile }
}

function packageSize(pkg: Uint8Array) {
  if (pkg.length < 8) throw new DocxCryptoError('damaged', 'The encrypted package is empty.')
  const view = new DataView(pkg.buffer, pkg.byteOffset, 8)
  const size = view.getUint32(0, true) + view.getUint32(4, true) * 2 ** 32
  if (size > pkg.length - 8) throw new DocxCryptoError('damaged', 'The encrypted package is cut.')
  return size
}

/** ECMA-376 standard encryption: AES-ECB with a SHA-1 key (MS-OFFCRYPTO 2.3.4.5-2.3.4.9). */
async function decryptStandard(streams: Streams, password: string | undefined) {
  const info = streams.info
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength)
  const headerSize = view.getUint32(8, true)
  const header = 12
  const algId = view.getUint32(header + 8, true)
  const algIdHash = view.getUint32(header + 12, true)
  const keyBits = view.getUint32(header + 16, true)
  if (![0x660e, 0x660f, 0x6610].includes(algId) || ![0, 0x8004].includes(algIdHash))
    throw new DocxCryptoError('unsupported', 'Only AES standard encryption is supported.')
  const verifier = header + headerSize
  const saltSize = view.getUint32(verifier, true)
  const salt = info.slice(verifier + 4, verifier + 4 + saltSize)
  const encryptedVerifier = info.slice(verifier + 4 + saltSize, verifier + 20 + saltSize)
  const encryptedHash = info.slice(verifier + 24 + saltSize, verifier + 56 + saltSize)
  const h = sha1(concat(await iterate(sha1, salt, password, 50000), le32(0)))
  const derive = (fill: number) =>
    sha1(
      concat(
        h.map((value) => value ^ fill),
        new Uint8Array(64 - h.length).fill(fill),
      ),
    )
  const key = await aesKey(concat(derive(0x36), derive(0x5c)).slice(0, keyBits / 8))
  const verifierPlain = await ecbDecrypt(key, encryptedVerifier)
  const hashPlain = await ecbDecrypt(key, encryptedHash)
  if (!equal(sha1(verifierPlain), hashPlain.slice(0, 20)))
    throw new DocxCryptoError('wrong-password', 'The password is incorrect.')
  const size = packageSize(streams.pkg)
  const body = streams.pkg.subarray(8)
  const plain = (await ecbDecrypt(key, body.subarray(0, body.length - (body.length % 16)))).slice(
    0,
    size,
  )
  return plain
}

/** A new agile password key encryptor (AES-256, SHA-512, 100 000 rounds) for `password`. */
async function newProfile(password: string): Promise<AgileProfile> {
  const keyData: KeyData = {
    saltSize: 16,
    blockSize: 16,
    keyBits: 256,
    hashSize: 64,
    hashAlgorithm: 'SHA512',
  }
  const salt = random(16)
  const spinCount = 100000
  const h = await iterate(sha512, salt, password, spinCount)
  const verifier = random(16)
  const secretKey = random(32)
  const field = async (block: number[], data: Uint8Array) =>
    toBase64(await cbcEncrypt(await passwordKey(keyData, h, block), salt, padTo(data, 16)))
  const keyEncryptors =
    `<keyEncryptors xmlns="${NS_ENCRYPTION}"><keyEncryptor uri="${NS_PASSWORD}">` +
    `<p:encryptedKey xmlns:p="${NS_PASSWORD}" spinCount="${spinCount}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${toBase64(salt)}" ` +
    `encryptedVerifierHashInput="${await field(BLOCK.verifierInput, verifier)}" ` +
    `encryptedVerifierHashValue="${await field(BLOCK.verifierValue, sha512(verifier))}" ` +
    `encryptedKeyValue="${await field(BLOCK.keyValue, secretKey)}"/></keyEncryptor></keyEncryptors>`
  return { keyData, secretKey, keyEncryptors }
}

/** Agile encryption of `plain` with a fresh package salt and HMAC (MS-OFFCRYPTO 2.3.4.14-15). */
async function encryptAgile(profile: AgileProfile, plain: Uint8Array) {
  const { keyData } = profile
  const key = await aesKey(profile.secretKey)
  const salt = random(keyData.saltSize)
  const size = new Uint8Array(8)
  new DataView(size.buffer).setUint32(0, plain.length % 2 ** 32, true)
  new DataView(size.buffer).setUint32(4, Math.floor(plain.length / 2 ** 32), true)
  const parts: Uint8Array[] = [size]
  for (let offset = 0, index = 0; offset < plain.length; offset += SEGMENT, index++) {
    if (index % SEGMENTS_A_TASK === SEGMENTS_A_TASK - 1) await nextTask()
    parts.push(
      await cbcEncrypt(
        key,
        blockIv(keyData, salt, le32(index)),
        padTo(plain.subarray(offset, offset + SEGMENT), keyData.blockSize),
      ),
    )
  }
  const pkg = concat(...parts)
  const hmacKey = random(keyData.hashSize)
  const keyHash = hashOf(keyData.hashAlgorithm) as Parameters<typeof hmac>[0]
  const hmacValue = await packageMac(keyHash, hmacKey, pkg)
  const sealed = async (block: number[], data: Uint8Array) =>
    toBase64(await cbcEncrypt(key, blockIv(keyData, salt, block), padTo(data, keyData.blockSize)))
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
    `<encryption xmlns="${NS_ENCRYPTION}" xmlns:p="${NS_PASSWORD}" xmlns:c="${NS_CERTIFICATE}">` +
    `<keyData saltSize="${keyData.saltSize}" blockSize="${keyData.blockSize}" keyBits="${keyData.keyBits}" hashSize="${keyData.hashSize}" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="${keyData.hashAlgorithm}" saltValue="${toBase64(salt)}"/>` +
    `<dataIntegrity encryptedHmacKey="${await sealed(BLOCK.integrityKey, hmacKey)}" encryptedHmacValue="${await sealed(BLOCK.integrityValue, hmacValue)}"/>` +
    profile.keyEncryptors.replace(/^<keyEncryptors[^>]*>/, '<keyEncryptors>') +
    '</encryption>'
  const info = concat([4, 0, 4, 0, 0x40, 0, 0, 0], new TextEncoder().encode(xml))
  return { info, pkg }
}

/**
 * `container` written with a new package. cfb writes a stream byte by byte, seconds at 40 MB:
 * it only gets the package's length, and the bytes are copied into the place it leaves.
 */
function writeContainer(container: CFB.CFB$Container, info: Uint8Array, pkg: Uint8Array) {
  const put = (name: string, content: { length: number }, size = content.length) => {
    const entry = CFB.find(container, `/${name}`)!
    entry.content = content as unknown as CFB.CFB$Blob
    entry.size = size
    return entry
  }
  const write = () => new Uint8Array(CFB.write(container, { type: 'array' }) as Uint8Array)
  put('EncryptionInfo', info)
  put(ENCRYPTED_PACKAGE, [])
  // the first write orders the entries and gives them their own sizes again
  write()
  // a stream below 4096 bytes lies among the small ones
  const small = pkg.length < 4096
  const entry = put(ENCRYPTED_PACKAGE, small ? pkg : { length: pkg.length }, small ? pkg.length : 0)
  const out = write()
  if (small) return out
  const view = new DataView(out.buffer)
  const sector = (index: number) => (index + 1) * 512
  const at = sector(entry.start)
  const end = at + Math.ceil(pkg.length / 512) * 512
  // the small streams follow the last large one: written too early when that is the package
  const root = container.FileIndex[0]!
  if (sector(root.start) === end) out.copyWithin(end, at, at + root.size)
  out.fill(0, at + pkg.length, end)
  out.set(pkg, at)
  const directory = sector(view.getUint32(48, true))
  view.setUint32(directory + container.FileIndex.indexOf(entry) * 128 + 120, pkg.length, true)
  return out
}

/**
 * The password to try before anybody is asked: Excel's own, of workbooks that open there
 * without a question (MS-OFFCRYPTO 2.4.2.3).
 */
export const unaskedPassword = (name: string): string | undefined =>
  /\.xl\w+$/i.test(name) ? 'VelvetSweatshop' : undefined

/** An encrypted `file` with the package inside, when it opens without a question. */
export async function openUnasked<T extends { name: string; bytes: Uint8Array }>(
  file: T,
): Promise<T | undefined> {
  const password = unaskedPassword(file.name)
  const opened = password && (await decryptDocx(file.bytes, password).catch(() => undefined))
  return opened ? { ...file, bytes: opened.plain } : undefined
}

/**
 * Decrypt an encrypted Word file. Throws DocxCryptoError: `wrong-password` (ask
 * again), `unsupported` (another scheme) or `damaged`. Without a password a file that has
 * one is `wrong-password`, so `unsupported` is known before anybody is asked.
 */
export async function decryptDocx(bytes: Uint8Array, password?: string): Promise<DecryptedDocx> {
  const streams = readStreams(plainArray(bytes))
  if (streams.info.length < 8) throw new DocxCryptoError('damaged', 'No encryption information.')
  const major = streams.info[0] | (streams.info[1] << 8)
  const minor = streams.info[2] | (streams.info[3] << 8)
  let plain: Uint8Array
  let profile: AgileProfile
  if (major === 4 && minor === 4) {
    ;({ plain, profile } = await decryptAgile(streams, password))
  } else if ([2, 3, 4].includes(major) && minor === 2) {
    plain = await decryptStandard(streams, password)
    // saved as agile, as Word 2013 and later do; the password is not kept
    profile = await newProfile(password!)
  } else throw new DocxCryptoError('unsupported', `Unsupported encryption ${major}.${minor}.`)
  return {
    plain,
    async encrypt(next) {
      const { info, pkg } = await encryptAgile(profile, plainArray(next))
      return writeContainer(streams.container, info, pkg)
    },
  }
}

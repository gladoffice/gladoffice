// SPDX-License-Identifier: Apache-2.0
/** PDF Standard security handler string writes (ISO 32000-1 §7.6 / 32000-2 R6).
 * Existing streams remain byte-identical. A key is authenticated before use.
 * Algorithm references: https://qpdf.readthedocs.io/en/stable/encryption.html
 * and https://github.com/pdfminer/pdfminer.six/blob/master/pdfminer/pdfdocument.py.
 */
import forge from 'node-forge';
import { get, type CanonicalPdf, type Value } from './compact';
import { PdfError } from '../errors';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';

const padding = forge.util.hexToBytes(
  '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
);
const fail = (): never => {
  throw new PdfError('SAVE', 'Cannot authenticate PDF encryption for the field update');
};
const hash = (data: string, algorithm: 'md5' | 'sha256' | 'sha384' | 'sha512' = 'md5') => {
  const md = forge.md[algorithm].create();
  md.update(data);
  return md.digest().getBytes();
};
const xor = (key: string, n: number) =>
  [...key].map((c) => String.fromCharCode(c.charCodeAt(0) ^ n)).join('');
const le = (n: number, count: number) =>
  Array.from({ length: count }, (_, i) => String.fromCharCode((n >>> (i * 8)) & 255)).join('');
const pad = (password: string) => (password + padding).slice(0, 32);
const rc4 = (key: string, input: string) => {
  const state = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + state[i]! + key.charCodeAt(i % key.length)) & 255;
    [state[i], state[j]] = [state[j]!, state[i]!];
  }
  let i = 0,
    j = 0,
    out = '';
  for (const ch of input) {
    i = (i + 1) & 255;
    j = (j + state[i]!) & 255;
    [state[i], state[j]] = [state[j]!, state[i]!];
    out += String.fromCharCode(ch.charCodeAt(0) ^ state[(state[i]! + state[j]!) & 255]!);
  }
  return out;
};
function aes(key: string, iv: string, input: string, decrypt = false, usePadding = false): string {
  const cipher = decrypt
    ? forge.cipher.createDecipher('AES-CBC', key)
    : forge.cipher.createCipher('AES-CBC', key);
  cipher.start({ iv });
  cipher.update(forge.util.createBuffer(input));
  if (!(cipher.finish as (pad?: () => boolean) => boolean)(usePadding ? undefined : () => true))
    fail();
  return cipher.output.getBytes();
}

/** Decode only a parsed PDF string token, including octal and line continuations. */
function stringBytes(value: Value | undefined): string {
  if (value?.kind !== 'atom') return fail();
  const raw = value.raw;
  if (raw[0] === '<') {
    let hex = raw.slice(1, -1).replace(/\s/g, '');
    if (hex.length % 2) hex += '0';
    return forge.util.hexToBytes(hex);
  }
  if (raw[0] !== '(') return fail();
  let out = '';
  for (let i = 1; i < raw.length - 1; i++) {
    let ch = raw[i]!;
    if (ch === '\\') {
      ch = raw[++i]!;
      if (/[0-7]/.test(ch)) {
        const octal = /^[0-7]{1,3}/.exec(raw.slice(i))![0];
        out += String.fromCharCode(parseInt(octal, 8) & 255);
        i += octal.length - 1;
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && raw[i + 1] === '\n') i++;
      } else
        out +=
          ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' } as Record<string, string>)[ch] ?? ch;
    } else if (ch === '\r') {
      out += '\n';
      if (raw[i + 1] === '\n') i++;
    } else out += ch;
  }
  return out;
}

export const isText = (value: Value): boolean => value.kind === 'atom' && /^[(<]/.test(value.raw);

const MARKS = { 'utf-16be': '\xfe\xff', 'utf-16le': '\xff\xfe', 'utf-8': '\xef\xbb\xbf' };
/** PDFDocEncoding from 0x80 to 0xa0, where it is not Latin-1. */
const PDF_DOC = '•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž\ufffd€';

/** An unencrypted text string: Unicode after its mark, else PDFDocEncoding. */
export function readText(value: Value): string {
  const bytes = stringBytes(value);
  for (const [encoding, mark] of Object.entries(MARKS))
    if (bytes.startsWith(mark)) return new TextDecoder(encoding).decode(fromLatin1(bytes));
  return bytes.replace(/[\x80-\xa0]/g, (c) => PDF_DOC[c.charCodeAt(0) - 128]!);
}

/** What `readText` reads as `text`, in an unencrypted file. */
export function textValue(text: string): Value {
  const bytes = /^[\0-\x7f\xa1-\xff]*$/.test(text) ? text : utf16(text);
  return { kind: 'atom', raw: `<${forge.util.bytesToHex(bytes)}>` };
}

function modernHash(password: string, salt: string, extra: string, revision: number): string {
  let key = hash(password + salt + extra, 'sha256');
  if (revision === 5) return key;
  let round = 0,
    last = 0;
  while (round < 64 || last > round - 32) {
    const encrypted = aes(key.slice(0, 16), key.slice(16, 32), (password + key + extra).repeat(64));
    const mod = [...encrypted.slice(0, 16)].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 3;
    key = hash(encrypted, (['sha256', 'sha384', 'sha512'] as const)[mod]!);
    last = encrypted.charCodeAt(encrypted.length - 1);
    round++;
    if (round > 288) fail();
  }
  return key.slice(0, 32);
}

const hexString = (bytes: string): Value => ({
  kind: 'atom',
  raw: `<${forge.util.bytesToHex(bytes)}>`,
});

export function stringEncryptor(
  pdf: CanonicalPdf,
  passwords: readonly string[],
): (text: string, num: number, gen: number) => Value {
  const encrypt = encryptor(pdf, passwords, 'StrF');
  return (text, num, gen) => hexString(encrypt(utf16(text), num, gen));
}

/** Parts of the unprotected PDF, encrypted for object `num` of the protected one to hold. */
export interface Mover {
  value(value: Value, num: number): Value;
  stream(bytes: Uint8Array, num: number): Uint8Array;
}

export function mover(pdf: CanonicalPdf, passwords: readonly string[]): Mover {
  if (!get(pdf.trailer, 'Encrypt')) return { value: (value) => value, stream: (bytes) => bytes };
  const encrypt = encryptor(pdf, passwords, 'StrF');
  const encryptStream = encryptor(pdf, passwords, 'StmF');
  const move = (value: Value, num: number): Value => {
    if (value.kind === 'array')
      return { kind: 'array', items: value.items.map((item) => move(item, num)) };
    if (value.kind === 'dict')
      return {
        kind: 'dict',
        pairs: value.pairs.map((pair) => ({ key: pair.key, value: move(pair.value, num) })),
      };
    return isText(value) ? hexString(encrypt(stringBytes(value), num, pdf.object(num).gen)) : value;
  };
  return {
    value: move,
    stream: (bytes, num) => fromLatin1(encryptStream(toLatin1(bytes), num, pdf.object(num).gen)),
  };
}

/** Encrypts the bytes of a string or stream for the object that holds it. */
function encryptor(
  pdf: CanonicalPdf,
  passwords: readonly string[],
  filterOf: 'StrF' | 'StmF',
): (bytes: string, num: number, gen: number) => string {
  const reference = get(pdf.trailer, 'Encrypt');
  const identity = (bytes: string) => bytes;
  if (!reference) return identity;
  const enc = reference.kind === 'ref' ? pdf.object(reference.num).value : reference;
  const atom = (key: string, fallback = '') => {
    const v = get(enc, key);
    return v?.kind === 'atom' ? v.raw : fallback;
  };
  if (atom('Filter') !== '/Standard') return fail();
  const revision = Number(atom('R'));
  if (![2, 3, 4, 5, 6].includes(revision)) return fail();
  let method = 'V2';
  if (Number(atom('V')) >= 4) {
    const filter = atom(filterOf, '/Identity').slice(1);
    if (filter === 'Identity') return identity;
    const cf = get(enc, 'CF');
    const named = cf && get(cf, filter);
    const cfm = named && get(named, 'CFM');
    if (cfm?.kind !== 'atom') return fail();
    method = cfm.raw.slice(1);
    if (method === 'None') return identity;
  }
  if (!['V2', 'AESV2', 'AESV3'].includes(method)) return fail();
  const o = stringBytes(get(enc, 'O')),
    u = stringBytes(get(enc, 'U'));
  let key: string | undefined;
  const candidates = [
    ...new Set(passwords.flatMap((password) => [password, password.normalize('NFKC')])),
  ];
  for (const password of candidates) {
    if (revision >= 5) {
      const p = forge.util.encodeUtf8(password).slice(0, 127);
      for (const owner of [false, true]) {
        const entry = owner ? o : u,
          extra = owner ? u.slice(0, 48) : '';
        if (
          entry.length < 48 ||
          modernHash(p, entry.slice(32, 40), extra, revision) !== entry.slice(0, 32)
        )
          continue;
        const wrappingKey = modernHash(p, entry.slice(40, 48), extra, revision);
        key = aes(wrappingKey, '\0'.repeat(16), stringBytes(get(enc, owner ? 'OE' : 'UE')), true);
        break;
      }
    } else {
      const length = revision === 2 ? 5 : Number(atom('Length', '40')) / 8;
      if (!Number.isInteger(length) || length < 5 || length > 16) return fail();
      const ids = get(pdf.trailer, 'ID');
      const id = ids?.kind === 'array' ? stringBytes(ids.items[0]) : fail();
      const derive = (p: string) => {
        let k = hash(
          pad(p) +
            o +
            le(Number(atom('P')), 4) +
            id +
            (revision >= 4 && atom('EncryptMetadata') === 'false' ? '\xff'.repeat(4) : ''),
        );
        if (revision >= 3) for (let i = 0; i < 50; i++) k = hash(k.slice(0, length));
        return k.slice(0, length);
      };
      const valid = (k: string) => {
        if (revision === 2) return rc4(k, padding) === u;
        let test = rc4(k, hash(padding + id));
        for (let i = 1; i < 20; i++) test = rc4(xor(k, i), test);
        return test === u.slice(0, 16);
      };
      for (const p of new Set([password, forge.util.encodeUtf8(password)])) {
        let candidate = derive(p);
        if (valid(candidate)) {
          key = candidate;
          break;
        }
        let ownerKey = hash(pad(p));
        if (revision >= 3) for (let i = 0; i < 50; i++) ownerKey = hash(ownerKey);
        ownerKey = ownerKey.slice(0, length);
        let recovered = o;
        if (revision === 2) recovered = rc4(ownerKey, recovered);
        else for (let i = 19; i >= 0; i--) recovered = rc4(xor(ownerKey, i), recovered);
        candidate = derive(recovered);
        if (valid(candidate)) {
          key = candidate;
          break;
        }
      }
    }
    if (key) break;
  }
  if (!key) return fail();
  const fileKey = key;
  return (plain, num, gen) => {
    const objectKey =
      method === 'AESV3'
        ? fileKey
        : hash(fileKey + le(num, 3) + le(gen, 2) + (method === 'AESV2' ? 'sAlT' : '')).slice(
            0,
            Math.min(fileKey.length + 5, 16),
          );
    if (method === 'V2') return rc4(objectKey, plain);
    const iv = forge.random.getBytesSync(16);
    return iv + aes(objectKey, iv, plain, false, true);
  };
}

function utf16(text: string): string {
  let out = '\xfe\xff';
  for (let i = 0; i < text.length; i++)
    out += String.fromCharCode(text.charCodeAt(i) >>> 8, text.charCodeAt(i) & 255);
  return out;
}

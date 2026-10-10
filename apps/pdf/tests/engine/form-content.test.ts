// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { decodeFormContent } from '@/engine/text/pdfdoc/formContent';
import { fromLatin1 } from '@/engine/text/pdfdoc/bytes';
import type { CanonicalPdf, Value } from '@/engine/pdfdoc/compact';

function decode(filter: string, stream: Uint8Array, settings?: Value): string {
  const value: Value = {
    kind: 'dict',
    pairs: [{ key: '/Filter', value: { kind: 'atom', raw: filter } }],
  };
  if (settings) value.pairs.push({ key: '/DecodeParms', value: settings });
  const object = { value, stream, gen: 0 };
  const pdf: CanonicalPdf = { trailer: value, numbers: [1], object: () => object };
  return decodeFormContent(pdf, object);
}
function codes(numbers: number[]): Uint8Array {
  const bits = numbers.map((number) => number.toString(2).padStart(9, '0')).join('');
  return Uint8Array.from({ length: Math.ceil(bits.length / 8) }, (_, i) =>
    parseInt(bits.slice(i * 8, i * 8 + 8).padEnd(8, '0'), 2),
  );
}
describe('bounded PDF Form content decoding', () => {
  it('decodes ASCIIHex whitespace and an odd final nibble', () => {
    expect(decode('/ASCIIHexDecode', fromLatin1('6\0 1 6\n2 7>'))).toBe('abp');
  });
  it('decodes ASCII85 zero groups and partial final tuples', () => {
    expect(decode('/ASCII85Decode', fromLatin1('z  @:E^~>'))).toBe('\0\0\0\0abc');
  });
  it('decodes RunLength literal and repeated sequences', () => {
    expect(decode('/RunLengthDecode', new Uint8Array([2, 97, 98, 99, 254, 100, 128]))).toBe(
      'abcddd',
    );
  });
  it('decodes the LZW next-code case and dictionary reset', () => {
    expect(decode('/LZWDecode', codes([256, 65, 258, 256, 66, 257]))).toBe('AAAB');
  });
  it.each([
    ['/ASCIIHexDecode', '6g>'],
    ['/ASCIIHexDecode', '61'],
    ['/ASCII85Decode', '!~>'],
    ['/ASCII85Decode', '!z~>'],
    ['/ASCII85Decode', 'uuuuu~>'],
    ['/ASCII85Decode', 'z'],
    ['/RunLengthDecode', String.fromCharCode(3, 97)],
  ])('rejects malformed or unterminated Form data: %s %s', (filter, input) => {
    expect(() => decode(filter, fromLatin1(input))).toThrow();
  });
  it('rejects a missing LZW EOD marker', () => {
    expect(() => decode('/LZWDecode', codes([256, 65]))).toThrow();
  });
  it('rejects an invalid LZW dictionary reference', () => {
    expect(() => decode('/LZWDecode', codes([256, 300, 257]))).toThrow();
  });
});

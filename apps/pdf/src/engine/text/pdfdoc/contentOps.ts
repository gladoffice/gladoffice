// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
/**
 * Minimal content-stream tokeniser.
 *
 * Just enough structure to find operators and their operands, treating
 * strings, dictionaries and arrays as opaque single tokens so a `(` inside a
 * text string can never be mistaken for syntax.
 */

const WHITESPACE = new Set([' ', '\t', '\r', '\n', '\f', '\0']);
const DELIMITER = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);

interface ContentToken {
  text: string;
  start: number;
  end: number;
}

export interface ContentOp {
  /** Operator name, e.g. `Tj`, `cm`, `sh`. */
  op: string;
  operands: string[];
  /** Byte offset of the first operand (or the operator when it has none). */
  start: number;
  /** Byte offset one past the operator. */
  end: number;
}

/**
 * Hand-scanned rather than regex-driven: PDF literal strings nest their
 * parentheses, which no regular expression can follow, and getting that
 * wrong turns the rest of a stream into nonsense.
 */
export function tokenize(content: string, strict = false): ContentToken[] {
  const out: ContentToken[] = [];
  let i = 0;
  let image = -1;
  const close: string[] = [];
  while (i < content.length) {
    const ch = content[i];
    if (WHITESPACE.has(ch)) {
      i += 1;
      continue;
    }
    const start = i;
    if (ch === '%') {
      while (i < content.length && content[i] !== '\n' && content[i] !== '\r') {
        i += 1;
      }
      continue;
    }
    if (ch === '(') {
      i += 1;
      let depth = 1;
      while (i < content.length && depth > 0) {
        const c = content[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '(') depth += 1;
        else if (c === ')') depth -= 1;
        i += 1;
      }
      if (strict && depth) throw new Error('Unclosed string');
    } else if (ch === '<' && content[i + 1] === '<') {
      i += 2;
    } else if (ch === '>' && content[i + 1] === '>') {
      i += 2;
    } else if (ch === '<') {
      const close = content.indexOf('>', i);
      if (strict && (close < 0 || /[^a-f0-9\s]/i.test(content.slice(i + 1, close))))
        throw new Error('Bad hex string');
      i = close < 0 ? content.length : close + 1;
    } else if (ch === '/') {
      i += 1;
      while (i < content.length && !WHITESPACE.has(content[i]) && !DELIMITER.has(content[i])) {
        i += 1;
      }
    } else if (DELIMITER.has(ch)) {
      i += 1;
    } else {
      while (i < content.length && !WHITESPACE.has(content[i]) && !DELIMITER.has(content[i])) {
        i += 1;
      }
    }
    const text = content.slice(start, i);
    if (strict) {
      if (text === '[' || text === '<<') close.push(text === '[' ? ']' : '>>');
      if ((text === ']' || text === '>>' || text === ')' || text === '>') && close.pop() !== text)
        throw new Error('Bad delimiter');
      if (text === 'EI' || (text === 'ID' && image < 0))
        throw new Error('Unexpected image delimiter');
      if (text === 'BI') image = out.length;
      if (text === 'ID') {
        // Raw pixels can themselves contain a space-delimited EI.
        const header = out.slice(image + 1).map((t) => t.text);
        const value = (key: string, short: string) => {
          const index = header.findIndex((t) => t === key || t === short);
          return index < 0 ? undefined : header[index + 1];
        };
        const cs = value('/ColorSpace', '/CS');
        const channels =
          cs === '/RGB' || cs === '/DeviceRGB' ? 3 : cs === '/CMYK' || cs === '/DeviceCMYK' ? 4 : 1;
        const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r /]|$)/g;
        end.lastIndex = i;
        if (!header.includes('/F') && !header.includes('/Filter')) {
          const row = Math.ceil(
            (Number(value('/Width', '/W')) *
              channels *
              Number(value('/BitsPerComponent', '/BPC') ?? 1)) /
              8,
          );
          end.lastIndex =
            i + (content.startsWith('\r\n', i) ? 2 : 1) + row * Number(value('/Height', '/H'));
        }
        if (!end.exec(content)) throw new Error('Missing EI');
        i = end.lastIndex;
        out.push({ text: 'EI', start: i - 2, end: i });
        image = -1;
        continue;
      }
    }
    out.push({ text, start, end: i });
  }
  if (strict && (close.length || image >= 0)) throw new Error('Incomplete content');
  return out;
}

const IS_OPERATOR = /^[A-Za-z'"][A-Za-z0-9*'"]*$/;
const NON_OPERATOR = new Set(['true', 'false', 'null', 'R']);

/** Group tokens into operator invocations. */
export function parseOps(content: string, strict = false): ContentOp[] {
  const tokens = tokenize(content, strict);
  const ops: ContentOp[] = [];
  let operands: string[] = [];
  let operandStart = -1;
  let inlineImage = false;
  for (const t of tokens) {
    // Inline images carry raw binary between ID and EI that must not be
    // lexed at all.
    if (inlineImage) {
      if (t.text !== 'EI') continue;
      inlineImage = false;
      ops.push({ op: 'EI', operands: [], start: t.start, end: t.end });
      operands = [];
      operandStart = -1;
      continue;
    }
    if (IS_OPERATOR.test(t.text) && !NON_OPERATOR.has(t.text)) {
      ops.push({
        op: t.text,
        operands,
        start: operandStart < 0 ? t.start : operandStart,
        end: t.end,
      });
      if (t.text === 'BI' || t.text === 'ID') inlineImage = true;
      operands = [];
      operandStart = -1;
      continue;
    }
    if (operandStart < 0) operandStart = t.start;
    operands.push(t.text);
  }
  if (strict && (operands.length || inlineImage)) throw new Error('Incomplete operator');
  return ops;
}

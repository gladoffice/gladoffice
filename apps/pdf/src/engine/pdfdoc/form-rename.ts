// SPDX-License-Identifier: Apache-2.0
/**
 * The scripts and form actions of fields that got another name (pdf-page-tools.md, Form
 * fields in added pages): what named the field by its old name names it by the new one.
 */
import { unzlibSync } from 'fflate';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { get, resolveValue, set, type CanonicalPdf, type Value } from './compact';
import { isText, readText, textValue } from './stringSecurity';

// comments are matched too, so a quote in one opens no string; a compared or assigned value is
// an answer, not a field
const LITERAL = /\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|(["'])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;

/** `names`: every field or group of the copy with its new name (its own when it kept it). */
export function renameInActions(
  pdf: CanonicalPdf,
  fields: Iterable<Value>,
  names: ReadonlyMap<string, string>,
): void {
  /** `name` itself, or the nearest group above it, where `names` has one. */
  const known = (name: string): string | undefined => {
    for (let end = name.length; end > 0; end = name.lastIndexOf('.', end - 1))
      if (names.has(name.slice(0, end))) return name.slice(0, end);
    return undefined;
  };
  const renamed = (name: string) => {
    const part = known(name);
    return part === undefined ? name : names.get(part)! + name.slice(part.length);
  };
  // a script also lists names in one string ("a, b"); other text stays as it is
  const script = (source: string) =>
    source.replace(LITERAL, (all: string, quote: string | undefined, inner: string, at: number) => {
      if (
        !quote ||
        /(?:[=!]=|\bvalue\s*=|\bcase|\+)\s*$/.test(source.slice(0, at)) ||
        /^\s*(?:\+|[=!]=)/.test(source.slice(at + all.length))
      )
        return all;
      const parts = inner.split(/(\s*,\s*)/);
      return parts.every((part, k) => k % 2 || known(part) !== undefined)
        ? quote + parts.map((part, k) => (k % 2 ? part : renamed(part))).join('') + quote
        : all;
    });
  const edited = (value: Value, edit: (text: string) => string) =>
    isText(value) ? textValue(edit(readText(value))) : value;
  const seen = new Set<Value>();
  const action = (value: Value | undefined): void => {
    const node = resolveValue(pdf, value);
    if (!node || seen.has(node)) return;
    seen.add(node);
    if (node.kind === 'array') return node.items.forEach(action);
    for (const key of ['Fields', 'T']) {
      const target = resolveValue(pdf, get(node, key));
      if (target?.kind === 'array') target.items = target.items.map((v) => edited(v, renamed));
      else if (target) set(node, key, edited(target, renamed));
    }
    const js = get(node, 'JS');
    const object = js?.kind === 'ref' ? pdf.object(js.num) : undefined;
    if (object?.stream) {
      const filter = get(object.value, 'Filter');
      if (filter && !(filter.kind === 'atom' && filter.raw === '/FlateDecode')) return;
      const code = toLatin1(filter ? unzlibSync(object.stream) : object.stream);
      object.stream = fromLatin1(script(code));
      set(object.value, 'Filter', undefined);
      set(object.value, 'Length', { kind: 'atom', raw: `${object.stream.length}` });
    } else if (js) set(node, 'JS', edited(object?.value ?? js, script));
    action(get(node, 'Next'));
  };
  for (const field of fields) {
    action(get(field, 'A'));
    const events = resolveValue(pdf, get(field, 'AA'));
    if (events?.kind === 'dict') events.pairs.forEach((event) => action(event.value));
  }
}

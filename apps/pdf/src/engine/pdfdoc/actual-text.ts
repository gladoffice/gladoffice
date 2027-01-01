// SPDX-License-Identifier: Apache-2.0
import { zlibSync } from 'fflate';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { parseOps, type ContentOp } from '../text/pdfdoc/contentOps';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import { get, resolveValue, set, type CanonicalPdf, type Value } from './compact';

const atom = (raw: string | number): Value => ({ kind: 'atom', raw: String(raw) });

/**
 * PDFium writes `BDC q … cm BT … ET Q EMC`. Poppler (Evince, Okular) places the words of an
 * /ActualText where the page stands at the EMC, and after that Q it stands at 0 0: all of them lay
 * on one another in its corner. The mark goes inside, round BT … ET.
 */
export function placeActualText(pdf: CanonicalPdf, page: number): void {
  // the contents of a protected file cannot be read here
  if (get(pdf.trailer, 'Encrypt') || !pdf.numbers.includes(page)) return;
  const held = get(pdf.object(page).value, 'Contents');
  const contents = resolveValue(pdf, held);
  for (const ref of contents?.kind === 'array' ? contents.items : [held]) {
    if (ref?.kind !== 'ref') continue;
    try {
      const object = pdf.object(ref.num);
      const source = decodeFormContent(pdf, object);
      if (!source.includes('/ActualText')) continue;
      const stream = zlibSync(fromLatin1(marksInside(source)));
      object.stream = stream;
      set(object.value, 'Filter', atom('/FlateDecode'));
      set(object.value, 'DecodeParms', undefined);
      set(object.value, 'Length', atom(stream.length));
    } catch {
      // content that cannot be read stays, and the save goes on to take out what was deleted
    }
  }
}

function marksInside(source: string): string {
  const ops = parseOps(source, true);
  const next = (from: number, wanted: RegExp) => {
    let i = from;
    while (i < ops.length && !wanted.test(ops[i]!.op)) i++;
    return i;
  };
  const text = ({ start, end }: Pick<ContentOp, 'start' | 'end'>) => source.slice(start, end);
  let out = '';
  let from = 0;
  ops.forEach((mark, i) => {
    if (mark.op !== 'BDC' || ops[i + 1]?.op !== 'q' || !text(mark).includes('/ActualText')) return;
    const begin = next(i, /^(BT|Q|EMC)$/);
    const end = next(begin, /^ET$/);
    if (ops[begin]?.op !== 'BT' || ops[end + 1]?.op !== 'Q' || ops[end + 2]?.op !== 'EMC') return;
    const { start } = ops[begin]!;
    out += source.slice(from, mark.start) + text({ start: ops[i + 1]!.start, end: start });
    out += `${text(mark)} ${text({ start, end: ops[end]!.end })} EMC Q`;
    from = ops[end + 2]!.end;
  });
  return out + source.slice(from);
}

// SPDX-License-Identifier: Apache-2.0
import { isLanguageTag } from '@gladoffice/gladformat/metadata';
import { jpegSegments, stripJpegMetadata } from '@gladoffice/ooxml-repair/jpeg';
import { zlibSync } from 'fflate';
import { PdfError, isPdfError } from '../errors';
import { concatBytes, fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { parseOps } from '../text/pdfdoc/contentOps';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import { get, name, resolveValue, resourcesOf, set, type EditablePdf, type Value } from './compact';
import { isText, readText } from './stringSecurity';

export const atom = (raw: string | number): Value => ({ kind: 'atom', raw: String(raw) });
export const dict = (): Extract<Value, { kind: 'dict' }> => ({ kind: 'dict', pairs: [] });
export const array = (items: Value[]): Value => ({ kind: 'array', items });
export const pairs = (v?: Value) => (v?.kind === 'dict' ? v.pairs : []);
export const items = (v?: Value) => (v?.kind === 'array' ? v.items : []);
export const raw = (v?: Value) => (v?.kind === 'atom' ? v.raw : '');
export function refuse(message: string): never {
  throw new PdfError('UNSUPPORTED', message);
}
export type Category =
  'properties' | 'comments' | 'attachments' | 'form-data' | 'scripts' | 'tags' | 'other';
export type Drop = (key: string, category?: Category) => void;

export function hiddenLayer(): never {
  refuse('Removing layers could reveal hidden content. Export the visible layers first.');
}
const subtypes = new Map(
  Object.entries({
    xobject: ['Form', 'Image'],
    font: ['Type0', 'Type1', 'MMType1', 'TrueType', 'Type3'],
    cid: ['CIDFontType0', 'CIDFontType2'],
  }),
);
const types = new Map(
  [...subtypes].flatMap(([group, kinds]) =>
    kinds.map((k) => [k, group === 'xobject' ? '/XObject' : '/Font'] as const),
  ),
);
function table(rule: string) {
  return new Map(rule.split(' ').map((entry) => entry.split(':') as [string, string]));
}
const binaryKeys = table('Filter:filters DecodeParms:params');
const simple =
  'BaseFont:name FirstChar:n LastChar:n Widths:n[] FontDescriptor:descriptor Encoding:encoding ToUnicode:cmap';
const cid =
  'BaseFont:name CIDSystemInfo:system FontDescriptor:descriptor DW:n W:widths DW2:n[] W2:widths';
const geometry = 'BBox:n[] Matrix:n[]';
// Each rule names the only accepted values at that position. A dash is rebuilt separately.
const rules: Record<string, string> = {
  catalog:
    'Pages:- Lang:language PageMode:mode PageLayout:layout Outlines:- Names:- Dests:- AcroForm:-',
  page: 'Parent:- Resources:- Contents:- Annots:- MediaBox:n[] CropBox:n[] Rotate:n BleedBox:n[] TrimBox:n[] ArtBox:n[] UserUnit:n Group:group',
  link: 'Subtype:name Rect:n[] Border:widths C:n[] BS:border QuadPoints:n[] H:name F:n AP:look A:- Dest:-',
  look: 'N:xobject',
  border: 'W:n S:name D:n[]',
  outline: 'Title:text C:n[] F:n Count:n Parent:- Prev:- Next:- First:- Last:- A:- Dest:-',
  group: 'S:name CS:space I:b K:b',
  Form: geometry + ' FormType:n Group:group Resources:-',
  Image:
    'Width:n Height:n ColorSpace:space BitsPerComponent:n Intent:name ImageMask:b Mask:mask Decode:n[] Interpolate:b SMask:Image SMaskInData:n Matte:n[]',
  Type1: simple,
  MMType1: simple,
  TrueType: simple,
  Type3:
    'Name:name FontBBox:n[] FontMatrix:n[] CharProcs:- Encoding:encoding FirstChar:n LastChar:n Widths:n[] FontDescriptor:descriptor Resources:- ToUnicode:cmap',
  Type0: 'BaseFont:name Encoding:cmap DescendantFonts:cid[] ToUnicode:cmap',
  CIDFontType0: cid,
  CIDFontType2: cid + ' CIDToGIDMap:map',
  encoding: 'BaseEncoding:name Differences:differences',
  descriptor:
    'FontName:name Flags:n FontBBox:n[] ItalicAngle:n Ascent:n Descent:n Leading:n CapHeight:n XHeight:n StemV:n StemH:n AvgWidth:n MaxWidth:n MissingWidth:n FontWeight:n FontStretch:name FontFile:program FontFile2:program FontFile3:program',
  program: 'Length1:n Length2:n Length3:n Subtype:name',
  cmap: 'CMapName:name CIDSystemInfo:system WMode:n UseCMap:cmap',
  system: 'Registry:text Ordering:text Supplement:n',
  icc: 'N:n Alternate:space Range:n[]',
  calibrated: 'WhitePoint:n[] BlackPoint:n[] Gamma:gamma Matrix:n[] Range:n[]',
  attributes: 'Subtype:name Colorants:colorants Process:process',
  process: 'ColorSpace:space Components:name[]',
  fn: 'FunctionType:n Domain:n[] Range:n[] Size:n[] BitsPerSample:n Order:n Encode:n[] Decode:n[] C0:n[] C1:n[] N:n Functions:fn[] Bounds:n[]',
  Pattern:
    geometry +
    ' PatternType:n PaintType:n TilingType:n XStep:n YStep:n Resources:- Shading:Shading ExtGState:ExtGState',
  Shading:
    'ShadingType:n ColorSpace:space Background:n[] BBox:n[] AntiAlias:b Domain:n[] Matrix:n[] Function:functions Coords:n[] Extend:b[] BitsPerCoordinate:n BitsPerComponent:n BitsPerFlag:n Decode:n[] VerticesPerRow:n',
  ExtGState:
    'LW:n LC:n LJ:n ML:n D:widths RI:name OP:b op:b OPM:n Font:fontSize BG:fn BG2:transfer UCR:fn UCR2:transfer TR:transfer TR2:transfer HT:halftone FL:n SM:n SA:b BM:filters SMask:soft CA:n ca:n AIS:b TK:b',
  halftone:
    'HalftoneType:n Frequency:n Angle:n SpotFunction:transfer AccurateScreens:b TransferFunction:transfer Width:n Height:n',
  soft: 'S:name G:Form BC:n[] TR:transfer',
  params:
    'Predictor:n Colors:n BitsPerComponent:n Columns:n EarlyChange:n K:n EndOfLine:b EncodedByteAlign:b Rows:n EndOfBlock:b BlackIs1:b DamagedRowsBeforeError:n JBIG2Globals:binary ColorTransform:n',
  binary: '',
  glyph: '',
  content: '',
};
const spaces: Record<string, string[]> = {
  Indexed: ['space', 'n', 'lookup'],
  Separation: ['name', 'space', 'fn'],
  DeviceN: ['name[]', 'space', 'fn', 'attributes'],
  ICCBased: ['icc'],
  Pattern: ['space'],
  CalGray: ['calibrated'],
  CalRGB: ['calibrated'],
  Lab: ['calibrated'],
};
const tables = new Map(Object.entries(rules).map(([kind, rule]) => [kind, table(rule)]));
const resourceKinds = table(
  'Font:font XObject:xobject ColorSpace:space Shading:Shading Pattern:Pattern ExtGState:ExtGState',
);
const ops = table(
  'Do:XObject Tf:Font gs:ExtGState sh:Shading CS:ColorSpace cs:ColorSpace SCN:Pattern scn:Pattern',
);
const scalars: Record<string, RegExp> = {
  n: /^[+-]?(?:\d+\.?\d*|\.\d+)$/,
  b: /^(true|false)$/,
  text: /^[(<]/,
  layout: /^\/(SinglePage|OneColumn|TwoColumnLeft|TwoColumnRight|TwoPageLeft|TwoPageRight)$/,
  mode: /^\/(UseNone|UseOutlines|UseThumbs|FullScreen|UseOC|UseAttachments)$/,
  soft: /^\/None$/,
  params: /^null$/,
  name: /^\//,
};

/** The picture and the segments its colours need, without anything an application added. */
function jpeg(bytes: Uint8Array) {
  const cut = stripJpegMetadata(bytes);
  const found = jpegSegments(cut);
  if (!found) refuse('Cannot read a JPEG picture. Export a readable PDF first.');
  const kept = found.list.filter(({ marker, start }) => {
    if (marker < 0xe0 || marker > 0xef) return true;
    const label = toLatin1(cut.subarray(start + 4, start + 16));
    return /^(JFIF|ICC_PROFILE|Adobe)/.test(label);
  });
  if (kept.length === found.list.length) return cut;
  return concatBytes([
    cut.subarray(0, 2),
    ...kept.map(({ start, end }) => cut.subarray(start, end)),
    cut.subarray(found.scan),
  ]);
}

function jp2(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4) !== 0x6a502020) return bytes;
  const kept: Uint8Array[] = [];
  for (let i = 0; i < bytes.length;) {
    let size = view.getUint32(i) || bytes.length - i;
    if (size === 1) size = Number(view.getBigUint64(i + 8));
    if (size < 8 || i + size > bytes.length) refuse('Cannot read the JPEG 2000 picture.');
    if (['jP  ', 'ftyp', 'jp2h', 'jp2c'].includes(toLatin1(bytes.subarray(i + 4, i + 8))))
      kept.push(bytes.subarray(i, i + size));
    i += size;
  }
  const out = concatBytes(kept);
  return out.length === bytes.length ? bytes : out;
}

export function drawingCopier(pdf: EditablePdf, drop: Drop) {
  const resolve = (v?: Value) => resolveValue(pdf, v);
  const cache = new Map<string, { value: Value; inherited: Uses }>();
  const resourceTables = new Map<
    Value,
    Map<string, { key: string; value: Value; kind: string; table: string; drawn: boolean }>
  >();
  type Uses = Set<string>;
  function fields(v: Value, kind: string, uses: Uses = new Set(), binary = false) {
    const out = dict();
    const keys = tables.get(kind)!;
    for (const { key, value } of pairs(v)) {
      const k = name(key);
      if (k === 'Type' || (k === 'Subtype' && types.has(kind))) continue;
      const drawing = ['Form', 'Pattern', 'glyph', 'content'].includes(kind);
      if ((k === 'Length' && (drawing || binary)) || (drawing && binaryKeys.has(k))) continue;
      const type = keys.get(k) ?? (binary ? binaryKeys.get(k) : undefined);
      if (type === '-') continue;
      const next = type && copy(value, type, uses);
      if (next) set(out, k, next);
      else drop(k);
    }
    return out;
  }

  function copy(input: Value, kind: string, uses: Uses): Value | undefined {
    const v = resolve(input);
    if (!v) return;
    const token = raw(v);
    const allowed = subtypes.get(kind);
    if (allowed) {
      kind = raw(resolve(get(v, 'Subtype'))).slice(1);
      if (!allowed.includes(kind)) return;
    }
    if (kind === 'mask') kind = v.kind === 'array' ? 'n[]' : 'Image';
    if (kind === 'lookup') kind = isText(v) ? 'text' : 'binary';
    if (kind === 'map') kind = token === '/Identity' ? 'name' : 'binary';
    if (kind === 'gamma') kind = v.kind === 'array' ? 'n[]' : 'n';
    if (kind === 'filters') kind = v.kind === 'array' ? 'name[]' : 'name';
    if (kind === 'params' && v.kind === 'array') kind = 'params[]';
    if (kind === 'functions' || kind === 'transfer')
      kind = v.kind === 'array' ? 'transfer[]' : token.startsWith('/') ? 'name' : 'fn';
    if (v.kind === 'atom') {
      if (kind === 'space' && token.startsWith('/')) uses.add('ColorSpace:' + name(token));
      if (['space', 'cmap', 'encoding', 'halftone'].includes(kind)) kind = 'name';
      if (kind === 'language' && isText(v) && isLanguageTag(readText(v))) return v;
      return scalars[kind]?.test(token) ? v : undefined;
    }
    if (v.kind === 'array') {
      const family = raw(resolve(v.items[0])).slice(1);
      const tuple =
        kind === 'space' && Object.hasOwn(spaces, family)
          ? ['name', ...spaces[family]]
          : kind === 'fontSize'
            ? ['font', 'n']
            : undefined;
      const element = kind.endsWith('[]') ? kind.slice(0, -2) : undefined;
      if (!tuple && !element && kind !== 'widths' && kind !== 'differences') return;
      const out: Value[] = [];
      for (const [i, item] of v.items.entries()) {
        let type = tuple?.[i] ?? element;
        if (kind === 'widths') type = resolve(item)?.kind === 'array' ? 'n[]' : 'n';
        if (kind === 'differences') type = raw(resolve(item)).startsWith('/') ? 'name' : 'n';
        const next = type && copy(item, type, uses);
        if (!next) return;
        out.push(next);
      }
      return array(out);
    }
    if (v.kind !== 'dict') return;
    if (kind === 'colorants') return named(v, 'space', uses);
    if (!tables.has(kind)) return;
    const id = input.kind === 'ref' ? kind + ':' + input.num : '';
    const cached = cache.get(id);
    if (cached) {
      for (const key of cached.inherited) uses.add(key);
      return cached.value;
    }
    const stream = input.kind === 'ref' ? pdf.object(input.num).stream : undefined;
    const drawing =
      kind === 'Form' ||
      kind === 'glyph' ||
      (kind === 'Pattern' && raw(resolve(get(v, 'PatternType'))) === '1');
    const binary = ['Image', 'icc', 'program', 'binary', 'cmap'].includes(kind);
    if (stream && !drawing && !binary && !['fn', 'Shading', 'halftone'].includes(kind)) return;
    if (!stream && binary) return;
    const resources = (drawing || kind === 'Type3') && resolve(get(v, 'Resources'));
    const local = new Set<string>();
    const out = dict();
    const result = id ? pdf.add(out) : out;
    // A shared form can draw a different picture of the same name on each page.
    const inherited: Uses = resources ? new Set() : local;
    if (id) cache.set(id, { value: result, inherited });
    const type = types.get(kind);
    if (type) {
      set(out, 'Type', atom(type));
      set(out, 'Subtype', atom('/' + kind));
    }
    if (kind === 'descriptor') set(out, 'Type', atom('/FontDescriptor'));
    out.pairs.push(...fields(v, kind, local, !!stream && !drawing).pairs);
    if (kind === 'Type3')
      set(out, 'CharProcs', named(resolve(get(v, 'CharProcs')), 'glyph', local));
    if (drawing && !stream) refuse('Cannot read a drawing stream.');
    if (stream && result.kind === 'ref') {
      let data = stream;
      if (drawing) data = content([input], local, out);
      else if (kind === 'Image') {
        const cleaned = picture(v, stream);
        if (cleaned !== stream) {
          drop('Picture metadata', 'properties');
          data = cleaned;
          for (const key of ['Filter', 'DecodeParms']) set(out, key, last(get(out, key)));
        }
      }
      pdf.object(result.num).stream = data;
      set(out, 'Length', atom(data.length));
    }
    // Viewers look on the page for a name that the form's own resources miss.
    if (resources) set(out, 'Resources', used(resources, local, inherited));
    for (const key of inherited) uses.add(key);
    return result;
  }

  const last = (v?: Value) => (v?.kind === 'array' ? v.items.at(-1) : v);
  /** The picture without its metadata and any wrapping filters, or `stream` when it has none. */
  function picture(v: Value, stream: Uint8Array) {
    const filter = resolve(get(v, 'Filter'));
    const codec = raw(resolve(last(filter)));
    if (!['/DCTDecode', '/DCT', '/JPXDecode'].includes(codec)) return stream;
    let data = stream;
    if (filter?.kind === 'array' && filter.items.length > 1) {
      const outer = dict();
      const parms = resolve(get(v, 'DecodeParms'));
      set(outer, 'Filter', array(filter.items.slice(0, -1)));
      if (parms?.kind === 'array') set(outer, 'DecodeParms', array(parms.items.slice(0, -1)));
      try {
        data = fromLatin1(decodeFormContent(pdf, { value: outer, stream, gen: 0 }));
      } catch {
        refuse('Cannot decode a picture. Export a readable PDF first.');
      }
    }
    const cleaned = codec === '/JPXDecode' ? jp2(data) : jpeg(data);
    return cleaned === data ? stream : cleaned;
  }
  function inlinePicture(inline: string) {
    const head = /^BI\b[\s\S]*?\sID\s/.exec(inline)?.[0] ?? '';
    const cs = /\/(?:CS|ColorSpace)\s*(\/[^\s/]+)/.exec(head);
    if (!/\/(?:DCT|DCTDecode)\b/.test(head)) return { inline, cs: cs?.[1] };
    if (
      /\/(?:A85|AHx|LZW|Fl|RL|ASCII85Decode|ASCIIHexDecode|LZWDecode|FlateDecode|RunLengthDecode)\b/.test(
        head,
      )
    )
      refuse('Cannot decode a picture. Export a readable PDF first.');
    const body = inline.slice(head.length, -3);
    const data = fromLatin1(body);
    const cleaned = jpeg(data);
    if (cleaned !== data) drop('Picture metadata', 'properties');
    return { inline: head + toLatin1(cleaned) + inline.slice(-3), cs: cs?.[1] };
  }

  function named(v: Value | undefined, kind: string, uses: Uses) {
    const out = dict();
    for (const { key, value } of pairs(v)) {
      const next = copy(value, kind, uses);
      if (next) out.pairs.push({ key, value: next });
      else drop(name(key));
    }
    return out;
  }
  // Pages often inherit one large table: it is read once, and an entry that no page draws counts once.
  function entriesOf(resources: Value) {
    let entries = resourceTables.get(resources);
    if (entries) return entries;
    resourceTables.set(resources, (entries = new Map()));
    for (const { key, value } of pairs(resources)) {
      const table = name(key),
        kind = resourceKinds.get(table);
      if (kind)
        for (const entry of pairs(resolve(value)))
          entries.set(table + ':' + name(entry.key), { ...entry, kind, table, drawn: false });
      else if (table !== 'ProcSet') drop(table);
    }
    return entries;
  }
  function used(resources: Value, uses: Uses, missing: Uses = new Set()) {
    const out = dict();
    const entries = entriesOf(resources);
    // Colours in DeviceGray, DeviceRGB and DeviceCMYK go through these without naming them.
    for (const k of ['DefaultGray', 'DefaultRGB', 'DefaultCMYK']) uses.add('ColorSpace:' + k);
    // A form without its own resources can name more of this same table.
    for (const id of uses) {
      const entry = entries.get(id);
      if (!entry) {
        missing.add(id);
        continue;
      }
      const next = copy(entry.value, entry.kind, uses);
      if (!next) {
        const source = resolve(entry.value);
        if (!source || raw(source) === 'null') continue;
        refuse('Cannot read something that a page draws. Export a readable PDF first.');
      }
      entry.drawn = true;
      if (!get(out, entry.table)) set(out, entry.table, dict());
      const table = get(out, entry.table);
      if (table?.kind === 'dict') table.pairs.push({ key: entry.key, value: next });
    }
    return out;
  }
  function reportUnused() {
    for (const entries of resourceTables.values())
      for (const entry of entries.values()) if (!entry.drawn) drop(name(entry.key), 'other');
  }

  function content(parts: Value[], uses: Uses, out: Value) {
    try {
      const source = parts
        .map((part) => {
          if (part.kind !== 'ref') throw new Error();
          return decodeFormContent(pdf, pdf.object(part.num));
        })
        .join('\n');
      const tokens: string[] = [];
      let start = 0;
      for (const { op, operands, start: at, end } of parseOps(source, true)) {
        if (op === 'BI') {
          start = at;
          continue;
        }
        if (op === 'EI') {
          const { inline, cs } = inlinePicture(source.slice(start, end));
          if (cs) uses.add('ColorSpace:' + name(cs));
          tokens.push(inline);
          continue;
        }
        if (/^(BMC|BDC|EMC|MP|DP)$/.test(op)) {
          if (
            op === 'BDC' &&
            operands[0] === '/OC' &&
            operands.some((t) => ['/AnyOff', '/AllOff', '/VE'].includes(t))
          )
            hiddenLayer();
          drop(op, 'tags');
          continue;
        }
        const table = ops.get(op);
        const key = op === 'Tf' ? operands[0] : operands.at(-1);
        if (table && key?.startsWith('/')) uses.add(table + ':' + name(key));
        for (const operand of operands) tokens.push(operand);
        tokens.push(op);
      }
      set(out, 'Filter', atom('/FlateDecode'));
      return zlibSync(fromLatin1(tokens.join(' ')));
    } catch (error) {
      if (isPdfError(error)) throw error;
      refuse('Cannot decode or parse a drawing. Export a readable PDF first.');
    }
  }
  function pageDrawing(page: Value, out: Value, uses: Uses) {
    const resources = resolve(resourcesOf(pdf, page));
    const ref = get(page, 'Contents'),
      parts = resolve(ref);
    if (ref && raw(parts) !== 'null') {
      const list = parts?.kind === 'array' ? parts.items : [ref];
      for (const part of list) fields(resolve(part)!, 'content');
      const stream = dict(),
        bytes = content(list, uses, stream);
      set(stream, 'Length', atom(bytes.length));
      set(out, 'Contents', pdf.add(stream, bytes));
    }
    if (resources) set(out, 'Resources', used(resources, uses));
  }
  return { fields, pageDrawing, reportUnused };
}

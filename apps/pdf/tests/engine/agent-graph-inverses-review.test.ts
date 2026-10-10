// SPDX-License-Identifier: Apache-2.0
// Independent review regressions for selective graph safety.
import { expect, it } from 'vitest';
import { AgentSnapshotWriter } from '@/engine/pdfdoc/agent-object-snapshots';
import {
  captureAgentGraphInverse,
  preflightAgentGraphInverse,
} from '@/engine/pdfdoc/agent-graph-inverses';
import { get, readCanonicalPdf, set, type CanonicalPdf, type Value } from '@/engine/pdfdoc/compact';

const atom = (raw: string): Value => ({ kind: 'atom', raw });
const ref = (num: number): Value => ({ kind: 'ref', num, gen: 0 });
const array = (...items: Value[]): Value => ({ kind: 'array', items });
const dict = (values: Record<string, Value>): Value => ({
  kind: 'dict',
  pairs: Object.entries(values).map(([key, value]) => ({ key: '/' + key, value })),
});
const save = (pdf: CanonicalPdf) => new AgentSnapshotWriter(pdf).save();
function document(values: Record<number, Value>): CanonicalPdf {
  const objects = new Map(
    Object.entries(values).map(([number, value]) => [Number(number), { value, gen: 0 }]),
  );
  return {
    trailer: dict({ Root: ref(1) }),
    numbers: [...objects.keys()],
    object(number) {
      const value = objects.get(number);
      if (!value) throw new Error(`Missing fixture object ${number}`);
      return value;
    },
  };
}
function notes() {
  const before = save(
    document({
      1: dict({ Type: atom('/Catalog'), Pages: ref(2) }),
      2: dict({ Type: atom('/Pages'), Kids: array(ref(3)), Count: atom('1') }),
      3: dict({
        Type: atom('/Page'),
        Parent: ref(2),
        MediaBox: array(atom('0'), atom('0'), atom('200'), atom('100')),
        Annots: ref(4),
      }),
      4: array(ref(10), ref(11), ref(12)),
      10: dict({
        Type: atom('/Annot'),
        Subtype: atom('/Text'),
        P: ref(3),
        Contents: atom('(Tool removed)'),
      }),
      11: dict({
        Type: atom('/Annot'),
        Subtype: atom('/Text'),
        P: ref(3),
        Contents: atom('(Manual target)'),
      }),
      12: dict({
        Type: atom('/Annot'),
        Subtype: atom('/Text'),
        P: ref(3),
        Contents: atom('(Survivor)'),
      }),
    }),
  );
  const afterPdf = readCanonicalPdf(before);
  afterPdf.object(4).value = array(ref(11), ref(12));
  const after = save(afterPdf);
  return { before, after, inverse: captureAgentGraphInverse(before, after) };
}

it('indirect annotation membership preserves a later edit to an unrelated survivor', () => {
  const f = notes(),
    current = readCanonicalPdf(f.after);
  set(current.object(11).value, 'Contents', atom('(Later manual edit)'));
  const exact = save(readCanonicalPdf(save(current)));
  const restored = readCanonicalPdf(save(preflightAgentGraphInverse(current, f.inverse)));
  expect(restored.object(4).value).toEqual(array(ref(10), ref(11), ref(12)));
  expect(get(restored.object(11).value, 'Contents')).toEqual(atom('(Later manual edit)'));
  expect(save(current)).toEqual(exact);
});

it('indirect annotation membership preserves a later deletion of an unrelated survivor', () => {
  const f = notes(),
    manual = readCanonicalPdf(f.after);
  manual.object(4).value = array(ref(12));
  const current = readCanonicalPdf(save(manual));
  expect(current.numbers).not.toContain(11);
  const restored = readCanonicalPdf(save(preflightAgentGraphInverse(current, f.inverse)));
  expect(restored.object(4).value).toEqual(array(ref(10), ref(12)));
  expect(restored.numbers).not.toContain(11);
});

it('an indirect shading Function array requires an exact acknowledged match', () => {
  const fn = (end: string) =>
    dict({
      FunctionType: atom('2'),
      Domain: array(atom('0'), atom('1')),
      C0: array(atom('0')),
      C1: array(atom(end)),
      N: atom('1'),
    });
  const before = save(
    document({
      1: dict({ Type: atom('/Catalog'), Pages: ref(2), KeptFunction: ref(12) }),
      2: dict({ Type: atom('/Pages'), Kids: array(ref(3)), Count: atom('1') }),
      3: dict({
        Type: atom('/Page'),
        Parent: ref(2),
        MediaBox: array(atom('0'), atom('0'), atom('200'), atom('100')),
        Resources: dict({ Shading: dict({ Gradient: ref(5) }) }),
      }),
      4: array(ref(10), ref(12), ref(13)),
      5: dict({
        ShadingType: atom('2'),
        ColorSpace: atom('/DeviceRGB'),
        Coords: array(atom('0'), atom('0'), atom('100'), atom('0')),
        Function: ref(4),
      }),
      10: fn('.1'),
      11: fn('.2'),
      12: fn('.3'),
      13: fn('.4'),
      14: fn('.5'),
    }),
  );
  const afterSource = readCanonicalPdf(before);
  const originalObject = afterSource.object;
  const after = save({
    ...afterSource,
    numbers: [...afterSource.numbers, 11],
    object: (n) =>
      n === 4
        ? { value: array(ref(11), ref(12), ref(13)), gen: 0 }
        : n === 11
          ? { value: fn('.2'), gen: 0 }
          : originalObject(n),
  });
  const currentSource = readCanonicalPdf(after),
    currentObject = currentSource.object;
  const current = readCanonicalPdf(
    save({
      ...currentSource,
      numbers: [...currentSource.numbers, 14],
      object: (n) =>
        n === 4
          ? { value: array(ref(11), ref(14), ref(13)), gen: 0 }
          : n === 14
            ? { value: fn('.5'), gen: 0 }
            : currentObject(n),
    }),
  );
  const inverse = captureAgentGraphInverse(before, after);
  // Membership merging would produce [14, 10, 13], swapping the red/green roles.
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow();
});

it('a later rename of a created nonterminal field conflicts before its subtree is removed', () => {
  const graph = document({
    1: dict({ Type: atom('/Catalog'), Pages: ref(2), AcroForm: ref(4) }),
    2: dict({ Type: atom('/Pages'), Kids: array(ref(3)), Count: atom('1') }),
    3: dict({
      Type: atom('/Page'),
      Parent: ref(2),
      MediaBox: array(atom('0'), atom('0'), atom('200'), atom('100')),
      Annots: array(ref(11)),
    }),
    4: dict({ Fields: array(ref(10)) }),
    10: dict({ T: atom('(Created group)'), Kids: array(ref(11)) }),
    11: dict({
      Type: atom('/Annot'),
      Subtype: atom('/Widget'),
      FT: atom('/Tx'),
      T: atom('(Child)'),
      V: atom('(Value)'),
      Parent: ref(10),
      P: ref(3),
      Rect: array(atom('10'), atom('10'), atom('80'), atom('30')),
    }),
  });
  const after = save(graph),
    baseline = readCanonicalPdf(after);
  set(baseline.object(4).value, 'Fields', array());
  set(baseline.object(3).value, 'Annots', array());
  const before = save(baseline),
    current = readCanonicalPdf(after);
  set(current.object(10).value, 'T', atom('(Manual rename)'));
  const inverse = captureAgentGraphInverse(before, after);
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow();
});

it('a later edit inside a created annotation appearance conflicts before removing that output', () => {
  const graph = document({
    1: dict({ Type: atom('/Catalog'), Pages: ref(2) }),
    2: dict({ Type: atom('/Pages'), Kids: array(ref(3)), Count: atom('1') }),
    3: dict({
      Type: atom('/Page'),
      Parent: ref(2),
      MediaBox: array(atom('0'), atom('0'), atom('200'), atom('100')),
      Annots: array(ref(10)),
    }),
    10: dict({
      Type: atom('/Annot'),
      Subtype: atom('/Stamp'),
      P: ref(3),
      Rect: array(atom('10'), atom('10'), atom('80'), atom('30')),
      AP: dict({ N: ref(20) }),
    }),
    20: dict({
      Type: atom('/XObject'),
      Subtype: atom('/Form'),
      BBox: array(atom('0'), atom('0'), atom('70'), atom('20')),
      Resources: dict({}),
    }),
  });
  const originalObject = graph.object;
  const after = save({
    ...graph,
    object: (n) =>
      n === 20
        ? { ...originalObject(n), stream: new TextEncoder().encode('1 0 0 rg 0 0 70 20 re f\n') }
        : originalObject(n),
  });
  const baseline = readCanonicalPdf(after);
  set(baseline.object(3).value, 'Annots', array());
  const before = save(baseline),
    current = readCanonicalPdf(after);
  current.object(20).stream = new TextEncoder().encode('0 0 1 rg 0 0 70 20 re f\n');
  const inverse = captureAgentGraphInverse(before, after);
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow();
});

function patchedResourceFixture() {
  const font = (name: string) =>
    dict({ Type: atom('/Font'), Subtype: atom('/Type1'), BaseFont: atom('/' + name) });
  const graph = document({
    1: dict({ Type: atom('/Catalog'), Pages: ref(2) }),
    2: dict({ Type: atom('/Pages'), Kids: array(ref(3)), Count: atom('1') }),
    3: dict({
      Type: atom('/Page'),
      Parent: ref(2),
      MediaBox: array(atom('0'), atom('0'), atom('200'), atom('100')),
      Annots: array(ref(10)),
      Resources: ref(30),
    }),
    10: dict({
      Type: atom('/Annot'),
      Subtype: atom('/Stamp'),
      P: ref(3),
      Rect: array(atom('10'), atom('10'), atom('80'), atom('30')),
      AP: dict({ N: ref(20) }),
    }),
    20: dict({
      Type: atom('/XObject'),
      Subtype: atom('/Form'),
      BBox: array(atom('0'), atom('0'), atom('70'), atom('20')),
      Resources: ref(30),
    }),
    30: dict({ Font: dict({ F1: ref(40) }) }),
    40: font('Helvetica'),
  });
  const sourceObject = graph.object;
  const before = save({
    ...graph,
    object: (n) =>
      n === 20
        ? {
            ...sourceObject(n),
            stream: new TextEncoder().encode('BT /F1 12 Tf (Original) Tj ET\n'),
          }
        : sourceObject(n),
  });
  const afterSource = readCanonicalPdf(before);
  set(afterSource.object(3).value, 'Annots', array());
  set(afterSource.object(30).value, 'Font', dict({ F1: ref(40), F2: ref(41) }));
  const afterObject = afterSource.object;
  const after = save({
    ...afterSource,
    numbers: [...afterSource.numbers, 41],
    object: (n) => (n === 41 ? { value: font('Times-Roman'), gen: 0 } : afterObject(n)),
  });
  return { before, after, inverse: captureAgentGraphInverse(before, after) };
}

it('a patched resource container still checks unchanged dependencies used by restored appearances', () => {
  const { after, inverse } = patchedResourceFixture(),
    current = readCanonicalPdf(after);
  set(current.object(40).value, 'BaseFont', atom('/Courier'));
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow();
});

it('a patched resource container still rejects rebound original font names', () => {
  const { after, inverse } = patchedResourceFixture(),
    current = readCanonicalPdf(after);
  set(get(current.object(30).value, 'Font')!, 'F1', ref(41));
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow();
});

it('a patched resource container reinstates pruned original names beside the inverse patch', () => {
  const { after, inverse } = patchedResourceFixture(),
    current = readCanonicalPdf(after);
  set(get(current.object(30).value, 'Font')!, 'F1', undefined);
  const restored = preflightAgentGraphInverse(current, inverse);
  expect(get(get(restored.object(30).value, 'Font')!, 'F1')).toEqual(ref(40));
  expect(get(get(restored.object(30).value, 'Font')!, 'F2')).toBeUndefined();
  expect(readCanonicalPdf(save(restored)).numbers).toContain(40);
});

it('a patched resource merge preserves later names and leaves the input graph untouched', () => {
  const { after, inverse } = patchedResourceFixture(),
    current = readCanonicalPdf(after);
  set(get(current.object(30).value, 'Font')!, 'F1', undefined);
  set(get(current.object(30).value, 'Font')!, 'LaterFont', ref(41));
  const restored = preflightAgentGraphInverse(current, inverse),
    reopened = readCanonicalPdf(save(restored));
  expect(get(get(reopened.object(30).value, 'Font')!, 'F1')).toEqual(ref(40));
  expect(get(get(reopened.object(30).value, 'Font')!, 'LaterFont')).toEqual(ref(41));
  expect(get(get(reopened.object(30).value, 'Font')!, 'F2')).toBeUndefined();
  expect(get(get(current.object(30).value, 'Font')!, 'F1')).toBeUndefined();
  expect(get(get(current.object(30).value, 'Font')!, 'F2')).toEqual(ref(41));
});

it.each([false, true])(
  'a patched font dependency validates its unchanged properties (manual edit: %s)',
  (edited) => {
    const { before, after } = patchedResourceFixture(),
      changed = readCanonicalPdf(after);
    set(changed.object(40).value, 'Encoding', atom('/WinAnsiEncoding'));
    const acknowledged = save(changed),
      inverse = captureAgentGraphInverse(before, acknowledged),
      current = readCanonicalPdf(acknowledged);
    if (edited) {
      set(current.object(40).value, 'BaseFont', atom('/Courier'));
      expect(() => preflightAgentGraphInverse(current, inverse)).toThrow();
      expect(get(current.object(40).value, 'Encoding')).toEqual(atom('/WinAnsiEncoding'));
    } else {
      const restored = readCanonicalPdf(save(preflightAgentGraphInverse(current, inverse)));
      expect(get(restored.object(40).value, 'Encoding')).toBeUndefined();
      expect(get(restored.object(40).value, 'BaseFont')).toEqual(atom('/Helvetica'));
    }
  },
);

// SPDX-License-Identifier: Apache-2.0
import { AgentSnapshotWriter, geometryConflict } from './agent-object-snapshots';
import { get, readCanonicalPdf, set, type CanonicalPdf, type Value } from './compact';

type ObjectData = ReturnType<CanonicalPdf['object']>;
export interface AgentGraphInverseOptions {
  ignoreObjects?: number[];
  ignoreKeys?: { objectNumber: number; key: string }[];
  restoreObjects?: number[];
}
/** Serialized evidence only. Preflight rebases its narrow delta onto current state. */
export interface AgentGraphInverse {
  version: 1;
  before: Uint8Array;
  after: Uint8Array;
  options: AgentGraphInverseOptions;
}
const clone = <T>(value: T): T => structuredClone(value);
function fail(message = 'The PDF object graph changed'): never {
  return geometryConflict(message);
}
const name = (key: string) =>
  key
    .replace(/^\//, '')
    .replace(/#([\da-f]{2})/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16)));
const nullObject = (o: ObjectData | undefined) =>
  !o || (o.value.kind === 'atom' && o.value.raw === 'null');
const objectSets = new WeakMap<CanonicalPdf, Set<number>>();
const objectAt = (pdf: CanonicalPdf, n: number): ObjectData | undefined => {
  let numbers = objectSets.get(pdf);
  if (!numbers) {
    numbers = new Set(pdf.numbers);
    objectSets.set(pdf, numbers);
  }
  return numbers.has(n) ? pdf.object(n) : undefined;
};

class Budget {
  nodes = 0;
  value(value: Value | undefined, depth = 0): string {
    if (++this.nodes > 500_000 || depth > 100)
      fail('PDF graph inverse exceeds its resource budget');
    if (!value) return 'absent';
    if (value.kind === 'atom') return JSON.stringify(value.raw);
    if (value.kind === 'ref') return `${value.num}:${value.gen}R`;
    if (value.kind === 'array')
      return `[${value.items.map((v) => this.value(v, depth + 1)).join(',')}]`;
    const keys = value.pairs.map((p) => name(p.key));
    if (new Set(keys).size !== keys.length) fail('Ambiguous duplicate PDF dictionary keys');
    return `{${value.pairs
      .map((p) => [name(p.key), this.value(p.value, depth + 1)])
      .sort(([a], [b]) => a.localeCompare(b))
      .map((p) => JSON.stringify(p))
      .join(',')}}`;
  }
}
function bytesEqual(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  return a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
}
function validate(pdf: CanonicalPdf): void {
  if (pdf.numbers.length > 10_000 || get(pdf.trailer, 'Encrypt'))
    fail('Unsupported protected or oversized PDF graph inverse');
  const budget = new Budget();
  let streamBytes = 0;
  budget.value(pdf.trailer);
  for (const n of pdf.numbers) {
    const o = pdf.object(n);
    budget.value(o.value);
    streamBytes += o.stream?.length ?? 0;
    if (streamBytes > 64 * 1024 * 1024) fail('PDF graph streams exceed their budget');
    if (get(o.value, 'ByteRange')) fail('Signed PDF graph inverses are unsupported');
  }
}
export function captureAgentGraphInverse(
  beforeBytes: Uint8Array,
  afterBytes: Uint8Array,
  options: AgentGraphInverseOptions = {},
): AgentGraphInverse {
  if (beforeBytes.length > 32 * 1024 * 1024 || afterBytes.length > 32 * 1024 * 1024)
    fail('PDF graph receipt exceeds its resource budget');
  const before = readCanonicalPdf(beforeBytes),
    after = readCanonicalPdf(afterBytes);
  validate(before);
  validate(after);
  return {
    version: 1,
    before: beforeBytes.slice(),
    after: afterBytes.slice(),
    options: clone(options),
  };
}
/** Keep native allocation above retired identities without retaining redacted data. */
export function reserveAgentGraphIdentities(
  beforeBytes: Uint8Array,
  afterBytes: Uint8Array,
): Uint8Array {
  if (beforeBytes.length > 32 * 1024 * 1024 || afterBytes.length > 32 * 1024 * 1024)
    fail('PDF graph reservation exceeds its budget');
  const before = readCanonicalPdf(beforeBytes),
    after = readCanonicalPdf(afterBytes);
  validate(before);
  validate(after);
  const root = get(after.trailer, 'Root');
  if (root?.kind !== 'ref') fail();
  const existing = get(after.object(root.num).value, 'GladOfficeAgentGraphReservation');
  if (existing) {
    if (existing.kind !== 'ref') fail('Ambiguous PDF identity reservation');
    const value = after.object(existing.num).value,
      type = get(value, 'Type'),
      version = get(value, 'Version');
    if (
      value.kind !== 'dict' ||
      value.pairs.length !== 2 ||
      type?.kind !== 'atom' ||
      type.raw !== '/GladOfficeAgentGraphReservation' ||
      version?.kind !== 'atom' ||
      version.raw !== '1'
    )
      fail('Ambiguous PDF identity reservation');
  }
  const number = Math.max(...before.numbers, ...after.numbers) + 1;
  const rootObject = clone(after.object(root.num));
  set(rootObject.value, 'GladOfficeAgentGraphReservation', { kind: 'ref', num: number, gen: 0 });
  const reservation: ObjectData = {
    gen: 0,
    value: {
      kind: 'dict',
      pairs: [
        { key: '/Type', value: { kind: 'atom', raw: '/GladOfficeAgentGraphReservation' } },
        { key: '/Version', value: { kind: 'atom', raw: '1' } },
      ],
    },
  };
  const overlay: CanonicalPdf = {
    trailer: clone(after.trailer),
    numbers: [...after.numbers, number],
    object: (n) => (n === number ? reservation : n === root.num ? rootObject : after.object(n)),
  };
  return new AgentSnapshotWriter(overlay).save();
}
function refItems(value: Value | undefined): Extract<Value, { kind: 'ref' }>[] | undefined {
  if (!value) return [];
  if (value.kind !== 'array' || value.items.some((v) => v.kind !== 'ref')) return undefined;
  const items = value.items as Extract<Value, { kind: 'ref' }>[];
  if (items.length > 10_000) fail('PDF membership exceeds its budget');
  if (new Set(items.map((v) => `${v.num}:${v.gen}`)).size !== items.length)
    fail('Duplicate PDF membership identity');
  return items;
}
const membershipKeys = new Set(['Annots', 'Kids', 'Fields', 'CO']);
function restoreMembership(
  before: Value | undefined,
  after: Value | undefined,
  current: Value | undefined,
): Value | undefined {
  const b = refItems(before),
    a = refItems(after),
    c = refItems(current);
  if (!b || !a || !c) fail('The PDF membership layout changed');
  type Ref = Extract<Value, { kind: 'ref' }>;
  const key = (v: Ref) => `${v.num}:${v.gen}`;
  const bk = new Set(b.map(key)),
    ak = new Set(a.map(key)),
    ck = new Set(c.map(key));
  const actual = c.filter((v) => ak.has(key(v))).map(key),
    expected = a.filter((v) => ck.has(key(v))).map(key);
  if (
    actual.length !== expected.length ||
    actual.some((v, i) => v !== expected[i]) ||
    a.some((v) => !bk.has(key(v)) && !ck.has(key(v))) ||
    b.some((v) => !ak.has(key(v)) && ck.has(key(v)))
  )
    fail('The PDF membership anchors changed');
  interface Node {
    value?: Ref;
    previous?: Node;
    next?: Node;
  }
  const head: Node = {},
    nodes = new Map<string, Node>();
  let tail = head;
  for (const value of c)
    if (!ak.has(key(value)) || bk.has(key(value))) {
      const node: Node = { value, previous: tail };
      tail.next = node;
      tail = node;
      nodes.set(key(value), node);
    }
  const following: (Node | undefined)[] = new Array(b.length);
  let next: Node | undefined;
  for (let i = b.length - 1; i >= 0; i--) {
    following[i] = next;
    const node = nodes.get(key(b[i]));
    if (node) next = node;
  }
  let previous: Node | undefined;
  for (let i = 0; i < b.length; i++) {
    const value = b[i],
      existing = nodes.get(key(value));
    if (existing) {
      previous = existing;
      continue;
    }
    if (ak.has(key(value))) continue; // A later manual deletion stays deleted.
    const anchor = following[i],
      left = anchor ? anchor.previous! : (previous ?? head);
    const node: Node = { value, previous: left, next: left.next };
    if (left.next) left.next.previous = node;
    left.next = node;
    nodes.set(key(value), node);
    previous = node;
  }
  const result: Ref[] = [];
  for (let node = head.next; node; node = node.next) result.push(node.value!);
  return result.length || before ? { kind: 'array', items: clone(result) } : undefined;
}
/** Only arrays exclusively referenced through membership keys may rebase. */
function indirectMembershipArrays(pdfs: CanonicalPdf[]): Set<number> {
  const candidates = new Map<number, boolean>();
  for (const pdf of pdfs) {
    const visit = (value: Value, key?: string): void => {
      if (value.kind === 'ref') {
        if (objectAt(pdf, value.num)?.value.kind === 'array')
          candidates.set(
            value.num,
            (candidates.get(value.num) ?? true) && !!key && membershipKeys.has(key),
          );
      } else if (value.kind === 'array') value.items.forEach((v) => visit(v));
      else if (value.kind === 'dict') value.pairs.forEach((p) => visit(p.value, name(p.key)));
    };
    visit(pdf.trailer);
    for (const number of pdf.numbers) visit(pdf.object(number).value);
  }
  return new Set([...candidates].filter(([, membership]) => membership).map(([number]) => number));
}
interface Patch {
  number: number;
  key?: string;
  before?: Value;
  after?: Value;
  whole?: ObjectData;
}
const boundary = (value: Value) => {
  const type = get(value, 'Type');
  return type?.kind === 'atom' && ['/Page', '/Pages', '/Catalog'].includes(type.raw);
};
const annotationSubtypes = new Set([
  '/Text',
  '/Link',
  '/FreeText',
  '/Line',
  '/Square',
  '/Circle',
  '/Polygon',
  '/PolyLine',
  '/Highlight',
  '/Underline',
  '/Squiggly',
  '/StrikeOut',
  '/Stamp',
  '/Caret',
  '/Ink',
  '/Popup',
  '/FileAttachment',
  '/Sound',
  '/Movie',
  '/Widget',
  '/Screen',
  '/PrinterMark',
  '/TrapNet',
  '/Watermark',
  '/3D',
  '/Redact',
]);
const structural = (value: Value) => {
  const type = get(value, 'Type'),
    subtype = get(value, 'Subtype');
  return (
    !!get(value, 'FT') ||
    boundary(value) ||
    (type?.kind === 'atom' && type.raw === '/Annot') ||
    (subtype?.kind === 'atom' && annotationSubtypes.has(subtype.raw))
  );
};

/** Nonterminal fields need not have their own FT, Type or Subtype. */
function fieldHierarchyNumbers(pdf: CanonicalPdf): Set<number> {
  const result = new Set<number>();
  const resolve = (value: Value | undefined): Value | undefined => {
    const seen = new Set<number>();
    while (value?.kind === 'ref') {
      if (seen.has(value.num) || seen.size >= 100) fail('Cyclic PDF field container');
      seen.add(value.num);
      const object = objectAt(pdf, value.num);
      if (!object || object.gen !== value.gen) fail('Missing PDF field container');
      value = object.value;
    }
    return value;
  };
  const catalog = resolve(get(pdf.trailer, 'Root'));
  if (!catalog) return result;
  const formRef = get(catalog, 'AcroForm'),
    form = resolve(formRef);
  if (!form) return result;
  if (formRef?.kind === 'ref') result.add(formRef.num);
  const visit = (value: Value | undefined, depth = 0): void => {
    if (depth > 100) fail('PDF field hierarchy exceeds its budget');
    const list = resolve(value);
    if (!list) return;
    if (list.kind !== 'array') fail('Unsupported PDF field membership');
    for (const item of list.items) {
      if (item.kind !== 'ref') fail('Unsupported direct PDF field');
      if (result.has(item.num)) continue;
      if (result.size >= 10_000) fail('PDF field hierarchy exceeds its budget');
      result.add(item.num);
      const field = objectAt(pdf, item.num);
      if (!field || field.gen !== item.gen || field.value.kind !== 'dict')
        fail('Missing PDF field');
      visit(get(field.value, 'Kids'), depth + 1);
    }
  };
  visit(get(form, 'Fields'));
  return result;
}
/** All conflict checks finish on detached copies before the caller can save/adopt. */
export function preflightAgentGraphInverse(
  current: CanonicalPdf,
  inverse: AgentGraphInverse,
): CanonicalPdf {
  if (
    inverse.version !== 1 ||
    inverse.before.length > 32 * 1024 * 1024 ||
    inverse.after.length > 32 * 1024 * 1024
  )
    fail('Unsupported PDF graph receipt');
  const before = readCanonicalPdf(inverse.before),
    after = readCanonicalPdf(inverse.after);
  validate(before);
  validate(after);
  validate(current);
  const budget = new Budget(),
    equal = (a: Value | undefined, b: Value | undefined) => budget.value(a) === budget.value(b);
  const ignored = new Set(inverse.options.ignoreObjects),
    overrides = new Map<number, ObjectData>();
  const ignoredKey = (n: number, k: string) =>
    k === 'GladOfficeAgentGraphReservation' ||
    inverse.options.ignoreKeys?.some((p) => p.objectNumber === n && p.key === k);
  const patches: Patch[] = [];
  for (const n of before.numbers) {
    if (ignored.has(n)) continue;
    const b = before.object(n),
      a = objectAt(after, n);
    if (nullObject(a)) continue; // Rehydrate only nodes referenced by an actual restored delta.
    if (b.gen !== a!.gen) fail('PDF object generation changed');
    if (equal(b.value, a!.value) && bytesEqual(b.stream, a!.stream)) continue;
    if (b.value.kind === 'dict' && a!.value.kind === 'dict' && bytesEqual(b.stream, a!.stream)) {
      const keys = new Set(
        [...b.value.pairs, ...(a!.value as Extract<Value, { kind: 'dict' }>).pairs].map((p) =>
          name(p.key),
        ),
      );
      for (const key of keys)
        if (!ignoredKey(n, key) && !equal(get(b.value, key), get(a!.value, key)))
          patches.push({ number: n, key, before: get(b.value, key), after: get(a!.value, key) });
    } else patches.push({ number: n, before: b.value, after: a!.value, whole: b });
  }
  const restoredValues: Value[] = [],
    discardedValues: Value[] = [];
  const membershipArrays = indirectMembershipArrays([before, after, current]);
  const mergeMembership = (
    b: Value | undefined,
    a: Value | undefined,
    c: Value | undefined,
  ): Value | undefined => {
    const acknowledged = new Set(refItems(a)!.map((r) => `${r.num}:${r.gen}`));
    const restored = refItems(b)!.filter((v) => !acknowledged.has(`${v.num}:${v.gen}`));
    restoredValues.push(...restored);
    const originals = new Set(refItems(b)!.map((r) => `${r.num}:${r.gen}`));
    discardedValues.push(...refItems(a)!.filter((v) => !originals.has(`${v.num}:${v.gen}`)));
    return restoreMembership(b, a, c);
  };
  for (const patch of patches) {
    const c = objectAt(current, patch.number),
      a = after.object(patch.number);
    if (!c || c.gen !== a.gen || !bytesEqual(c.stream, a.stream)) fail();
    let target = overrides.get(patch.number);
    if (!target) {
      target = clone(c);
      overrides.set(patch.number, target);
    }
    if (patch.key !== undefined) {
      const cv = get(c.value, patch.key);
      if (c.value.kind !== 'dict') fail();
      const merge = (
        b: Value | undefined,
        a: Value | undefined,
        c: Value | undefined,
        key: string,
        depth = 0,
      ): Value | undefined => {
        if (depth > 100) fail('PDF dictionary delta exceeds its budget');
        if (b?.kind === 'dict' && a?.kind === 'dict') {
          if (c?.kind !== 'dict') fail();
          const result = clone(c),
            keys = new Set([...b.pairs, ...a.pairs].map((p) => name(p.key)));
          for (const k of keys)
            if (!equal(get(b, k), get(a, k)))
              set(result, k, merge(get(b, k), get(a, k), get(c, k), k, depth + 1));
          return result;
        }
        if (membershipKeys.has(key) && refItems(b) && refItems(a)) return mergeMembership(b, a, c);
        if (!equal(c, a)) fail(`The PDF object graph changed at ${patch.number}/${key}`);
        if (b) restoredValues.push(b);
        if (a) discardedValues.push(a);
        return clone(b);
      };
      const merged = merge(patch.before, patch.after, cv, patch.key);
      set(target.value, patch.key, merged);
    } else if (
      membershipArrays.has(patch.number) &&
      patch.before?.kind === 'array' &&
      a.value.kind === 'array' &&
      refItems(patch.before) &&
      refItems(a.value) &&
      !a.stream
    ) {
      target.value = mergeMembership(patch.before, a.value, c.value)!;
    } else {
      if (!equal(c.value, a.value) || !bytesEqual(c.stream, a.stream)) fail();
      overrides.set(patch.number, clone(patch.whole!));
      if (patch.before) restoredValues.push(patch.before);
      if (patch.after) discardedValues.push(patch.after);
    }
  }
  const currentReferences = new Set<number>();
  const referenceScan = (value: Value): void => {
    if (value.kind === 'ref') currentReferences.add(value.num);
    else if (value.kind === 'array') value.items.forEach(referenceScan);
    else if (value.kind === 'dict') value.pairs.forEach((p) => referenceScan(p.value));
  };
  referenceScan(current.trailer);
  for (const n of current.numbers) referenceScan(current.object(n).value);
  const originalFields = fieldHierarchyNumbers(before);
  const visited = new Set<string>();
  const resourceCategories = new Set([
    'Font',
    'XObject',
    'ExtGState',
    'ColorSpace',
    'Pattern',
    'Shading',
    'Properties',
  ]);
  type ResourceContext = 'value' | 'resources' | 'category';
  const ensure = (
    value: Value,
    depth = 0,
    relation?: string,
    context: ResourceContext = 'value',
  ): void => {
    if (depth > 100 || visited.size > 50_000) fail('PDF dependency graph exceeds its budget');
    if (value.kind === 'array') {
      value.items.forEach((v) => ensure(v, depth + 1, relation));
      return;
    }
    if (value.kind === 'dict') {
      value.pairs.forEach((p) => {
        const key = name(p.key);
        ensure(
          p.value,
          depth + 1,
          key,
          key === 'Resources'
            ? 'resources'
            : context === 'resources' && resourceCategories.has(key)
              ? 'category'
              : 'value',
        );
      });
      return;
    }
    if (value.kind !== 'ref') return;
    const visitKey = `${value.num}:${relation === 'Parent' || relation === 'P' ? relation : context}`;
    if (visited.has(visitKey)) return;
    visited.add(visitKey);
    const b = objectAt(before, value.num),
      a = objectAt(after, value.num),
      c = objectAt(current, value.num);
    if (!b || b.gen !== value.gen) fail('Missing original PDF dependency');
    if (nullObject(a)) {
      if (!nullObject(c)) fail('A removed PDF object identity was reused');
      overrides.set(value.num, clone(b));
      ensure(b.value, depth + 1, undefined, context);
      return;
    }
    if (
      nullObject(c) &&
      (!c || c.gen === b.gen) &&
      !currentReferences.has(value.num) &&
      !structural(b.value) &&
      !originalFields.has(value.num) &&
      relation !== 'P' &&
      relation !== 'Parent' &&
      equal(b.value, a!.value) &&
      bytesEqual(b.stream, a!.stream)
    ) {
      overrides.set(value.num, clone(b));
      ensure(b.value, depth + 1, undefined, context);
      return;
    }
    if (!c || nullObject(c) || c.gen !== b.gen) fail('An original PDF dependency changed');
    // Page hierarchy and annotation parent/page relationships belong to their
    // current structural owner; never compare the whole document through /P.
    if (boundary(b.value) || relation === 'P') return;
    if (
      relation === 'Parent' &&
      b.value.kind === 'dict' &&
      c.value.kind === 'dict' &&
      a!.value.kind === 'dict'
    ) {
      const beforeParent = clone(a!.value),
        currentParent = clone(c.value);
      set(beforeParent, 'Kids', undefined);
      set(currentParent, 'Kids', undefined);
      if (!equal(beforeParent, currentParent)) fail('An original PDF field parent changed');
      return;
    }
    if (ignored.has(value.num) && (!equal(b.value, a!.value) || !bytesEqual(b.stream, a!.stream)))
      fail('An original dependency overlaps a separately restored PDF object');
    const expected = overrides.get(value.num),
      present = expected ?? c;
    if (
      context !== 'value' &&
      b.value.kind === 'dict' &&
      a!.value.kind === 'dict' &&
      present.value.kind === 'dict' &&
      !b.stream &&
      !a!.stream &&
      !present.stream
    ) {
      const mergeResources = (expected: Value, present: Value, level: ResourceContext): Value => {
        if (expected.kind !== 'dict' || present.kind !== 'dict')
          fail('An original PDF resource container changed');
        const merged = clone(present);
        for (const pair of expected.pairs) {
          const key = name(pair.key),
            value = get(present, key);
          if (!value) {
            set(merged, key, clone(pair.value));
            continue;
          }
          if (
            level === 'resources' &&
            resourceCategories.has(key) &&
            pair.value.kind === 'dict' &&
            value.kind === 'dict'
          )
            set(merged, key, mergeResources(pair.value, value, 'category'));
          else if (!equal(pair.value, value)) fail('An original PDF resource mapping changed');
        }
        return merged;
      };
      overrides.set(value.num, {
        ...clone(present),
        value: mergeResources(b.value, present.value, context),
      });
      ensure(b.value, depth + 1, undefined, context);
      return;
    }
    const acknowledged = expected ? b : a!;
    if (
      !equal(present.value, acknowledged.value) ||
      !bytesEqual(present.stream, acknowledged.stream)
    )
      fail('An original PDF dependency changed');
    ensure(b.value, depth + 1, undefined, context);
  };
  restoredValues.forEach((v) => ensure(v));
  for (const n of inverse.options.restoreObjects ?? [])
    ensure({ kind: 'ref', num: n, gen: before.object(n).gen });
  const discardedSeen = new Set<number>();
  let discardedNodes = 0;
  const checkDiscarded = (value: Value, depth = 0, relation?: string): void => {
    if (++discardedNodes > 500_000 || depth > 100)
      fail('PDF discarded dependency graph exceeds its budget');
    if (value.kind === 'array') {
      value.items.forEach((v) => checkDiscarded(v, depth + 1, relation));
      return;
    }
    if (value.kind === 'dict') {
      value.pairs.forEach((p) => checkDiscarded(p.value, depth + 1, name(p.key)));
      return;
    }
    if (
      value.kind !== 'ref' ||
      discardedSeen.has(value.num) ||
      ignored.has(value.num) ||
      relation === 'Parent' ||
      relation === 'P'
    )
      return;
    discardedSeen.add(value.num);
    const a = objectAt(after, value.num),
      c = objectAt(current, value.num);
    if (!a || a.gen !== value.gen) fail('Missing acknowledged PDF dependency');
    if (boundary(a.value)) return;
    if (
      nullObject(objectAt(before, value.num)) &&
      (!c || c.gen !== a.gen || !equal(c.value, a.value) || !bytesEqual(c.stream, a.stream))
    )
      fail('A created PDF dependency changed');
    checkDiscarded(a.value, depth + 1);
  };
  discardedValues.forEach((v) => checkDiscarded(v));
  const fields = fieldHierarchyNumbers(after);
  // A tool-created annotation/field/page can lose membership only if no later
  // relationship was attached to it. Reference paths omit array positions.
  const added = new Set(
    after.numbers.filter(
      (n) =>
        nullObject(objectAt(before, n)) && (structural(after.object(n).value) || fields.has(n)),
    ),
  );
  for (const n of added) {
    if (ignored.has(n)) continue; // Domain-owned output comparison; incoming edges still checked.
    const a = after.object(n),
      c = objectAt(current, n);
    if (!c || c.gen !== a.gen || !equal(c.value, a.value) || !bytesEqual(c.stream, a.stream))
      fail('A created PDF structural object changed');
  }
  const incoming = (pdf: CanonicalPdf) => {
    const result = new Map<string, number>();
    let count = 0;
    const visit = (value: Value, path: string, depth = 0): void => {
      if (++count > 500_000 || depth > 100) fail('PDF incoming graph exceeds its budget');
      if (value.kind === 'ref') {
        if (added.has(value.num)) {
          const k = `${path}>${value.num}:${value.gen}`;
          result.set(k, (result.get(k) ?? 0) + 1);
        }
        return;
      }
      if (value.kind === 'array') value.items.forEach((v) => visit(v, path, depth + 1));
      if (value.kind === 'dict')
        value.pairs.forEach((p) => visit(p.value, path + '/' + name(p.key), depth + 1));
    };
    visit(pdf.trailer, 'trailer');
    for (const n of pdf.numbers) visit(pdf.object(n).value, String(n));
    return result;
  };
  const acknowledged = incoming(after);
  for (const [key, count] of incoming(current))
    if (count > (acknowledged.get(key) ?? 0))
      fail('A later PDF relationship depends on removed output');
  const cache = new Map(overrides);
  return {
    trailer: clone(current.trailer),
    numbers: [...new Set([...current.numbers, ...overrides.keys()])].sort((a, b) => a - b),
    object(n) {
      let value = cache.get(n);
      if (!value) {
        value = clone(current.object(n));
        cache.set(n, value);
      }
      return value;
    },
  };
}

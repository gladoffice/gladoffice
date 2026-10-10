// SPDX-License-Identifier: Apache-2.0
import { FIELD, type FormField } from '@/engine/pdfium/forms';

export interface LocatedField {
  pageIndex: number;
  field: FormField;
}
export interface LogicalField {
  key: string;
  widgets: LocatedField[];
  target: LocatedField;
  required: boolean;
}

function isFillableField(field: FormField): boolean {
  return field.type !== FIELD.UNKNOWN && field.type !== FIELD.PUSHBUTTON;
}

/** Fully qualified field names identify groups; unnamed widgets cannot be grouped. */
export function logicalFieldKey({ pageIndex, field }: LocatedField): string {
  return field.name
    ? JSON.stringify([field.type, field.name])
    : JSON.stringify([field.type, null, pageIndex, field.index]);
}

function sameField(a: LocatedField, b: LocatedField): boolean {
  return (
    a.pageIndex === b.pageIndex &&
    a.field.index === b.field.index &&
    a.field.name === b.field.name &&
    a.field.type === b.field.type
  );
}

/** One navigation/validation item per logical field, in first-widget document order. */
export function logicalFields(fields: readonly LocatedField[]): LogicalField[] {
  const groups = new Map<string, LocatedField[]>();
  for (const item of [...fields].sort(
    (a, b) => a.pageIndex - b.pageIndex || a.field.index - b.field.index,
  )) {
    if (!isFillableField(item.field)) continue;
    const key = logicalFieldKey(item);
    const widgets = groups.get(key) ?? [];
    widgets.push(item);
    groups.set(key, widgets);
  }
  const result: LogicalField[] = [];
  for (const [key, widgets] of groups) {
    const writable = widgets.filter(({ field }) => !field.readOnly);
    const target =
      writable.find(({ field }) => field.type === FIELD.RADIOBUTTON && field.checked) ??
      writable[0];
    if (target)
      result.push({ key, widgets, target, required: widgets.some(({ field }) => field.required) });
  }
  return result;
}

export function fieldProgress(fields: readonly LogicalField[], active: LocatedField | null) {
  const index = active ? fields.findIndex((field) => field.key === logicalFieldKey(active)) : -1;
  return { current: index + 1, total: fields.length };
}

export function nextField(
  fields: readonly LogicalField[],
  active: LocatedField | null,
  direction: 1 | -1,
): LocatedField | null {
  if (!fields.length) return null;
  const index = active ? fields.findIndex((field) => field.key === logicalFieldKey(active)) : -1;
  const next =
    index < 0
      ? direction === 1
        ? 0
        : fields.length - 1
      : (index + direction + fields.length) % fields.length;
  return fields[next]!.target;
}

export interface FieldControl {
  focus(): void;
  /** Reads the actual control, returning the existing blur commit when one is in flight. */
  commit?(): Promise<boolean>;
}

/** UI references only. The PDF and its existing operation pipeline own all values/history. */
export function createFieldFocusController(host: {
  getDocument(): unknown;
  goToField(field: LocatedField): void;
  onChange?(): void;
}) {
  type Registration = { document: unknown; target: LocatedField; control: FieldControl };
  let disposed = false;
  let document = host.getDocument();
  let active: LocatedField | null = null;
  let pending: LocatedField | null = null;
  const controls = new Set<Registration>();

  function sync() {
    if (document === host.getDocument()) return;
    document = host.getDocument();
    active = pending = null;
    controls.clear();
    host.onChange?.();
  }
  function focus() {
    if (disposed || !pending) return;
    const found = [...controls].find(
      (entry) => entry.document === document && sameField(entry.target, pending!),
    );
    if (!found) return;
    active = found.target;
    pending = null;
    found.control.focus();
    host.onChange?.();
  }
  return {
    sync,
    active() {
      sync();
      return active;
    },
    activate(expected: unknown, target: LocatedField) {
      sync();
      if (disposed || expected !== document) return;
      active = target;
      host.onChange?.();
    },
    request(target: LocatedField) {
      sync();
      if (disposed || document == null) return;
      active = pending = target;
      host.goToField(target);
      focus();
      host.onChange?.();
    },
    register(expected: unknown, target: LocatedField, control: FieldControl) {
      sync();
      const entry = { document: expected, target, control };
      if (!disposed && expected === document) {
        controls.add(entry);
        focus();
      }
      return () => {
        controls.delete(entry);
      };
    },
    async commitActive(): Promise<boolean> {
      sync();
      if (disposed) return false;
      const found =
        active &&
        [...controls].find(
          (entry) => entry.document === document && sameField(entry.target, active!),
        );
      return found?.control.commit ? found.control.commit() : true;
    },
    dispose() {
      disposed = true;
      active = pending = null;
      controls.clear();
    },
  };
}

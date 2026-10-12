// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  captureVisualSignatureTarget,
  type VisualSignatureTarget,
} from '@/app/forms/signature-placement';
import { FIELD, defaultFieldRect, type FormField } from '@/engine/pdfium/forms';
import { signatureFieldMatches } from '@/engine/pdfium/visual-signatures';
import {
  deviceRectToPage,
  deviceToPage,
  rectToDevice,
  type DeviceRect,
} from '@/engine/pdfium/coords';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore, isFormTool } from '@/app/stores/viewStore';
import {
  canFillForms,
  formActions,
  formFieldFocus,
  pageFields,
  TOOL_FIELD_TYPE,
  useFormStore,
} from '@/app/forms/formActions';
import { rgbToHex } from '@/app/annotations/annotationActions';

const HANDLES = ['nw', 'ne', 'se', 'sw'] as const;

/**
 * Form widgets: HTML controls for filling in viewer mode; hit boxes with
 * move/resize while the Forms tab is active; drag-to-place for field tools.
 */
export function FormLayer({
  pageIndex,
  zoom,
  revision,
  design,
  onSignField,
}: {
  pageIndex: number;
  zoom: number;
  revision: number;
  design: boolean;
  onSignField?: (target: VisualSignatureTarget) => void;
}) {
  const doc = useDocumentStore((s) => s.doc);
  const generation = useDocumentStore((s) => s.sourceGeneration);
  const tool = useViewStore((s) => s.tool);
  const selected = useFormStore((s) => s.selected);
  const filling = useFormStore((s) => s.filling);
  const select = useFormStore((s) => s.select);
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [drag, setDrag] = useState<{
    index: number;
    handle: string;
    start: { x: number; y: number };
    rect: DeviceRect;
    preview: DeviceRect;
  } | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(() => {
    if (!doc || doc.isDisposed)
      return [] as {
        field: FormField;
        device: DeviceRect;
        signatureTarget: VisualSignatureTarget | null;
      }[];
    return pageFields(doc, pageIndex, revision).map((field) => ({
      field,
      device: rectToDevice(doc, pageIndex, field.rect, zoom),
      signatureTarget:
        field.type === FIELD.SIGNATURE
          ? captureVisualSignatureTarget(pageIndex, field.index)
          : null,
    }));
  }, [doc, pageIndex, revision, zoom]);

  const placing = isFormTool(tool);
  const local = (e: React.PointerEvent) => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const finishPlacement = () => {
    if (!band || !doc) return;
    const b = band;
    setBand(null);
    const type = TOOL_FIELD_TYPE[tool];
    if (type === undefined) return;
    const small = Math.abs(b.x1 - b.x0) < 6 && Math.abs(b.y1 - b.y0) < 6;
    const info = useDocumentStore.getState().pages[pageIndex]!;
    const rect = small
      ? (() => {
          const p = deviceToPage(doc, pageIndex, b.x0, b.y0, zoom);
          return defaultFieldRect(type, p.x, p.y, info.width);
        })()
      : deviceRectToPage(doc, pageIndex, b.x0, b.y0, b.x1, b.y1, zoom);
    if (type === FIELD.SIGNATURE) {
      void formActions.createSignatureField(pageIndex, rect);
      useViewStore.getState().setTool('hand');
      return;
    }
    const spec = { type, rect } as Parameters<typeof formActions.create>[1];
    if (type === FIELD.COMBOBOX || type === FIELD.LISTBOX)
      spec.options = ['Option 1', 'Option 2', 'Option 3'];
    if (type === FIELD.PUSHBUTTON) spec.value = 'Button';
    if (type === FIELD.RADIOBUTTON) {
      // Radios placed one after another join the same group.
      const existing = items.filter((i) => i.field.type === FIELD.RADIOBUTTON);
      spec.name = existing[0]?.field.name;
      spec.exportValue = `Choice${existing.length + 1}`;
    }
    void formActions.create(pageIndex, spec);
    useViewStore.getState().setTool('hand');
  };

  const commitDrag = () => {
    if (!drag || !doc) return;
    const d = drag;
    setDrag(null);
    if (
      Math.abs(d.preview.left - d.rect.left) < 1 &&
      Math.abs(d.preview.top - d.rect.top) < 1 &&
      Math.abs(d.preview.width - d.rect.width) < 1 &&
      Math.abs(d.preview.height - d.rect.height) < 1
    )
      return;
    const rect = deviceRectToPage(
      doc,
      pageIndex,
      d.preview.left,
      d.preview.top,
      d.preview.left + d.preview.width,
      d.preview.top + d.preview.height,
      zoom,
    );
    void formActions.update(pageIndex, d.index, { rect });
  };

  return (
    <div
      ref={layerRef}
      className={clsx('absolute inset-0', placing && 'cursor-crosshair')}
      style={{ pointerEvents: placing ? 'auto' : 'none' }}
      data-testid={`form-layer-${pageIndex}`}
      onPointerDown={(e) => {
        if (!placing || e.button !== 0) return;
        const p = local(e);
        setBand({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (band) {
          const p = local(e);
          setBand({ ...band, x1: p.x, y1: p.y });
        }
      }}
      onPointerUp={finishPlacement}
    >
      {band && (
        <div
          className="pointer-events-none absolute border border-dashed border-blue-600 bg-blue-500/10"
          style={{
            left: Math.min(band.x0, band.x1),
            top: Math.min(band.y0, band.y1),
            width: Math.abs(band.x1 - band.x0),
            height: Math.abs(band.y1 - band.y0),
          }}
        />
      )}
      {items.map(({ field, device, signatureTarget }) => {
        const isSel =
          selected?.pageIndex === pageIndex &&
          selected.name === field.name &&
          selected.index === field.index;
        const box = drag && drag.index === field.index ? drag.preview : device;
        const style: React.CSSProperties = {
          left: box.left,
          top: box.top,
          width: Math.max(box.width, 4),
          height: Math.max(box.height, 4),
          pointerEvents: placing ? 'none' : 'auto',
        };
        if (design && (!filling || placing)) {
          return (
            <div
              key={`${field.index}:${field.name}`}
              data-testid={`field-${pageIndex}-${field.index}`}
              data-field-type={field.type}
              className={clsx(
                'absolute cursor-move border',
                isSel
                  ? 'border-blue-600 bg-blue-500/10'
                  : 'border-dashed border-blue-400/70 hover:bg-blue-500/10',
              )}
              style={style}
              title={field.name}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                select({ pageIndex, index: field.index, name: field.name });
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({
                  index: field.index,
                  handle: 'move',
                  start: { x: e.clientX, y: e.clientY },
                  rect: device,
                  preview: device,
                });
              }}
              onPointerMove={(e) => {
                if (!drag || drag.index !== field.index) return;
                const dx = e.clientX - drag.start.x;
                const dy = e.clientY - drag.start.y;
                if (drag.handle === 'move')
                  setDrag({
                    ...drag,
                    preview: { ...drag.rect, left: drag.rect.left + dx, top: drag.rect.top + dy },
                  });
                else {
                  let { left, top, width, height } = drag.rect;
                  if (drag.handle.includes('e')) width = Math.max(6, width + dx);
                  if (drag.handle.includes('s')) height = Math.max(6, height + dy);
                  if (drag.handle.includes('w')) {
                    left += Math.min(dx, width - 6);
                    width = Math.max(6, width - dx);
                  }
                  if (drag.handle.includes('n')) {
                    top += Math.min(dy, height - 6);
                    height = Math.max(6, height - dy);
                  }
                  setDrag({ ...drag, preview: { left, top, width, height } });
                }
              }}
              onPointerUp={commitDrag}
            >
              <span className="absolute -top-4 left-0 whitespace-nowrap rounded bg-blue-600 px-1 text-[9px] leading-4 text-white">
                {field.name}
              </span>
              {isSel &&
                HANDLES.map((h) => (
                  <span
                    key={h}
                    className="absolute h-2 w-2 border border-blue-600 bg-white"
                    style={{
                      left: h.includes('w') ? -4 : 'calc(100% - 4px)',
                      top: h.includes('n') ? -4 : 'calc(100% - 4px)',
                      cursor: `${h}-resize`,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({
                        index: field.index,
                        handle: h,
                        start: { x: e.clientX, y: e.clientY },
                        rect: device,
                        preview: device,
                      });
                    }}
                    onPointerMove={(e) => {
                      if (!drag || drag.handle !== h) return;
                      const dx = e.clientX - drag.start.x;
                      const dy = e.clientY - drag.start.y;
                      let { left, top, width, height } = drag.rect;
                      if (h.includes('e')) width = Math.max(6, width + dx);
                      if (h.includes('s')) height = Math.max(6, height + dy);
                      if (h.includes('w')) {
                        left += Math.min(dx, width - 6);
                        width = Math.max(6, width - dx);
                      }
                      if (h.includes('n')) {
                        top += Math.min(dy, height - 6);
                        height = Math.max(6, height - dy);
                      }
                      setDrag({ ...drag, preview: { left, top, width, height } });
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      commitDrag();
                    }}
                  />
                ))}
            </div>
          );
        }
        return (
          <FillControl
            key={`${generation}:${pageIndex}:${field.index}:${field.name}:${field.type}`}
            field={field}
            pageIndex={pageIndex}
            style={style}
            zoom={zoom}
            onSignField={onSignField}
            signatureTarget={signatureTarget}
          />
        );
      })}
    </div>
  );
}

type ValueControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function controlValue(control: ValueControl): string {
  return control instanceof HTMLSelectElement && control.multiple
    ? Array.from(control.selectedOptions, (option) => option.value).join('\n')
    : control.value;
}

function setControlValue(control: ValueControl, value: string): void {
  if (control instanceof HTMLSelectElement && control.multiple) {
    const selected = value.split('\n');
    for (const option of Array.from(control.options))
      option.selected = selected.includes(option.value);
  } else if (control.value !== value) control.value = value;
}

function FillControl({
  field,
  pageIndex,
  style,
  zoom,
  onSignField,
  signatureTarget,
}: {
  field: FormField;
  pageIndex: number;
  style: React.CSSProperties;
  zoom: number;
  signatureTarget: VisualSignatureTarget | null;
  onSignField?: (target: VisualSignatureTarget) => void;
}) {
  const { t } = useTranslation();
  const document = useDocumentStore((state) => state.doc);
  const generation = useDocumentStore((state) => state.sourceGeneration);
  const loading = useDocumentStore((state) => state.loading);
  const disabled = field.readOnly || loading || !canFillForms();
  const controlRef = useRef<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement | null
  >(null);
  const pending = useRef<{ value: string | boolean; work: Promise<boolean> } | null>(null);
  const rejected = useRef(false);
  const committedValue = useRef(field.value);
  useEffect(() => {
    const control = controlRef.current;
    if (
      control &&
      !(control instanceof HTMLButtonElement) &&
      controlValue(control) === committedValue.current
    )
      setControlValue(control, field.value);
    committedValue.current = field.value;
  }, [field.value]);
  // The page bitmap already draws each field's value from its PDF appearance (what
  // prints and what other viewers show). The HTML control only shows its own text
  // while it is being edited, over an opaque background; otherwise the two
  // renderings, in different fonts, overlap into a doubled, ghosted value.
  const font = {
    fontSize: Math.max(8, (field.fontSize || 10) * zoom),
    '--fill-color': rgbToHex(field.textColor ?? null) ?? '#000',
  } as React.CSSProperties;
  // The existing operation owns values; this ref joins blur and Finish to the same
  // in-flight promise so a rejected script cannot race a success notice. A different
  // value typed meanwhile is committed after it (formActions queues field commits).
  const commit = (
    v: string | boolean | string[],
    control?: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  ): Promise<boolean> => {
    const value = Array.isArray(v) ? v.join('\n') : v;
    if (pending.current?.value === value) return pending.current.work;
    if (useDocumentStore.getState().doc !== document || disabled) return Promise.resolve(false);
    if (!pending.current && value === field.value) return Promise.resolve(!rejected.current);
    const work = formActions
      .setValue(pageIndex, field.index, v)
      .then((ok) => {
        // A completed commit may refresh a clean control, but never a newer draft.
        if (!control || controlValue(control) === value) rejected.current = !ok;
        if (control?.isConnected && controlValue(control) === value) {
          const state = useDocumentStore.getState();
          const saved =
            state.doc &&
            pageFields(state.doc, pageIndex, state.pageRevisions[pageIndex] ?? 0).find(
              (item) => item.index === field.index && item.name === field.name,
            );
          if (saved) setControlValue(control, saved.value);
        }
        return ok;
      })
      .finally(() => {
        if (pending.current?.work === work) pending.current = null;
      });
    pending.current = { value, work };
    return work;
  };
  const commitDraft = (): Promise<boolean> => {
    const control = controlRef.current;
    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
      return commit(control.value, control);
    if (control instanceof HTMLSelectElement)
      return commit(
        control.multiple
          ? Array.from(control.selectedOptions).map((option) => option.value)
          : control.value,
        control,
      );
    return Promise.resolve(!rejected.current);
  };
  useEffect(() => {
    if (disabled || !controlRef.current) return;
    return formFieldFocus.register(
      generation,
      { pageIndex, field },
      {
        commit: commitDraft,
        focus: () => {
          const control = controlRef.current;
          if (!control?.isConnected || useDocumentStore.getState().doc !== document) return;
          control.focus({ preventScroll: true });
          control.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        },
      },
    );
  });
  const fillProps = {
    ref: (
      control:
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement | null,
    ) => {
      controlRef.current = control;
    },
    onFocus: () => {
      rejected.current = false;
      formFieldFocus.activate(generation, { pageIndex, field });
    },
    onInput: () => {
      rejected.current = false;
    },
  };
  const base =
    'absolute box-border bg-transparent text-transparent caret-black outline-none focus:bg-white focus:text-(--fill-color) focus:ring-2 focus:ring-blue-500';
  switch (field.type) {
    case FIELD.SIGNATURE: {
      const target = onSignField && signatureTarget;
      return (
        <button
          {...fillProps}
          type="button"
          className={clsx(base, 'cursor-pointer')}
          style={style}
          disabled={disabled}
          data-testid={`fill-${pageIndex}-${field.index}`}
          aria-label={
            target
              ? `${t('quickSign.fillField')}: ${field.alternateName || field.name}`
              : field.alternateName || field.name
          }
          onClick={() => {
            if (!target) {
              useViewStore.getState().setLeftPanel('signatures');
              return;
            }
            const current = captureVisualSignatureTarget(pageIndex, field.index);
            if (
              current &&
              current.document === target.document &&
              signatureFieldMatches(current.document, target.field)
            )
              onSignField?.(current);
          }}
        />
      );
    }
    case FIELD.TEXTFIELD: {
      const multiline = (field.flags & (1 << 12)) !== 0;
      const password = (field.flags & (1 << 13)) !== 0;
      if (multiline) {
        return (
          <textarea
            {...fillProps}
            data-testid={`fill-${pageIndex}-${field.index}`}
            className={clsx(base, 'resize-none p-0.5')}
            style={{ ...style, ...font }}
            defaultValue={field.value}
            disabled={disabled}
            maxLength={field.maxLen || undefined}
            onBlur={(e) => {
              void commit(e.target.value, e.target);
            }}
          />
        );
      }
      return (
        <input
          {...fillProps}
          data-testid={`fill-${pageIndex}-${field.index}`}
          type={password ? 'password' : 'text'}
          className={clsx(base, 'px-0.5')}
          style={{ ...style, ...font }}
          defaultValue={field.value}
          disabled={disabled}
          maxLength={field.maxLen || undefined}
          title={field.alternateName || field.name}
          onBlur={(e) => {
            void commit(e.target.value, e.target);
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      );
    }
    case FIELD.CHECKBOX:
    case FIELD.RADIOBUTTON:
      return (
        <button
          {...fillProps}
          type="button"
          data-testid={`fill-${pageIndex}-${field.index}`}
          aria-pressed={field.checked}
          className={clsx(base, 'cursor-pointer')}
          style={style}
          disabled={disabled}
          title={field.alternateName || field.name}
          onClick={() => commit(field.type === FIELD.RADIOBUTTON ? true : !field.checked)}
        />
      );
    case FIELD.COMBOBOX:
      return (
        <select
          {...fillProps}
          data-testid={`fill-${pageIndex}-${field.index}`}
          className={clsx(base, 'appearance-none px-0.5')}
          style={{ ...style, ...font }}
          defaultValue={field.value}
          disabled={disabled}
          onChange={(e) => commit(e.target.value, e.target)}
        >
          {!field.options?.some((o) => o.label === field.value) && (
            <option value={field.value}>{field.value}</option>
          )}
          {field.options?.map((o) => (
            <option key={o.label} value={o.label}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case FIELD.LISTBOX: {
      const multi = (field.flags & (1 << 21)) !== 0;
      return (
        <select
          {...fillProps}
          data-testid={`fill-${pageIndex}-${field.index}`}
          multiple={multi}
          size={Math.max(2, field.options?.length ?? 2)}
          className={clsx(base, 'px-0.5')}
          style={{ ...style, ...font }}
          defaultValue={multi ? field.value.split('\n').filter(Boolean) : field.value}
          disabled={disabled}
          onChange={(e) =>
            commit(
              multi ? Array.from(e.target.selectedOptions).map((o) => o.value) : e.target.value,
              e.target,
            )
          }
        >
          {field.options?.map((o) => (
            <option key={o.label} value={o.label}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }
    default:
      return <div className="absolute" style={{ ...style, pointerEvents: 'none' }} />;
  }
}

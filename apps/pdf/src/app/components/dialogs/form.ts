// SPDX-License-Identifier: Apache-2.0
import { parseHexColor } from '@gladoffice/ui/color';
import { parsePageRanges } from '@/engine/pdfium/pages';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { watch } from '@/web-svelte/reactive';
import './form.css';

const document = watch(documentStore);
const view = watch(viewStore);

/** Class of a dialog text field, select or number input (form.css). */
export const input = 'pdf-input';

/** Class of a dialog field's label (form.css). */
export const field = 'pdf-field';

export type PageScope = 'current' | 'selected' | 'all' | 'range';

export interface PageScopeValue {
  scope: PageScope;
  range: string;
}

/** Resolve a scope choice to page indices (null when the range text is invalid). */
export function resolveScope(v: PageScopeValue): number[] | null {
  const pages = document.current.pages.length;
  const { currentPage, selectedPages } = view.current;
  switch (v.scope) {
    case 'current':
      return [currentPage];
    case 'selected':
      return selectedPages.length ? selectedPages : [currentPage];
    case 'all':
      return Array.from({ length: pages }, (_, i) => i);
    case 'range':
      return parsePageRanges(v.range, pages);
  }
}

/** Initial scope: the selection when there is one, else the current page. */
export function defaultScope(prefer: PageScope = 'current'): PageScopeValue {
  const selected = viewStore.getState().selectedPages;
  const current = viewStore.getState().currentPage;
  return { scope: selected.length ? 'selected' : prefer, range: String(current + 1) };
}

export const BASE14_OPTIONS = [
  { value: 'Helvetica', label: 'Helvetica' },
  { value: 'Helvetica-Bold', label: 'Helvetica Bold' },
  { value: 'Helvetica-Oblique', label: 'Helvetica Oblique' },
  { value: 'Times-Roman', label: 'Times' },
  { value: 'Times-Bold', label: 'Times Bold' },
  { value: 'Times-Italic', label: 'Times Italic' },
  { value: 'Courier', label: 'Courier' },
  { value: 'Courier-Bold', label: 'Courier Bold' },
] as const;

/** A colour input's value (#rrggbb) as RGB 0-255 with the given alpha 0-255; black for anything else. */
export function hexToRgba(hex: string, alpha = 255) {
  const { r, g, b } = parseHexColor(hex) ?? { r: 0, g: 0, b: 0 };
  return { r, g, b, a: alpha };
}

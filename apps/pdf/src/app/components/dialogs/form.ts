// SPDX-License-Identifier: Apache-2.0
import { parsePageRanges } from '@/engine/pdfium/pages';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { watch } from '@/web-svelte/reactive';

const document = watch(useDocumentStore);
const view = watch(useViewStore);

export const input =
  'h-7 min-w-0 w-full rounded border border-slate-300 bg-white px-2 text-[13px] text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400';

export const field = 'block min-w-0 text-[12px] text-slate-600';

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
  const selected = useViewStore.getState().selectedPages;
  const current = useViewStore.getState().currentPage;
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

export function hexToRgba(hex: string, alpha = 255) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: alpha };
}

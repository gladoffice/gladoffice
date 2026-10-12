import { create } from 'zustand';
import type { ImageSource } from '@/engine/pdfium/objects';
import type { SearchHit } from '@/engine/pdfium/textsel';

export interface AnnotStyle {
  /** CSS hex colours. */
  strokeColor: string;
  fillColor: string | null;
  strokeWidth: number;
  /** 0..1 */
  opacity: number;
  fontSize: number;
  textColor: string;
  highlightColor: string;
}

export interface StampChoice {
  /** Preferred PDF-point width for compact marks; omitted keeps signature sizing. */
  width?: number;
  kind: 'text' | 'image';
  text?: string;
  color?: string;
  image?: ImageSource;
  /** What the ribbon shows: a fixed name, or a translation key shown in the live language. */
  label?: string;
  labelKey?: string;
}

export interface SelectedAnnot {
  pageIndex: number;
  index: number;
  name: string;
}

export interface TextSelection {
  pageIndex: number;
  start: number;
  count: number;
}

export const BUILTIN_STAMPS: StampChoice[] = [
  { kind: 'text', text: 'APPROVED', color: '#0a8a2a', label: 'Approved' },
  { kind: 'text', text: 'NOT APPROVED', color: '#c41e1e', label: 'Not approved' },
  { kind: 'text', text: 'DRAFT', color: '#1d4ed8', label: 'Draft' },
  { kind: 'text', text: 'FINAL', color: '#0a8a2a', label: 'Final' },
  { kind: 'text', text: 'CONFIDENTIAL', color: '#c41e1e', label: 'Confidential' },
  { kind: 'text', text: 'REVIEWED', color: '#1d4ed8', label: 'Reviewed' },
  { kind: 'text', text: 'SIGN HERE', color: '#c41e1e', label: 'Sign here' },
  { kind: 'text', text: 'VOID', color: '#c41e1e', label: 'Void' },
  { kind: 'text', text: 'COMPLETED', color: '#0a8a2a', label: 'Completed' },
  { kind: 'text', text: 'FOR PUBLIC RELEASE', color: '#1d4ed8', label: 'For public release' },
];

export interface AnnotationState {
  style: AnnotStyle;
  stamp: StampChoice;
  selected: SelectedAnnot | null;
  /** Annotation being edited inline (FreeText contents). */
  editing: SelectedAnnot | null;
  textSelection: TextSelection | null;
  author: string;
  findOpen: boolean;
  findQuery: string;
  findMatchCase: boolean;
  findWholeWord: boolean;
  findHits: SearchHit[];
  findCurrent: number;

  setStyle(patch: Partial<AnnotStyle>): void;
  setStamp(stamp: StampChoice): void;
  select(sel: SelectedAnnot | null): void;
  setEditing(sel: SelectedAnnot | null): void;
  setTextSelection(sel: TextSelection | null): void;
  setAuthor(author: string): void;
  setFindOpen(open: boolean): void;
  setFindQuery(q: string): void;
  setFindOptions(o: { matchCase?: boolean; wholeWord?: boolean }): void;
  setFindHits(hits: SearchHit[], current: number): void;
  setFindCurrent(i: number): void;
}

function loadAuthor(): string {
  try {
    return localStorage.getItem('otp.author') || '';
  } catch {
    return '';
  }
}

export const useAnnotationStore = create<AnnotationState>((set, get) => ({
  style: {
    strokeColor: '#e11d1d',
    fillColor: null,
    strokeWidth: 2,
    opacity: 1,
    fontSize: 12,
    textColor: '#111111',
    highlightColor: '#ffeb3b',
  },
  stamp: BUILTIN_STAMPS[0]!,
  selected: null,
  editing: null,
  textSelection: null,
  author: loadAuthor(),
  findOpen: false,
  findQuery: '',
  findMatchCase: false,
  findWholeWord: false,
  findHits: [],
  findCurrent: -1,

  setStyle(patch) {
    set({ style: { ...get().style, ...patch } });
  },
  setStamp(stamp) {
    set({ stamp });
  },
  select(selected) {
    set({ selected, editing: null });
  },
  setEditing(editing) {
    set({ editing });
  },
  setTextSelection(textSelection) {
    set({ textSelection });
  },
  setAuthor(author) {
    set({ author });
    try {
      localStorage.setItem('otp.author', author);
    } catch {
      /* ignore */
    }
  },
  setFindOpen(findOpen) {
    set({ findOpen });
    if (!findOpen) set({ findHits: [], findCurrent: -1 });
  },
  setFindQuery(findQuery) {
    set({ findQuery });
  },
  setFindOptions(o) {
    set({
      findMatchCase: o.matchCase ?? get().findMatchCase,
      findWholeWord: o.wholeWord ?? get().findWholeWord,
    });
  },
  setFindHits(findHits, findCurrent) {
    set({ findHits, findCurrent });
  },
  setFindCurrent(findCurrent) {
    set({ findCurrent });
  },
}));

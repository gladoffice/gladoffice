// SPDX-License-Identifier: Apache-2.0
import { createStore } from '@/app/stores/store.svelte';
import type { Key } from '@/app/i18n.svelte';
import { onUserNameChange, readUserName, writeUserName } from '@gladoffice/ui/user-name';
import type { ImageSource } from '@/engine/pdfium/objects';
import type { SearchHit } from '@/engine/pdfium/textsel';
import { DEFAULT_ANNOT_STYLE, type AnnotStyle } from '@/app/annotations/annotation-style';

interface StampChoice {
  /** Preferred PDF-point width for compact marks; omitted keeps signature sizing. */
  width?: number;
  kind: 'text' | 'image';
  text?: string;
  color?: string;
  image?: ImageSource;
  /** What the ribbon shows: a fixed name, or a translation key shown in the live language. */
  label?: string;
  labelKey?: Key;
}

interface SelectedAnnot {
  pageIndex: number;
  index: number;
  name: string;
  /** finds it again after an edit, whatever its name (`AnnotationInfo.object`) */
  object?: number;
}

/** Whether `selected` is this annotation: other programs leave the name out, or give it twice. */
export const isAnnotation = (
  selected: SelectedAnnot | null,
  pageIndex: number,
  { index, name }: { index: number; name: string },
): boolean =>
  selected?.pageIndex === pageIndex && selected.index === index && selected.name === name;

export interface TextSelection {
  pageIndex: number;
  start: number;
  count: number;
}

/** An image chosen with the Select tool, for Copy image and Save image as… only. */
export interface ImageSelection {
  pageIndex: number;
  objectIndex: number;
  /** Page-space bounds, for the highlight. */
  bounds: { left: number; bottom: number; right: number; top: number };
  /** The document revision it was read at; a later edit makes it stale. */
  revision: number;
}

// The stamp text stays English: it is drawn in a standard PDF font (Latin only)
export const BUILTIN_STAMPS: StampChoice[] = [
  { kind: 'text', text: 'APPROVED', color: '#0a8a2a', labelKey: 'ribbon.review.stamps.approved' },
  {
    kind: 'text',
    text: 'NOT APPROVED',
    color: '#c41e1e',
    labelKey: 'ribbon.review.stamps.notApproved',
  },
  { kind: 'text', text: 'DRAFT', color: '#1d4ed8', labelKey: 'ribbon.review.stamps.draft' },
  { kind: 'text', text: 'FINAL', color: '#0a8a2a', labelKey: 'ribbon.review.stamps.final' },
  {
    kind: 'text',
    text: 'CONFIDENTIAL',
    color: '#c41e1e',
    labelKey: 'ribbon.review.stamps.confidential',
  },
  { kind: 'text', text: 'REVIEWED', color: '#1d4ed8', labelKey: 'ribbon.review.stamps.reviewed' },
  { kind: 'text', text: 'SIGN HERE', color: '#c41e1e', labelKey: 'ribbon.review.stamps.signHere' },
  { kind: 'text', text: 'VOID', color: '#c41e1e', labelKey: 'ribbon.review.stamps.void' },
  { kind: 'text', text: 'COMPLETED', color: '#0a8a2a', labelKey: 'ribbon.review.stamps.completed' },
  {
    kind: 'text',
    text: 'FOR PUBLIC RELEASE',
    color: '#1d4ed8',
    labelKey: 'ribbon.review.stamps.forPublicRelease',
  },
];

interface AnnotationState {
  style: AnnotStyle;
  stamp: StampChoice;
  selected: SelectedAnnot | null;
  /** Annotation being edited inline (FreeText contents). */
  editing: SelectedAnnot | null;
  textSelection: TextSelection | null;
  imageSelection: ImageSelection | null;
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
  setImageSelection(sel: ImageSelection | null): void;
  setAuthor(author: string): void;
  setFindOpen(open: boolean): void;
  setFindQuery(q: string): void;
  setFindOptions(o: { matchCase?: boolean; wholeWord?: boolean }): void;
  setFindHits(hits: SearchHit[], current: number): void;
  setFindCurrent(i: number): void;
}

export const annotationStore = createStore<AnnotationState>((set, get) => ({
  style: { ...DEFAULT_ANNOT_STYLE },
  stamp: BUILTIN_STAMPS[0]!,
  selected: null,
  editing: null,
  textSelection: null,
  imageSelection: null,
  // the one name of Settings › Comments (docs/spec/shell.md), which annotations carry
  author: readUserName(),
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
  setImageSelection(imageSelection) {
    set({ imageSelection });
  },
  setAuthor(author) {
    set({ author });
    writeUserName(author);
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

// a name changed in Settings or another editor reaches annotations made from now on
if (typeof window !== 'undefined')
  onUserNameChange((author) => annotationStore.setState({ author }));

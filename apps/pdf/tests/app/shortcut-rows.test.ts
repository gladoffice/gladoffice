// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list lists only keys the PDF editor handles (docs/spec/editors.md,
// Keyboard shortcuts button): every row has its evidence here, checked against the key
// handlers (the page keys by running them, the rest by the handler's own test of the key)
// and the shell's keys.
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { zoomKey, type ZoomKey } from '@gladoffice/ui/zoom-keys';
import { en } from '@/locales/en';
import { navigationAction } from '@/app/view/keyboard-navigation';
import { GROUPS, PDF_SHORTCUT_ROWS } from '@/app/shortcuts/rows';
import { en as own } from '@/app/shortcuts/locales/en';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const viewer = read('src/app/hooks/keyboardShortcuts.ts');
const editor = read('src/app/editor/hooks/editorKeyboardShortcuts.ts');
const shell = read('../web/src/shell-keys.ts');
const search = read('../../packages/ui/src/command-search/button.ts');
const region = read('../../packages/ui/src/region-keys.ts');

type Evidence =
  | { viewer: string }
  | { editor: string }
  | { shell: string }
  /** quick access's Search commands key, caught before the editor's handlers */
  | { search: string }
  /** F6, the shell's key between the top bar and the editor */
  | { region: string }
  /** the page keys: navigationAction acts on the key */
  | { nav: KeyboardEventInit }
  /** the zoom keys: zoomKey names the zoom */
  | { zoom: KeyboardEventInit; is: ZoomKey };

const EVIDENCE: Record<string, Evidence[]> = {
  open: [{ shell: "key === 'o'" }],
  save: [{ shell: "key === 's'" }, { editor: "case 's':" }],
  'save-as': [{ shell: 'requestSave(tab, event.shiftKey)' }],
  print: [{ viewer: "mod && letterKey(e) === 'p'" }],
  'zoom-in': [
    { viewer: "zoom === 'in') view.zoomIn()" },
    { zoom: { key: '=', ctrlKey: true }, is: 'in' },
  ],
  'zoom-out': [
    { viewer: "zoom === 'out') view.zoomOut()" },
    { zoom: { key: '-', ctrlKey: true }, is: 'out' },
  ],
  'fit-page': [{ viewer: ": 'fit-page')" }, { zoom: { key: '0', ctrlKey: true }, is: 'fit' }],
  'fit-width': [
    { viewer: "zoom === 'fitWidth' ? 'fit-width'" },
    { zoom: { code: 'Digit0', ctrlKey: true, altKey: true }, is: 'fitWidth' },
  ],
  'actual-size': [
    { viewer: "zoom === 'actual') view.setZoom(1)" },
    { zoom: { code: 'Digit1', ctrlKey: true, altKey: true }, is: 'actual' },
  ],
  find: [{ viewer: "mod && letterKey(e) === 'f'" }],
  page: [{ nav: { key: 'ArrowLeft' } }, { nav: { key: 'ArrowRight' } }],
  screen: [
    { nav: { key: 'PageDown' } },
    { nav: { key: 'PageUp' } },
    { nav: { key: ' ' } },
    { nav: { key: ' ', shiftKey: true } },
  ],
  edge: [{ nav: { key: 'Home' } }, { nav: { key: 'End' } }],
  undo: [{ viewer: "letterKey(e) === 'z'" }, { editor: "case 'z':" }],
  redo: [
    { viewer: "letterKey(e) === 'y'" },
    { viewer: 'e.shiftKey ? redoEditorOp() : undoEditorOp()' },
  ],
  copy: [{ viewer: "letterKey(e) === 'c'" }],
  delete: [
    { viewer: "(e.key === 'Delete' || e.key === 'Backspace') && field" },
    { viewer: 'annotationActions.remove(annot.selected.pageIndex' },
  ],
  hand: [{ viewer: "letter === 'h') view.setTool('hand')" }],
  select: [{ viewer: "letter === 'v') view.setTool('select')" }],
  escape: [{ viewer: "e.key === 'Escape'" }],
  'search-commands': [{ search: "event.code === 'KeyQ'" }, { search: "event.code === 'KeyU'" }],
  regions: [{ region: "event.key === 'F6'" }],
  'status-bar': [{ region: "event.key === 'F6'" }],
  duplicate: [{ editor: "case 'd':" }],
  'select-all': [{ editor: "case 'a':" }],
  merge: [{ editor: "case 'm':" }],
  'delete-text': [{ editor: "e.key === 'Delete'" }],
  leave: [{ editor: "e.key === 'Escape'" }],
};

function holds(evidence: Evidence): boolean {
  if ('viewer' in evidence) return viewer.includes(evidence.viewer);
  if ('editor' in evidence) return editor.includes(evidence.editor);
  if ('shell' in evidence) return shell.includes(evidence.shell);
  if ('search' in evidence) return search.includes(evidence.search);
  if ('region' in evidence) return region.includes(evidence.region);
  if ('zoom' in evidence)
    return zoomKey(new KeyboardEvent('keydown', evidence.zoom)) === evidence.is;
  const event = new KeyboardEvent('keydown', evidence.nav);
  return (
    navigationAction(event, {
      pageCount: 3,
      currentPage: 1,
      facing: false,
      editing: false,
      dialogOpen: false,
      viewportHeight: 600,
    }) !== null
  );
}

/** a dotted key of the editor's dictionary */
function lookup(key: string): unknown {
  return (en as Record<string, string>)[key];
}

describe('the PDF keyboard shortcuts list', () => {
  it('every PDF shortcut row is a key the PDF editor handles', () => {
    const ids = PDF_SHORTCUT_ROWS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(Object.keys(EVIDENCE).sort());
    for (const [id, list] of Object.entries(EVIDENCE)) {
      expect(list.length, id).toBeGreaterThan(0);
      for (const evidence of list)
        expect(holds(evidence), `${id}: ${JSON.stringify(evidence)}`).toBe(true);
    }
    for (const row of PDF_SHORTCUT_ROWS) {
      const name = row.label in own ? own[row.label as keyof typeof own] : lookup(row.label);
      expect(typeof name, row.id).toBe('string');
      expect(GROUPS, row.id).toContain(row.group);
    }
    for (const group of GROUPS) expect(own[group], group).toBeTruthy();
    // the status bar's button name
    expect(lookup('status.shortcuts')).toBe('Keyboard shortcuts');
  });
});

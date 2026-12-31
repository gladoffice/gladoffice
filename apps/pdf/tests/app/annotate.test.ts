// SPDX-License-Identifier: Apache-2.0
// Annotate for AI over a PDF page (docs/spec/ai.md, Annotate for AI, PDF editor). PDFium is
// real; the canvas and its encoder are stubbed (jsdom has none).
import { renderSvelte, cleanupSvelte } from './svelte-render';
import '../engine/helpers/pdfium';
import { flushSync } from 'svelte';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentLaunchRequest, EditorContext } from '@gladoffice/platform';
import { MARK_COLORS, type AnnotationSet } from '@gladoffice/annotate/payload';
import { annotate } from '@gladoffice/annotate/state';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { annotateSlot } from '@/app/annotate/slot.svelte';
import { annotatedPdfPage, pageIdOf, toDisplay, toPage } from '@/app/annotate/page';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import PageView from '@/app/components/stage/PageView.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { viewStore } from '@/app/stores/viewStore';
import { movePages } from '@/engine/pdfdoc/reorder';
import { rectToDevice } from '@/engine/pdfium/coords';
import { PdfDocument } from '@/engine/pdfium/document';
import { deletePages, rotatePages, setCropBox } from '@/engine/pdfium/pages';
import { ALL_PERMISSIONS, encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { call, send, textPdf } from './helpers/agent-ops';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
vi.mock('@/app/render/renderQueue', () => ({
  enqueueRender: () => Promise.resolve(null),
  cancelRender() {},
  RenderCancelled: class extends Error {},
}));
/** what happens while the pictures are made */
const meanwhile = vi.hoisted(() => ({ run: null as (() => unknown) | null }));
const drawn = vi.hoisted(
  () => [] as { set: Pick<AnnotationSet, 'marks' | 'pins'>; width: number }[],
);
vi.mock('@gladoffice/annotate/draw', () => ({
  markedPictures: async (
    _canvas: unknown,
    set: Pick<AnnotationSet, 'marks' | 'pins'>,
    width: number,
  ) => {
    drawn.push({ set, width });
    const { run } = meanwhile;
    meanwhile.run = null;
    await run?.();
    const image = (base64: string) => ({ base64, mime: 'image/png' as const });
    return { annotated: image('bWFya2Vk'), clean: image('Y2xlYW4=') };
  },
}));

let handle: PdfEditorHandle | undefined;
const requests: AgentLaunchRequest[] = [];
const reports: { offered: boolean; active: boolean }[] = [];
beforeEach(() => {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData() {},
  } as never);
});
afterEach(async () => {
  await cleanupSvelte();
  flushSync(() => handle?.dispose());
  handle = undefined;
  drawn.length = requests.length = reports.length = 0;
  meanwhile.run = null;
  viewStore.setState({ tool: 'hand', tab: 'home', currentPage: 0 });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function open(bytes: Uint8Array) {
  const context = {
    file: { id: 'f', name: 'a.pdf', bytes, mimeType: 'application/pdf', lastModified: 0 },
    platform: { files: { save: vi.fn(), export: vi.fn() } } as unknown as EditorContext['platform'],
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    agentSessionId: 's',
    agentHost: { requestAgent: (request: AgentLaunchRequest) => void requests.push(request) },
    onAnnotate: (state: { offered: boolean; active: boolean }) => void reports.push(state),
  } as unknown as EditorContext;
  handle = await mountEditor(document.createElement('div'), context);
  return handle;
}
const offered = () => waitFor(() => expect(reports.at(-1)?.offered).toBe(true));
const doc = () => documentStore.getState().doc!;
const pageProps = (index: number, zoom = 1) => ({
  info: doc().pageInfo(index),
  zoom,
  revision: 0,
  active: true,
  priority: 0 as const,
  dpr: 1,
  editing: false,
});
/** The page as the viewer shows it, at 0, 0 of the window. */
function showPage(index: number, zoom = 1) {
  const view = renderSvelte(PageView, pageProps(index, zoom));
  return view.container.querySelector<HTMLElement>(`[data-page="${index}"]`)!;
}
const layerOf = (page: HTMLElement) => page.querySelector('[data-annotate-layer]')!;
function drag(page: HTMLElement, from: [number, number], to: [number, number]) {
  const layer = layerOf(page);
  fireEvent.pointerDown(layer, { button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(layer, { clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(layer);
  flushSync();
}

it('marks on a PDF page stay where they are through zoom, rotation and a crop', async () => {
  await open(await textPdf());
  const box = { left: 100, bottom: 200, right: 160, top: 300 };
  const place = (scale: number) => {
    const a = toDisplay(doc(), 0, { x: box.left, y: box.bottom });
    const b = toDisplay(doc(), 0, { x: box.right, y: box.top });
    return {
      left: Math.min(a.x, b.x) * scale,
      top: Math.min(a.y, b.y) * scale,
      width: Math.abs(a.x - b.x) * scale,
      height: Math.abs(a.y - b.y) * scale,
    };
  };
  const agrees = () => {
    for (const scale of [1, 2]) {
      const viewer = rectToDevice(doc(), 0, box, scale);
      for (const [side, value] of Object.entries(place(scale)))
        expect(Math.abs(value - viewer[side as keyof typeof viewer])).toBeLessThanOrEqual(1);
    }
    const back = toPage(doc(), 0, toDisplay(doc(), 0, { x: 123.4, y: 210.6 }));
    expect(back.x).toBeCloseTo(123.4, 1);
    expect(back.y).toBeCloseTo(210.6, 1);
  };
  agrees();
  for (let turn = 1; turn < 4; turn++) {
    rotatePages(doc(), [0], 1);
    agrees();
  }
  rotatePages(doc(), [0], 1);
  setCropBox(doc(), [0], { left: 50, bottom: 100, right: 400, top: 500 });
  expect(doc().pageInfo(0).width).toBe(350);
  expect(toDisplay(doc(), 0, { x: 50, y: 500 })).toEqual({ x: 0, y: 0 });
  agrees();
});

it("the payload names what lies under a mark with the ids of the PDF's list tools", async () => {
  const { agent } = await open(await textPdf());
  await send(agent as never, 'setup', [
    call('pdf_field_create', {
      page: 1,
      type: 'text',
      name: 'secret',
      value: 'hunter2',
      password: true,
      rect: { left: 300, bottom: 100, right: 400, top: 130 },
    }),
    call('pdf_notes_add', {
      page: 1,
      rect: { left: 300, bottom: 300, right: 324, top: 324 },
      contents: 'Check this',
    }),
  ]);
  const listed = async (name: string) => {
    const [reply] = await send(agent as never, 'list', [call(name, { pages: [1] })]);
    if (!reply!.ok) throw new Error(reply!.message);
    return JSON.parse(reply!.value.output) as Record<string, Record<string, unknown>[]>;
  };
  const objects = (await listed('pdf_objects_list')).objects!;
  const fields = (await listed('pdf_fields_list')).items!;
  const notes = (await listed('pdf_notes_list')).items!;
  const page = (await annotatedPdfPage({ pageId: pageIdOf(0), marks: [], pins: [] }))!.page;
  const refs = page.elements.map((element) => element.ref);
  expect(page.id).toEqual({ pageNumber: 1 });
  expect(refs.filter((ref) => ref.type === 'text')).toEqual(
    objects
      .filter((object) => object.kind === 'text')
      .map((object) => ({ id: object.index, type: 'text', text: object.text })),
  );
  expect(objects.length).toBeGreaterThan(0);
  expect(refs).toContainEqual({ id: fields[0]!.fieldIndex, type: 'field', name: 'secret' });
  expect(JSON.stringify(page)).not.toContain('hunter2');
  expect(refs).toContainEqual({
    id: notes[0]!.name,
    type: 'note',
    text: 'Check this',
  });
  const rect = objects[0]!.rect as { left: number; bottom: number; right: number; top: number };
  const placed = page.elements.find((element) => element.ref.type === 'text')!.box;
  expect(placed.x).toBe(rect.left);
  expect(placed.y).toBe(rect.bottom);
});

it('the PDF offers Annotate only while an AI is reachable and copying is allowed', async () => {
  const editor = await open(await textPdf());
  expect(annotateSlot.parts).toBeNull();
  editor.annotate!();
  expect(annotate.active).toBe(false);
  editor.setAi!(true, true);
  await offered();
  editor.annotate!();
  flushSync();
  expect(reports.at(-1)).toEqual({ offered: true, active: true });
  editor.setAi!(false);
  await waitFor(() => expect(reports.at(-1)).toEqual({ offered: false, active: false }));
  expect(annotateSlot.parts).toBeNull();
  editor.setOutsideAi!(['Codex']);
  await offered();
  const locked = await PdfDocument.open(await textPdf());
  encryptDocument(locked, {
    userPassword: 'reader',
    ownerPassword: 'owner',
    permissions: ALL_PERMISSIONS & ~PERMISSION.COPY,
  });
  const bytes = locked.save();
  locked.dispose();
  await documentStore.getState().openBytes({ name: 'locked.pdf', bytes }, 'reader');
  flushSync();
  expect(documentStore.getState().file!.name).toBe('locked.pdf');
  expect(reports.at(-1)).toEqual({ offered: false, active: false });
  editor.annotate!();
  expect(annotate.active).toBe(false);
});

it("annotating puts the PDF's own tools down, and Esc or another tool ends it", async () => {
  const editor = await open(await textPdf());
  editor.setAi!(true, true);
  await offered();
  viewStore.getState().setTool('highlight');
  flushSync();
  editor.annotate!();
  flushSync();
  expect(viewStore.getState().tool).toBe('annotate');
  expect(annotate.active).toBe(true);
  viewStore.getState().setTool('hand');
  flushSync();
  expect(annotate.active).toBe(false);
  editor.annotate!();
  flushSync();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  flushSync();
  expect(annotate.active).toBe(false);
  expect(viewStore.getState().tool).toBe('hand');
  editor.annotate!();
  flushSync();
  expect(annotate.active).toBe(true);
  viewStore.getState().setTool('note');
  flushSync();
  expect(annotate.active).toBe(false);
});

it('a mark goes to the page it is drawn on and takes the comment with it', async () => {
  const editor = await open(await textPdf());
  editor.setAi!(true, true);
  await offered();
  editor.annotate!();
  flushSync();
  annotate.setComment(pageIdOf(0), 'Make it shorter');
  annotate.tool = 'rect';
  const second = showPage(1, 2);
  drag(second, [40, 60], [240, 160]);
  expect(annotate.set).toMatchObject({ pageId: pageIdOf(1), comment: 'Make it shorter' });
  const height = doc().pageInfo(1).height;
  const { box } = annotate.set!.marks[0]!;
  expect(box.x).toBeCloseTo(20, 0);
  expect(box.width).toBeCloseTo(100, 0);
  expect(box.y).toBeCloseTo(height - 80, 0);
  expect(box.height).toBeCloseTo(50, 0);
  const mark = layerOf(second).querySelector('[data-mark="rect"]')!;
  expect(mark.getAttribute('stroke')).toBe(MARK_COLORS.red);
  expect(Number(mark.getAttribute('x'))).toBeCloseTo(40, 0);
  expect(Number(mark.getAttribute('y'))).toBeCloseTo(60, 0);
  // another file in the tab: its pages have none of these marks
  await documentStore.getState().openBytes({ name: 'b.pdf', bytes: await textPdf() });
  flushSync();
  expect(annotate.set).toBeNull();
  expect(annotate.active).toBe(false);
});

it('marks never enter the PDF, its history or its recovery copy', async () => {
  const bytes = await textPdf();
  const editor = await open(bytes);
  editor.setAi!(true, true);
  await offered();
  editor.annotate!();
  flushSync();
  annotate.addPin(pageIdOf(0), { x: 100, y: 100 });
  annotate.setComment(pageIdOf(0), 'Only for the AI');
  flushSync();
  expect(documentStore.getState().dirty).toBe(false);
  expect(historyStore.getState().past).toHaveLength(0);
  expect((await editor.save({ background: true })).bytes).toEqual(bytes);
  expect((await editor.save()).bytes).toEqual(bytes);
});

it("Send hands the marks to the dock, and annotations_read has them until the AI's edit", async () => {
  const editor = await open(await textPdf());
  const agent = editor.agent!;
  const tools = async () => {
    const context = await agent.inspect({});
    if (!context.ok) throw new Error(context.message);
    return {
      names: context.value.manifest.tools.map((tool) => tool.name),
      text: JSON.stringify(context.value),
    };
  };
  editor.setAi!(true, true);
  await offered();
  rotatePages(doc(), [0], 1);
  documentStore.getState().refreshPages();
  editor.annotate!();
  annotate.addPin(pageIdOf(0), { x: 100, y: 200 });
  annotate.set!.pins[0]!.note = 'Bigger';
  annotate.setComment(pageIdOf(0), 'Tidy this page');
  flushSync();
  expect((await tools()).names).not.toContain('annotations_read');
  const { Bar, t, send: toDock } = annotateSlot.parts!;
  const { container } = renderSvelte(Bar, { t, send: toDock });
  const button = await waitFor(() => {
    const found = container.querySelector<HTMLButtonElement>('[data-annotate-send]');
    expect(found).not.toBeNull();
    return found!;
  });
  expect(button.textContent).toContain('Send to AI');
  fireEvent.click(button);
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0]).toMatchObject({
    sessionId: 's',
    intent: 'send',
    instruction: 'Tidy this page',
    annotation: { images: [{ base64: 'bWFya2Vk' }, { base64: 'Y2xlYW4=' }] },
  });
  const { text, display } = requests[0]!.annotation!;
  expect(text).toContain('"pageNumber":1');
  expect(text).toContain('"x":100,"y":200,"note":"Bigger"');
  expect(text).toContain('pdf_objects_list');
  expect(display).toContain('page 1');
  // on the picture the pin is where the turned page shows it
  const shown = toDisplay(doc(), 0, { x: 100, y: 200 });
  expect(drawn[0]!.set.pins[0]).toMatchObject(shown);
  expect(drawn[0]!.width).toBe(doc().pageInfo(0).width);

  flushSync();
  expect(reports.at(-1)).toEqual({ offered: true, active: false });
  const waiting = await tools();
  expect(waiting.names).toContain('annotations_read');
  expect(waiting.text).toContain('annotations on page 1');
  const [read] = await send(agent as never, 'look', [call('annotations_read', {})]);
  expect(read).toMatchObject({ ok: true, value: { output: text, images: [{}, {}] } });
  await send(agent as never, 'edit', [call('pdf_pages_rotate', { pages: [2], quarterTurns: 1 })]);
  expect((await tools()).names).not.toContain('annotations_read');
  expect(annotate.set).toBeNull();
});

/** One pin on page 1, the bar open beside it. */
async function pinned() {
  const editor = await open(await textPdf());
  editor.setAi!(true, true);
  await offered();
  editor.annotate!();
  annotate.addPin(pageIdOf(0), { x: 100, y: 200 });
  flushSync();
  const { Bar, t, send: toDock } = annotateSlot.parts!;
  const { container } = renderSvelte(Bar, { t, send: toDock });
  const button = () => container.querySelector<HTMLButtonElement>('[data-annotate-send]')!;
  await waitFor(() => expect(button()?.disabled).toBe(false));
  return { editor, container, button };
}

it('Send sends what is on the page when it goes out, and nothing once the marks are gone', async () => {
  const { editor, button } = await pinned();
  /** a new pin on page 1, once the Send before it is over */
  const pinAgain = async () => {
    expect(annotate.set).toBeNull();
    if (!annotate.active) editor.annotate!();
    annotate.addPin(pageIdOf(0), { x: 100, y: 200 });
    flushSync();
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(annotate.sent).toBeNull();
    expect(requests).toHaveLength(0);
  };
  meanwhile.run = () => annotate.clear();
  fireEvent.click(button());
  await waitFor(() => expect(annotate.set).toBeNull());
  await pinAgain();

  // another file in the tab
  meanwhile.run = async () =>
    documentStore.getState().openBytes({ name: 'b.pdf', bytes: await textPdf() });
  fireEvent.click(button());
  await waitFor(() => expect(documentStore.getState().file?.name).toBe('b.pdf'));
  await pinAgain();

  // a second pin and an AI's edit: the page is read again
  drawn.length = 0;
  meanwhile.run = async () => {
    annotate.addPin(pageIdOf(0), { x: 50, y: 60 });
    await send(editor.agent as never, 'edit', [
      call('pdf_pages_rotate', { pages: [1], quarterTurns: 1 }),
    ]);
  };
  fireEvent.click(button());
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(drawn).toHaveLength(2);
  expect(drawn[1]!.set.pins).toHaveLength(2);
  expect(requests[0]!.annotation!.text).toContain('"x":50,"y":60');
  expect(requests[0]!.annotation!.text).toContain('turned by 90 degrees');
});

it('deleting the marked page drops its marks, and a moved page is named by its new number', async () => {
  const { editor, container, button } = await pinned();
  fireEvent.click(button());
  await waitFor(() => expect(annotate.sent).not.toBeNull());
  movePages(doc(), [1, 0]);
  documentStore.getState().refreshPages();
  expect(annotateSlot.parts!.sent()!.note).toContain('page 2');
  expect(annotateSlot.parts!.sent()!.read().output).toContain('The page is page 2 now.');
  deletePages(doc(), [1]);
  documentStore.getState().refreshPages();
  expect(annotate.set).toBeNull();
  expect(annotateSlot.parts!.sent()).toBeNull();
  // the bar follows the page that stands there now
  editor.annotate!();
  annotate.addPin(pageIdOf(0), { x: 10, y: 10 });
  flushSync();
  expect(container.querySelector('[data-pin-note="1"]')).not.toBeNull();
});

it("the PDF's File row has Annotate for AI only for an outside AI alone", async () => {
  const editor = await open(await textPdf());
  const { container } = renderSvelte(Ribbon, {});
  const button = () => container.querySelector<HTMLButtonElement>('[data-annotate-open]');
  expect(button()).toBeNull();
  editor.setOutsideAi!(['Codex']);
  await offered();
  flushSync();
  expect(button()!.getAttribute('aria-label')).toBe('Annotate for AI');
  fireEvent.click(button()!);
  flushSync();
  expect(annotate.active).toBe(true);
  expect(button()!.getAttribute('aria-pressed')).toBe('true');
  editor.setAi!(true, true);
  await waitFor(() => expect(button()).toBeNull());
});

// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import AttachmentsPanel from '@/app/components/panels/AttachmentsPanel.svelte';
import { useEditActions } from '@/app/editor/hooks/useEditActions';
import { setPlatform, type Platform } from '@/platform';
import { useDocumentStore } from '@/app/stores/documentStore';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  editorStore,
} from '@/app/editor/editorSession';
import { addAttachment, listAttachments } from '@/engine/pdfium/attachments';
import { encryptDocument, PERMISSION, unlockOwner } from '@/engine/pdfium/security';
import { readPage } from '@/engine/text/session';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { exportAttachment } from '@/app/document/exportActions';
import { unzlibSync } from 'fflate';
import * as pngEncoder from '@/engine/text/util/externalImageEdit';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/web-svelte/reactive', async (original) => ({
  ...(await original<typeof import('@/web-svelte/reactive')>()),
  t: (key: string) => key,
}));
const saveAs = vi.fn<Platform['saveAs']>();
beforeEach(() => {
  saveAs.mockReset().mockResolvedValue({ ok: true });
  setPlatform({ openFiles: vi.fn(), saveAs, openExternal: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
const mounted: ReturnType<typeof mount>[] = [];
function setup() {
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(AttachmentsPanel, { target }));
  flushSync();
}

afterEach(async () => {
  cleanup();
  for (const item of mounted.splice(0)) await unmount(item);
  document.body.replaceChildren();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
async function openObjects(permissions?: number) {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'objects.pdf', bytes: await makeFixture('blank') });
  await attachToCurrentDocument();
  readPage(editorStore, 0);
  const image = new InsertImageCommand({
    pageIndex: 0,
    rgba: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
    pixelWidth: 2,
    pixelHeight: 1,
    x: 10,
    y: 10,
    width: 2,
    height: 1,
  });
  editorStore.dispatch(image);
  const doc = useDocumentStore.getState().doc!;
  addAttachment(doc, 'report.txt', new TextEncoder().encode('original attachment'));
  useDocumentStore.getState().bump();
  if (permissions !== undefined) {
    await currentDocumentBytes();
    encryptDocument(doc, { userPassword: 'reader', ownerPassword: 'owner', permissions });
    await useDocumentStore
      .getState()
      .openBytes({ name: 'objects.pdf', bytes: doc.save() }, 'reader');
    await attachToCurrentDocument();
  }
  readPage(editorStore, 0);
  editorStore.selection.selectImage(editorStore.document!.page(0).images[0]!.id);
  return useDocumentStore.getState().doc!;
}

describe('PDF attachment and selected-image exports', () => {
  it('attachment save rejects a real encrypted copy-denied document', async () => {
    await openObjects(PERMISSION.PRINT);
    setup();
    fireEvent.click(screen.getByTitle('panels.attachmentSave'));
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('selected-image save rejects a real encrypted copy-denied document', async () => {
    await openObjects(PERMISSION.PRINT);
    const { result } = renderHook(useEditActions);
    await result.current.extractSelectedImage();
    expect(saveAs).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'attachment output retains original bytes and source history when delivery=%s',
    async (ok) => {
      await openObjects();
      saveAs.mockResolvedValue({ ok, ...(ok ? {} : { cancelled: true }) });
      const bytes = await currentDocumentBytes();
      const history = editorStore.history.size();
      const dirty = useDocumentStore.getState().dirty;
      setup();
      fireEvent.click(screen.getByTitle('panels.attachmentSave'));
      flushSync();
      await vi.waitFor(() => expect(saveAs).toHaveBeenCalledOnce());
      expect(saveAs.mock.calls[0]![0]).toBe('report.txt');
      expect(new TextDecoder().decode(saveAs.mock.calls[0]![1])).toBe('original attachment');
      expect(await currentDocumentBytes()).toEqual(bytes);
      expect(editorStore.history.size()).toEqual(history);
      expect(useDocumentStore.getState().dirty).toBe(dirty);
    },
  );

  it('owner unlock permits selected-image PNG export without cleaning the source', async () => {
    const doc = await openObjects(PERMISSION.PRINT);
    expect(unlockOwner(doc, 'owner')).toBe(true);
    const history = editorStore.history.size();
    const { result } = renderHook(useEditActions);
    await result.current.extractSelectedImage();
    expect(saveAs).toHaveBeenCalledOnce();
    const [name, png] = saveAs.mock.calls[0]!;
    expect(name).toBe('image-p1.png');
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBe(2);
    expect(new DataView(png.buffer, png.byteOffset).getUint32(20)).toBe(1);
    const dataLength = new DataView(png.buffer, png.byteOffset).getUint32(33);
    expect([...unzlibSync(png.subarray(41, 41 + dataLength))]).toEqual([
      0, 255, 0, 0, 255, 0, 0, 255, 255,
    ]);
    expect(editorStore.history.size()).toEqual(history);
    expect(useDocumentStore.getState().dirty).toBe(false);
  });

  it.each(['close', 'revision', 'failed-open'] as const)(
    'selected-image output is discarded after source %s during PNG encoding',
    async (change) => {
      await openObjects();
      const realEncoder = pngEncoder.encodeRgbaAsPng;
      let release!: () => void;
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      vi.spyOn(pngEncoder, 'encodeRgbaAsPng').mockImplementationOnce(async (pixels) => {
        const png = await realEncoder(pixels);
        entered();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return png;
      });
      const { result } = renderHook(useEditActions);
      const pending = result.current.extractSelectedImage();
      await started;
      if (change === 'close') useDocumentStore.getState().close();
      else if (change === 'revision') useDocumentStore.getState().bump();
      else
        await expect(
          useDocumentStore.getState().openBytes({ name: 'broken.pdf', bytes: new Uint8Array([1]) }),
        ).rejects.toThrow();
      release();
      await pending;
      expect(saveAs).not.toHaveBeenCalled();
    },
  );

  it('an attachment row from an older revision cannot export a reassigned target', async () => {
    const doc = await openObjects();
    const row = listAttachments(doc)[0]!;
    const revision = useDocumentStore.getState().revision;
    useDocumentStore.getState().bump();
    expect(await exportAttachment(doc, row, revision)).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('attachment snapshot completion cannot export after source close', async () => {
    const doc = await openObjects();
    const pending = exportAttachment(
      doc,
      listAttachments(doc)[0]!,
      useDocumentStore.getState().revision,
    );
    useDocumentStore.getState().close();
    expect(await pending).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('owner unlock permits the exact original attachment bytes', async () => {
    const doc = await openObjects(PERMISSION.PRINT);
    expect(unlockOwner(doc, 'owner')).toBe(true);
    expect(
      await exportAttachment(doc, listAttachments(doc)[0]!, useDocumentStore.getState().revision),
    ).toBe(true);
    expect(new TextDecoder().decode(saveAs.mock.calls[0]![1])).toBe('original attachment');
    expect(useDocumentStore.getState().dirty).toBe(false);
  });

  it.each(['attachment', 'image'] as const)(
    '%s export rejects an active open intent while the old document remains visible',
    async (kind) => {
      const doc = await openObjects();
      useDocumentStore.setState({ loading: true });
      if (kind === 'attachment')
        await exportAttachment(doc, listAttachments(doc)[0]!, useDocumentStore.getState().revision);
      else {
        const { result } = renderHook(useEditActions);
        await result.current.extractSelectedImage();
      }
      expect(saveAs).not.toHaveBeenCalled();
    },
  );
});

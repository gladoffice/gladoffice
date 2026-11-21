// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createAnnotation } from '@/engine/pdfium/annots';
import AnnotLayer from '@/app/components/stage/AnnotLayer.svelte';
import CommentsPanel from '@/app/components/panels/CommentsPanel.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { initI18n } from '@/app/i18n.svelte';

const mounted: ReturnType<typeof mount>[] = [];

beforeEach(async () => {
  await initI18n();
  const doc = await PdfDocument.open(await makeFixture('blank'));
  // Unrelated annotations may share an /NM (pdf-note-margin.md); rendering must not throw.
  for (const [i, contents] of ['First note', 'Second note'].entries())
    createAnnotation(doc, 0, {
      subtype: 1,
      name: 'duplicate',
      contents,
      rect: { left: 10 + i * 40, bottom: 10, right: 30 + i * 40, top: 30 },
    });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'duplicate.pdf', bytes });
});

afterEach(async () => {
  for (const m of mounted.splice(0)) await unmount(m);
  document.body.replaceChildren();
  documentStore.getState().close();
});

function target() {
  const element = document.createElement('div');
  document.body.append(element);
  return element;
}

it('the comments panel lists annotations that share a name', () => {
  const panel = target();
  mounted.push(mount(CommentsPanel, { target: panel }));
  flushSync();
  expect(panel.textContent).toContain('First note');
  expect(panel.textContent).toContain('Second note');
});

it('the annotation layer draws annotations that share a name', () => {
  const layer = target();
  mounted.push(mount(AnnotLayer, { target: layer, props: { pageIndex: 0, zoom: 1, revision: 0 } }));
  flushSync();
  expect(layer.querySelectorAll('[data-testid^="annot-0-"]')).toHaveLength(2);
});

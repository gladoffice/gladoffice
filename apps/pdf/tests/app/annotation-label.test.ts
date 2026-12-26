// SPDX-License-Identifier: Apache-2.0
// The label of an annotation, which a refused edit tells the AI (docs/spec/agent-rpc.md, Places).
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { annotationActions } from '@/app/annotations/annotationActions';
import { annotates, pdfEdits } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import { ANNOT } from '@/engine/pdfium/annots';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';

afterEach(() => documentStore.getState().close());

const open = (bytes: Uint8Array, password?: string) =>
  documentStore.getState().openBytes({ name: 'a.pdf', bytes }, password);

async function forbidCopy() {
  const doc = documentStore.getState().doc!;
  encryptDocument(doc, {
    userPassword: 'reader',
    ownerPassword: 'owner',
    permissions: PERMISSION.ANNOTATE,
  });
  await open(doc.save(), 'reader');
}

it('a note in a PDF that forbids copying is named by its page, without its words', async () => {
  await open(await makeFixture('blank'));
  expect(annotates([0], 'Call Ann')).toBe('annotate: page 1, note "Call Ann"');
  await forbidCopy();
  expect(annotates([0], 'Call Ann')).toBe('annotate: page 1');
});

it('deleting a PDF note names it in the refusal, unless copying is forbidden', async () => {
  const note = {
    subtype: ANNOT.TEXT,
    rect: { left: 20, bottom: 20, right: 40, top: 40 },
    contents: 'Call Ann',
  };
  await open(await makeFixture('blank'));
  await annotationActions.create(0, note);
  const before = pdfEdits.count;
  await annotationActions.remove(0, 0);
  expect(pdfEdits.since(before)).toEqual(['annotate: page 1, note "Call Ann"']);

  await forbidCopy();
  await annotationActions.create(0, note);
  const restricted = pdfEdits.count;
  await annotationActions.remove(0, 0);
  expect(pdfEdits.since(restricted)).toEqual(['annotate: page 1']);
});

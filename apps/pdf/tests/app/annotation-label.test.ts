// SPDX-License-Identifier: Apache-2.0
// The label of an annotation, which a refused edit tells the AI (docs/spec/agent-rpc.md, Places).
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { annotates } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';

afterEach(() => documentStore.getState().close());

it('a note in a PDF that forbids copying is named by its page, without its words', async () => {
  const open = (bytes: Uint8Array, password?: string) =>
    documentStore.getState().openBytes({ name: 'a.pdf', bytes }, password);
  await open(await makeFixture('blank'));
  expect(annotates([0], 'Call Ann')).toBe('annotate: page 1, note "Call Ann"');
  const doc = documentStore.getState().doc!;
  encryptDocument(doc, {
    userPassword: 'reader',
    ownerPassword: 'owner',
    permissions: PERMISSION.ANNOTATE,
  });
  await open(doc.save(), 'reader');
  expect(annotates([0], 'Call Ann')).toBe('annotate: page 1');
});

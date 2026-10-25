// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { documentStore } from '@/app/stores/documentStore';
import { makeFixture } from './helpers/fixtures';

describe('documentStore', () => {
  it('opens bytes, tracks pages and revisions, and closes', async () => {
    const bytes = await makeFixture('two-pages');
    const s = documentStore.getState();
    await s.openBytes({ name: 'two.pdf', bytes });
    let st = documentStore.getState();
    expect(st.pages).toHaveLength(2);
    expect(st.dirty).toBe(false);
    const base = st.pageRevisions.slice();
    st.bump(1);
    st = documentStore.getState();
    expect(st.pageRevisions).toEqual([base[0], base[1]! + 1]);
    expect(st.dirty).toBe(true);
    st.bump();
    st = documentStore.getState();
    expect(st.pageRevisions).toEqual([base[0]! + 1, base[1]! + 2]);
    st.close();
    st = documentStore.getState();
    expect(st.doc).toBeNull();
    expect(st.pages).toEqual([]);
  });

  it('surfaces password errors without keeping a half-open state', async () => {
    const s = documentStore.getState();
    await expect(
      s.openBytes({ name: 'bad.pdf', bytes: new Uint8Array([0]) }),
    ).rejects.toMatchObject({ code: 'INVALID_FILE' });
    expect(documentStore.getState().loading).toBe(false);
  });
});

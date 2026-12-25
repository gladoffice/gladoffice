// SPDX-License-Identifier: Apache-2.0
// Signing, its library and the runner of form scripts load on use (docs/spec/editors/pdf.md,
// Loaded on use), and with the line lost the user reads our words, never the browser's.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import SignDialog from '@/app/components/dialogs/SignDialog.svelte';
import SignaturesPanel from '@/app/components/panels/SignaturesPanel.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import { t } from '@/app/i18n.svelte';
import { protectActions, signStore } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';

const lost = vi.hoisted(() => 'Failed to fetch dynamically imported module');
vi.mock('@/engine/sign', () => {
  throw new TypeError(lost);
});
vi.mock('@/engine/sign/verifyDetailed', () => {
  throw new TypeError(lost);
});

const mounted: ReturnType<typeof mount>[] = [];
const show = (component: ReturnType<typeof mount>) => {
  mounted.push(component);
  flushSync();
};
const target = document.body;
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  uiStore.setState({ errorDialog: null, busy: null });
  signStore.getState().setId(null);
  documentStore.getState().close();
  vi.restoreAllMocks();
});

const src = resolve(__dirname, '../../src');
/** every module the editor's entry imports statically, and the packages among them */
function firstOpen() {
  const files = new Set([resolve(src, 'web/index.ts')]);
  const packages = new Set<string>();
  // a Set gives the loop also what is added meanwhile
  for (const file of files) {
    const code = readFileSync(file, 'utf8');
    for (const [, specifier] of code.matchAll(
      /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
    )) {
      const own = specifier!.startsWith('@/')
        ? resolve(src, specifier!.slice(2))
        : specifier!.startsWith('.') && resolve(dirname(file), specifier!);
      if (!own) packages.add(specifier!);
      else {
        const found = [own, `${own}.ts`, `${own}.svelte.ts`, `${own}/index.ts`].find(
          (path) => /\.(?:ts|svelte)$/.test(path) && existsSync(path),
        );
        if (found) files.add(found);
      }
    }
  }
  return { files: [...files].map((f) => relative(src, f).replaceAll('\\', '/')), packages };
}

it("the PDF editor's first open holds neither signing with its library nor the script runner", () => {
  const { files, packages } = firstOpen();
  expect(files).toContain('app/protect/protectActions.ts');
  expect(files).toContain('engine/pdfium/document.ts');
  expect(packages).not.toContain('node-forge');
  expect(
    files.filter((file) =>
      /^engine\/(?:sign\/(?:index|cms|pkcs12|verify\w*)|forms\/scriptRunner)\.ts$/.test(file),
    ),
  ).toEqual([]);
});

async function openSigned() {
  const { createSelfSignedId, signDocument } =
    await vi.importActual<typeof import('@/engine/sign')>('@/engine/sign');
  const { id } = await createSelfSignedId({ name: 'Ann', password: 'x' });
  const bytes = await signDocument(await makeFixture('text'), { id, pageIndex: 0 });
  await documentStore.getState().openBytes({ name: 'signed.pdf', bytes });
}

it('a signed PDF shows that it is signed, and is saved so, without the code that checks it', async () => {
  await openSigned();
  show(mount(StatusBar, { target }));
  expect(screen.getByTestId('status-signed')).toBeInTheDocument();
  const { saveDocument } = await import('@/app/document/saveDocument');
  const { doc, file } = documentStore.getState();
  const saved = saveDocument(doc!);
  expect(saved.subarray(0, file!.bytes.length)).toEqual(file!.bytes);
});

it('the Signatures panel says in our words that the check could not load', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await openSigned();
  show(mount(SignaturesPanel, { target }));
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(screen.getByRole('alert').textContent).toBe(t('dialogs.error.unexpected'));
});

it('a digital ID whose code cannot load is not called unreadable', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(protectActions, 'pickIdFile').mockResolvedValue({
    name: 'ann.p12',
    bytes: new Uint8Array([1]),
  });
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  show(mount(SignDialog, { target, props: { onClose: () => {}, payload: { pageIndex: 0 } } }));
  fireEvent.click(screen.getByTestId('sign-pick-id'));
  await waitFor(() => expect(screen.getByTestId('sign-load-id')).toBeEnabled());
  fireEvent.click(screen.getByTestId('sign-load-id'));
  await waitFor(() => expect(screen.getByText(t('dialogs.error.unexpected'))).toBeInTheDocument());
  expect(screen.queryByText(t('signatures.certificateUnreadable'))).toBeNull();
});

it('creating a digital ID whose code cannot load says so and creates nothing', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await protectActions.createId({ name: 'Ann', password: 'x', years: 1 })).toBeNull();
  expect(uiStore.getState().errorDialog?.message).toBe(t('dialogs.error.unexpected'));
  expect(uiStore.getState().busy).toBeNull();
});

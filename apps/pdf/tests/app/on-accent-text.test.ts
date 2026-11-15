// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/dom';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import Toasts from '@/app/components/Toasts.svelte';
import Button from '@/app/components/dialogs/Button.svelte';
import { uiStore } from '@/app/stores/uiStore';
import toastsSource from '@/app/components/Toasts.svelte?raw';
import buttonSource from '@/app/components/dialogs/Button.svelte?raw';

let toasts: ReturnType<typeof mount>;
let button: ReturnType<typeof mount>;
afterEach(async () => {
  await unmount(toasts);
  await unmount(button);
  document.body.replaceChildren();
  uiStore.setState({ toasts: [] });
});

// In the dark theme the palette's white is the dark surface colour, which is unreadable
// on red and green; text on those status colours uses the on-accent token instead.

/** the declarations of `.name { ... }` in a component's <style> */
function rule(source: string, name: string) {
  return new RegExp(`\\n  \\.${name} \\{([^}]*)\\}`).exec(source)?.[1] ?? '';
}

it('PDF error and success toasts and the danger button keep light text in both themes', () => {
  uiStore.setState({
    toasts: [
      { id: 1, kind: 'error', message: 'Failed' },
      { id: 2, kind: 'success', message: 'Saved' },
      { id: 3, kind: 'info', message: 'Note' },
    ],
  });
  const target = document.createElement('div');
  document.body.append(target);
  toasts = mount(Toasts, { target });
  flushSync();
  button = mount(Button, {
    target,
    props: {
      variant: 'danger',
      children: createRawSnippet(() => ({ render: () => '<span>Delete</span>' })),
    },
  });
  flushSync();
  expect(screen.getByRole('button', { name: 'Failed' })).toHaveClass('toast', 'error');
  expect(screen.getByRole('button', { name: 'Saved' })).toHaveClass('toast', 'success');
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('danger');
  for (const [source, name] of [
    [toastsSource, 'error'],
    [toastsSource, 'success'],
    [buttonSource, 'danger'],
  ])
    expect(rule(source, name)).toContain('color: var(--pdf-on-accent);');
  // The info toast is drawn inverted (text colour on the text-colour background).
  const note = screen.getByRole('button', { name: 'Note' });
  expect(note).toHaveClass('toast');
  expect(note).not.toHaveClass('error', 'success');
  expect(rule(toastsSource, 'toast')).toContain('color: var(--surface);');
  expect(note.parentElement).toHaveAttribute('popover', 'manual');
  expect(note.parentElement).toHaveClass('toasts');
  flushSync(() => fireEvent.click(note));
  expect(screen.queryByRole('button', { name: 'Note' })).toBeNull();
});

// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/dom';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import Toasts from '@/app/components/Toasts.svelte';
import Button from '@/app/components/dialogs/Button.svelte';
import { useUiStore } from '@/app/stores/uiStore';

let toasts: ReturnType<typeof mount>;
let button: ReturnType<typeof mount>;
afterEach(async () => {
  await unmount(toasts);
  await unmount(button);
  document.body.replaceChildren();
  useUiStore.setState({ toasts: [] });
});

// In the dark theme Tailwind's white is the dark surface colour, which is unreadable
// on red and green; text on those status colours uses the on-accent token instead.
it('PDF error and success toasts and the danger button keep light text in both themes', () => {
  useUiStore.setState({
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
  for (const name of ['Failed', 'Saved', 'Delete']) {
    const element = screen.getByRole('button', { name });
    expect(element.className).toContain('text-(--pdf-on-accent)');
    expect(element.className).not.toContain('text-white');
  }
  // The info toast is drawn inverted (text colour on the text-colour background).
  const note = screen.getByRole('button', { name: 'Note' });
  expect(note.className).toContain('text-white');
  expect(note.parentElement).toHaveAttribute('popover', 'manual');
  expect(note.parentElement).toHaveClass('pointer-events-none');
  flushSync(() => fireEvent.click(note));
  expect(screen.queryByRole('button', { name: 'Note' })).toBeNull();
});

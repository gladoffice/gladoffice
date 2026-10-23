// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import Toasts from '@/app/components/Toasts.svelte';
import { Button } from '@/app/components/dialogs/Modal';
import { useUiStore } from '@/app/stores/uiStore';

let toasts: ReturnType<typeof mount>;
afterEach(async () => {
  await unmount(toasts);
  cleanup();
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
  render(createElement(Button, { variant: 'danger', children: 'Delete' }));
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

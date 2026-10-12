// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Toasts } from '@/app/components/Toasts';
import { Button } from '@/app/components/dialogs/Modal';
import { useUiStore } from '@/app/stores/uiStore';

afterEach(() => {
  cleanup();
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
  const view = render(
    <>
      <Toasts />
      <Button variant="danger">Delete</Button>
    </>,
  );
  for (const name of ['Failed', 'Saved', 'Delete']) {
    const element = view.getByRole('button', { name });
    expect(element.className).toContain('text-(--pdf-on-accent)');
    expect(element.className).not.toContain('text-white');
  }
  // The info toast is drawn inverted (text colour on the text-colour background).
  expect(view.getByRole('button', { name: 'Note' }).className).toContain('text-white');
});

// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import { screen } from '@testing-library/dom';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import Button from '@/app/components/dialogs/Button.svelte';
import buttonSource from '@/app/components/dialogs/Button.svelte?raw';

let button: ReturnType<typeof mount>;
afterEach(async () => {
  await unmount(button);
  document.body.replaceChildren();
});

// In the dark theme the palette's white is the dark surface colour, which is unreadable
// on red; text on that status colour uses the on-accent token instead. (Toasts are the
// editors' shared toast: packages/ui/tests/toast-host.test.ts.)

/** the declarations of `.name { ... }` in a component's <style> */
function rule(source: string, name: string) {
  return new RegExp(`\\n  \\.${name} \\{([^}]*)\\}`).exec(source)?.[1] ?? '';
}

it('PDF danger button keeps light text in both themes', () => {
  const target = document.createElement('div');
  document.body.append(target);
  button = mount(Button, {
    target,
    props: {
      variant: 'danger',
      children: createRawSnippet(() => ({ render: () => '<span>Delete</span>' })),
    },
  });
  flushSync();
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('danger');
  expect(rule(buttonSource, 'danger')).toContain('color: var(--pdf-on-accent);');
});

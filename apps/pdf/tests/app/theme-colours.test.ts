// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('PDF chrome defines its semantic colours for light, dark and system themes', () => {
  const tokens = readFileSync('../../packages/ui/src/tokens.css', 'utf8');
  const light = tokens.match(/\n:root \{([^}]+)\}/)![1]!;
  const dark = tokens.match(/\n\[data-theme='dark'\] \{([^}]+)\}/)![1]!;
  const system = tokens.match(
    /:root:not\(\[data-theme='light'\]\):not\(\[data-theme='dark'\]\) \{([^}]+)\}/,
  )![1]!;
  for (const name of [
    '--pdf-search-hit',
    '--pdf-search-hit-active',
    '--pdf-search-hit-outline',
    '--pdf-selection',
    '--pdf-selection-outline',
    '--pdf-redaction-selection',
    '--checker-a',
    '--checker-b',
    '--pdf-page-shadow',
    '--warning',
  ]) {
    const declaration = new RegExp(`${name}:\\s*([^;]+);`);
    expect(light, `${name} in light`).toMatch(declaration);
    expect(dark, `${name} in dark`).toMatch(declaration);
    expect(system.match(declaration)?.[1], `${name} in system dark`).toBe(
      dark.match(declaration)?.[1],
    );
  }
  const theme = readFileSync('src/web/theme.css', 'utf8');
  const checker = readFileSync('src/app/components/ribbon/ColorButton.svelte', 'utf8');
  expect(checker).toContain('var(--checker-a)');
  expect(checker).toContain('var(--checker-b)');
  expect(theme).toContain('--color-red-600: var(--danger)');
  expect(theme).toContain('--color-green-700: var(--success)');
  expect(theme).toContain('--color-amber-700: var(--warning)');
  expect(readFileSync('src/app/components/stage/PageView.svelte', 'utf8')).toContain(
    'box-shadow: var(--pdf-page-shadow)',
  );
  // the dialogs' backdrop is the shared frame's, on the same token
  expect(readFileSync('../../packages/ui/src/dialog-frame.css', 'utf8')).toMatch(
    /::backdrop \{\s*background: var\(--color-bg-overlay\);/,
  );
});

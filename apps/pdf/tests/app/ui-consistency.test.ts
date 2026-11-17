// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the PDF editor's UI font, focus ring, dialog
// primary buttons and menus.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

// the app project runs in jsdom, from the package root
const src = resolve('src') + '/';
const read = (path: string) => readFileSync(join(src, path), 'utf8');

/** every stylesheet and Svelte component under src, with its CSS comments removed */
function styles(dir = src): [string, string][] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return styles(path);
    if (!/\.(css|svelte)$/.test(entry.name)) return [];
    return [[path.slice(src.length), readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]];
  });
}

/** the `{…}` bodies of the rules whose selector names :focus-visible */
const focusRules = (css: string) =>
  [...css.matchAll(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/g)].map((m) => ({
    selector: m[1]!.trim(),
    body: m[2]!,
  }));

it('the PDF chrome uses the shared UI font', () => {
  expect(read('app/base.css')).toMatch(/html,\s*:host\s*\{[^}]*font-family: var\(--font-ui\);/);
  for (const [path, css] of styles())
    expect(css, path).not.toMatch(/font-family:[^;]*'Segoe UI'[^;]*Roboto/);
});

it('the PDF editor draws no focus ring of its own but the inset one on the page stage', () => {
  const own: string[] = [];
  for (const [path, css] of styles())
    for (const rule of focusRules(css))
      if (/outline|box-shadow/.test(rule.body)) own.push(`${path}: ${rule.selector}`);
  expect(own).toEqual([
    'app/components/stage/PageStage.svelte: .stage:focus-visible',
    // a selected decoration's outline on the page, shared with its selected state
    'web-svelte/DecorationSelection.svelte: .member.selected,\n  .member:focus-visible',
    // the resize handle is a 5 px full-height bar: its ring is drawn inside it
    'web-svelte/SidebarResize.svelte: div:focus-visible',
  ]);
  const stage = focusRules(read('app/components/stage/PageStage.svelte'))[0]!.body;
  expect(stage).toContain('outline: 2px solid var(--accent)');
  expect(stage).toContain('outline-offset: -2px');
});

it('the Page size and N-up dialogs fill their primary button with the kind colour', () => {
  const css = read('web-svelte/PageToolsDialog.svelte');
  expect(css).toMatch(/button\.primary \{[^}]*background: var\(--accent\);/);
  expect(css).not.toContain('--color-btn-primary');
  expect(read('web-svelte/XfaWarning.svelte')).not.toContain('--color-btn-primary');
});

it('the PDF menus take the shared menu look with a neutral hover', () => {
  const css = read('web-svelte/ActionMenu.svelte');
  const menu = css.match(/\.action-menu \{([^}]*)\}/)![1]!;
  expect(menu).toContain('border-radius: 8px');
  expect(menu).toContain('padding: 4px');
  expect(menu).toContain('border: 1px solid var(--border)');
  expect(menu).toContain('box-shadow: var(--shadow-menu)');
  const item = css.match(/\.item \{([^}]*)\}/)![1]!;
  expect(item).toContain('min-height: 29px');
  expect(item).toContain('padding: 7px 10px');
  expect(item).toContain('border-radius: 5px');
  expect(css).toMatch(/\.item:focus \{\s*background-color: var\(--hover\);\s*\}/);
});

/** WCAG contrast of two #rrggbb colours */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

it('the PDF File button and primary buttons read 4.5:1 at rest, hover and open in both themes', () => {
  const theme = read('web/theme.css');
  const tokens = readFileSync(resolve('../../packages/ui/src/tokens.css'), 'utf8');
  const surface = [...tokens.matchAll(/--surface: (#[0-9a-f]{6});/g)].map((m) => m[1]!);
  const light = theme.match(
    /:root \{[^}]*--accent: (#[0-9a-f]{6});\s*--accent-dark: (#[0-9a-f]{6});/,
  )!;
  const dark = theme.match(
    /\[data-theme='dark'\] \{\s*--accent: (#[0-9a-f]{6});\s*--accent-dark: (#[0-9a-f]{6});/,
  )!;
  for (const fill of [light[1]!, light[2]!])
    expect(contrast(surface[0]!, fill)).toBeGreaterThanOrEqual(4.5);
  for (const fill of [dark[1]!, dark[2]!])
    expect(contrast(surface[1]!, fill)).toBeGreaterThanOrEqual(4.5);
  for (const dialog of ['web-svelte/PageToolsDialog.svelte', 'web-svelte/XfaWarning.svelte'])
    expect(read(dialog)).not.toContain('--pdf-on-accent');
});

it('the PDF ribbon selects take the shared form look and the label spacer holds no glyph', () => {
  expect(read('app/styles.css')).toMatch(/^[^{]*@import '@gladoffice\/ui\/form-controls\.css';/);
  expect(read('app/components/ribbon/tabs/EditTab.svelte')).toContain(
    'class="font-row gladoffice-form"',
  );
  expect(read('app/components/ribbon/tabs/ReviewTab.svelte')).toContain(
    'class="stroke-row gladoffice-form"',
  );
  expect(read('app/components/ribbon/RibbonGroup.svelte')).toContain(
    '<div class="label-spacer" aria-hidden="true"></div>',
  );
});

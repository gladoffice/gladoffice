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

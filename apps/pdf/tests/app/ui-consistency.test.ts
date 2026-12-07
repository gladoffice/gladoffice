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

it('the PDF dialogs take the shared dialog frame and no local rule fights it', () => {
  expect(read('app/styles.css')).toMatch(/^[^{]*@import '@gladoffice\/ui\/dialog-frame\.css';/);
  // the wrapper's card, title bar and close button are the frame's
  const modal = read('app/components/dialogs/Modal.svelte');
  expect(modal).toContain("'gladoffice-dialog'");
  expect(modal).toContain('class="gladoffice-dialog-header"');
  expect(modal).toContain('class="gladoffice-dialog-title"');
  expect(modal).toContain('class="gladoffice-dialog-close"');
  const modalCss = modal.slice(modal.indexOf('<style>'));
  for (const value of ['border-radius', 'padding:', 'box-shadow', 'background', 'border-style'])
    expect(modalCss.replace(/\.sr-only \{[^}]*\}/, ''), value).not.toContain(value);
  // the dialogs that bypass the wrapper take it too, with a close button
  for (const path of [
    'web-svelte/PageToolsDialog.svelte',
    'web-svelte/XfaWarning.svelte',
    'web-svelte/CjkRegionMenu.svelte',
    'web-svelte/ImageTools.svelte',
  ]) {
    const source = read(path);
    expect(source, path).toMatch(/class="[^"]*\bgladoffice-dialog\b/);
    expect(source, path).toContain('class="gladoffice-dialog-close"');
    expect(source, path).toContain('class="gladoffice-dialog-actions"');
    expect(source, path).toContain('class="gladoffice-dialog-primary"');
    expect(source.slice(source.indexOf('<style>')), path).not.toMatch(
      /box-shadow: var\(--shadow-modal|button\.primary|\.confirm|--color-btn-primary/,
    );
  }
  expect(read('app/components/dialogs/form.css')).not.toContain('.pdf-actions');
  expect(read('app/components/dialogs/Button.svelte')).toContain('gladoffice-dialog-primary');
});

it('every PDF dialog footer is the shared actions row with the primary last', () => {
  let rows = 0;
  for (const [path, source] of styles(src)) {
    if (!path.endsWith('.svelte')) continue;
    const raw = read(path);
    expect(raw, path).not.toContain('pdf-actions');
    for (const m of raw.matchAll(
      /<(div|footer)\b[^>]*class="[^"]*gladoffice-dialog-actions[^"]*"[^>]*>(.*?)<\/\1>/gs,
    )) {
      rows++;
      // a primary is the last button of its branch: a later button follows an {:else} or {/if}
      const body = m[2]!;
      for (const primary of body.matchAll(/variant="primary"|gladoffice-dialog-primary/g)) {
        const rest = body.slice(primary.index);
        const next = rest.search(/<(Button|button)\b/);
        if (next >= 0) expect(rest.slice(0, next), path).toMatch(/\{:else|\{\/if\}/);
      }
    }
    void source;
  }
  expect(rows).toBeGreaterThanOrEqual(30);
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
  // the frame paints the primary with --accent on --on-accent (else --surface)
  expect(readFileSync(resolve('../../packages/ui/src/dialog-frame.css'), 'utf8')).toMatch(
    /gladoffice-dialog-primary\)\s*\{[^}]*background: var\(--accent\);[^}]*var\(--surface\)/,
  );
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

/** the `{…}` bodies of the rules whose selector matches `selector` */
const rulesFor = (css: string, selector: RegExp) =>
  [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter((m) => selector.test(m[1]!)).map((m) => m[2]!);

it('the PDF dialogs and the page-tools dialog take the shared form look and no local rule resets it', () => {
  // one opt-in on the dialog wrapper reaches every dialog's fields (Crop, Split, OCR…)
  expect(read('app/components/dialogs/Modal.svelte')).toContain("'gladoffice-form'");
  for (const path of [
    'app/components/dialogs/CropDialog.svelte',
    'app/components/dialogs/SplitDialog.svelte',
    'app/components/dialogs/OcrDialog.svelte',
  ])
    expect(read(path), path).toContain('<Modal');
  // the Pages ribbon's Page size and Split into grid dialog bypasses the wrapper
  const tools = read('web-svelte/PageToolsDialog.svelte');
  expect(tools).toMatch(/class="page-tools-dialog gladoffice-dialog gladoffice-form"/);
  // no local rule draws the select's OS look back or wipes its chevron and its room
  const fieldRules = [
    ...rulesFor(read('app/components/dialogs/form.css'), /\.pdf-input(?![-\w:])/),
    ...rulesFor(tools.slice(tools.indexOf('<style>')), /(^|[\s,])(select|input)\s*$/m),
  ];
  expect(fieldRules.length).toBeGreaterThanOrEqual(2);
  for (const body of fieldRules)
    expect(body).not.toMatch(/appearance|background(-image)?:|padding/);
  for (const [path, css] of styles())
    if (path.includes('dialogs/') || path.includes('PageToolsDialog'))
      expect(css, path).not.toMatch(/(^|[^-])appearance:/m);
});

it('a disabled PDF colour button marks its state and draws its caption with no grey of its own', () => {
  const source = read('app/components/ribbon/ColorButton.svelte');
  // the dimmed caption is a disabled control's, like the native disabled buttons beside it
  expect(source).toContain('disabled={disabled ?? false}');
  expect(source).toContain(':global(.color-tool:disabled)');
  const css = source.slice(source.indexOf('<style>'));
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  for (const body of rulesFor(css, /\.caption/)) expect(body).not.toContain('color');
});

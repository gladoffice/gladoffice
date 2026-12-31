// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { en } from '@/locales/en';
import { artboardStringsIn } from '@gladoffice/artboard/strings-in';
import ts from 'typescript';
import { parse } from 'svelte/compiler';

const artboardGerman = await artboardStringsIn('de');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|svelte)$/.test(name)) out.push(p);
  }
  return out;
}

function has(dictionary: unknown, key: string): boolean {
  return typeof (dictionary as Record<string, unknown>)[key] === 'string';
}

function unwrapped(expression: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isSatisfiesExpression(expression)
  )
    expression = expression.expression;
  return expression;
}

function literalText(expression: ts.Expression | undefined): string | undefined {
  if (!expression) return undefined;
  const value = unwrapped(expression);
  return ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)
    ? value.text
    : undefined;
}

function hasExplicitCount(options: ts.Expression | undefined): boolean {
  if (!options) return false;
  const object = unwrapped(options);
  if (!ts.isObjectLiteralExpression(object)) return false;
  let count = false;
  for (const property of object.properties) {
    // A later spread/computed key may overwrite an earlier count. Require a
    // statically visible count after it rather than guessing about other objects.
    if (ts.isSpreadAssignment(property)) {
      count = false;
      continue;
    }
    const name = ts.isComputedPropertyName(property.name)
      ? literalText(property.name.expression)
      : property.name.text;
    if (name === undefined) count = false;
    if (name !== 'count') continue;
    count = ts.isShorthandPropertyAssignment(property);
    if (ts.isPropertyAssignment(property)) {
      const value = unwrapped(property.initializer);
      // Dynamic numeric expressions are checked by the app's TypeScript gate;
      // obvious non-numeric literals cannot select a plural variant.
      count = !(
        ts.isStringLiteralLike(value) ||
        ts.isObjectLiteralExpression(value) ||
        ts.isArrayLiteralExpression(value) ||
        ts.isArrowFunction(value) ||
        ts.isFunctionExpression(value) ||
        ts.isVoidExpression(value) ||
        [ts.SyntaxKind.NullKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(
          value.kind,
        ) ||
        (ts.isIdentifier(value) && ['undefined', 'NaN', 'Infinity'].includes(value.text))
      );
    }
  }
  return count;
}

function missingLiteralKeys(
  source: string,
  dictionary: unknown,
  fileName = 'source.tsx',
): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const missing: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const target = unwrapped(node.expression);
      const translated =
        (ts.isIdentifier(target) && target.text === 't') ||
        (ts.isPropertyAccessExpression(target) && target.name.text === 't') ||
        (ts.isElementAccessExpression(target) && literalText(target.argumentExpression) === 't');
      const key = literalText(node.arguments[0]);
      if (translated && key !== undefined && !has(dictionary, key)) {
        // also reads the older t(key, defaultValue, options) form
        const options =
          literalText(node.arguments[1]) !== undefined ? node.arguments[2] : node.arguments[1];
        if (
          !hasExplicitCount(options) ||
          !has(dictionary, `${key}_one`) ||
          !has(dictionary, `${key}_other`)
        )
          missing.push(key);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return missing;
}

function missingSvelteKeys(source: string, dictionary: unknown): string[] {
  const missing: string[] = [];
  function visit(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    const node = value as { type?: string; start: number; end: number };
    if (node.type === 'CallExpression') {
      const call = source.slice(node.start, node.end);
      // Annotate's strings are the artboard's (docs/spec/ai.md, PDF editor), keyed by their English
      if (call.startsWith('marking.t('))
        missing.push(...missingLiteralKeys(call, {}).filter((key) => artboardGerman(key) === key));
      else missing.push(...missingLiteralKeys(call, dictionary));
    }
    Object.values(value).forEach(visit);
  }
  visit(parse(source, { modern: true }));
  return missing;
}

describe('i18n keys', () => {
  it('every literal t("...") key used in src exists in en.ts', () => {
    const missing = new Set<string>();
    for (const file of walk(join(process.cwd(), 'src'))) {
      const src = readFileSync(file, 'utf8');
      const keys = file.endsWith('.svelte')
        ? missingSvelteKeys(src, en)
        : missingLiteralKeys(src, en, file);
      for (const key of keys) missing.add(`${key} (${file})`);
    }
    expect([...missing]).toEqual([]);
  });
});

describe('literal key validator', () => {
  const dictionary = {
    'forms.fill.missing_one': 'One required field',
    'forms.fill.missing_other': 'Required fields',
    'common.close': 'Close',
  };
  it('checks Svelte script and markup translation calls', () => {
    expect(
      missingSvelteKeys(
        `<script lang="ts">const label: string = t('script.missing');</script>
<button>{t('markup.missing')}{t('common.close')}</button>`,
        dictionary,
      ),
    ).toEqual(['markup.missing', 'script.missing']);
  });
  it.each([
    "t('forms.fill.missing', { count: missing.length })",
    "strings.t('forms.fill.missing', { count })",
    "t('forms.fill.missing', { 'count': 0 })",
    "t('forms.fill.missing', { ['count']: 2 })",
    "t('forms.fill.missing', 'Default text', { count: 1 })",
    't(`forms.fill.missing`, { ...options, count: 1 })',
    "strings['t']('forms.fill.missing', ({ count: 2 } as const))",
  ])('accepts complete plural variants for an explicit count: %s', (source) => {
    expect(missingLiteralKeys(source, dictionary)).toEqual([]);
  });
  it.each([
    "t('forms.fill.missing')",
    "t('forms.fill.missing', {})",
    "t('forms.fill.missing', { nested: { count: 1 } })",
    "t('forms.fill.missing', { message: 'count: 1' })",
    "t('forms.fill.missing', { ...options })",
    "t('forms.fill.missing', { count: 1, ...options })",
    "t('forms.fill.missing', { count: 1, [unknown]: 2 })",
    "t('forms.fill.missing', { count: '2' })",
    "t('forms.fill.missing', { count: undefined })",
    "t('forms.fill.missing', { count: null })",
    "t('forms.fill.missing', { count: false })",
    "t('forms.fill.missing', { count: 2, count: undefined })",
  ])('does not infer a count for an incomplete plural call: %s', (source) => {
    expect(missingLiteralKeys(source, dictionary)).toEqual(['forms.fill.missing']);
  });
  it.each([
    { 'forms.fill.missing_one': 'One' },
    { 'forms.fill.missing_other': 'Other' },
    { 'forms.fill.missing_one': 'One', 'forms.fill.missing_other': {} },
    { 'forms.fill.missing_one': null, 'forms.fill.missing_other': 'Other' },
  ])('rejects missing or non-string plural variants', (variants) => {
    expect(missingLiteralKeys("t('forms.fill.missing', { count: 2 })", variants)).toEqual([
      'forms.fill.missing',
    ]);
  });
  it('keeps ordinary literal calls strict with or without options', () => {
    expect(
      missingLiteralKeys(
        "t('common.close'); t('common.close', { count: 2 }); t('unknown'); t('unknown', { count: 2 })",
        dictionary,
      ),
    ).toEqual(['unknown', 'unknown']);
  });
  it('does not interpret comments or string contents as translation calls', () => {
    expect(
      missingLiteralKeys(
        `// t('comment.only')
const text = "t('string.only')";`,
        dictionary,
      ),
    ).toEqual([]);
  });
});

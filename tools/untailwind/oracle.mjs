// SPDX-License-Identifier: Apache-2.0
// Tailwind itself, configured like each app's real build, answers what a class means:
// its rules (selectors, wrapping at-rules, declarations), its sort order, the registered
// `--tw-*` properties and the theme. The app's own CSS says which theme variables are
// overridden and which global rules may target an element.
import { __unstable__loadDesignSystem } from '@tailwindcss/node'
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** theme option flags (Tailwind's ThemeOptions) */
const DEFAULT = 4

export const APPS = {
  artboard: {
    entry: 'packages/artboard/tools/tailwind.css',
    src: 'packages/artboard/src',
    theme: 'packages/artboard/src/theme.css',
    prefix: 'ab',
    // keyframes are renamed by tools/build-css.mjs
    keyframe: (name) => (name.startsWith('ab-') ? name : `ab-${name}`),
    globals: ['packages/artboard/src/editor.css'],
    overrides: [],
  },
  pdf: {
    entry: 'apps/pdf/src/app/styles.css',
    src: 'apps/pdf/src',
    theme: 'apps/pdf/src/web/theme.css',
    prefix: 'pdf',
    keyframe: (name) => name,
    globals: [
      'packages/ui/src/tokens.css',
      'packages/ui/src/screentip.css',
      'apps/pdf/src/app/styles.css',
      'apps/pdf/src/web/theme.css',
      'apps/pdf/src/web-svelte/comment-margin.css',
      'apps/pdf/src/web-svelte/view-controls.css',
      'apps/pdf/src/app/editor/components/AnnotationOutline.css',
      'apps/pdf/src/app/editor/components/TextRunOverlay.css',
    ],
    // unlayered `:root` definitions that win over Tailwind's layered theme
    overrides: ['packages/ui/src/tokens.css'],
  },
}

/** custom properties defined directly in `selector { }` blocks of a stylesheet */
export function blockVars(css, selector) {
  const out = new Map()
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type !== 'root') return
    if (!rule.selectors.map((s) => s.trim()).includes(selector)) return
    rule.walkDecls((d) => {
      if (d.prop.startsWith('--') && d.parent === rule) out.set(d.prop, d.value.trim())
    })
  })
  return out
}

function read(path) {
  return readFileSync(join(ROOT, path), 'utf8')
}

/** a rightmost-compound description of every rule in a stylesheet, for overlap checks */
export function describeRules(css, file) {
  const rules = []
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return
    // layered rules lost to Tailwind's utilities and lose to the plain rules too
    for (let p = rule.parent; p && p.type !== 'root'; p = p.parent)
      if (p.type === 'atrule' && p.name === 'layer') return
    const props = []
    rule.each((n) => n.type === 'decl' && !n.prop.startsWith('--') && props.push(n.prop))
    if (!props.length) return
    for (const sel of rule.selectors) {
      let ast
      try {
        ast = selectorParser().astSync(sel)
      } catch {
        continue
      }
      rules.push({
        file,
        line: rule.source?.start?.line ?? 0,
        selector: sel.replace(/\s+/g, ' ').trim(),
        ast: ast.nodes[0],
        props,
      })
    }
  })
  return rules
}

export async function loadApp(name) {
  const app = APPS[name]
  if (!app) throw new Error(`unknown app ${name} (artboard or pdf)`)
  const entry = join(ROOT, app.entry)
  const ds = await __unstable__loadDesignSystem(readFileSync(entry, 'utf8'), {
    base: dirname(entry),
  })
  const themeCss = read(app.theme)
  const rootVars = name === 'pdf' ? blockVars(themeCss, ':root') : new Map()
  const paperVars = name === 'pdf' ? blockVars(themeCss, '.pdf-paper') : new Map()
  const overridden = new Map()
  for (const file of app.overrides)
    for (const [k, v] of blockVars(read(file), ':root')) overridden.set(k, v)
  const globals = app.globals.flatMap((file) => describeRules(read(file), file))
  const registered = new Map()
  const cache = new Map()
  // every `--tw-*` registration of the whole utility set: a registered variable never
  // inherits (the artboard build swaps @property for a reset on every element, the same)
  const register = (css) =>
    postcss.parse(css).walkAtRules('property', (at) => {
      const info = { initial: null, inherits: true }
      at.walkDecls((d) => {
        if (d.prop === 'initial-value') info.initial = d.value.trim()
        if (d.prop === 'inherits') info.inherits = d.value.trim() !== 'false'
      })
      registered.set(at.params.trim(), info)
    })
  const seen = new Set()
  for (const css of ds.candidatesToCss(ds.getClassList().map(([c]) => c)))
    for (const m of css?.matchAll(/@property [^}]*\}/g) ?? [])
      if (!seen.has(m[0])) {
        seen.add(m[0])
        register(m[0])
      }

  /** Tailwind's rules for one class, or null when it is not a utility */
  function rules(candidate) {
    if (cache.has(candidate)) return cache.get(candidate)
    const [css] = ds.candidatesToCss([candidate])
    let result = null
    if (css) {
      result = []
      const root = postcss.parse(css)
      root.walkAtRules('property', (at) => {
        if (!registered.has(at.params.trim())) register(String(at))
        at.remove()
      })
      root.walkRules((rule) => {
        if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return
        const wrappers = []
        for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) {
          if (p.type === 'atrule') {
            // @supports wrappers test features every supported browser has
            if (p.name !== 'supports') wrappers.unshift(`@${p.name} ${p.params.trim()}`)
          } else if (p.type === 'rule') return // nested rules are walked from their parent
        }
        const decls = []
        rule.walk((n) => {
          if (n.type !== 'decl') return
          // a declaration nested in @supports inside the rule applies (modern browsers)
          let inner = n.parent
          while (inner !== rule && inner.type === 'atrule' && inner.name === 'supports')
            inner = inner.parent
          if (inner !== rule) return
          decls.push({ prop: n.prop, value: n.value.trim(), important: !!n.important })
        })
        result.push({ selectors: rule.selectors, wrappers, decls })
      })
    }
    cache.set(candidate, result)
    return result
  }

  function order(candidates) {
    return new Map(ds.getClassOrder(candidates))
  }

  function theme(name) {
    const entry = ds.theme.values.get(name)
    return entry ? { value: entry.value, isDefault: (entry.options & DEFAULT) !== 0 } : null
  }

  /** keyframes of the theme, by name: { name, css } */
  function keyframes() {
    return ds.theme.getKeyframes().map((k) => ({ name: k.params, node: k }))
  }

  return {
    name,
    app,
    ds,
    rules,
    order,
    theme,
    registered,
    rootVars,
    paperVars,
    overridden,
    globals,
    keyframes,
    rel: (path) => relative(ROOT, path),
  }
}

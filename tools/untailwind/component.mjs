// SPDX-License-Identifier: Apache-2.0
// One Svelte component: find every class source, group the utilities per element,
// name each group, write the plain rules into the component's <style> and report what
// needs a person.
import MagicString from 'magic-string'
import selectorParser from 'postcss-selector-parser'
import { parse } from 'svelte/compiler'
import { basename } from 'node:path'
import postcss from 'postcss'
import { describeRules } from './oracle.mjs'
import { compareSpec, makeEnv, printRules, Sheet, specificity } from './cascade.mjs'

const ELEMENTS = new Set(['RegularElement', 'SvelteElement'])
const COMPONENTS = new Set(['Component', 'SvelteComponent', 'SvelteSelf'])
const CLASS_HELPERS = new Set(['clsx', 'cn', 'classNames', 'classnames', 'cx'])
const CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea'])
const CONTROL_ROLES = new Set([
  'button',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'tab',
  'switch',
])
/** constant names that say nothing about the element */
const BLAND = new Set(['cls', 'class', 'classes', 'class-name', 'css', 'base', 'c', 'style', 'styles'])

export function kebab(text) {
  return String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
}

function lineOf(source, offset) {
  let line = 1
  for (let i = 0; i < offset && i < source.length; i++) if (source[i] === '\n') line++
  return line
}

function staticAttr(el, name) {
  const a = el.attributes.find((x) => x.type === 'Attribute' && x.name === name)
  if (!a) return undefined
  if (a.value === true) return ''
  const parts = Array.isArray(a.value) ? a.value : [a.value]
  if (parts.every((p) => p.type === 'Text')) return parts.map((p) => p.data).join('')
  return null // dynamic
}

/** tokens of a string with their offsets inside it */
function tokensOf(text) {
  return [...text.matchAll(/\S+/g)].map((m) => ({ t: m[0], at: m.index }))
}

/** names and classes the hand-written CSS of a component uses */
function ownCss(ast, source, file) {
  if (!ast.css) return { rules: [], classes: new Set() }
  const css = source.slice(ast.css.content.start, ast.css.content.end)
  const classes = new Set()
  let rules = []
  try {
    rules = describeRules(css, file).map((r) => ({
      ...r,
      line: r.line + lineOf(source, ast.css.content.start) - 1,
    }))
    postcss.parse(css).walkRules((rule) => {
      try {
        selectorParser((root) => root.walkClasses((c) => classes.add(c.value))).processSync(
          rule.selector.replace(/:global\(/g, ':is('),
        )
      } catch {
        /* a selector this parser does not read: its classes stay unknown */
      }
    })
  } catch {
    /* unparsable style block: no overlap information */
  }
  return { rules, classes }
}

/**
 * Does a hand-written selector possibly match the element: its rightmost compound must
 * fit, and the classes its ancestor part asks for must be on ancestors in this file
 * (rules that reach in from other components are not followed).
 */
function mayMatch(sel, el, top = true) {
  const nodes = []
  let i = sel.nodes.length - 1
  for (; i >= 0; i--) {
    if (sel.nodes[i].type === 'combinator') break
    nodes.unshift(sel.nodes[i])
  }
  if (top && i > 0) {
    const wanted = []
    for (const n of sel.nodes.slice(0, i)) if (n.type === 'class') wanted.push(n.value)
    const around = new Set(el.parents.flatMap((p) => [...p.classes]))
    if (wanted.some((c) => !around.has(c))) return false
  }
  return nodes.every((n) => {
    if (n.type === 'tag') return n.value.toLowerCase() === el.tag
    if (n.type === 'class') return el.classes.has(n.value) || n.value === 'svelte-hash'
    if (n.type === 'id') return el.attrs.has('id')
    if (n.type === 'attribute') {
      if (!el.attrs.has(n.attribute)) return false
      const known = el.attrValues.get(n.attribute)
      return n.operator !== '=' || known == null || known === n.value
    }
    if (n.type === 'pseudo') {
      if (n.value.startsWith('::')) return false
      if ([':is', ':where', ':matches'].includes(n.value) && n.nodes.length)
        return n.nodes.some((s) => mayMatch(s, el, false))
      if (n.value === ':global' && n.nodes.length) return n.nodes.some((s) => mayMatch(s, el, false))
      return true
    }
    return true
  })
}

function family(prop) {
  const p = prop.replace(/^-webkit-/, '')
  if (/^(top|left|right|bottom|inset)/.test(p)) return 'inset'
  if (/^(min|max)-/.test(p)) return p.split('-')[1]
  if (/^(width|inline-size)$/.test(p)) return 'width'
  if (/^(height|block-size)$/.test(p)) return 'height'
  if (p === 'font-size' || p === 'line-height' || p === 'font-weight' || p === 'font-family')
    return 'font'
  if (p === 'color') return 'color'
  return p.split('-')[0]
}

/**
 * Convert one component. options: { file, paper (whole file is document content),
 * globalClasses (Set) }. Returns { output, report, changed }.
 */
export function convertComponent(oracle, source, options) {
  const file = options.file
  const report = []
  const note = (offset, category, message) =>
    report.push({ file, line: lineOf(source, offset), category, message })
  const ast = parse(source, { modern: true })
  const s = new MagicString(source)
  /** a conditional site's test, as written without `!`, and whether it must be true */
  const polarity = (st) => {
    let t = st.kind === 'directive' ? st.directive.expression : st.test
    if (!t) return {}
    let positive = !st.negated
    while (t.type === 'UnaryExpression' && t.operator === '!') {
      positive = !positive
      t = t.argument
    }
    return { testKey: source.slice(t.start, t.end), positive }
  }
  const own = ownCss(ast, source, file)
  const isUtility = (token) => {
    if (!oracle.rules(token)) return false
    return true
  }

  // instance-script constants holding class strings
  const consts = new Map()
  for (const node of ast.instance?.content.body ?? []) {
    const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (decl?.type !== 'VariableDeclaration' || decl.kind !== 'const') continue
    for (const d of decl.declarations) {
      if (d.id.type !== 'Identifier' || !d.init) continue
      const init = d.init
      if (init.type === 'Literal' && typeof init.value === 'string')
        consts.set(d.id.name, { node: init, uses: [], name: d.id.name })
      else if (init.type === 'TemplateLiteral' && init.expressions.length === 0)
        consts.set(d.id.name, { node: init, uses: [], name: d.id.name })
    }
  }
  // names imported from TS modules, which may hold class strings
  const imported = new Map()
  for (const node of ast.instance?.content.body ?? [])
    if (node.type === 'ImportDeclaration' && !String(node.source.value).endsWith('.svelte'))
      for (const sp of node.specifiers) imported.set(sp.local.name, String(node.source.value))

  /* ---------- collect elements and class sites ---------- */
  const elements = []
  const allClassTokens = new Set()
  const tokenCount = new Map()
  let exclusiveId = 0
  let groupPeerUsers = []
  const groupPeerOwners = new Set()

  function site(el, start, end, text, kind, ctx, extra = {}) {
    const tokens = tokensOf(text)
    for (const tk of tokens) {
      allClassTokens.add(tk.t)
      tokenCount.set(tk.t, (tokenCount.get(tk.t) ?? 0) + 1)
    }
    el.sites.push({
      start,
      end,
      text,
      kind,
      tokens,
      cond: ctx.cond,
      excl: ctx.excl,
      test: ctx.test,
      negated: ctx.negated,
      ...extra,
    })
  }

  function analyze(el, expr, ctx) {
    if (!expr) return
    switch (expr.type) {
      case 'Literal':
        if (typeof expr.value === 'string')
          site(el, expr.start, expr.end, expr.value, 'literal', ctx, { quote: expr.raw[0] })
        return
      case 'TemplateLiteral': {
        expr.quasis.forEach((q, i) => {
          const text = q.value.raw
          const partialStart = i > 0 && /^\S/.test(text)
          const partialEnd = i < expr.quasis.length - 1 && /\S$/.test(text)
          site(el, q.start, q.end, text, 'quasi', ctx, { partialStart, partialEnd })
        })
        for (const e of expr.expressions) analyze(el, e, { ...ctx, cond: true })
        return
      }
      case 'ConditionalExpression': {
        const id = ++exclusiveId
        analyze(el, expr.consequent, { cond: true, excl: [id, 0], test: expr.test })
        analyze(el, expr.alternate, { cond: true, excl: [id, 1], test: expr.test, negated: true })
        return
      }
      case 'LogicalExpression':
        if (expr.operator === '&&') analyze(el, expr.right, { cond: true, test: expr.left })
        else {
          analyze(el, expr.left, { cond: true })
          analyze(el, expr.right, { cond: true })
        }
        return
      case 'ArrayExpression':
        for (const e of expr.elements) analyze(el, e, ctx)
        return
      case 'ObjectExpression':
        for (const p of expr.properties) {
          if (p.type !== 'Property' || p.computed) {
            note(p.start, 'dynamic', 'computed class key: convert by hand')
            continue
          }
          const k = p.key
          const text = k.type === 'Literal' ? String(k.value) : k.name
          site(el, k.start, k.end, text, 'key', { cond: true, test: p.value }, {
            quote: k.type === 'Literal' ? k.raw[0] : '',
          })
        }
        return
      case 'Identifier': {
        const c = consts.get(expr.name)
        if (c) {
          c.uses.push(expr)
          el.constRefs.push({ c, ctx })
        } else if (imported.has(expr.name))
          el.tsRefs.push({ name: expr.name, from: imported.get(expr.name), at: expr.start })
        return
      }
      case 'CallExpression': {
        const callee = expr.callee.type === 'Identifier' ? expr.callee.name : ''
        if (CLASS_HELPERS.has(callee)) for (const a of expr.arguments) analyze(el, a, ctx)
        else note(expr.start, 'dynamic', `class from ${callee || 'a call'}(): convert by hand`)
        return
      }
      default:
        note(expr.start, 'dynamic', `class expression (${expr.type}): convert by hand`)
    }
  }

  function walk(node, parents) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) walk(n, parents)
      return
    }
    if (ELEMENTS.has(node.type)) {
      const el = {
        node,
        tag: node.type === 'SvelteElement' ? '*' : node.name.toLowerCase(),
        parents,
        sites: [],
        constRefs: [],
        tsRefs: [],
        classes: new Set(),
        attrs: new Set(),
        attrValues: new Map(),
      }
      for (const a of node.attributes) {
        if (a.type === 'Attribute') {
          el.attrs.add(a.name)
          const v = staticAttr(node, a.name)
          if (v != null) el.attrValues.set(a.name, v)
        }
        if (a.type === 'Attribute' && a.name === 'class') {
          if (a.value === true) continue
          const parts = Array.isArray(a.value) ? a.value : [a.value]
          parts.forEach((p, i) => {
            if (p.type === 'Text') {
              const partialStart = i > 0 && /^\S/.test(p.data)
              const partialEnd = i < parts.length - 1 && /\S$/.test(p.data)
              site(el, p.start, p.end, p.data, 'text', { cond: false }, { partialStart, partialEnd })
            } else analyze(el, p.expression, { cond: false })
          })
        } else if (a.type === 'ClassDirective') {
          site(el, a.start + 'class:'.length, a.start + 'class:'.length + a.name.length, a.name, 'directive', {
            cond: true,
            test: a.expression,
          }, { directive: a })
        }
      }
      elements.push(el)
      const next = [...parents, el]
      walk(node.fragment, next)
      return
    }
    if (COMPONENTS.has(node.type)) {
      const cls = node.attributes?.find((a) => a.type === 'Attribute' && a.name === 'class')
      if (cls && cls.value !== true) {
        const parts = Array.isArray(cls.value) ? cls.value : [cls.value]
        const text = parts.map((p) => (p.type === 'Text' ? p.data : source.slice(p.start, p.end))).join('')
        const utils = tokensOf(text).filter((t) => isUtility(t.t))
        if (utils.length)
          note(
            cls.start,
            'child-class',
            `<${node.name} class="…"> passes utilities to a child component (${utils.map((u) => u.t).join(' ')}): the parent's scoped CSS does not reach it; use :global() with care for the child's own rules, or a prop`,
          )
      }
      walk(node.fragment, parents)
      return
    }
    if (node.type === 'HtmlTag') note(node.start, 'ts-class', '{@html} content: classes inside are not seen')
    for (const key of Object.keys(node)) {
      if (key === 'attributes' || key === 'expression' || key === 'metadata') continue
      const v = node[key]
      if (v && typeof v === 'object') walk(v, parents)
    }
  }
  walk(ast.fragment, [])

  // DOM class APIs in the scripts
  for (const script of [ast.instance, ast.module].filter(Boolean)) {
    const code = source.slice(script.start, script.end)
    for (const m of code.matchAll(/classList\.(?:add|remove|toggle|contains)\(([^)]*)\)|className\s*=\s*([^;\n]+)/g)) {
      const strings = [...(m[1] ?? m[2]).matchAll(/['"`]([^'"`]+)['"`]/g)].flatMap((x) => x[1].split(/\s+/))
      if (strings.some((t) => isUtility(t)))
        note(script.start + m.index, 'ts-class', `DOM class API with utilities: ${m[0].slice(0, 80)}`)
    }
  }

  /* ---------- classify tokens, group, name ---------- */
  const globalClasses = options.globalClasses ?? new Set()
  const semanticHooks = new Set([...globalClasses, ...own.classes])
  for (const el of elements) {
    for (const st of el.sites) {
      for (const tk of st.tokens) {
        const partial =
          (st.partialStart && tk.at === 0) || (st.partialEnd && tk.at + tk.t.length === st.text.length)
        tk.partial = partial
        tk.utility = !partial && isUtility(tk.t)
        if (tk.utility && semanticHooks.has(tk.t)) {
          tk.utility = false
          note(st.start, 'unknown', `"${tk.t}" is a utility and also a class hand-written CSS uses: left as is`)
        }
        if (partial && /[-:[]/.test(tk.t))
          note(st.start, 'dynamic', `class name built from parts ("${tk.t}…"): Tailwind could not see it`)
        if (!tk.utility) {
          el.classes.add(tk.t)
          if (!partial && /[:[\]/]/.test(tk.t)) note(st.start, 'unknown', `unknown class "${tk.t}"`)
        }
        if (tk.t === 'group' || tk.t.startsWith('group/') || tk.t === 'peer' || tk.t.startsWith('peer/'))
          groupPeerOwners.add(tk.t)
      }
    }
  }
  for (const el of elements)
    for (const st of el.sites)
      for (const tk of st.tokens)
        if (tk.utility && /(^|:)(group|peer)-/.test(tk.t)) groupPeerUsers.push({ st, tk })
  for (const { st, tk } of groupPeerUsers) {
    const m = /(?:^|:)(group|peer)-[^:]*?(?:\/([\w-]+))?:/.exec(tk.t)
    const owner = m ? (m[2] ? `${m[1]}/${m[2]}` : m[1]) : 'group'
    if (!groupPeerOwners.has(owner))
      note(st.start, 'group-peer', `"${tk.t}" needs a .${owner} element that is not in this component`)
  }

  // constants: convertible only when every use is a class
  for (const c of consts.values()) {
    if (!c.uses.length) continue
    const text = c.node.type === 'Literal' ? c.node.value : c.node.quasis[0].value.raw
    const all = [...source.matchAll(new RegExp(`(?<![\\w$.])${c.name}(?![\\w$])`, 'g'))].length
    c.tokens = tokensOf(text).map((tk) => ({ ...tk, utility: isUtility(tk.t) && !semanticHooks.has(tk.t) }))
    c.ok = all === c.uses.length + 1
    if (!c.ok && c.tokens.some((t) => t.utility)) {
      note(c.node.start, 'shared-const', `${c.name} is also used outside class attributes: convert by hand`)
    }
  }
  for (const el of elements)
    for (const r of el.tsRefs)
      note(r.at, 'ts-class', `class from ${r.name} (imported from ${r.from}): a class string built in TS; convert that module by hand`)

  const isPaper = (el) => options.paper || [el, ...el.parents].some((p) => p.classes.has('pdf-paper'))

  // groups
  const groups = new Map() // key -> group
  const taken = new Set([...allClassTokens, ...semanticHooks])
  const groupOf = (utilities, paper, seed) => {
    const key = `${paper ? 'paper:' : ''}${[...new Set(utilities)].sort().join(' ')}`
    let g = groups.get(key)
    if (!g) {
      g = { key, utilities: [...new Set(utilities)], paper, seed, name: null, sites: [] }
      groups.set(key, g)
    }
    return g
  }
  const constGroups = new Map()
  for (const el of elements) {
    el.paper = isPaper(el)
    el.groups = []
    const staticSites = el.sites.filter((st) => !st.cond)
    const staticUtils = staticSites.flatMap((st) => st.tokens.filter((t) => t.utility).map((t) => t.t))
    if (staticUtils.length) {
      const g = groupOf(staticUtils, el.paper, { el, kind: 'static' })
      el.groups.push({ g, cond: false })
      g.sites.push(...staticSites.map((st) => ({ st, el })))
    }
    for (const st of el.sites.filter((x) => x.cond)) {
      const utils = st.tokens.filter((t) => t.utility).map((t) => t.t)
      if (!utils.length) continue
      const g = groupOf(utils, el.paper, { el, kind: 'cond', st })
      el.groups.push({ g, cond: true, excl: st.excl, test: st.negated ? null : st.test, ...polarity(st) })
      g.sites.push({ st, el })
    }
    for (const { c, ctx } of el.constRefs) {
      if (!c.ok || !c.tokens.some((t) => t.utility)) continue
      const utils = c.tokens.filter((t) => t.utility).map((t) => t.t)
      const key = `${c.name}|${el.paper}`
      let g = constGroups.get(key)
      if (!g) {
        g = { key, utilities: utils, paper: el.paper, seed: { el, kind: 'const', c }, name: null, sites: [], constSite: c }
        constGroups.set(key, g)
      }
      if (constGroups.size && [...constGroups.values()].filter((x) => x.constSite === c).length > 1)
        note(c.node.start, 'shared-const', `${c.name} is used both inside and outside .pdf-paper: convert by hand`)
      el.groups.push({ g, cond: ctx.cond, excl: ctx.excl })
    }
  }

  /* names */
  const component = kebab(basename(file).replace(/\.svelte$/, ''))
  const topLevel = elements.filter((el) => el.parents.length === 0)
  const used = new Set(taken)
  // names Tailwind gives a meaning to (marker classes, utilities) are never used
  const reserved = (n) => /^(group|peer|dark|not|in|has)$/.test(n) || !!oracle.rules(n)
  const claim = (base, el, cond = false) => {
    let name = base || 'part'
    if (!/^[a-z]/.test(name)) name = `x-${name}`
    if (reserved(name)) name = cond ? `is-${name}` : `${name}-box`
    if (used.has(name)) {
      const anc = el?.parents.toReversed().find((p) => p.baseName)
      if (anc && !used.has(`${anc.baseName}-${name}`)) name = `${anc.baseName}-${name}`
    }
    let n = name
    for (let i = 2; used.has(n); i++) n = `${name}-${i}`
    used.add(n)
    return n
  }
  const condName = (test, negated) => {
    let t = test
    let neg = !!negated
    while (t?.type === 'UnaryExpression' && t.operator === '!') {
      neg = !neg
      t = t.argument
    }
    let base = ''
    if (t?.type === 'Identifier') base = t.name
    else if (t?.type === 'MemberExpression' && !t.computed) base = t.property.name
    else if (t?.type === 'CallExpression') base = t.callee.type === 'Identifier' ? t.callee.name : t.callee.property?.name ?? ''
    else if (t?.type === 'BinaryExpression' && ['===', '=='].includes(t.operator)) {
      const lit = [t.left, t.right].find((x) => x.type === 'Literal' && typeof x.value === 'string')
      if (lit) base = lit.value
    }
    base = kebab(base).replace(/^(is|has|show|should)-/, '')
    if (!base) return neg ? 'off' : 'on'
    return neg ? `not-${base}` : base
  }
  const tagName = (el, utilities) => {
    const role = el.attrValues.get('role')
    const tid = el.attrValues.get('data-testid')
    const label = el.attrValues.get('aria-label')
    if (tid) return kebab(tid)
    // a data-* hook names what the element is (data-find-count -> find-count)
    const hook = [...el.attrs].find((a) => a.startsWith('data-') && !/^data-(state|theme|kind|testid)$/.test(a))
    if (hook && el.attrValues.get(hook) === '') return kebab(hook.slice(5))
    if (label && label.length < 40) return kebab(label.split(/\s+/).slice(0, 3).join(' '))
    if (role) return kebab(role)
    const t = el.tag
    const map = { a: 'link', img: 'image', svg: 'icon', ul: 'list', ol: 'list', li: 'item', p: 'text', span: 'text' }
    if (utilities.some((u) => u.startsWith('animate-spin'))) return 'spinner'
    if (/^h[1-6]$/.test(t)) return 'heading'
    if (t === 'input') return el.attrValues.get('type') ? `${kebab(el.attrValues.get('type'))}-input` : 'input'
    if (map[t]) return map[t]
    if (t !== 'div' && t !== '*') return t
    const u = new Set(utilities)
    if (u.has('fixed') || (u.has('absolute') && u.has('inset-0'))) return 'overlay'
    if (u.has('grid') || u.has('inline-grid')) return 'grid'
    if ((u.has('flex') || u.has('inline-flex')) && u.has('flex-col')) return 'column'
    if (u.has('flex') || u.has('inline-flex')) return 'row'
    return 'box'
  }
  const elementBase = (el, utilities) => {
    if (el.baseName) return el.baseName
    const existing = [...el.classes].find(
      (c) =>
        /^[a-z][\w-]*$/.test(c) &&
        !reserved(c) &&
        !el.sites.some((st) => st.cond && st.tokens.some((t) => t.t === c)),
    )
    const unique = existing && tokenCount.get(existing) === 1 && !globalClasses.has(existing)
    if (unique) return existing
    if (topLevel.length === 1 && topLevel[0] === el) return component
    // a shared or global class lends its words, without the app prefix
    if (existing) return existing.replace(/^(artboard|pdf|gladoffice)-/, '')
    return tagName(el, utilities)
  }
  // static groups first, in document order, then the conditional ones
  const ordered = [...groups.values(), ...constGroups.values()]
  for (const g of ordered.filter((x) => x.seed.kind === 'const')) {
    const base = kebab(g.seed.c.name)
    g.name = claim(BLAND.has(base) ? elementBase(g.seed.el, g.utilities) : base.replace(/-(class|classes|cls)$/, ''), g.seed.el)
  }
  for (const el of elements) {
    for (const { g } of el.groups) {
      if (g.name || g.seed.kind !== 'static') continue
      const base = elementBase(el, g.utilities)
      // an existing class of this element names it, when no other element has it
      const mine = g.sites.every((x) => x.el === el)
      if (
        mine &&
        el.classes.has(base) &&
        tokenCount.get(base) === 1 &&
        !globalClasses.has(base) &&
        !oracle.rules(base)
      ) {
        g.name = base
        g.reuse = true
      } else g.name = claim(base, el)
      el.baseName = g.name
    }
    if (!el.baseName) el.baseName = elementBase(el, [])
  }
  for (const el of elements)
    for (const { g } of el.groups) {
      if (g.name) continue
      const st = g.seed.st
      const base =
        st.kind === 'directive' ? condName(st.directive.expression) : condName(st.test, st.negated)
      g.name = claim(
        used.has(base) || ['on', 'off'].includes(base) ? `${el.baseName}-${base}` : base,
        el,
        true,
      )
    }

  const equality = (t) => {
    if (t?.type !== 'BinaryExpression' || !['===', '=='].includes(t.operator)) return null
    const lit = [t.left, t.right].find((x) => x.type === 'Literal')
    const other = lit === t.left ? t.right : t.left
    if (!lit || other.type === 'Literal') return null
    return { left: source.slice(other.start, other.end), value: lit.value }
  }

  /* ---------- the plain rules ---------- */
  const sheet = new Sheet(oracle)
  const envs = { true: makeEnv(oracle, { paper: true }), false: makeEnv(oracle, { paper: false }) }
  const allGroups = [...groups.values(), ...constGroups.values()].filter((g) => g.name)
  const combos = new Map()
  for (const el of elements) {
    if (el.groups.length < 2) continue
    const fixed = el.groups.filter((x) => !x.cond).map((x) => x.g)
    const optional = el.groups.filter((x) => x.cond)
    // first each optional group with the fixed ones alone: the fewest classes per rule
    for (const o of optional) {
      const gs = [...new Set([...fixed, o.g])]
      const key = gs.map((g) => g.name).sort().join('.')
      if (gs.length > 1 && !combos.has(key)) combos.set(key, { gs, el })
    }
    // choose any subset of the optional groups, at most one branch per ternary
    const n = Math.min(optional.length, 10)
    for (let mask = 0; mask < 1 << n; mask++) {
      const pick = optional.slice(0, n).filter((_, i) => mask & (1 << i))
      const ex = new Map()
      let ok = true
      for (const p of pick)
        if (p.excl) {
          if (ex.has(p.excl[0])) ok = false
          ex.set(p.excl[0], p.excl[1])
        }
      // the same test: its groups come all together; with both polarities, exactly one side
      for (const key of new Set(optional.map((o) => o.testKey).filter(Boolean))) {
        const side = (pos) => optional.filter((o) => o.testKey === key && o.positive === pos)
        const has = (list) => list.length > 0 && list.every((o) => pick.includes(o))
        const none = (list) => list.every((o) => !pick.includes(o))
        const [yes, no] = [side(true), side(false)]
        if (yes.length && no.length) {
          if (!((has(yes) && none(no)) || (has(no) && none(yes)))) ok = false
        } else if (!(has(yes) || has(no) || (none(yes) && none(no)))) ok = false
      }
      // `x === 'a'` and `x === 'b'` never hold together
      const seenEq = new Map()
      for (const p of pick) {
        const eq = equality(p.test)
        if (!eq) continue
        if (seenEq.has(eq.left) && seenEq.get(eq.left) !== eq.value) ok = false
        seenEq.set(eq.left, eq.value)
      }
      const gs = [...new Set([...fixed, ...pick.map((p) => p.g)])]
      if (!ok || gs.length < 2) continue
      const key = gs.map((g) => g.name).sort().join('.')
      if (!combos.has(key)) combos.set(key, { gs, el })
    }
  }
  for (let pass = 0; pass < 5; pass++) {
    let added = 0
    for (const g of allGroups) added += sheet.match([g.name], g.utilities, envs[g.paper]) || 0
    for (const { gs, el } of [...combos.values()].sort((a, b) => a.gs.length - b.gs.length)) {
      const n = sheet.match(gs.map((g) => g.name), gs.flatMap((g) => g.utilities), envs[el.paper])
      if (n && pass === 0)
        note(el.node.start, 'conflict', `classes ${gs.map((g) => '.' + g.name).join(' ')} together: ${n} combined rule(s) keep Tailwind's winner`)
      added += n || 0
    }
    if (!added) break
  }
  for (const p of sheet.problems) note(0, 'value', p)
  for (const env of Object.values(envs)) for (const n of env.notes) note(0, 'value', n)
  const needs = new Map([...envs.true.needs, ...envs.false.needs])

  /* ---------- overlap with hand-written rules, disabled look ---------- */
  const handRules = [...oracle.globals, ...own.rules]
  for (const el of elements) {
    if (!el.groups.length) continue
    const names = new Set(el.groups.map((x) => x.g.name))
    const mine = sheet.rules.filter((r) => r.classes.every((c) => names.has(c)) && r.target === '&')
    const props = new Set(mine.flatMap((r) => r.decls.map((d) => d.prop)))
    const fams = new Set([...props].map(family))
    // the plain rules weigh one class more than their names (Svelte's hash)
    const mineSpec = [0, 2, 0]
    for (const hr of handRules) {
      // the shared disabled look is reported apart (disabled-opacity)
      if (/:is\(:disabled/.test(hr.selector)) continue
      if (!mayMatch(hr.ast, el)) continue
      const hit = hr.props.filter((p) => fams.has(family(p)))
      if (!hit.length) continue
      const ownFile = hr.file === file
      const spec = specificity(hr.ast)
      if (ownFile) spec[1]++ // Svelte's hash
      else if (oracle.name === 'artboard') spec[1]++ // build-css scope
      // in this file: written after the plain rules, so a tie still goes to it; Tailwind's
      // utilities lost to it only in the pdf (unlayered against layered)
      const changed = ownFile
        ? oracle.name === 'pdf' && compareSpec(spec, mineSpec) < 0
        : compareSpec(spec, mineSpec) <= 0
      if (!changed) continue
      const where = ownFile ? 'this file' : hr.file
      note(
        el.node.start,
        'overlap',
        `<${el.tag}> .${[...names].join(' .')} and ${where}:${hr.line} "${hr.selector}" (specificity ${spec.join(',')}) both set ${[...new Set(hit)].join(', ')}: the hand-written rule ${ownFile ? 'won before and loses now' : 'may lose now'}`,
      )
    }
    const control =
      CONTROL_TAGS.has(el.tag) || CONTROL_ROLES.has(el.attrValues.get('role') ?? '')
    if (control && props.has('opacity'))
      note(el.node.start, 'disabled-opacity', `<${el.tag}> .${[...names].join(' .')} sets opacity: it now beats the shared disabled look (tokens.css); check disabled states`)
  }

  /* ---------- rewrite ---------- */
  const rewriteSite = (st, tokens) => {
    const body = tokens.join(' ')
    if (st.kind === 'literal') return s.overwrite(st.start, st.end, `${st.quote}${body}${st.quote}`)
    if (st.kind === 'key') {
      const q = st.quote || (/^[A-Za-z_$][\w$]*$/.test(body) ? '' : "'")
      return s.overwrite(st.start, st.end, `${q}${body}${q}`)
    }
    if (st.kind === 'directive') {
      const d = st.directive
      const shorthand =
        d.expression.type === 'Identifier' && d.end === d.start + 'class:'.length + d.name.length
      return s.overwrite(st.start, st.end, shorthand ? `${body}={${d.expression.name}}` : body)
    }
    // attribute text and template quasis keep the spaces that separate them from expressions
    const lead = /^\s*/.exec(st.text)[0] ? ' ' : ''
    const trail = /\s*$/.exec(st.text)[0] ? ' ' : ''
    const text = body ? lead + body + trail : lead && trail ? ' ' : ''
    if (st.start < st.end) s.overwrite(st.start, st.end, text)
  }
  let changed = false
  for (const el of elements) {
    // a site gets its group's name in place of its first utility
    const placed = new Set()
    for (const { g } of el.groups) {
      if (g.seed.kind === 'const') continue
      for (const { st, el: owner } of g.sites) {
        if (owner !== el) continue
        const keep = []
        for (const tk of st.tokens) {
          if (!tk.utility) keep.push(tk.t)
          else if (!placed.has(g)) {
            if (!g.reuse) keep.push(g.name)
            placed.add(g)
          }
        }
        st.newTokens = keep
      }
    }
  }
  for (const el of elements)
    for (const st of el.sites)
      if (st.newTokens && st.newTokens.join(' ') !== st.tokens.map((t) => t.t).join(' ')) {
        rewriteSite(st, st.newTokens)
        changed = true
      }
  for (const g of constGroups.values()) {
    const c = g.constSite
    if (c.rewritten) continue
    c.rewritten = true
    const keep = []
    let put = false
    for (const tk of c.tokens) {
      if (!tk.utility) keep.push(tk.t)
      else if (!put) {
        keep.push(g.name)
        put = true
      }
    }
    const q = c.node.type === 'Literal' ? c.node.raw[0] : '`'
    s.overwrite(c.node.start, c.node.end, `${q}${keep.join(' ')}${q}`)
    changed = true
  }

  const css = printRules(sheet.rules, '  ')
  if (css) {
    if (ast.css) {
      const content = source.slice(ast.css.content.start, ast.css.content.end)
      const indentMatch = /\n([ \t]*)\S/.exec(content)
      const indent = indentMatch ? indentMatch[1] : '  '
      const text = indent === '  ' ? css : css.replace(/^ {2}/gm, indent)
      // before the hand-written rules: they won ties against Tailwind's utilities
      s.appendLeft(ast.css.content.start, `\n${text}\n`)
    } else s.append(`${source.endsWith('\n') ? '' : '\n'}\n<style>\n${css}\n</style>\n`)
    changed = true
  }
  return { output: s.toString(), report, changed, needs, rules: sheet.rules, groups: allGroups }
}

export { compareSpec }

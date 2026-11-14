// SPDX-License-Identifier: Apache-2.0
// The cascade, simulated: Tailwind's rules for a set of classes and the plain rules this
// tool writes are both evaluated per element state (pseudo-classes, ancestors, media) and
// compared. Every state where they disagree gets one more plain rule, so the written CSS
// gives the same computed values as Tailwind did, state by state.
import selectorParser from 'postcss-selector-parser'
import { cleanShadow, foldCalc, plain, RAW_COLOR, substitute } from './values.mjs'

const parser = selectorParser()

const PSEUDO_ELEMENTS = new Set([
  ':before',
  ':after',
  ':first-line',
  ':first-letter',
  ':placeholder',
  ':selection',
  ':marker',
  ':backdrop',
])

function isPseudoElement(node) {
  return node.type === 'pseudo' && (node.value.startsWith('::') || PSEUDO_ELEMENTS.has(node.value))
}

function containsNesting(node) {
  let found = false
  node.walk?.((n) => {
    if (n.type === 'nesting') found = true
  })
  return found || node.type === 'nesting'
}

/** specificity [ids, classes, types] of one selector node */
export function specificity(sel) {
  const s = [0, 0, 0]
  const add = (t) => {
    s[0] += t[0]
    s[1] += t[1]
    s[2] += t[2]
  }
  for (const n of sel.nodes) {
    if (n.type === 'id') s[0]++
    else if (n.type === 'class' || n.type === 'attribute' || n.type === 'nesting') s[1]++
    else if (n.type === 'tag') s[2]++
    else if (n.type === 'pseudo') {
      if (isPseudoElement(n)) s[2]++
      else if (n.value === ':where') continue
      else if ([':is', ':not', ':has', ':matches'].includes(n.value) && n.nodes.length)
        add(
          n.nodes.map(specificity).reduce((a, b) => (compareSpec(a, b) >= 0 ? a : b), [0, 0, 0]),
        )
      else s[1]++
    }
  }
  return s
}

export function compareSpec(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/**
 * One Tailwind rule selector as a template: `&` stands for the element, the simple
 * selectors attached to it are its states, a leading ancestor part is a condition too.
 */
export function decompose(selector, candidate) {
  const root = parser.astSync(selector)
  const sel = root.nodes[0]
  let nesting = null
  root.walkClasses((c) => {
    if (!nesting && c.value === candidate) {
      nesting = selectorParser.nesting({ value: '&' })
      c.replaceWith(nesting)
    }
  })
  if (!nesting) return null
  const spec = specificity(parser.astSync(selector).nodes[0])
  const container = nesting.parent
  const nodes = container.nodes
  const at = nodes.indexOf(nesting)
  let left = at
  while (left > 0 && nodes[left - 1].type !== 'combinator') left--
  let right = at
  while (right < nodes.length - 1 && nodes[right + 1].type !== 'combinator') right++
  const states = []
  for (const n of nodes.slice(left, right + 1)) {
    if (n === nesting || isPseudoElement(n)) continue
    states.push(String(n).trim())
    n.remove()
  }
  const ancestors = []
  if (container === sel && left > 0) {
    const prefix = container.nodes.slice(0, left)
    ancestors.push(prefix.map(String).join('').trim())
    for (const n of prefix) n.remove()
  }
  return { target: String(root).trim(), states, ancestors, spec }
}

/**
 * The CSS selector of a plain rule, with :global() around everything not this element;
 * with `scope` (a global stylesheet) no :global() and the scope selector in front.
 */
export function svelteSelector(template, classes, scope = null) {
  if (scope !== null) {
    const own = classes.map((c) => `.${c}`).join('')
    return template
      .split(/,(?![^(]*\))/)
      .map((t) => `${scope ? scope + ' ' : ''}${t.trim().replace('&', own)}`)
      .join(', ')
  }
  const root = parser.astSync(template)
  return root.nodes.map((s) => emitSelector(s, classes)).join(', ')
}

function emitSelector(sel, classes) {
  let out = ''
  let compound = []
  const flush = () => {
    if (compound.length) out += emitCompound(compound, classes)
    compound = []
  }
  for (const n of sel.nodes) {
    if (n.type === 'combinator') {
      flush()
      const v = n.value.trim()
      out += v ? ` ${v} ` : ' '
    } else compound.push(n)
  }
  flush()
  return out.trim()
}

function needsGlobal(sel) {
  let need = false
  sel.walk((n) => {
    if (['class', 'tag', 'id', 'attribute', 'universal', 'combinator'].includes(n.type)) need = true
  })
  return need
}

function emitPseudo(p, classes) {
  if (!p.nodes?.length) return p.toString().trim()
  if (containsNesting(p))
    return `${p.value}(${p.nodes.map((s) => emitSelector(s, classes)).join(', ')})`
  if (p.nodes.some(needsGlobal))
    return `${p.value}(${p.nodes.map((s) => `:global(${String(s).trim()})`).join(', ')})`
  return p.toString().trim()
}

function emitCompound(nodes, classes) {
  if (nodes.some((n) => n.type === 'nesting'))
    return nodes
      .map((n) =>
        n.type === 'nesting'
          ? classes.map((c) => `.${c}`).join('')
          : n.type === 'pseudo'
            ? emitPseudo(n, classes)
            : String(n).trim(),
      )
      .join('')
  if (nodes.some(containsNesting))
    return nodes.map((n) => (containsNesting(n) ? emitPseudo(n, classes) : String(n).trim())).join('')
  return `:global(${nodes.map((n) => String(n).trim()).join('')})`
}

/** place states after `&`, ancestors in front */
export function buildTemplate(target, states, ancestors) {
  let t = target.replace('&', `&${states.join('')}`)
  if (ancestors.length) t = `${ancestors.join(' ')} ${t}`
  return t
}

/** Tailwind's rules for a set of utilities, in Tailwind's cascade order */
export function twRules(oracle, utilities) {
  const order = oracle.order(utilities)
  const sorted = [...utilities].sort((a, b) => {
    const x = order.get(a) ?? 0n
    const y = order.get(b) ?? 0n
    return x < y ? -1 : x > y ? 1 : 0
  })
  const rules = []
  for (const candidate of sorted) {
    const own = oracle.rules(candidate) ?? []
    for (const r of own) {
      for (const selector of r.selectors) {
        const d = decompose(selector, candidate)
        if (!d) continue
        const conds = new Set([
          ...r.wrappers.map((w) => `at:${w}`),
          ...d.states.map((s) => `state:${s}`),
          ...d.ancestors.map((a) => `anc:${a}`),
        ])
        rules.push({ conds, target: d.target, spec: d.spec, order: rules.length, decls: r.decls })
      }
    }
  }
  return rules
}

/** declared values on one target in one situation: prop -> { value, important } */
export function cascade(rules, situation, target) {
  const applicable = rules
    .filter((r) => r.target === target && [...r.conds].every((c) => situation.has(c)))
    .sort((a, b) => compareSpec(a.spec, b.spec) || a.order - b.order)
  const out = new Map()
  for (const important of [false, true])
    for (const r of applicable)
      for (const d of r.decls)
        if (d.important === important) out.set(d.prop, { value: d.value, important })
  return out
}

const SHADOW = new Set(['box-shadow', 'text-shadow'])

/** shade variables for the raw colours of Tailwind's theme (shadows, ring offsets) */
export function shadeName(prefix, color) {
  const c = color.trim().toLowerCase()
  if (c === '#fff' || c === '#ffffff') return `--${prefix}-white`
  if (c === '#000' || c === '#000000') return `--${prefix}-black`
  const m = /^rgb\((0|255) \1 \1 \/ (0?\.\d+|1)\)$/.exec(c)
  if (m)
    return `--${prefix}-${m[1] === '0' ? 'black' : 'white'}-${Math.round(Number(m[2]) * 100)}`
  return null
}

const RAW_ANY = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\([^()]*\)/gi

/**
 * The environment that resolves Tailwind's variables for one element:
 * env.paper (pdf: inside .pdf-paper), env.needs (definitions the theme file must hold),
 * env.notes (problems for the report).
 */
export function makeEnv(oracle, { paper = false } = {}) {
  return { oracle, paper, needs: new Map(), notes: new Set() }
}

function colorVar(env, name) {
  const { oracle } = env
  const t = oracle.theme(name)
  if (oracle.name === 'pdf') {
    if (env.paper && oracle.paperVars.has(name)) {
      const paperName = `--paper-${name.slice('--color-'.length)}`
      env.needs.set(paperName, oracle.paperVars.get(name))
      return `var(${paperName})`
    }
    if (oracle.rootVars.has(name)) return oracle.rootVars.get(name)
  }
  if (t?.isDefault) env.needs.set(name, t.value)
  return `var(${name})`
}

/** final values of one target: prop -> value (strings with `!important` kept apart) */
export function resolve(env, declared) {
  const { oracle } = env
  const seen = new Set()
  const cache = new Map()
  function lookup(name) {
    if (cache.has(name)) return cache.get(name)
    let result
    if (declared.has(name)) {
      if (seen.has(name)) return { invalid: true }
      seen.add(name)
      const v = substitute(declared.get(name).value, lookup)
      seen.delete(name)
      result = v === null ? { invalid: true } : { value: v }
    } else if (oracle.registered.has(name)) {
      const r = oracle.registered.get(name)
      result = r.initial === null ? { invalid: true } : { value: r.initial }
    } else if (name.startsWith('--tw-')) {
      env.notes.add(`unregistered ${name} read without a value on the element`)
      result = { invalid: true }
    } else if (name.startsWith('--color-')) {
      result = oracle.theme(name) || oracle.rootVars.has(name) ? { value: colorVar(env, name) } : undefined
    } else if (oracle.overridden.has(name)) {
      result = undefined
    } else {
      const t = oracle.theme(name)
      if (t) {
        // a theme value may point at another theme value: --theme(--font-sans, initial)
        let v = substitute(t.value.replace(/--theme\(/g, 'var('), lookup)
        if (v !== null && name.startsWith('--animate-')) v = renameKeyframes(oracle, v)
        result = v === null ? { invalid: true } : { value: v }
      }
    }
    cache.set(name, result)
    return result
  }
  const out = new Map()
  for (const [prop, { value, important }] of declared) {
    if (prop.startsWith('--tw-')) continue
    let v = substitute(value, lookup)
    if (v === null) {
      env.notes.add(`${prop}: invalid at computed-value time, written as unset`)
      v = 'unset'
    }
    v = foldCalc(v)
    if (SHADOW.has(prop)) v = cleanShadow(v)
    // Tailwind's own variables are gone, so transitions name only real properties
    if (prop === 'transition-property')
      v = v
        .split(',')
        .map((x) => x.trim())
        .filter((x) => !x.startsWith('--tw-'))
        .join(', ')
    if (prop === 'animation' || prop === 'animation-name') v = renameKeyframes(oracle, v)
    v = v.replace(RAW_ANY, (raw) => {
      if (raw.toLowerCase() === '#0000') return raw
      const name = shadeName(oracle.app.prefix, raw)
      if (!name) {
        env.notes.add(`raw colour ${raw} in ${prop}: needs a theme token`)
        return raw
      }
      env.needs.set(name, raw)
      return `var(${name})`
    })
    v = plain(prop, v)
    out.set(prop, important ? `${v} !important` : v)
  }
  return out
}

function renameKeyframes(oracle, value) {
  let v = value
  for (const { name } of oracle.keyframes()) {
    const to = oracle.app.keyframe(name)
    if (to !== name) v = v.replace(new RegExp(`(^|[\\s,])${name}(?=$|[\\s,])`, 'g'), `$1${to}`)
  }
  return v
}

/** mine: rules already final; their declared values are the answer */
function finalOf(declared) {
  const out = new Map()
  for (const [prop, { value, important }] of declared)
    out.set(prop, important ? `${value} !important` : value)
  return out
}

/* Conditions that cannot hold together are skipped. */
function exclusive(a, b) {
  const sa = a.startsWith('state:') && a.slice(6)
  const sb = b.startsWith('state:') && b.slice(6)
  if (sa && sb) {
    if (sa === `:not(${sb})` || sb === `:not(${sa})`) return true
    const pair = new Set([sa, sb])
    if (pair.has(':enabled') && pair.has(':disabled')) return true
    const ra = /^\[([\w-]+)="([^"]*)"\]$/.exec(sa)
    const rb = /^\[([\w-]+)="([^"]*)"\]$/.exec(sb)
    if (ra && rb && ra[1] === rb[1] && ra[2] !== rb[2]) return true
  }
  const wa = /^at:@media \(width (>=|<) ([^)]+)\)$/.exec(a)
  const wb = /^at:@media \(width (>=|<) ([^)]+)\)$/.exec(b)
  if (wa && wb && wa[1] !== wb[1]) {
    const ge = wa[1] === '>=' ? wa[2] : wb[2]
    const lt = wa[1] === '<' ? wa[2] : wb[2]
    const n = (s) => parseFloat(s) * (s.endsWith('rem') ? 16 : 1)
    if (n(ge) >= n(lt)) return true
  }
  return false
}

const MAX_CONDS = 12

/** all subsets of the conditions, smallest first, without impossible ones */
export function situations(conds) {
  const list = [...conds]
  if (list.length > MAX_CONDS) return null
  const out = []
  for (let mask = 0; mask < 1 << list.length; mask++) {
    const s = list.filter((_, i) => mask & (1 << i))
    let ok = true
    for (let i = 0; i < s.length && ok; i++)
      for (let j = i + 1; j < s.length && ok; j++) if (exclusive(s[i], s[j])) ok = false
    if (ok) out.push(s)
  }
  return out.sort((a, b) => a.length - b.length)
}

/**
 * A component's plain stylesheet under construction. `match(classes, utilities, env)`
 * makes the written rules agree with Tailwind for an element carrying `classes`
 * (written names) whose utilities are `utilities`; returns false when it cannot.
 */
export class Sheet {
  constructor(oracle, scope = null) {
    this.oracle = oracle
    this.scope = scope
    this.rules = []
    this.problems = []
  }

  match(classes, utilities, env) {
    const tw = twRules(this.oracle, utilities)
    const conds = new Set()
    const targets = []
    for (const r of tw) {
      for (const c of r.conds) conds.add(c)
      if (!targets.includes(r.target)) targets.push(r.target)
    }
    const all = situations(conds)
    if (!all) {
      this.problems.push(`too many states (${conds.size}) for .${classes.join('.')}`)
      return false
    }
    const classConds = classes.map((c) => `class:${c}`)
    let added = 0
    for (const s of all) {
      const situation = new Set([...s, ...classConds])
      for (const target of targets) {
        const want = resolve(env, cascade(tw, new Set(s), target))
        const have = finalOf(cascade(this.rules, situation, target))
        const decls = []
        for (const [prop, value] of want)
          if (have.get(prop) !== value) {
            const important = value.endsWith(' !important')
            decls.push({
              prop,
              value: important ? value.slice(0, -' !important'.length) : value,
              important,
            })
          }
        for (const prop of have.keys())
          if (!want.has(prop))
            this.problems.push(
              `.${classes.join('.')} ${target} in [${s.join(' ')}]: ${prop} set by the plain rules but not by Tailwind`,
            )
        if (decls.length) {
          this.add(classes, s, target, decls)
          added++
        }
      }
    }
    return added
  }

  add(classes, s, target, decls) {
    const states = s.filter((c) => c.startsWith('state:')).map((c) => c.slice(6))
    const ancestors = s.filter((c) => c.startsWith('anc:')).map((c) => c.slice(4))
    const wrappers = s.filter((c) => c.startsWith('at:')).map((c) => c.slice(3))
    const template = buildTemplate(target, states, ancestors)
    const selector = svelteSelector(template, classes, this.scope)
    // the hash class Svelte adds counts like the element's own classes
    const spec = specificity(parser.astSync(template.replace('&', '.x'.repeat(classes.length))).nodes[0])
    this.rules.push({
      conds: new Set([...s, ...classes.map((c) => `class:${c}`)]),
      target,
      spec,
      order: this.rules.length,
      decls,
      selector,
      wrappers,
      classes,
    })
  }
}

/** the written rules as CSS text, indented by `indent`; neighbours under the same
    at-rules share one block */
export function printRules(rules, indent = '  ') {
  const groups = []
  for (const r of rules) {
    const last = groups.at(-1)
    if (last && last.wrappers.join('|') === r.wrappers.join('|')) last.rules.push(r)
    else groups.push({ wrappers: r.wrappers, rules: [r] })
  }
  const blocks = []
  for (const g of groups) {
    let lines = g.rules.flatMap((r, i) => [
      ...(i ? [''] : []),
      `${r.selector} {`,
      ...r.decls.map((d) => `  ${d.prop}: ${d.value}${d.important ? ' !important' : ''};`),
      '}',
    ])
    for (const w of [...g.wrappers].reverse())
      lines = [`${w} {`, ...lines.map((l) => (l ? `  ${l}` : l)), '}']
    blocks.push(lines.map((l) => (l ? indent + l : l)).join('\n'))
  }
  return blocks.join('\n\n')
}

export { RAW_COLOR }

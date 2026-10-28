// SPDX-License-Identifier: Apache-2.0
// A style's design as CSS variables (docs/spec/styles-site.md, Each style page wears its own
// style): its light set by default, its dark set in dark mode.
import { fontStack, type Design } from './data'

const ROLES = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']

const colours = (set: Record<string, string>) =>
  ROLES.map((role) => `--s-${role}:${set[role]}`).join(';')

export function styleVars(d: Design): string {
  const dash = d.line.dash === 'dash-dot' ? 'dashed' : (d.line.dash ?? 'solid')
  const width = Math.max(1, Math.min(6, Math.round(d.line.px)))
  const shared = [
    `--s-font-display:${fontStack(d.display.family)}`,
    `--s-font-body:${fontStack(d.body.family)}`,
    `--s-weight-display:${d.display.weight}`,
    `--s-weight-body:${d.body.weight}`,
    `--s-radius:${Math.min(d.radius, 40)}px`,
    `--s-rule:${width}px ${d.line.compound ? 'double' : dash}`,
    `--s-rule-width:${d.line.compound ? Math.max(3, width) : width}px`,
    `--s-rule-style:${d.line.compound ? 'double' : dash}`,
    `--s-outline:${d.outlined ? 2 : 0}px`,
    `--s-lift:${d.shadow ? 1 : 0}`,
  ].join(';')
  return [
    `:root{${shared};${colours(d.light)};color-scheme:light}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${colours(d.dark)};color-scheme:dark}}`,
    `:root[data-theme=dark]{${colours(d.dark)};color-scheme:dark}`,
  ].join('\n')
}

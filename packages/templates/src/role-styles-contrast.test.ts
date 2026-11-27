// SPDX-License-Identifier: MIT
// Every website template's role styles read on the page the standard pages draw them on
// (docs/spec/editors/website-app.md, Role styles): WCAG AA against the role styles' background.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { neededContrast, roleStyles } from '../../artboard/src/site/role-styles'
import { contrastRatio } from '../../artboard/src/utils/color'

const dir = join(import.meta.dirname, '..', 'templates')

it('every role colour of every website template reads on its article page background', () => {
  const failing: string[] = []
  for (const file of readdirSync(dir).filter((f) => f.startsWith('website-'))) {
    const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    const s = roleStyles(t)
    const ground = typeof s.background === 'string' ? s.background : '#ffffff'
    for (const [role, style] of Object.entries(s.text)) {
      const ratio = contrastRatio(style.color, ground)
      if (ratio < neededContrast(style))
        failing.push(`${file} ${role}: ${style.color} on ${ground} ${ratio.toFixed(2)}`)
    }
  }
  expect(failing.slice(0, 20)).toEqual([])
}, 300_000)

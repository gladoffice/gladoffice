// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the document canvas is always light.
import { CanvasColorService, ICanvasColorService } from '@univerjs/engine-render'
import { ThemeService } from '@univerjs/core'
import { expect, it } from 'vitest'

import { installLightCanvas } from '../src/renderer/light-canvas'
import type { UniverRuntime } from '../src/renderer/univer-state'

it('the grid paints its colours as they are in a dark interface', () => {
  const theme = new ThemeService()
  theme.setDarkMode(true)
  const colors = new CanvasColorService(theme)
  // Univer's own dark mode inverts the white cell
  expect(colors.getRenderColor('#ffffff')).not.toBe('#ffffff')
  const runtime = {
    univer: {
      __getInjector: () => ({
        get: (id: unknown) => {
          expect(id).toBe(ICanvasColorService)
          return colors
        },
      }),
    },
  } as unknown as UniverRuntime
  installLightCanvas(runtime)
  expect(colors.getRenderColor('#ffffff')).toBe('#ffffff')
  expect(colors.getRenderColor('rgb(0,0,0)')).toBe('rgb(0,0,0)')
})

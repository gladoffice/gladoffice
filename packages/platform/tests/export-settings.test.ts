// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  EXPORT_OPTIONS,
  exportDefaults,
  exportSettingsFor,
  type ExportOptionGroup,
} from '../src/export-settings'

const groups = Object.keys(EXPORT_OPTIONS) as ExportOptionGroup[]

describe('export settings (conversions.md 10.7)', () => {
  it('each option group has start values among its choices', () => {
    for (const group of groups)
      for (const option of Object.values(EXPORT_OPTIONS[group]) as {
        start: unknown
        choices?: readonly unknown[]
        min?: number
        max?: number
      }[]) {
        if (option.choices) expect(option.choices).toContain(option.start)
        if (option.min !== undefined) expect(option.start).toBeGreaterThanOrEqual(option.min)
        if (option.max !== undefined) expect(option.start).toBeLessThanOrEqual(option.max)
      }
    expect(exportDefaults('video')).toEqual({
      resolution: 1080,
      fps: 30,
      videoQuality: 'high',
      perPage: 5,
    })
    expect(exportDefaults('gif')).toEqual({ width: 720, fps: 15, perPage: 5 })
    expect(exportDefaults('images')).toEqual({ quality: 92, scale: 2 })
    expect(exportDefaults('epub')).toEqual({ toc: true })
  })

  it('exportSettingsFor keeps given choices and replaces the rest', () => {
    expect(exportSettingsFor('video', { resolution: 720, fps: 59, perPage: 61 })).toEqual({
      resolution: 720,
      fps: 30,
      videoQuality: 'high',
      perPage: 5,
    })
    expect(exportSettingsFor('video', { perPage: 2.5 }).perPage).toBe(2.5)
    expect(exportSettingsFor('images', { quality: 150, scale: 3 })).toEqual({
      quality: 92,
      scale: 3,
    })
    expect(exportSettingsFor('images', { quality: 60 }).quality).toBe(60)
    expect(exportSettingsFor('epub', { toc: false })).toEqual({ toc: false })
    // another group's keys are dropped
    expect(exportSettingsFor('gif', { toc: false, width: 360 })).toEqual({
      width: 360,
      fps: 15,
      perPage: 5,
    })
  })
})

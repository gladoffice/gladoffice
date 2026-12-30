// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  convertUnit,
  formatUnitValue,
  parseUnitChoice,
  parseUnitValue,
  unitLabel,
  unitOf,
} from '../src/units'

it('characters and lines show as Word writes them in Chinese, Japanese and Korean only', () => {
  expect(unitLabel('ch')).toBe('ch')
  expect(unitLabel('line', 'de')).toBe('line')
  expect(unitLabel('ch', 'zh')).toBe('字符')
  expect(unitLabel('line', 'zh')).toBe('行')
  expect(unitLabel('ch', 'zh-TW')).toBe('字元')
  expect(unitLabel('ch', 'ja')).toBe('字')
  expect(unitLabel('line', 'ko')).toBe('줄')
  expect(unitLabel('pt', 'zh')).toBe('pt')
})

it('a field that can switch units keeps a typed character or line value in its unit', () => {
  expect(parseUnitChoice('2 字符', 'pt', ['ch'])).toEqual({ value: 2, unit: 'ch' })
  expect(parseUnitChoice('２，５ 字', 'pt', ['ch'])).toEqual({ value: 2.5, unit: 'ch' })
  expect(parseUnitChoice('1line', 'pt', ['line'])).toEqual({ value: 1, unit: 'line' })
  expect(parseUnitChoice('12pt', 'line', ['pt'])).toEqual({ value: 12, unit: 'pt' })
  expect(parseUnitChoice('0.5cm', 'pt', ['ch'])?.unit).toBe('pt')
  expect(parseUnitChoice('2ch', 'pt', [])).toBeNull()
  expect(parseUnitValue('2ch', 'pt')).toBeNull()
})

// docs/spec/shell.md, UI consistency › Units inside number fields

it('a typed value with a unit converts to the field unit', () => {
  expect(parseUnitValue('12', 'pt')).toBe(12)
  expect(parseUnitValue('16px', 'pt')).toBe(12)
  expect(parseUnitValue('12pt', 'px')).toBe(16)
  expect(parseUnitValue('1in', 'pt')).toBe(72)
  expect(parseUnitValue('2.54 cm', 'in')).toBeCloseTo(1)
  expect(parseUnitValue('2,5 cm', 'mm')).toBeCloseTo(25)
  expect(parseUnitValue('0.5cm', 'px')).toBeCloseTo(18.8976, 3)
  expect(parseUnitValue('1"', 'cm')).toBeCloseTo(2.54)
  expect(parseUnitValue('3pi', 'pt')).toBe(36)
  expect(parseUnitValue(' -4 PX ', 'px')).toBe(-4)
  expect(parseUnitValue('1.5s', 'ms')).toBe(1500)
  expect(parseUnitValue('250ms', 's')).toBe(0.25)
  expect(parseUnitValue('45°', '°')).toBe(45)
  expect(parseUnitValue('45deg', '°')).toBe(45)
  expect(parseUnitValue('50%', '%')).toBe(50)
  expect(parseUnitValue('1.25×', '×')).toBe(1.25)
  expect(parseUnitValue('1.25x', '×')).toBe(1.25)
})

it('localized unit words convert', () => {
  expect(parseUnitValue('12磅', 'pt')).toBe(12)
  expect(parseUnitValue('1 英寸', 'pt')).toBe(72)
  expect(parseUnitValue('1厘米', 'mm')).toBeCloseTo(10)
  expect(parseUnitValue('10毫米', 'cm')).toBeCloseTo(1)
  expect(parseUnitValue('16像素', 'pt')).toBe(12)
  expect(parseUnitValue('1 派卡', 'pt')).toBe(12)
  expect(parseUnitValue('12 пт', 'pt')).toBe(12)
  expect(parseUnitValue('1 см', 'mm')).toBeCloseTo(10)
  expect(parseUnitValue('12 pkt', 'pt')).toBe(12)
  expect(parseUnitValue('2 ซม.', 'cm')).toBe(2)
  expect(parseUnitValue('2 公分', 'cm')).toBe(2)
})

it('full-width, Arabic-Indic and Persian digits and decimal marks read as numbers', () => {
  expect(parseUnitValue('１４', 'pt')).toBe(14)
  expect(parseUnitValue('－１２．５', 'pt')).toBe(-12.5)
  expect(parseUnitValue('２，５ｃｍ', 'mm')).toBeCloseTo(25)
  expect(parseUnitValue('５０％', '%')).toBe(50)
  expect(parseUnitValue('١٤٫٥', 'pt')).toBe(14.5)
  expect(parseUnitValue('۱۴٫۵ px', 'px')).toBe(14.5)
  expect(parseUnitValue('−3', '')).toBe(-3)
  expect(parseUnitValue('１２磅', 'pt')).toBe(12)
})

it('a unit that cannot convert is refused', () => {
  expect(parseUnitValue('1em', 'pt')).toBeNull()
  expect(parseUnitValue('12pt', '%')).toBeNull()
  expect(parseUnitValue('2s', 'px')).toBeNull()
  expect(parseUnitValue('12 apples', 'pt')).toBeNull()
  expect(parseUnitValue('', 'pt')).toBeNull()
  expect(parseUnitValue('-', 'pt')).toBeNull()
  expect(parseUnitValue('pt', 'pt')).toBeNull()
  // a field without a unit takes a bare number only
  expect(parseUnitValue('3', '')).toBe(3)
  expect(parseUnitValue('3px', '')).toBeNull()
  expect(parseUnitValue('90deg/s', '°/s')).toBe(90)
  expect(parseUnitValue('90°/s', '°')).toBeNull()
})

it('metres and feet convert, as a measuring unit (PDF Measure › Calibrate)', () => {
  expect(parseUnitValue('12in', 'ft')).toBe(1)
  expect(parseUnitValue('50 cm', 'm')).toBe(0.5)
  expect(parseUnitValue('2 feet', 'in')).toBe(24)
  expect(parseUnitValue('1米', 'cm')).toBe(100)
})

it('scientific notation is a number, as a number field took it (PDF Measure)', () => {
  expect(parseUnitValue('1e-2', 'm')).toBe(0.01)
  expect(parseUnitValue('2.5E3 mm', 'm')).toBe(2.5)
  expect(parseUnitValue('1e5', '')).toBe(100000)
  // an `e` that starts a unit stays the unit
  expect(parseUnitValue('1em', 'em')).toBe(1)
  expect(parseUnitValue('1e', 'pt')).toBeNull()
})

it('converts between units and formats a value', () => {
  expect(convertUnit(72, 'pt', 'in')).toBe(1)
  expect(convertUnit(96, 'px', 'pt')).toBe(72)
  expect(convertUnit(1, 'em', 'pt')).toBeNull()
  expect(convertUnit(2, 'em', 'em')).toBe(2)
  expect(formatUnitValue(12)).toBe('12')
  expect(formatUnitValue(12.5)).toBe('12.5')
  expect(formatUnitValue(1 / 3)).toBe('0.33')
  expect(formatUnitValue(1 / 3, 1)).toBe('0.3')
  expect(formatUnitValue(-0.001)).toBe('0')
  expect(formatUnitValue(600, 0)).toBe('600')
  expect(formatUnitValue(10.4, 0)).toBe('10')
  expect(formatUnitValue(-0.2, 0)).toBe('0')
  expect(unitOf('磅')).toBe('pt')
  expect(unitOf('nope')).toBeNull()
})

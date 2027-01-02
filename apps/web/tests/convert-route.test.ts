// SPDX-License-Identifier: Apache-2.0
// The Batch convert page's route (docs/spec/conversions.md, 10.4).
import { expect, it } from 'vitest'
import { addressWithoutConvertQuery, convertQuery, parseConvertQuery } from '../src/convert-route'

it('the convert route reads to and from from the hash or the search', () => {
  // the hash's query
  expect(parseConvertQuery(convertQuery('#/convert?to=pdf&from=docx'))).toEqual({
    to: 'pdf',
    from: ['docx'],
  })
  // lower-cased, a leading dot dropped, a comma list, each once
  expect(parseConvertQuery(convertQuery('#/convert?to=.WebP&from=PNG,.jpg,png'))).toEqual({
    to: 'webp',
    from: ['png', 'jpg'],
  })
  expect(parseConvertQuery(convertQuery('#/convert'))).toEqual({ from: [] })
  // the search, as a host redirect may leave it; other parameters are not the page's
  expect(parseConvertQuery(convertQuery('#/convert', '?to=pdf&lang=fr'))).toEqual({
    to: 'pdf',
    from: [],
  })
  // the hash wins over the search
  expect(parseConvertQuery(convertQuery('#/convert?to=csv', '?to=pdf')).to).toBe('csv')
  // then the search's to and from leave the address, the rest stays
  expect(addressWithoutConvertQuery('https://gladoffice.com/?to=pdf&from=docx#/convert')).toBe(
    '/#/convert',
  )
  expect(addressWithoutConvertQuery('https://gladoffice.com/?to=pdf&x=1#/convert')).toBe(
    '/?x=1#/convert',
  )
  expect(addressWithoutConvertQuery('https://gladoffice.com/#/convert?to=pdf')).toBeUndefined()
})

it('the convert route takes a quality from 1 to 100 and no other', () => {
  expect(parseConvertQuery('to=webp&quality=80').quality).toBe(80)
  for (const wrong of ['', '0', '101', '7.5', 'high'])
    expect(parseConvertQuery(`quality=${wrong}`), wrong).toEqual({ from: [] })
})

it('the convert route takes another name of a target as that target', () => {
  expect(parseConvertQuery('to=JPEG').to).toBe('jpg')
  expect(parseConvertQuery('to=.tiff').to).toBe('tif')
  expect(parseConvertQuery('to=midi').to).toBe('mid')
  expect(parseConvertQuery('to=pdf').to).toBe('pdf')
})

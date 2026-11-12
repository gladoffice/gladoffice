// SPDX-License-Identifier: Apache-2.0
import { AxesHelper, Group, Mesh, Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import {
  MAX_SIZE,
  MIN_SIZE,
  PICTURE_TYPES,
  RenderError,
  canBeTransparent,
  checkRenderOptions,
  checkSize,
  isHelper,
  renderPicture,
  sizeLimit,
} from '../src/render'

const caught = (run: () => unknown): RenderError => {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(RenderError)
    return error as RenderError
  }
  throw new Error('no error')
}

describe('render options', () => {
  it('the render size is checked against the limits', () => {
    expect(() => checkSize(MIN_SIZE, MAX_SIZE)).not.toThrow()
    expect(() => checkSize(1920, 1080)).not.toThrow()
    for (const [w, h] of [
      [MIN_SIZE - 1, 100],
      [100, MAX_SIZE + 1],
      [100.5, 100],
      [Number.NaN, 100],
      [0, 0],
    ])
      expect(caught(() => checkSize(w!, h!)).code).toBe('size')
    expect(caught(() => checkSize(9000, 100)).limit).toBe(MAX_SIZE)
    // a device with a lower limit lowers it and the error names it
    expect(sizeLimit(4096)).toBe(4096)
    expect(sizeLimit(16384)).toBe(MAX_SIZE)
    expect(sizeLimit(undefined)).toBe(MAX_SIZE)
    expect(() => checkSize(4096, 4096, 4096)).not.toThrow()
    const error = caught(() => checkSize(3840, 4097, 4096))
    expect(error.code).toBe('size')
    expect(error.limit).toBe(4096)
    expect(error.message).toContain('4096')
    expect(caught(() => checkRenderOptions({ width: 8, height: 8, format: 'png' })).code).toBe(
      'size',
    )
  })

  it('a transparent JPEG is refused', () => {
    expect(canBeTransparent('jpeg')).toBe(false)
    expect(canBeTransparent('png')).toBe(true)
    expect(canBeTransparent('webp')).toBe(true)
    const error = caught(() =>
      checkRenderOptions({ width: 64, height: 64, format: 'jpeg', background: 'transparent' }),
    )
    expect(error.code).toBe('transparent-jpeg')
    expect(
      checkRenderOptions({ width: 64, height: 64, format: 'png', background: 'transparent' })
        .background,
    ).toBe('transparent')
    expect(checkRenderOptions({ width: 64, height: 64, format: 'jpeg' }).background).toBe('scene')
  })

  it('options get their defaults and bad formats and samples are refused', () => {
    expect(checkRenderOptions({ width: 1920, height: 1080, format: 'webp' })).toEqual({
      width: 1920,
      height: 1080,
      format: 'webp',
      background: 'scene',
      samples: 4,
      ground: false,
    })
    expect(
      caught(() => checkRenderOptions({ width: 64, height: 64, format: 'gif' as 'png' })).code,
    ).toBe('format')
    expect(
      caught(() => checkRenderOptions({ width: 64, height: 64, format: 'png', samples: -1 })).code,
    ).toBe('samples')
  })

  it('each format has its type and extension', () => {
    expect(PICTURE_TYPES).toEqual({
      png: { mimeType: 'image/png', extension: 'png' },
      jpeg: { mimeType: 'image/jpeg', extension: 'jpg' },
      webp: { mimeType: 'image/webp', extension: 'webp' },
    })
  })

  it('a refused render rejects before any WebGL is made', async () => {
    await expect(
      renderPicture(
        { root: new Group() },
        { width: 64, height: 64, format: 'jpeg', background: 'transparent' },
      ),
    ).rejects.toMatchObject({ code: 'transparent-jpeg' })
  })

  it('editor helpers and objects flagged gdHelper are never rendered', () => {
    const flagged = new Object3D()
    flagged.userData.gdHelper = true
    expect(isHelper(flagged)).toBe(true)
    expect(isHelper(new AxesHelper())).toBe(true)
    expect(isHelper(new Mesh())).toBe(false)
    expect(isHelper(new Group())).toBe(false)
  })
})

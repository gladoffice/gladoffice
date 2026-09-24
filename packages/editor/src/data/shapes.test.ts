import { describe, expect, it } from 'vitest'
import { capsule, shapeById } from './shapes'

describe('shape geometry', () => {
  it('pill keeps circular ends when stretched', () => {
    const pill = shapeById('pill')
    expect(pill.pathFor).toBe(capsule)
    // 200×100 px: end-cap radius = 50 px = 25 x-units / 50 y-units
    expect(capsule(200, 100)).toBe('M25,0H75A25,50 0 0,1 75,100H25A25,50 0 0,1 25,0Z')
    // tall boxes cap top and bottom instead
    expect(capsule(100, 400)).toBe('M0,12.5A50,12.5 0 0,1 100,12.5V87.5A50,12.5 0 0,1 0,87.5Z')
    // a square pill is a circle
    expect(capsule(80, 80)).toBe('M50,0H50A50,50 0 0,1 50,100H50A50,50 0 0,1 50,0Z')
  })

  it('flower petals are circles centered around the middle of the box', () => {
    // flower-5: top petal centered at (50, 22) with radius 22
    expect(
      shapeById('flower-5').path.startsWith('M28,22 A22,22 0 1,0 72,22 A22,22 0 1,0 28,22Z'),
    ).toBe(true)
    // flower-8: top petal centered at (50, 18) with radius 18
    expect(
      shapeById('flower-8').path.startsWith('M32,18 A18,18 0 1,0 68,18 A18,18 0 1,0 32,18Z'),
    ).toBe(true)
  })
})

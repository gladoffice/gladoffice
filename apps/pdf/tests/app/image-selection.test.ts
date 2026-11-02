// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { hitImage } from '@/app/view/image-selection';

describe('image selection', () => {
  it('PDF image hit-test picks the topmost image under the point', () => {
    const under = { objectIndex: 1, bounds: { left: 0, bottom: 0, right: 200, top: 200 } };
    const over = { objectIndex: 4, bounds: { left: 50, bottom: 50, right: 100, top: 100 } };
    expect(hitImage([under, over], { x: 60, y: 60 })).toBe(over);
    expect(hitImage([under, over], { x: 150, y: 20 })).toBe(under);
    expect(hitImage([under, over], { x: 250, y: 20 })).toBeNull();
    expect(hitImage([], { x: 0, y: 0 })).toBeNull();
  });
});

// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { imageStampSize } from '@/app/annotations/stamp-size';
it('flat form marks use their requested small width while signatures keep their default', () => {
  expect(imageStampSize({ width: 96, height: 96 }, { width: 595, height: 842 }, 24)).toEqual({
    width: 24,
    height: 24,
  });
  expect(imageStampSize({ width: 400, height: 100 }, { width: 595, height: 842 })).toEqual({
    width: 150,
    height: 37.5,
  });
});
it.each([NaN, Infinity, -Infinity, 0, -10])(
  'invalid requested image stamp width %s uses the existing default',
  (width) => {
    expect(imageStampSize({ width: 100, height: 100 }, { width: 595, height: 842 }, width)).toEqual(
      { width: 150, height: 150 },
    );
  },
);
it('requested image stamp sizes stay within the page while preserving image aspect', () => {
  expect(imageStampSize({ width: 100, height: 100 }, { width: 100, height: 100 }, 10000)).toEqual({
    width: 40,
    height: 40,
  });
  expect(imageStampSize({ width: 1, height: 100 }, { width: 100, height: 100 }, 40)).toEqual({
    width: 1,
    height: 100,
  });
});

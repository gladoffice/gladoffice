import { describe, expect, it } from 'vitest';
import { sanitizeHtml, safeStyle } from '@/engine/convert/html/sanitize';
import { pageSlices } from '@/engine/convert/html';
describe('offline HTML conversion', () => {
  it('removes executable content, external resources and CSS resource references', () => {
    const clean = sanitizeHtml(
      '<script>alert(1)</script><iframe src="https://bad.test"></iframe><svg onload="alert(1)"></svg><img src="https://bad.test/a" onerror="alert(1)"><p style="color:red;background-image:url(https://bad.test/b);width:var(--url)">Keep</p><a href="javascript:alert(1)">Link</a>',
    );
    expect(clean).toContain('Keep');
    expect(clean).toContain('color:red');
    expect(clean).not.toMatch(/bad\.test|script|onerror|iframe|svg|href|var\(/i);
    expect(
      safeStyle('color:blue; background-image:url(data:image/svg+xml,foo);position:fixed;--x:red'),
    ).toBe('color:blue');
  });
  it('rejects image URLs with non-raster or malformed data', () => {
    const clean = sanitizeHtml(
      '<img src="data:image/svg+xml,<svg></svg>"><img src="data:image/png;base64,YWJj"><img src="file:///tmp/a.png">',
    );
    expect(clean).not.toContain('src=');
  });
  it('keeps lines together and respects explicit page breaks without losing content', () => {
    expect(pageSlices(2100, 1000, [{ top: 990, bottom: 1010 }], [])).toEqual([
      { start: 0, height: 990 },
      { start: 990, height: 1000 },
      { start: 1990, height: 110 },
    ]);
    expect(pageSlices(1200, 1000, [], [300, 900])).toEqual([
      { start: 0, height: 300 },
      { start: 300, height: 600 },
      { start: 900, height: 300 },
    ]);
    expect(() => pageSlices(Infinity, 1000, [], [])).toThrow();
  });
});

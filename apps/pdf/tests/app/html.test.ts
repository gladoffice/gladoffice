// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import { htmlDocument, sanitizeHtml, safeStyle } from '@/engine/convert/html/sanitize';
import { HTML_FRAME_SANDBOX, driveCloneLoad, layoutHtml, pageSlices } from '@/engine/convert/html';
afterEach(() => vi.unstubAllGlobals());
describe('offline HTML conversion', () => {
  it('PDF HTML conversion keeps a stylesheet that unescapes to a closing tag inside its style element', () => {
    // CSSOM serialization unescapes CSS escapes such as \3c, so a rule read back from
    // the parsed sheet can contain '</style>' even though the source text did not.
    class Sheet {
      cssRules: unknown[] = [];
      replaceSync() {
        this.cssRules = [
          {
            type: CSSRule.STYLE_RULE,
            selectorText: '[title="</style><img src=x onerror=alert(1)>"]',
            style: { cssText: 'color: red' },
          },
          {
            type: CSSRule.MEDIA_RULE,
            conditionText: 'print</style><img src=y onerror=alert(2)>',
            cssRules: [],
          },
        ];
      }
    }
    vi.stubGlobal('CSSStyleSheet', Sheet);
    const clean = sanitizeHtml('<style>[title="\\3c/style\\3e"]{color:red}</style><p>Keep</p>');
    const parsed = document.createElement('div');
    parsed.innerHTML = clean;
    expect(parsed.querySelectorAll('style')).toHaveLength(1);
    expect(parsed.querySelector('img')).toBeNull();
    expect(parsed.querySelector('style')!.textContent).toContain('color:red');
    expect(parsed.textContent).toContain('Keep');
  });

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
  it('the layout frame runs no script and its document fetches nothing from outside', () => {
    expect(HTML_FRAME_SANDBOX.split(' ')).toEqual(['allow-same-origin']);
    const csp = /content="([^"]+)"/.exec(htmlDocument('<p>x</p>'))![1]!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'none'");
    // only data: and blob: sources, never a network origin
    expect(csp).not.toMatch(/https?:|\*/);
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
  it('plain text is laid out as its lines, escaped', async () => {
    const html = await layoutHtml('a <b> & c\n  two', 'text');
    expect(html).toContain('a &lt;b&gt; &amp; c\n  two');
    // the sanitiser keeps the lines' style
    expect(sanitizeHtml(html)).toMatch(/white-space: ?pre-wrap/);
    expect(await layoutHtml('# Title', 'markdown')).toContain('<h1>Title</h1>');
  });
  it('the renderer clone frame is reported loaded from this page, as WebKit fires no event in a script-less frame', async () => {
    const container = document.createElement('iframe');
    container.className = 'html2canvas-container';
    document.body.append(container);
    const clone = container.contentDocument!;
    clone.open();
    clone.write('<html><body><p>clone</p></body></html>');
    clone.close();
    const loaded = vi.fn();
    container.onload = loaded;
    const stop = driveCloneLoad(document);
    await vi.waitFor(() => expect(loaded).toHaveBeenCalled());
    stop();
    container.remove();
  });
  it('an embedded picture of the clone that completes after the frame load is still reported loaded', async () => {
    const container = document.createElement('iframe');
    container.className = 'html2canvas-container';
    document.body.append(container);
    const clone = container.contentDocument!;
    clone.open();
    clone.write('<html><body><img src="data:image/png;base64,AA=="></body></html>');
    clone.close();
    const img = clone.images[0]!;
    let complete = false;
    Object.defineProperty(img, 'complete', { get: () => complete });
    // the shape of html2canvas: the clone's load first, then a wait on each unfinished picture
    const rendered = new Promise<void>((resolve) => {
      container.onload = () => {
        container.onload = null;
        if (img.complete) resolve();
        else img.onload = () => resolve();
      };
    });
    const stop = driveCloneLoad(document);
    await vi.waitFor(() => expect(container.onload).toBeNull());
    expect(img.onload).toBeTypeOf('function');
    complete = true;
    await rendered;
    stop();
    container.remove();
  });
});

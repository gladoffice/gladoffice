import { afterEach, describe, expect, it, vi } from 'vitest';
import { webPlatform } from '@/platform/web';

describe('webPlatform', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is the web platform and resolves asset URLs under the base path', () => {
    expect(webPlatform.kind).toBe('web');
    expect(webPlatform.isDesktop()).toBe(false);
    expect(webPlatform.assetUrl('fonts/x.ttf')).toBe('/fonts/x.ttf');
    expect(webPlatform.assetUrl('/fonts/x.ttf')).toBe('/fonts/x.ttf');
  });

  it('falls back to an anchor download when no save picker exists', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createObjectURL = vi.fn(() => 'blob:fake');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const result = await webPlatform.saveAs('out.pdf', new Uint8Array([1, 2, 3]));
    expect(result).toEqual({ ok: true, name: 'out.pdf' });
    expect(click).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();
  });

  it('reports no LibreOffice on the web', async () => {
    expect(await webPlatform.hasLibreOffice()).toBe(false);
    expect(await webPlatform.listLocalFonts()).toEqual([]);
  });
});

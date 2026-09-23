import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), unlisten: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }));
import { scanDocument, scannerDevices, processPdfa, unpackPdfa } from '@/platform/desktopTools';
function packed(compliant = true, pdf = true) {
  const header = new TextEncoder().encode(JSON.stringify({ compliant, flavour: '2b', report: { result: 'test' } }));
  const content = pdf ? new TextEncoder().encode('%PDF-1.7\ntest') : new Uint8Array();
  const bytes = new Uint8Array(4 + header.length + content.length); new DataView(bytes.buffer).setUint32(0, header.length, true); bytes.set(header, 4); bytes.set(content, 4 + header.length); return bytes;
}
beforeEach(() => { vi.clearAllMocks(); mocks.listen.mockResolvedValue(mocks.unlisten); mocks.invoke.mockImplementation(async (name) => name === 'begin_native_job' ? 'job-1' : undefined); });
describe('native desktop tools', () => {
  it('uses raw bodies for PDF/A, checks response framing and removes subscriptions', async () => {
    mocks.invoke.mockImplementation(async (name) => name === 'begin_native_job' ? 'job-1' : name === 'pdfa_process' ? packed().buffer : undefined);
    const input = new Uint8Array([1, 2]); const result = await processPdfa(input, 'convert', '2b');
    expect(result.compliant).toBe(true); expect(result.pdf).toBeDefined();
    expect(mocks.invoke).toHaveBeenCalledWith('pdfa_process', input, { headers: { 'job-id': 'job-1', mode: 'convert', flavour: '2b' } });
    expect(mocks.unlisten).toHaveBeenCalledOnce(); expect(mocks.invoke).toHaveBeenCalledWith('cancel_native_job', { id: 'job-1' });
    expect(() => unpackPdfa(packed(false, true), '2b')).toThrow('Unvalidated');
    expect(() => unpackPdfa(packed(), '1b')).toThrow('Invalid');
    expect(() => unpackPdfa(new Uint8Array([255, 255, 255, 255]), '2b')).toThrow('length');
    expect(unpackPdfa(packed(false, false), '2b').pdf).toBeUndefined();
  });
  it('cancels scanning without returning a partial document', async () => {
    const abort = new AbortController();
    mocks.invoke.mockImplementation(async (name) => { if (name === 'begin_native_job') return 'job-1'; if (name === 'scanner_scan') { abort.abort(); return new Uint8Array([1, 2]).buffer; } });
    await expect(scanDocument({ driver: 'sane', device: 'Scanner', source: 'glass', dpi: 300, pageSize: 'a4', bitDepth: 'gray' }, { signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.invoke).toHaveBeenCalledWith('cancel_native_job', { id: 'job-1' }); expect(mocks.unlisten).toHaveBeenCalledOnce();
  });
  it('only forwards the current job progress and cleans up failed subscriptions', async () => {
    const progress = vi.fn();
    mocks.listen.mockImplementation(async (_name, listener) => { listener({ payload: { id: 'other', stage: 'scanning', seconds: 4 } }); listener({ payload: { id: 'job-1', stage: 'listing', seconds: 1 } }); return mocks.unlisten; });
    await scannerDevices('sane', { onProgress: progress }); expect(progress).toHaveBeenCalledExactlyOnceWith('listing', 1);
    mocks.listen.mockRejectedValue(new Error('No event bridge')); await expect(scannerDevices('sane')).rejects.toThrow('No event bridge'); expect(mocks.invoke).toHaveBeenCalledWith('cancel_native_job', { id: 'job-1' });
  });
});

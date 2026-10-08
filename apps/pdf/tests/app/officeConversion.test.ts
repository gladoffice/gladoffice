import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), unlisten: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }));
vi.mock('@tauri-apps/plugin-store', () => ({ LazyStore: vi.fn() }));
import { tauriPlatform } from '@/platform/tauri';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listen.mockResolvedValue(mocks.unlisten);
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === 'begin_libreoffice_conversion') return 'job-1';
    if (command === 'libreoffice_convert') return new Uint8Array([37, 80, 68, 70]).buffer;
  });
});

describe('desktop Office conversion', () => {
  it('forwards progress only for this conversion and releases the subscription', async () => {
    const progress = vi.fn();
    mocks.listen.mockImplementation(async (_event, listener) => {
      listener({ payload: { id: 'different-job', stage: 'reading', seconds: 10 } });
      listener({ payload: { id: 'job-1', stage: 'converting', seconds: 1 } });
      return mocks.unlisten;
    });
    const result = await tauriPlatform.convertWithLibreOffice(new Uint8Array([1]), 'txt', 'pdf', { onProgress: progress });
    expect([...result]).toEqual([37, 80, 68, 70]);
    expect(progress).toHaveBeenCalledExactlyOnceWith({ id: 'job-1', stage: 'converting', seconds: 1 });
    expect(mocks.unlisten).toHaveBeenCalledOnce();
    expect(mocks.invoke).toHaveBeenCalledWith('cancel_libreoffice_conversion', { id: 'job-1' });
  });

  it('cancels the native job and surfaces an abort without returning a partial file', async () => {
    const controller = new AbortController();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === 'begin_libreoffice_conversion') return 'job-1';
      if (command === 'libreoffice_convert') {
        controller.abort();
        throw new Error('Conversion cancelled');
      }
    });
    await expect(tauriPlatform.convertWithLibreOffice(new Uint8Array([1]), 'txt', 'pdf', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.invoke).toHaveBeenCalledWith('cancel_libreoffice_conversion', { id: 'job-1' });
    expect(mocks.unlisten).toHaveBeenCalledOnce();
  });

  it('does not allocate an already cancelled job and cleans up failed subscriptions', async () => {
    await expect(tauriPlatform.convertWithLibreOffice(new Uint8Array(), 'txt', 'pdf', { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.invoke).not.toHaveBeenCalled();
    mocks.listen.mockRejectedValue(new Error('Event bridge failed'));
    await expect(tauriPlatform.convertWithLibreOffice(new Uint8Array(), 'txt', 'pdf')).rejects.toThrow('Event bridge failed');
    expect(mocks.invoke).toHaveBeenCalledWith('cancel_libreoffice_conversion', { id: 'job-1' });
  });
});

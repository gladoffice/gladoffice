import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: { preventDefault(): void }) => Promise<void>;
const mocks = vi.hoisted(() => ({ handler: null as Handler | null, unlisten: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('@tauri-apps/plugin-store', () => ({ LazyStore: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (handler: Handler) => {
      mocks.handler = handler;
      return mocks.unlisten;
    },
  }),
}));
import { tauriPlatform } from '@/platform/tauri';
import { webPlatform } from '@/platform/web';

async function requestClose(): Promise<boolean> {
  let prevented = false;
  await mocks.handler!({ preventDefault: () => { prevented = true; } });
  return prevented;
}

beforeEach(() => {
  mocks.handler = null;
  mocks.unlisten.mockClear();
});

describe('desktop window close guard', () => {
  it('keeps the window open when the user cancels and lets it close otherwise', async () => {
    const confirm = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const off = tauriPlatform.onCloseRequested({ hasUnsaved: () => true, confirm });
    expect(await requestClose()).toBe(true);
    expect(await requestClose()).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
    off();
    await Promise.resolve();
    expect(mocks.unlisten).toHaveBeenCalledOnce();
  });

  it('keeps the window open when the guard throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    tauriPlatform.onCloseRequested({ hasUnsaved: () => true, confirm: () => Promise.reject(new Error('boom')) });
    expect(await requestClose()).toBe(true);
  });

  it('ignores a second close request while the first prompt is open', async () => {
    let answer!: (ok: boolean) => void;
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    tauriPlatform.onCloseRequested({ hasUnsaved: () => true, confirm });
    const first = requestClose();
    expect(await requestClose()).toBe(true);
    answer(true);
    expect(await first).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
  });
});

describe('web close guard', () => {
  it('asks the browser to confirm only while something is unsaved', () => {
    let unsaved = false;
    const off = webPlatform.onCloseRequested({ hasUnsaved: () => unsaved, confirm: async () => true });
    const fire = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(fire()).toBe(false);
    unsaved = true;
    expect(fire()).toBe(true);
    off();
    expect(fire()).toBe(false);
  });
});

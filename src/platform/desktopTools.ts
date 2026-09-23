/** Optional desktop tools. Raw PDF bodies stay local and never travel through a service. */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
export interface NativeCapabilities { ghostscript: boolean; iccProfile: boolean; veraPdf: boolean; scanner: boolean; scannerDrivers: string[] }
export interface NativeOptions { signal?: AbortSignal; onProgress?: (stage: string, seconds: number) => void }
export interface ScanOptions { driver: string; device: string; source: string; dpi: number; pageSize: string; bitDepth: string }
export type PdfaFlavour = '1b' | '2b' | '3b';
export interface PdfaResult { compliant: boolean; flavour: PdfaFlavour; report: unknown; pdf?: Uint8Array }
export const nativeCapabilities = () => invoke<NativeCapabilities>('native_capabilities');
async function nativeJob<T>(run: (id: string) => Promise<T>, options: NativeOptions): Promise<T> {
  options.signal?.throwIfAborted();
  const id = await invoke<string>('begin_native_job');
  const cancel = () => { void invoke('cancel_native_job', { id }).catch(() => {}); };
  let unlisten: (() => void) | undefined;
  try {
    options.signal?.addEventListener('abort', cancel, { once: true });
    options.signal?.throwIfAborted();
    unlisten = await listen<{ id: string; stage: string; seconds: number }>('native-progress', ({ payload }) => {
      if (payload.id === id) options.onProgress?.(payload.stage, payload.seconds);
    });
    options.signal?.throwIfAborted();
    const result = await run(id); options.signal?.throwIfAborted(); return result;
  } catch (e) { options.signal?.throwIfAborted(); throw e; }
  finally { unlisten?.(); options.signal?.removeEventListener('abort', cancel); cancel(); }
}
export function scannerDevices(driver: string, options: NativeOptions = {}): Promise<string[]> {
  return nativeJob((id) => invoke('scanner_devices', { id, driver }), options);
}
export function scanDocument(settings: ScanOptions, options: NativeOptions = {}): Promise<Uint8Array> {
  return nativeJob(async (id) => new Uint8Array(await invoke<ArrayBuffer>('scanner_scan', { id, options: settings })), options);
}
export function unpackPdfa(bytes: Uint8Array, flavour: PdfaFlavour): PdfaResult {
  if (bytes.length < 4) throw new Error('Incomplete PDF/A result');
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
  if (length > 8 * 1024 * 1024 || length > bytes.length - 4) throw new Error('Invalid PDF/A report length');
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as PdfaResult;
  if (typeof header.compliant !== 'boolean' || header.flavour !== flavour || !header.report) throw new Error('Invalid PDF/A validation report');
  const pdf = bytes.subarray(4 + length);
  if (pdf.length && (!header.compliant || new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-')) throw new Error('Unvalidated PDF/A output');
  return { compliant: header.compliant, flavour, report: header.report, ...(pdf.length ? { pdf: pdf.slice() } : {}) };
}
export function processPdfa(bytes: Uint8Array, mode: 'convert' | 'validate', flavour: PdfaFlavour, options: NativeOptions = {}): Promise<PdfaResult> {
  return nativeJob(async (id) => unpackPdfa(new Uint8Array(await invoke<ArrayBuffer>('pdfa_process', bytes, { headers: { 'job-id': id, mode, flavour } })), flavour), options);
}

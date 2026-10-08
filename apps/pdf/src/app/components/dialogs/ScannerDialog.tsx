import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { nativeCapabilities, scannerDevices, scanDocument, type NativeCapabilities } from '@/platform/desktopTools';
import { useFileActions } from '@/app/hooks/useFileActions';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, Row, SelectInput } from './form';
export function ScannerDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(), { openFile } = useFileActions();
  const [capabilities, setCapabilities] = useState<NativeCapabilities>(), [driver, setDriver] = useState('');
  const [devices, setDevices] = useState<string[]>([]), [device, setDevice] = useState(''), [source, setSource] = useState('glass');
  const [dpi, setDpi] = useState('300'), [size, setSize] = useState('a4'), [depth, setDepth] = useState('color');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [progress, setProgress] = useState(''), [listed, setListed] = useState(false);
  const abort = useRef<AbortController | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; void nativeCapabilities().then((c) => { if (alive.current) { setCapabilities(c); setDriver(c.scannerDrivers[0] ?? ''); } }).catch((e) => alive.current && setError(String(e))); return () => { alive.current = false; abort.current?.abort(); }; }, []);
  const run = async (scan: boolean) => {
    if (busy) return;
    const controller = new AbortController(); abort.current = controller; setBusy(true); setError('');
    const options = { signal: controller.signal, onProgress: (stage: string, seconds: number) => { if (alive.current) setProgress(`${t(`native.${stage}`)} · ${seconds}s`); } };
    try {
      if (scan) {
        const bytes = await scanDocument({ driver, device, source, dpi: Number(dpi), pageSize: size, bitDepth: depth }, options);
        controller.signal.throwIfAborted(); onClose(); await openFile({ name: 'scan.pdf', bytes });
      } else {
        const found = await scannerDevices(driver, options);
        if (alive.current) { setDevices(found); setDevice(found[0] ?? ''); setListed(true); }
      }
    } catch (e) { if (alive.current && !controller.signal.aborted) setError(String(e)); }
    finally { if (alive.current) setBusy(false); }
  };
  return <Modal open onOpenChange={(o) => !o && onClose()} title={t('scanner.title')} width="md" testId="scanner-dialog"><div className="space-y-3">
    <p className="text-[12px] text-slate-600">{t('scanner.help')}</p>
    {capabilities && !capabilities.scanner && <p className="rounded bg-amber-50 p-2 text-[12px]">{t('scanner.install')}</p>}
    <Field label={t('scanner.driver')}><SelectInput value={driver} disabled={busy} onChange={(v) => { setDriver(v); setDevice(''); setDevices([]); setListed(false); }} options={(capabilities?.scannerDrivers ?? []).map((v) => ({ value: v, label: ({ wia: 'WIA', twain: 'TWAIN', apple: 'Image Capture', sane: 'SANE', escl: 'eSCL' } as Record<string, string>)[v] ?? v }))} /></Field>
    <Button disabled={busy || !capabilities?.scanner} onClick={() => void run(false)}>{t('scanner.refresh')}</Button>
    {listed && !devices.length && <p className="text-[12px]">{t('scanner.noDevices')}</p>}
    {!!devices.length && <Field label={t('scanner.device')}><SelectInput value={device} disabled={busy} onChange={setDevice} options={devices.map((v) => ({ value: v, label: v }))} /></Field>}
    <fieldset disabled={busy} className="space-y-3"><Row><Field label={t('scanner.source')}><SelectInput value={source} onChange={setSource} options={['glass', 'feeder', 'duplex'].map((v) => ({ value: v, label: t(`scanner.${v}`) }))} /></Field>
      <Field label={t('scanner.resolution')}><SelectInput value={dpi} onChange={setDpi} options={['75', '150', '200', '300', '600'].map((v) => ({ value: v, label: `${v} DPI` }))} /></Field></Row>
      <Row><Field label={t('html.pageSize')}><SelectInput value={size} onChange={setSize} options={['a4', 'letter', 'legal'].map((v) => ({ value: v, label: v.toUpperCase() }))} /></Field><Field label={t('scanner.colorMode')}><SelectInput value={depth} onChange={setDepth} options={['color', 'gray', 'bw'].map((v) => ({ value: v, label: t(`scanner.${v}`) }))} /></Field></Row>
    </fieldset>{busy && <p role="status" className="text-[12px]">{progress || t('status.working')}</p>}{error && <p role="alert" className="text-[12px] text-red-700">{error}</p>}
  </div><ModalButtons><Button onClick={onClose}>{t('common.close')}</Button>{busy ? <Button onClick={() => abort.current?.abort()}>{t('common.cancel')}</Button> : <Button variant="primary" disabled={!device || !capabilities?.scanner} onClick={() => void run(true)}>{t('scanner.scan')}</Button>}</ModalButtons></Modal>;
}

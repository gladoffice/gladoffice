import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { nativeCapabilities, processPdfa, type NativeCapabilities, type PdfaFlavour, type PdfaResult } from '@/platform/desktopTools';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { useDocumentStore } from '@/app/stores/documentStore';
import { isEncrypted } from '@/engine/pdfium/security';
import { getPlatform } from '@/platform';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, SelectInput } from './form';
export function PdfaDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [capabilities, setCapabilities] = useState<NativeCapabilities>(), [flavour, setFlavour] = useState<PdfaFlavour>('2b');
  const [result, setResult] = useState<PdfaResult>(), [error, setError] = useState(''), [progress, setProgress] = useState(''), [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null), alive = useRef(true);
  const name = useDocumentStore((s) => s.file?.name.replace(/\.pdf$/i, '') ?? 'document');
  useEffect(() => { alive.current = true; void nativeCapabilities().then((c) => alive.current && setCapabilities(c)).catch((e) => alive.current && setError(String(e))); return () => { alive.current = false; abort.current?.abort(); }; }, []);
  const run = async (mode: 'convert' | 'validate') => {
    if (busy) return;
    const controller = new AbortController(); abort.current = controller; setBusy(true); setError(''); setResult(undefined);
    try {
      const bytes = await currentDocumentBytes(), doc = useDocumentStore.getState().doc;
      if (!bytes || !doc) throw new Error(t('panels.empty'));
      if (isEncrypted(doc)) throw new Error(t('pdfa.encrypted'));
      const checked = await processPdfa(bytes, mode, flavour, { signal: controller.signal, onProgress: (stage, seconds) => { if (alive.current) setProgress(`${t(`native.${stage}`)} · ${seconds}s`); } });
      if (alive.current) setResult(checked);
    } catch (e) { if (alive.current && !controller.signal.aborted) setError(String(e)); }
    finally { if (alive.current) setBusy(false); }
  };
  const save = async (report: boolean) => {
    if (!result) return;
    try {
      const bytes = report ? new TextEncoder().encode(JSON.stringify(result.report, null, 2)) : result.pdf;
      if (bytes) await getPlatform().saveAs(`${name}-pdfa-${result.flavour}${report ? '-report.json' : '.pdf'}`, bytes, [{ name: report ? 'JSON' : 'PDF', extensions: [report ? 'json' : 'pdf'] }]);
    } catch (e) { setError(String(e)); }
  };
  const convertReady = capabilities?.ghostscript && capabilities.iccProfile && capabilities.veraPdf;
  return <Modal open onOpenChange={(o) => !o && onClose()} title={t('pdfa.title')} width="lg" testId="pdfa-dialog"><div className="space-y-3">
    <p className="text-[12px] text-slate-600">{t('pdfa.help')}</p>
    {capabilities && !convertReady && <p className="rounded bg-amber-50 p-2 text-[12px]">{t('pdfa.dependencies')} {(!capabilities.ghostscript || !capabilities.iccProfile) && 'Ghostscript (sRGB ICC). '}{!capabilities.veraPdf && 'veraPDF.'}</p>}
    <Field label={t('pdfa.profile')}><SelectInput value={flavour} disabled={busy} onChange={(v) => { setFlavour(v); setResult(undefined); }} options={(['1b', '2b', '3b'] as const).map((v) => ({ value: v, label: `PDF/A-${v}` }))} /></Field>
    <div className="flex gap-2"><Button disabled={busy || !capabilities?.veraPdf} onClick={() => void run('validate')}>{t('pdfa.validate')}</Button><Button variant="primary" disabled={busy || !convertReady} onClick={() => void run('convert')}>{t('pdfa.convert')}</Button></div>
    {busy && <p role="status" className="text-[12px]">{progress || t('status.working')}</p>}{error && <p role="alert" className="text-[12px] text-red-700">{error}</p>}
    {result && <><p className={`text-[13px] font-medium ${result.compliant ? 'text-emerald-700' : 'text-red-700'}`}>{t(result.compliant ? 'pdfa.compliant' : 'pdfa.nonCompliant', { profile: `PDF/A-${result.flavour}` })}</p>
      <details><summary className="cursor-pointer text-[12px]">{t('pdfa.report')}</summary><pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(result.report, null, 2)}</pre></details></>}
  </div><ModalButtons><Button onClick={onClose}>{t('common.close')}</Button>{busy && <Button onClick={() => abort.current?.abort()}>{t('common.cancel')}</Button>}{result && <Button onClick={() => void save(true)}>{t('pdfa.saveReport')}</Button>}{result?.pdf && <Button variant="primary" onClick={() => void save(false)}>{t('pdfa.savePdf')}</Button>}</ModalButtons></Modal>;
}

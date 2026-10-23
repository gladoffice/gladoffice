import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform, type OpenedFile } from '@/platform';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  compareDocuments,
  comparePage,
  type ComparisonPreview,
  type PageComparison,
} from '@/engine/compare';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { useDocumentStore } from '@/app/stores/documentStore';
import { BitmapCanvas } from '../BitmapCanvas';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, SelectInput, TextInput } from './form.tsx';

export function CompareDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [file, setFile] = useState<OpenedFile>();
  const [password, setPassword] = useState(''),
    [error, setError] = useState('');
  const [progress, setProgress] = useState(''),
    [running, setRunning] = useState(false);
  const [reports, setReports] = useState<PageComparison[]>([]);
  const [preview, setPreview] = useState<ComparisonPreview>();
  const [mode, setMode] = useState('difference');
  const documents = useRef<PdfDocument[]>([]),
    abort = useRef<AbortController | null>(null);
  const cleanup = () => {
    documents.current.forEach((d) => d.dispose());
    documents.current = [];
  };
  useEffect(
    () => () => {
      abort.current?.abort();
      cleanup();
    },
    [],
  );
  const pick = async () => {
    try {
      const [chosen] = await getPlatform().openFiles({
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (chosen) {
        setFile(chosen);
        setReports([]);
        setPreview(undefined);
        cleanup();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const selectPage = (page: number) => {
    if (documents.current.length === 2)
      setPreview(comparePage(documents.current[0]!, documents.current[1]!, page));
  };
  const run = async () => {
    if (!file || running) return;
    const controller = new AbortController();
    abort.current = controller;
    cleanup();
    setRunning(true);
    setError('');
    setReports([]);
    setPreview(undefined);
    const opened: PdfDocument[] = [];
    try {
      const bytes = await currentDocumentBytes();
      if (!bytes) throw new Error(t('panels.empty'));
      opened.push(await PdfDocument.open(bytes, useDocumentStore.getState().password));
      opened.push(await PdfDocument.open(file.bytes, password));
      controller.signal.throwIfAborted();
      documents.current = opened;
      const result = await compareDocuments(opened[0]!, opened[1]!, {
        signal: controller.signal,
        onProgress: (p, total) => setProgress(`${p} / ${total}`),
      });
      controller.signal.throwIfAborted();
      setReports(result);
      selectPage(result.find((r) => r.status !== 'same')?.page ?? 0);
    } catch (e) {
      opened.forEach((d) => d.dispose());
      documents.current = [];
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (!controller.signal.aborted) setRunning(false);
    }
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('compare.title')}
      width="lg"
      testId="compare-dialog"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void pick()} disabled={running}>
            {file?.name ?? t('compare.choose')}
          </Button>
          <TextInput
            type="password"
            aria-label={t('compare.password')}
            placeholder={t('compare.password')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={running}
          />
          <Button
            variant="primary"
            onClick={() => void run()}
            disabled={!file || running}
            testId="compare-run"
          >
            {t('compare.run')}
          </Button>
        </div>
        {running && <p role="status">{progress}</p>}
        {error && (
          <p role="alert" className="text-[12px] text-red-700">
            {error}
          </p>
        )}
        {!!reports.length && (
          <>
            <p className="text-[12px]">
              {t('compare.summary', {
                changed: reports.filter((r) => r.status !== 'same').length,
                total: reports.length,
              })}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('compare.page')}>
                <SelectInput
                  value={String(preview?.page ?? 0)}
                  onChange={(v) => selectPage(Number(v))}
                  options={reports.map((r) => ({
                    value: String(r.page),
                    label: `${r.page + 1} · ${t(`compare.status.${r.status}`)}`,
                  }))}
                />
              </Field>
              <Field label={t('compare.view')}>
                <SelectInput
                  value={mode}
                  onChange={setMode}
                  options={['difference', 'sideBySide', 'text'].map((v) => ({
                    value: v,
                    label: t(`compare.${v}`),
                  }))}
                />
              </Field>
            </div>
            <p className="text-[11px] text-slate-500">{t('compare.legend')}</p>
            {mode === 'text' ? (
              <div className="grid max-h-[380px] grid-cols-2 gap-3 overflow-auto text-[12px]">
                <pre className="whitespace-pre-wrap">{preview?.textBefore}</pre>
                <pre className="whitespace-pre-wrap">{preview?.textAfter}</pre>
              </div>
            ) : (
              <div
                className={`max-h-[420px] overflow-auto rounded border bg-slate-100 p-2 ${mode === 'sideBySide' ? 'grid grid-cols-2 gap-2' : ''}`}
              >
                {mode === 'sideBySide' ? (
                  <>
                    <BitmapCanvas bitmap={preview?.before} label={t('compare.before')} />
                    <BitmapCanvas bitmap={preview?.after} label={t('compare.after')} />
                  </>
                ) : (
                  <BitmapCanvas bitmap={preview?.difference} label={t('compare.difference')} />
                )}
              </div>
            )}
          </>
        )}
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </ModalButtons>
    </Modal>
  );
}

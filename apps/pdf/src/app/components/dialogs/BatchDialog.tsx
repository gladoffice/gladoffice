import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform, type OpenedFile } from '@/platform';
import {
  batchArchive,
  processBatch,
  type BatchRecord,
  type BatchResult,
  type BatchStep,
} from '@/engine/batch';
import { encodeJpegInBrowser } from '@/app/document/jpegEncoder';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox, Field, NumberInput, Row, SelectInput, TextInput } from './form.tsx';
const ORDER = ['rotate', 'watermark', 'bates', 'flatten', 'compress'] as const;
export function BatchDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [files, setFiles] = useState<OpenedFile[]>([]),
    [passwords, setPasswords] = useState<string[]>([]);
  const [enabled, setEnabled] = useState<string[]>(['rotate']),
    [turns, setTurns] = useState('1'),
    [watermark, setWatermark] = useState('DRAFT');
  const [start, setStart] = useState(1),
    [digits, setDigits] = useState(6),
    [prefix, setPrefix] = useState('');
  const [maxDpi, setMaxDpi] = useState('150'),
    [allowSigned, setAllowSigned] = useState(false);
  const [running, setRunning] = useState(false),
    [exporting, setExporting] = useState(false),
    [progress, setProgress] = useState(''),
    [error, setError] = useState('');
  const [records, setRecords] = useState<BatchRecord[]>([]),
    [result, setResult] = useState<BatchResult>();
  const abort = useRef<AbortController | null>(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
    };
  }, []);
  const pick = async () => {
    try {
      const chosen = await getPlatform().openFiles({
        multiple: true,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (chosen.length) {
        setFiles(chosen);
        setPasswords(chosen.map(() => ''));
        setRecords([]);
        setResult(undefined);
      }
    } catch (e) {
      setError(String(e));
    }
  };
  const run = async () => {
    if (running) return;
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setError('');
    setResult(undefined);
    setRecords([]);
    const steps: BatchStep[] = [];
    for (const kind of ORDER)
      if (enabled.includes(kind)) {
        if (kind === 'rotate') steps.push({ kind, turns: Number(turns) as 1 | 2 | 3 });
        else if (kind === 'watermark') steps.push({ kind, text: watermark });
        else if (kind === 'bates')
          steps.push({
            kind,
            options: {
              start,
              digits,
              prefix,
              suffix: '',
              position: 'bottom-right',
              margin: 24,
              style: { font: 'Helvetica', size: 10, color: { r: 0, g: 0, b: 0, a: 255 } },
            },
          });
        else if (kind === 'compress')
          steps.push({ kind, maxDpi: Number(maxDpi), jpegQuality: 80, removeMetadata: false });
        else steps.push({ kind });
      }
    try {
      const completed = await processBatch(
        files.map((f, i) => ({ name: f.name, bytes: f.bytes, password: passwords[i] })),
        steps,
        {
          signal: controller.signal,
          allowSigned,
          encodeJpeg: encodeJpegInBrowser,
          onProgress: (items, current, total, page, pages) => {
            if (alive.current) {
              setRecords(items);
              setProgress(
                `${current} / ${total}${page ? ` · ${t('compare.page')} ${page} / ${pages}` : ''}`,
              );
            }
          },
        },
      );
      if (alive.current) {
        setResult(completed);
        setRecords(completed.records);
      }
    } catch (e) {
      if (alive.current) setError(String(e));
    } finally {
      if (alive.current) setRunning(false);
    }
  };
  const download = async () => {
    if (!result || exporting) return;
    setExporting(true);
    setError('');
    try {
      await getPlatform().saveAs('processed-pdfs.zip', await batchArchive(result), [
        { name: 'ZIP', extensions: ['zip'] },
      ]);
    } catch (e) {
      if (alive.current) setError(String(e));
    } finally {
      if (alive.current) setExporting(false);
    }
  };
  const move = (index: number, delta: number) => {
    const next = [...files],
      pass = [...passwords];
    [next[index], next[index + delta]] = [next[index + delta]!, next[index]!];
    [pass[index], pass[index + delta]] = [pass[index + delta]!, pass[index]!];
    setFiles(next);
    setPasswords(pass);
    setResult(undefined);
    setRecords([]);
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('batch.title')}
      width="lg"
      testId="batch-dialog"
    >
      <div className="space-y-3">
        <p className="text-[12px] text-slate-600">{t('batch.help')}</p>
        <Button disabled={running} onClick={() => void pick()} testId="batch-choose">
          {t('batch.choose')}
        </Button>
        <div className="max-h-44 space-y-1 overflow-auto">
          {files.map((f, i) => (
            <div className="flex items-center gap-2 text-[12px]" key={i}>
              <span className="min-w-0 flex-1 truncate" title={f.name}>
                {i + 1}. {f.name}
              </span>
              <TextInput
                className="max-w-36"
                type="password"
                aria-label={`${t('batch.password')} ${i + 1}`}
                placeholder={t('batch.password')}
                disabled={running}
                value={passwords[i] ?? ''}
                onChange={(e) =>
                  setPasswords((old) => old.map((p, j) => (j === i ? e.target.value : p)))
                }
              />
              <button
                type="button"
                aria-label={`${t('batch.moveUp')} ${i + 1}`}
                disabled={running || i === 0}
                onClick={() => move(i, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`${t('batch.moveDown')} ${i + 1}`}
                disabled={running || i === files.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              {records[i] && (
                <span
                  title={records[i]!.error}
                  className={records[i]!.status === 'failed' ? 'text-red-700' : 'text-slate-600'}
                >
                  {t(`batch.${records[i]!.status}`)}
                  {records[i]!.error && `: ${records[i]!.error}`}
                </span>
              )}
            </div>
          ))}
        </div>
        <fieldset disabled={running} className="space-y-2 rounded border p-3">
          <legend className="px-1 text-[12px]">{t('batch.operations')}</legend>
          {ORDER.map((kind) => (
            <div key={kind} className="space-y-2">
              <Checkbox
                label={t(`batch.${kind}`)}
                checked={enabled.includes(kind)}
                onChange={(checked) => {
                  setEnabled((old) => (checked ? [...old, kind] : old.filter((v) => v !== kind)));
                  setResult(undefined);
                }}
                testId={`batch-${kind}`}
              />
              {enabled.includes(kind) && kind === 'rotate' && (
                <SelectInput
                  value={turns}
                  onChange={setTurns}
                  options={[
                    { value: '1', label: '90°' },
                    { value: '2', label: '180°' },
                    { value: '3', label: '270°' },
                  ]}
                />
              )}
              {enabled.includes(kind) && kind === 'watermark' && (
                <TextInput
                  aria-label={t('batch.watermark')}
                  value={watermark}
                  onChange={(e) => setWatermark(e.target.value)}
                />
              )}
              {enabled.includes(kind) && kind === 'bates' && (
                <>
                  <Row>
                    <Field label={t('bates.start')}>
                      <NumberInput value={start} onChange={setStart} min={0} step={1} />
                    </Field>
                    <Field label={t('bates.digits')}>
                      <NumberInput value={digits} onChange={setDigits} min={1} max={15} />
                    </Field>
                  </Row>
                  <Field label={t('bates.prefix')}>
                    <TextInput value={prefix} onChange={(e) => setPrefix(e.target.value)} />
                  </Field>
                </>
              )}
              {enabled.includes(kind) && kind === 'compress' && (
                <SelectInput
                  value={maxDpi}
                  onChange={setMaxDpi}
                  options={['96', '150', '300'].map((v) => ({ value: v, label: `${v} DPI` }))}
                />
              )}
            </div>
          ))}
          <Checkbox
            label={t('batch.allowSigned')}
            checked={allowSigned}
            onChange={setAllowSigned}
          />
        </fieldset>
        {progress && (
          <p role="status" className="text-[12px]">
            {progress}
          </p>
        )}
        {error && (
          <p role="alert" className="text-[12px] text-red-700">
            {error}
          </p>
        )}
        {result && (
          <p className="text-[12px]">
            {t('batch.result', {
              count: records.filter((r) => r.status === 'done').length,
              total: records.length,
            })}
          </p>
        )}
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.close')}</Button>
        {running ? (
          <Button onClick={() => abort.current?.abort()}>{t('common.cancel')}</Button>
        ) : (
          <Button
            variant="primary"
            disabled={!files.length || !enabled.length || exporting}
            onClick={() => void run()}
            testId="batch-run"
          >
            {t('batch.run')}
          </Button>
        )}
        {result && (
          <Button disabled={exporting} onClick={() => void download()} testId="batch-download">
            {t('batch.download')}
          </Button>
        )}
      </ModalButtons>
    </Modal>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform } from '@/platform';
import { useFileActions } from '@/app/hooks/useFileActions';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, NumberInput, Row, SelectInput } from './form';
export function HtmlDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(),
    { openFile } = useFileActions();
  const [source, setSource] = useState(''),
    [name, setName] = useState('document.html'),
    [size, setSize] = useState<'a4' | 'letter'>('a4'),
    [margin, setMargin] = useState(36);
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(''),
    [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
    };
  }, []);
  const choose = async () => {
    try {
      const [file] = await getPlatform().openFiles({
        filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
      });
      if (file) {
        if (file.bytes.length > 5 * 1024 * 1024) throw new Error(t('html.tooLarge'));
        setSource(new TextDecoder('utf-8', { fatal: true }).decode(file.bytes));
        setName(file.name);
        setError('');
      }
    } catch (e) {
      setError(String(e));
    }
  };
  const convert = async () => {
    if (busy) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError('');
    try {
      const { htmlToPdf } = await import('@/engine/convert/html');
      const bytes = await htmlToPdf(source, {
        pageSize: size,
        margin,
        signal: controller.signal,
        onProgress: (p, total) => setProgress(`${p} / ${total}`),
      });
      controller.signal.throwIfAborted();
      // Close before opening a replacement document so an unsaved-changes prompt
      // remains reachable above the conversion dialog.
      onClose();
      await openFile({ name: name.replace(/\.html?$/i, '') + '.pdf', bytes });
    } catch (e) {
      if (alive.current && !controller.signal.aborted) setError(String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('html.title')}
      width="lg"
      testId="html-dialog"
    >
      <div className="space-y-3">
        <p className="text-[12px] text-slate-600">{t('html.help')}</p>
        <Button disabled={busy} onClick={() => void choose()}>
          {t('html.choose')}
        </Button>
        <Field label={t('html.source')}>
          <textarea
            className="h-52 w-full rounded border p-2 font-mono text-[12px]"
            data-testid="html-source"
            disabled={busy}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            spellCheck={false}
          />
        </Field>
        <Row>
          <Field label={t('html.pageSize')}>
            <SelectInput
              value={size}
              onChange={setSize}
              disabled={busy}
              options={[
                { value: 'a4', label: 'A4' },
                { value: 'letter', label: 'Letter' },
              ]}
            />
          </Field>
          <Field label={t('html.margin')}>
            <NumberInput value={margin} onChange={setMargin} min={0} max={140} disabled={busy} />
          </Field>
        </Row>
        {error && (
          <p role="alert" className="text-[12px] text-red-700">
            {error}
          </p>
        )}
        {busy && (
          <p role="status">
            {t('status.working')} {progress}
          </p>
        )}
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={busy || !source.trim()}
          onClick={() => void convert()}
          testId="html-convert"
        >
          {t('html.convert')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { A4, LETTER } from '@/engine/pdfium/create';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { pageActions } from '@/app/document/pageActions';
import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
import { parsePageRanges } from '@/engine/pdfium/pages';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, NumberInput, Radio, Row, SelectInput, TextInput } from './form.tsx';

type Position = 'start' | 'before' | 'after' | 'end' | 'at';

export function InsertPagesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const pageCount = useDocumentStore((s) => s.pages.length);
  const currentPage = useViewStore((s) => s.currentPage);
  const currentInfo = useDocumentStore((s) => s.pages[currentPage]);
  const [source, setSource] = useState<'blank' | 'file'>('blank');
  const [position, setPosition] = useState<Position>('after');
  const [at, setAt] = useState(currentPage + 1);
  const [count, setCount] = useState(1);
  const [size, setSize] = useState<'current' | 'a4' | 'letter'>('current');
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [range, setRange] = useState('');

  const insertIndex =
    position === 'start'
      ? 0
      : position === 'end'
        ? pageCount
        : position === 'before'
          ? currentPage
          : position === 'after'
            ? currentPage + 1
            : Math.max(0, Math.min(pageCount, at - 1));

  const pick = async () => {
    const [picked] = await getPlatform().openFiles({ filters: [PDF_FILTER] });
    if (picked) setFile(picked);
  };

  const submit = async () => {
    if (source === 'blank') {
      const dims =
        size === 'a4'
          ? A4
          : size === 'letter'
            ? LETTER
            : currentInfo
              ? { width: currentInfo.width, height: currentInfo.height }
              : A4;
      await pageActions.insertBlank(insertIndex, count, dims);
    } else if (file) {
      const indices = range.trim()
        ? (parsePageRanges(range, Number.MAX_SAFE_INTEGER) ?? undefined)
        : undefined;
      await pageActions.insertFromFile(insertIndex, file, indices);
    }
    onClose();
  };

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.insert.title')}
      width="md"
      testId="insert-dialog"
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-4">
          <Radio
            name="src"
            value="blank"
            current={source}
            onChange={setSource}
            label={t('dialogs.insert.blank')}
          />
          <Radio
            name="src"
            value="file"
            current={source}
            onChange={setSource}
            label={t('dialogs.insert.fromFile')}
          />
        </div>
        {source === 'blank' ? (
          <Row>
            <Field label={t('dialogs.insert.count')}>
              <NumberInput
                value={count}
                min={1}
                max={500}
                onChange={(n) => setCount(Math.max(1, Math.round(n)))}
                data-testid="insert-count"
              />
            </Field>
            <Field label={t('dialogs.insert.size')}>
              <SelectInput
                value={size}
                onChange={setSize}
                options={[
                  { value: 'current', label: t('dialogs.insert.sizeCurrent') },
                  { value: 'a4', label: 'A4' },
                  { value: 'letter', label: 'US Letter' },
                ]}
              />
            </Field>
          </Row>
        ) : (
          <Row>
            <Field label={t('dialogs.insert.file')}>
              <div className="flex gap-2">
                <TextInput
                  readOnly
                  value={file?.name ?? ''}
                  placeholder={t('dialogs.insert.noFile')}
                />
                <Button onClick={() => void pick()}>{t('common.browse')}</Button>
              </div>
            </Field>
            <Field
              label={t('dialogs.insert.sourcePages')}
              hint={t('dialogs.scope.rangePlaceholder')}
            >
              <TextInput
                value={range}
                onChange={(e) => setRange(e.target.value)}
                placeholder={t('dialogs.insert.allPages')}
              />
            </Field>
          </Row>
        )}
        <Field label={t('dialogs.insert.position')}>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Radio
              name="pos"
              value="start"
              current={position}
              onChange={setPosition}
              label={t('dialogs.insert.atStart')}
            />
            <Radio
              name="pos"
              value="before"
              current={position}
              onChange={setPosition}
              label={t('dialogs.insert.beforeCurrent', { page: currentPage + 1 })}
            />
            <Radio
              name="pos"
              value="after"
              current={position}
              onChange={setPosition}
              label={t('dialogs.insert.afterCurrent', { page: currentPage + 1 })}
            />
            <Radio
              name="pos"
              value="end"
              current={position}
              onChange={setPosition}
              label={t('dialogs.insert.atEnd')}
            />
            <span className="flex items-center gap-2">
              <Radio
                name="pos"
                value="at"
                current={position}
                onChange={setPosition}
                label={t('dialogs.insert.beforePage')}
              />
              <NumberInput
                value={at}
                min={1}
                max={pageCount + 1}
                onChange={setAt}
                className="w-16"
                disabled={position !== 'at'}
              />
            </span>
          </div>
        </Field>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          onClick={() => void submit()}
          disabled={source === 'file' && !file}
          testId="insert-submit"
        >
          {t('dialogs.insert.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

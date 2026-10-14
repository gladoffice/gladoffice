// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Base14 } from '@/engine/pdfium/objects';
import { decorationActions } from '@/app/document/decoration-actions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useDecorationOperation } from './decoration-operation';
import { Button, Modal, ModalButtons } from './Modal';
import {
  BASE14_OPTIONS,
  ColorInput,
  defaultScope,
  Field,
  hexToRgba,
  NumberInput,
  PageScopeField,
  resolveScope,
  Row,
  SelectInput,
  TextInput,
} from './form';

export function HeaderFooterDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { current, pending, close, submit: apply } = useDecorationOperation(onClose);
  const fileName = useDocumentStore((s) => s.file?.name ?? '');
  const [h, setH] = useState({ left: '', center: '', right: '' });
  const [f, setF] = useState({ left: '', center: 'Page {page} of {total}', right: '' });
  const [font, setFont] = useState<Base14>('Helvetica');
  const [size, setSize] = useState(10);
  const [color, setColor] = useState('#000000');
  const [margin, setMargin] = useState(36);
  const [start, setStart] = useState(1);
  const [scope, setScope] = useState(defaultScope('all'));
  const pages = resolveScope(scope);
  const any = [...Object.values(h), ...Object.values(f)].some((s) => s.trim());
  const submit = () => {
    if (!pages?.length) return;
    void apply((guard) =>
      decorationActions.headerFooter(
        {
          header: h,
          footer: f,
          margin,
          style: { font, size, color: hexToRgba(color) },
          pages,
          startNumber: start,
          file: fileName,
        },
        guard,
      ),
    );
  };
  const cell = (label: string, value: string, set: (v: string) => void) => (
    <Field label={label}>
      <TextInput value={value} onChange={(e) => set(e.target.value)} />
    </Field>
  );
  return (
    <Modal
      open
      onOpenChange={(o) => !o && close()}
      title={t('dialogs.headerFooter.title')}
      width="lg"
      description={t('dialogs.headerFooter.macros')}
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-2 min-[640px]:grid-cols-3">
          {cell(t('dialogs.headerFooter.headerLeft'), h.left, (v) => setH({ ...h, left: v }))}
          {cell(t('dialogs.headerFooter.headerCenter'), h.center, (v) => setH({ ...h, center: v }))}
          {cell(t('dialogs.headerFooter.headerRight'), h.right, (v) => setH({ ...h, right: v }))}
          {cell(t('dialogs.headerFooter.footerLeft'), f.left, (v) => setF({ ...f, left: v }))}
          {cell(t('dialogs.headerFooter.footerCenter'), f.center, (v) => setF({ ...f, center: v }))}
          {cell(t('dialogs.headerFooter.footerRight'), f.right, (v) => setF({ ...f, right: v }))}
        </div>
        <div className="grid grid-cols-2 gap-2 min-[640px]:grid-cols-5">
          <Field label={t('dialogs.text.font')} className="min-[640px]:col-span-2">
            <SelectInput value={font} onChange={setFont} options={[...BASE14_OPTIONS]} />
          </Field>
          <Field label={t('dialogs.text.size')}>
            <NumberInput value={size} min={4} max={72} onChange={setSize} />
          </Field>
          <ColorInput label={t('dialogs.text.color')} value={color} onChange={setColor} />
          <Field label={t('dialogs.headerFooter.margin')}>
            <NumberInput value={margin} min={0} max={200} onChange={setMargin} />
          </Field>
        </div>
        <Row>
          <Field label={t('dialogs.headerFooter.start')}>
            <NumberInput value={start} min={0} onChange={(n) => setStart(Math.round(n))} />
          </Field>
        </Row>
        <PageScopeField value={scope} onChange={setScope} />
      </div>
      <ModalButtons>
        <Button onClick={close}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!any || !pages?.length || !current || pending}
          onClick={submit}
        >
          {t('common.apply')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clearCropBox, getPageBoxes, setCropBox } from '@/engine/pdfium/pages';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { Button, Modal, ModalButtons } from './Modal';
import {
  defaultScope,
  Field,
  NumberInput,
  PageScopeField,
  resolveScope,
  Row,
  SelectInput,
} from './form';

type Unit = 'pt' | 'mm' | 'in';
const TO_PT: Record<Unit, number> = { pt: 1, mm: 72 / 25.4, in: 72 };

export function CropDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const currentPage = useViewStore((s) => s.currentPage);
  const current = useDocumentStore((s) => s.pages[currentPage]);
  const [scope, setScope] = useState(defaultScope());
  const [unit, setUnit] = useState<Unit>('mm');
  const [m, setM] = useState({ top: 0, right: 0, bottom: 0, left: 0 });
  const pages = resolveScope(scope);
  const f = TO_PT[unit];
  const w = current ? current.width - (m.left + m.right) * f : 0;
  const h = current ? current.height - (m.top + m.bottom) * f : 0;
  const valid = !!pages?.length && w > 10 && h > 10;

  const apply = async () => {
    if (!pages) return;
    await runDocumentOp('crop', (doc) => {
      for (const i of pages) {
        const { crop } = getPageBoxes(doc, i);
        // Margins are relative to the page as displayed; PDFium rotates for us.
        const rot = doc.pageInfo(i).rotation;
        const ins = [m.top * f, m.right * f, m.bottom * f, m.left * f];
        // Rotate the (top,right,bottom,left) tuple back into user space.
        const [top, right, bottom, left] = [
          ins[(0 + rot) % 4]!,
          ins[(1 + rot) % 4]!,
          ins[(2 + rot) % 4]!,
          ins[(3 + rot) % 4]!,
        ];
        setCropBox(doc, [i], {
          left: crop.left + left,
          bottom: crop.bottom + bottom,
          right: crop.right - right,
          top: crop.top - top,
        });
      }
    });
    onClose();
  };
  const reset = async () => {
    if (!pages) return;
    await runDocumentOp('crop', (doc) => clearCropBox(doc, pages));
    onClose();
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('dialogs.crop.title')} width="md">
      <div className="flex flex-col gap-3">
        <Row>
          <Field label={t('dialogs.crop.unit')}>
            <SelectInput
              value={unit}
              onChange={setUnit}
              options={[
                { value: 'mm', label: 'mm' },
                { value: 'pt', label: 'pt' },
                { value: 'in', label: 'in' },
              ]}
            />
          </Field>
          <div className="text-[12px] text-slate-500 self-end">
            {t('dialogs.crop.result', { w: (w / f).toFixed(1), h: (h / f).toFixed(1), unit })}
          </div>
        </Row>
        <div className="grid grid-cols-2 gap-2 min-[640px]:grid-cols-4">
          {(['top', 'right', 'bottom', 'left'] as const).map((k) => (
            <Field key={k} label={t(`dialogs.crop.${k}`)}>
              <NumberInput
                value={m[k]}
                min={0}
                step={unit === 'pt' ? 1 : 0.5}
                onChange={(n) => setM({ ...m, [k]: Math.max(0, n) })}
                data-testid={`crop-${k}`}
              />
            </Field>
          ))}
        </div>
        <PageScopeField value={scope} onChange={setScope} />
      </div>
      <ModalButtons>
        <Button onClick={() => void reset()}>{t('dialogs.crop.reset')}</Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!valid}
          onClick={() => void apply()}
          testId="crop-submit"
        >
          {t('common.apply')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

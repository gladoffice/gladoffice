import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addBackground } from '@/engine/pdfium/decorations';
import type { ImageSource } from '@/engine/pdfium/objects';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { Button, Modal, ModalButtons } from './Modal';
import {
  Checkbox,
  ColorInput,
  defaultScope,
  Field,
  hexToRgba,
  NumberInput,
  PageScopeField,
  resolveScope,
  Row,
  SelectInput,
} from './form';
import { ImagePicker } from './ImagePicker';

export function BackgroundDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [useColor, setUseColor] = useState(true);
  const [color, setColor] = useState('#fff7e0');
  const [image, setImage] = useState<ImageSource | null>(null);
  const [fit, setFit] = useState<'fit' | 'fill'>('fit');
  const [opacity, setOpacity] = useState(100);
  const [scope, setScope] = useState(defaultScope('all'));
  const pages = resolveScope(scope);
  const ready = !!pages?.length && (useColor || !!image);
  const submit = async () => {
    if (!pages) return;
    await runDocumentOp('background', (doc) =>
      addBackground(doc, {
        color: useColor ? hexToRgba(color) : undefined,
        image: image ?? undefined,
        imageFit: fit,
        opacity: opacity / 100,
        pages,
      }),
    );
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.background.title')}
      width="md"
    >
      <div className="flex flex-col gap-3">
        <Row>
          <Checkbox
            label={t('dialogs.background.useColor')}
            checked={useColor}
            onChange={setUseColor}
          />
          <ColorInput label={t('dialogs.text.color')} value={color} onChange={setColor} />
        </Row>
        <ImagePicker
          label={t('dialogs.background.image')}
          value={image}
          onChange={(v) => setImage(v)}
        />
        <Row>
          <Field label={t('dialogs.background.fit')}>
            <SelectInput
              value={fit}
              onChange={setFit}
              options={[
                { value: 'fit', label: t('dialogs.background.fitKeep') },
                { value: 'fill', label: t('dialogs.background.fitStretch') },
              ]}
            />
          </Field>
          <Field label={t('dialogs.watermark.opacity')}>
            <NumberInput value={opacity} min={1} max={100} onChange={setOpacity} />
          </Field>
        </Row>
        <PageScopeField value={scope} onChange={setScope} />
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!ready} onClick={() => void submit()}>
          {t('common.apply')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

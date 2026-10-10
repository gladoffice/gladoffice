// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WatermarkSpec } from '@/engine/pdfium/decorations';
import type { Base14, ImageSource } from '@/engine/pdfium/objects';
import { decorationActions } from '@/app/document/decoration-actions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { Button, Modal, ModalButtons } from './Modal';
import {
  BASE14_OPTIONS,
  Checkbox,
  ColorInput,
  defaultScope,
  Field,
  hexToRgba,
  NumberInput,
  PageScopeField,
  Radio,
  resolveScope,
  SelectInput,
  TextInput,
} from './form';
import { ImagePicker } from './ImagePicker';

export function WatermarkDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const currentDocument = useDocumentStore((state) => state.doc);
  const generation = useDocumentStore((state) => state.sourceGeneration);
  const [owner] = useState(() => useDocumentStore.getState());
  const operation = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      operation.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (generation !== owner.sourceGeneration) operation.current?.abort();
  }, [generation, owner.sourceGeneration]);
  const current = currentDocument === owner.doc && generation === owner.sourceGeneration;
  const close = () => {
    operation.current?.abort();
    onClose();
  };
  const [kind, setKind] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('CONFIDENTIAL');
  const [image, setImage] = useState<ImageSource | null>(null);
  const [font, setFont] = useState<Base14>('Helvetica-Bold');
  const [size, setSize] = useState(60);
  const [color, setColor] = useState('#808080');
  const [opacity, setOpacity] = useState(30);
  const [rotation, setRotation] = useState(45);
  const [scale, setScale] = useState(50);
  const [position, setPosition] = useState<WatermarkSpec['position']>('center');
  const [behind, setBehind] = useState(false);
  const [scope, setScope] = useState(defaultScope('all'));
  const pages = resolveScope(scope);
  const ready = !!pages?.length && (kind === 'text' ? !!text.trim() : !!image);
  const submit = async () => {
    if (!pages || !current || !owner.doc || operation.current) return;
    const run = new AbortController();
    operation.current = run;
    setPending(true);
    const ok = await decorationActions.watermark(
      {
        kind,
        text,
        image: image ?? undefined,
        style: { font, size, color: hexToRgba(color) },
        opacity: opacity / 100,
        rotation,
        scale: scale / 100,
        position,
        pages,
        behind,
      },
      { document: owner.doc, signal: run.signal },
    );
    operation.current = null;
    if (alive.current) {
      setPending(false);
      if (ok && !run.signal.aborted) onClose();
    }
  };
  return (
    <Modal open onOpenChange={(o) => !o && close()} title={t('dialogs.watermark.title')} width="md">
      <div className="flex flex-col gap-3">
        <div className="flex gap-4">
          <Radio
            name="wm"
            value="text"
            current={kind}
            onChange={setKind}
            label={t('dialogs.watermark.text')}
          />
          <Radio
            name="wm"
            value="image"
            current={kind}
            onChange={setKind}
            label={t('dialogs.watermark.image')}
          />
        </div>
        {kind === 'text' ? (
          <>
            <Field label={t('dialogs.watermark.textLabel')}>
              <TextInput
                value={text}
                onChange={(e) => setText(e.target.value)}
                data-testid="watermark-text"
              />
            </Field>
            <div className="grid grid-cols-4 gap-2">
              <Field label={t('dialogs.text.font')} className="col-span-2">
                <SelectInput value={font} onChange={setFont} options={[...BASE14_OPTIONS]} />
              </Field>
              <Field label={t('dialogs.text.size')}>
                <NumberInput value={size} min={6} max={300} onChange={setSize} />
              </Field>
              <ColorInput label={t('dialogs.text.color')} value={color} onChange={setColor} />
            </div>
          </>
        ) : (
          <>
            <ImagePicker
              label={t('dialogs.watermark.imageFile')}
              value={image}
              onChange={(v) => setImage(v)}
            />
            <Field label={t('dialogs.watermark.scale')}>
              <NumberInput value={scale} min={5} max={100} onChange={setScale} />
            </Field>
          </>
        )}
        <div className="grid grid-cols-3 gap-2">
          <Field label={t('dialogs.watermark.opacity')}>
            <NumberInput value={opacity} min={1} max={100} onChange={setOpacity} />
          </Field>
          <Field label={t('dialogs.watermark.rotation')}>
            <NumberInput value={rotation} min={-180} max={180} onChange={setRotation} />
          </Field>
          <Field label={t('dialogs.watermark.position')}>
            <SelectInput
              value={position}
              onChange={setPosition}
              options={(['center', 'tile', 'top', 'bottom'] as const).map((p) => ({
                value: p,
                label: t(`dialogs.watermark.${p}`),
              }))}
            />
          </Field>
        </div>
        <Checkbox label={t('dialogs.watermark.behind')} checked={behind} onChange={setBehind} />
        <PageScopeField value={scope} onChange={setScope} />
      </div>
      <ModalButtons>
        <Button onClick={close}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!ready || !current || pending}
          onClick={() => void submit()}
          testId="watermark-submit"
        >
          {t('common.apply')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

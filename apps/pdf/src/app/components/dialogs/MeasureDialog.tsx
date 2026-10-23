import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { renderPage, type RenderedBitmap } from '@/engine/pdfium/render';
import {
  addMeasurement,
  calibratedRatio,
  measurementLabel,
  UNITS,
  type MeasureKind,
  type MeasureUnit,
} from '@/engine/measure';
import type { Point } from '@/engine/pdfium/annots';
import { BitmapCanvas } from '../BitmapCanvas';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, NumberInput, SelectInput } from './form.tsx';

export function MeasureDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const currentPage = useViewStore((s) => s.currentPage);
  const [page, setPage] = useState(currentPage);
  const [kind, setKind] = useState<MeasureKind>('distance'),
    [unit, setUnit] = useState<MeasureUnit>('mm');
  const [ratio, setRatio] = useState(1),
    [known, setKnown] = useState(100),
    [calibrating, setCalibrating] = useState(false);
  const [points, setPoints] = useState<Point[]>([]),
    [bitmap, setBitmap] = useState<RenderedBitmap>();
  const [size, setSize] = useState({ width: 1, height: 1 }),
    [error, setError] = useState('');
  const count = useDocumentStore((s) => s.pages.length);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await currentDocumentBytes();
        if (!active) return;
        const doc = useDocumentStore.getState().doc;
        if (!doc) return;
        const info = doc.pageInfo(page);
        setSize(info);
        setBitmap(renderPage(doc, page, { scale: 1400 / Math.max(info.width, info.height) }));
      } catch (e) {
        if (active) setError(String(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [page]);
  const measurement = { kind, unit, ratio, points };
  let label = '',
    invalid = '';
  try {
    label = measurementLabel(measurement);
  } catch (e) {
    if (points.length >= (kind === 'distance' ? 2 : 3)) invalid = (e as Error).message;
  }
  const calibrate = () => {
    try {
      setRatio(calibratedRatio(points, known, unit));
      setCalibrating(false);
      setPoints([]);
      setError('');
    } catch (e) {
      setError(String(e));
    }
  };
  const apply = async () => {
    if (await runDocumentOp('measure', (doc) => addMeasurement(doc, page, measurement))) onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('measure.title')}
      width="lg"
      testId="measure-dialog"
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2 min-[640px]:grid-cols-4">
          <Field label={t('compare.page')}>
            <SelectInput
              value={String(page)}
              onChange={(v) => {
                setBitmap(undefined);
                setPoints([]);
                setPage(Number(v));
              }}
              options={Array.from({ length: count }, (_, i) => ({
                value: String(i),
                label: String(i + 1),
              }))}
            />
          </Field>
          <Field label={t('measure.mode')}>
            <SelectInput
              value={kind}
              onChange={(v) => {
                setKind(v);
                setPoints([]);
              }}
              disabled={calibrating}
              options={(['distance', 'perimeter', 'area'] as const).map((v) => ({
                value: v,
                label: t(`measure.${v}`),
              }))}
            />
          </Field>
          <Field label={t('measure.unit')}>
            <SelectInput
              value={unit}
              onChange={setUnit}
              options={Object.keys(UNITS).map((v) => ({ value: v as MeasureUnit, label: v }))}
            />
          </Field>
          <Field label={t('measure.scale')}>
            <NumberInput value={ratio} onChange={setRatio} min={0.000001} max={1e9} step={0.001} />
          </Field>
        </div>
        <p className="text-[12px] text-slate-600">
          {t(calibrating ? 'measure.calibrationHelp' : 'measure.help')}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Button
            onClick={() => {
              setCalibrating(!calibrating);
              setPoints([]);
            }}
          >
            {t(calibrating ? 'common.cancel' : 'measure.calibrate')}
          </Button>
          {calibrating && (
            <>
              <Field label={`${t('measure.knownLength')} (${unit})`}>
                <NumberInput value={known} onChange={setKnown} min={0.000001} />
              </Field>
              <Button disabled={points.length !== 2} onClick={calibrate}>
                {t('common.apply')}
              </Button>
            </>
          )}
          <Button disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>
            {t('measure.undoPoint')}
          </Button>
          <Button disabled={!points.length} onClick={() => setPoints([])}>
            {t('measure.clear')}
          </Button>
          {!calibrating && (
            <output className="ml-auto text-[15px] font-semibold" data-testid="measure-result">
              {label}
            </output>
          )}
        </div>
        {(error || invalid) && (
          <p role="alert" className="text-[12px] text-red-700">
            {error || invalid}
          </p>
        )}
        <div className="max-h-[min(440px,40dvh)] overflow-auto rounded border bg-slate-100 p-2">
          {bitmap && (
            <div
              className="relative mx-auto"
              style={{ width: Math.min(620, size.width * 0.8), maxWidth: '100%' }}
            >
              <BitmapCanvas bitmap={bitmap} label={t('measure.title')} className="w-full" />
              <svg
                viewBox={`0 0 ${size.width} ${size.height}`}
                className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                data-testid="measure-canvas"
                aria-label={t('measure.help')}
                onPointerDown={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const point = {
                    x: Math.max(
                      0,
                      Math.min(size.width, ((event.clientX - rect.left) / rect.width) * size.width),
                    ),
                    y: Math.max(
                      0,
                      Math.min(
                        size.height,
                        ((event.clientY - rect.top) / rect.height) * size.height,
                      ),
                    ),
                  };
                  setPoints((old) =>
                    old.length >= 1000
                      ? old
                      : (calibrating || kind === 'distance') && old.length === 2
                        ? [point]
                        : [...old, point],
                  );
                }}
              >
                <polyline
                  points={[
                    ...points,
                    ...(!calibrating && kind !== 'distance' && points.length > 2
                      ? [points[0]!]
                      : []),
                  ]
                    .map((p) => `${p.x},${p.y}`)
                    .join(' ')}
                  fill={!calibrating && kind === 'area' ? '#2563eb22' : 'none'}
                  stroke="#2563eb"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
                {points.map((p, i) => (
                  <circle key={i} cx={p.x} cy={p.y} r={4} fill="#2563eb" stroke="white" />
                ))}
              </svg>
            </div>
          )}
        </div>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.close')}</Button>
        <Button
          variant="primary"
          disabled={!label || calibrating}
          onClick={() => void apply()}
          testId="measure-save"
        >
          {t('measure.save')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

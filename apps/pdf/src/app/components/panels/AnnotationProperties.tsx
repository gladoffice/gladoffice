import { useTranslation } from 'react-i18next';
import { ANNOT } from '@/engine/pdfium/annots';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import {
  annotationActions,
  hexToRgb,
  pageAnnotations,
  rgbToHex,
} from '@/app/annotations/annotationActions';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span className="text-slate-500">{label}</span>
      {children}
    </label>
  );
}

/** Editable properties of the selected annotation (viewer mode). */
export function AnnotationProperties() {
  const { t } = useTranslation();
  const selected = useAnnotationStore((s) => s.selected);
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => (selected ? s.pageRevisions[selected.pageIndex] : 0));
  if (!selected || !doc) return null;
  const info = pageAnnotations(doc, selected.pageIndex, revision ?? 0).find(
    (a) => a.name === selected.name,
  );
  if (!info) return null;
  const update = (patch: Parameters<typeof annotationActions.update>[2]) =>
    void annotationActions.update(selected.pageIndex, info.index, patch);
  const hasStroke = ![ANNOT.TEXT, ANNOT.STAMP].includes(info.subtype as 1);
  const hasFill = [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.POLYGON, ANNOT.FREETEXT, ANNOT.LINE].includes(
    info.subtype as 5,
  );
  const hasWidth = [
    ANNOT.SQUARE,
    ANNOT.CIRCLE,
    ANNOT.LINE,
    ANNOT.POLYGON,
    ANNOT.POLYLINE,
    ANNOT.INK,
    ANNOT.FREETEXT,
  ].includes(info.subtype as 5);
  return (
    <div className="px-3 py-2" data-testid="annotation-properties">
      <div className="mb-1 text-[11px] uppercase tracking-wide text-slate-500">
        {t('review.annotation')}
      </div>
      <Row label={t('comments.author')}>
        <input
          className="h-6 w-32 rounded border border-slate-300 px-1 text-[12px]"
          defaultValue={info.author}
          key={`a${info.name}`}
          onBlur={(e) => e.target.value !== info.author && update({ author: e.target.value })}
        />
      </Row>
      {hasStroke && (
        <Row label={t('review.stroke')}>
          <input
            type="color"
            value={rgbToHex(info.color) ?? '#000000'}
            onChange={(e) => update({ color: hexToRgb(e.target.value) })}
            className="h-6 w-10"
            data-testid="prop-stroke"
          />
        </Row>
      )}
      {hasFill && (
        <Row label={t('review.fill')}>
          <span className="flex items-center gap-1">
            <input
              type="color"
              value={rgbToHex(info.interiorColor) ?? '#ffffff'}
              onChange={(e) => update({ interiorColor: hexToRgb(e.target.value) })}
              className="h-6 w-10"
            />
            {info.interiorColor && (
              <button
                type="button"
                className="text-[11px] text-slate-500 hover:underline"
                onClick={() => update({ interiorColor: null })}
              >
                {t('review.noFill')}
              </button>
            )}
          </span>
        </Row>
      )}
      {hasWidth && (
        <Row label={t('review.width')}>
          <input
            type="number"
            min={0}
            max={40}
            step={0.5}
            className="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={info.strokeWidth}
            key={`w${info.name}${info.strokeWidth}`}
            onBlur={(e) =>
              Number(e.target.value) !== info.strokeWidth &&
              update({ strokeWidth: Number(e.target.value) })
            }
          />
        </Row>
      )}
      <Row label={t('review.opacity')}>
        <input
          type="range"
          min={5}
          max={100}
          value={Math.round(info.opacity * 100)}
          onChange={(e) => update({ opacity: Number(e.target.value) / 100 })}
          className="w-24"
        />
      </Row>
      {info.subtype === ANNOT.FREETEXT && (
        <Row label={t('dialogs.text.size')}>
          <input
            type="number"
            min={4}
            max={120}
            className="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={info.fontSize ?? 12}
            key={`f${info.name}${info.fontSize}`}
            onBlur={(e) =>
              Number(e.target.value) !== info.fontSize &&
              update({ fontSize: Number(e.target.value) })
            }
          />
        </Row>
      )}
      <div className="mt-1 text-[12px] text-slate-500">{t('comments.contents')}</div>
      <textarea
        className="mt-1 h-24 w-full rounded border border-slate-300 p-1 text-[12px]"
        defaultValue={info.contents}
        key={`c${info.name}${info.contents}`}
        data-testid="prop-contents"
        onBlur={(e) => e.target.value !== info.contents && update({ contents: e.target.value })}
      />
      <button
        type="button"
        className="mt-2 text-[12px] text-red-600 hover:underline"
        onClick={() => void annotationActions.remove(selected.pageIndex, info.index)}
      >
        {t('comments.delete')}
      </button>
    </div>
  );
}

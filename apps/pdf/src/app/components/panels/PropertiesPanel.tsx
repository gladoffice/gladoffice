import { useTranslation } from 'react-i18next';
import { useEditorSelection, useEditorState } from '@/app/editor/hooks/useEditorState';
import { editorStore } from '@/app/editor/editorSession';
import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
import type { ImageObjectSnapshot, TextRunSnapshot } from '@/engine/text/types';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { AnnotationProperties } from './AnnotationProperties';
import { FieldProperties } from './FieldProperties';
import { useFormStore } from '@/app/forms/formActions';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5 text-[12px]">
      <span className="text-slate-500">{label}</span>
      <span className="text-right text-slate-800">{children}</span>
    </div>
  );
}

function NumberField({
  value,
  onCommit,
  testId,
}: {
  value: number;
  onCommit: (n: number) => void;
  testId?: string;
}) {
  return (
    <input
      type="number"
      step="0.5"
      data-testid={testId}
      className="h-6 w-[76px] rounded border border-slate-300 bg-white px-1 text-right text-[12px]"
      defaultValue={Math.round(value * 100) / 100}
      key={value}
      onBlur={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n) && Math.abs(n - value) > 1e-3) onCommit(n);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Contextual properties of the current editor selection (right-hand panel). */
export function PropertiesPanel() {
  const { t } = useTranslation();
  const state = useEditorState();
  const selection = useEditorSelection();
  const tool = useViewStore((s) => s.tool);
  const annotSelected = useAnnotationStore((s) => s.selected);
  const fieldSelected = useFormStore((s) => s.selected);
  const tab = useViewStore((s) => s.tab);
  const editing = tool === 'edit' || tool === 'addText';
  if (!editing && tab === 'forms' && fieldSelected) {
    return (
      <div
        className="flex h-full w-[240px] shrink-0 flex-col border-l border-slate-300 bg-slate-100"
        data-testid="properties-panel"
      >
        <div className="border-b border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-700">
          {t('panels.properties')}
        </div>
        <div className="flex-1 overflow-y-auto">
          <FieldProperties />
        </div>
      </div>
    );
  }
  if (!editing && annotSelected) {
    return (
      <div
        className="flex h-full w-[240px] shrink-0 flex-col border-l border-slate-300 bg-slate-100"
        data-testid="properties-panel"
      >
        <div className="border-b border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-700">
          {t('panels.properties')}
        </div>
        <div className="flex-1 overflow-y-auto">
          <AnnotationProperties />
        </div>
      </div>
    );
  }

  const runs: { run: TextRunSnapshot; pageIndex: number }[] = [];
  const images: { image: ImageObjectSnapshot; pageIndex: number }[] = [];
  for (const page of state.pages) {
    for (const r of page.runs)
      if (selection.runIds.includes(r.id)) runs.push({ run: r, pageIndex: page.pageIndex });
    for (const im of page.images)
      if (selection.imageIds.includes(im.id)) images.push({ image: im, pageIndex: page.pageIndex });
  }
  const total = runs.length + images.length;

  return (
    <div
      className="flex h-full w-[240px] shrink-0 flex-col border-l border-slate-300 bg-slate-100"
      data-testid="properties-panel"
    >
      <div className="border-b border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-700">
        {t('panels.properties')}
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-2">
        {total === 0 && (
          <p className="text-[12px] text-slate-500">{t('edit.properties.nothing')}</p>
        )}
        {total > 1 && (
          <p className="text-[12px] text-slate-600">
            {t('edit.properties.many', { count: total })}
          </p>
        )}
        {runs.length === 1 && images.length === 0 && (
          <div>
            <Row label={t('edit.properties.type')}>{t('edit.properties.text')}</Row>
            <Row label={t('edit.properties.page')}>{runs[0]!.pageIndex + 1}</Row>
            <Row label={t('edit.properties.font')}>
              <span className="break-all">{runs[0]!.run.fontId.split(':').pop()}</span>
            </Row>
            <Row label={t('edit.properties.size')}>{fmt(runs[0]!.run.fontSize)} pt</Row>
            {runs[0]!.run.fontSubset && (
              <Row label={t('edit.properties.subset')}>{t('common.yes')}</Row>
            )}
            <Row label="X">{fmt(runs[0]!.run.bounds.x)}</Row>
            <Row label="Y">{fmt(runs[0]!.run.bounds.y)}</Row>
            <Row label={t('edit.properties.width')}>{fmt(runs[0]!.run.bounds.width)}</Row>
            <Row label={t('edit.properties.height')}>{fmt(runs[0]!.run.bounds.height)}</Row>
            {runs[0]!.run.paragraphLineCount && runs[0]!.run.paragraphLineCount > 1 && (
              <Row label={t('edit.properties.lines')}>{runs[0]!.run.paragraphLineCount}</Row>
            )}
            {runs[0]!.run.locked && (
              <Row label={t('edit.properties.locked')}>{t('common.yes')}</Row>
            )}
          </div>
        )}
        {images.length === 1 && runs.length === 0 && (
          <div>
            <Row label={t('edit.properties.type')}>{t('edit.properties.image')}</Row>
            <Row label={t('edit.properties.page')}>{images[0]!.pageIndex + 1}</Row>
            {(['x', 'y', 'width', 'height'] as const).map((k) => (
              <Row key={k} label={k === 'x' ? 'X' : k === 'y' ? 'Y' : t(`edit.properties.${k}`)}>
                <NumberField
                  value={images[0]!.image.bounds[k]}
                  testId={`prop-${k}`}
                  onCommit={(n) => {
                    const { image, pageIndex } = images[0]!;
                    editorStore.dispatch(
                      new SetImageTransformCommand({
                        pageIndex,
                        imageId: image.id,
                        nextBounds: { ...image.bounds, [k]: n },
                      }),
                    );
                  }}
                />
              </Row>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

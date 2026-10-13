import { useUiStore } from '@/app/stores/uiStore';
import { useTranslation } from 'react-i18next';
import {
  Ruler,
  Columns2,
  ArrowRight,
  Circle,
  Eraser,
  Highlighter,
  Image,
  MessageSquare,
  MessageSquareQuote,
  Minus,
  Pencil,
  Pentagon,
  Square,
  Stamp,
  StickyNote,
  Strikethrough,
  TextCursorInput,
  Underline,
  Waypoints,
  WrapText,
} from 'lucide-react';
import { RibbonGroup, RibbonStack } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { RibbonMenuButton } from '../RibbonMenuButton';
import { ColorButton } from '../ColorButton';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore, type Tool } from '@/app/stores/viewStore';
import { BUILTIN_STAMPS, useAnnotationStore } from '@/app/stores/annotationStore';
import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';

export function ReviewTab() {
  const { t } = useTranslation();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const tool = useViewStore((s) => s.tool);
  const setTool = useViewStore((s) => s.setTool);
  const leftPanel = useViewStore((s) => s.leftPanel);
  const setLeftPanel = useViewStore((s) => s.setLeftPanel);
  const style = useAnnotationStore((s) => s.style);
  const setStyle = useAnnotationStore((s) => s.setStyle);
  const setStamp = useAnnotationStore((s) => s.setStamp);
  const stamp = useAnnotationStore((s) => s.stamp);
  const d = !hasDoc;
  const toggle = (next: Tool) => setTool(tool === next ? 'hand' : next);
  const btn = (id: Tool, icon: typeof Square, label: string, testId?: string) => (
    <RibbonButton
      icon={icon}
      label={label}
      disabled={d}
      active={tool === id}
      onClick={() => toggle(id)}
      testId={testId}
    />
  );

  const pickStampImage = async () => {
    const file = await pickImageFile();
    if (!file) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    setStamp({
      kind: 'image',
      image: { rgba: decoded.rgba, width: decoded.width, height: decoded.height, jpeg: jpegBytes },
      label: file.name,
    });
    setTool('stamp');
  };

  return (
    <>
      <RibbonGroup label={t('ribbon.groups.textMarkup')}>
        {btn('highlight', Highlighter, t('ribbon.review.highlight'), 'tool-highlight')}
        {btn('underline', Underline, t('ribbon.review.underline'))}
        {btn('strikeout', Strikethrough, t('ribbon.review.strikeout'))}
        {btn('squiggly', WrapText, t('ribbon.review.squiggly'))}
        <RibbonStack>
          <ColorButton
            label={t('review.highlightColor')}
            value={style.highlightColor}
            onChange={(hex) => setStyle({ highlightColor: hex })}
            disabled={d}
          />
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.comments')}>
        <RibbonButton
          icon={Columns2}
          label={t('compare.title')}
          disabled={d}
          onClick={() => useUiStore.getState().openDialog('compare')}
          testId="review-compare"
        />
        {btn('note', StickyNote, t('ribbon.review.note'), 'tool-note')}
        {btn('textbox', TextCursorInput, t('ribbon.review.textBox'), 'tool-textbox')}
        {btn('callout', MessageSquareQuote, t('ribbon.review.callout'))}
        <RibbonButton
          icon={MessageSquare}
          label={t('ribbon.review.comments')}
          disabled={d}
          active={leftPanel === 'comments'}
          onClick={() => setLeftPanel(leftPanel === 'comments' ? 'pages' : 'comments')}
          testId="panel-comments-btn"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.shapes')}>
        <RibbonButton
          icon={Ruler}
          label={t('measure.title')}
          disabled={d}
          onClick={() => useUiStore.getState().openDialog('measure')}
          testId="review-measure"
        />
        {btn('rect', Square, t('ribbon.review.rectangle'), 'tool-rect')}
        {btn('ellipse', Circle, t('ribbon.review.ellipse'))}
        {btn('line', Minus, t('ribbon.review.line'))}
        {btn('arrow', ArrowRight, t('ribbon.review.arrow'))}
        {btn('polygon', Pentagon, t('ribbon.review.polygon'))}
        {btn('polyline', Waypoints, t('ribbon.review.polyline'))}
        {btn('ink', Pencil, t('ribbon.review.pencil'), 'tool-ink')}
        {btn('eraser', Eraser, t('ribbon.review.eraser'))}
        <div className="flex flex-col gap-1 pt-0.5">
          <div className="flex items-center gap-1">
            <ColorButton
              label={t('review.stroke')}
              value={style.strokeColor}
              onChange={(hex) => setStyle({ strokeColor: hex })}
              disabled={d}
            />
            <ColorButton
              label={t('review.fill')}
              value={style.fillColor}
              onChange={(hex) => setStyle({ fillColor: hex })}
              disabled={d}
            />
            {style.fillColor && (
              <button
                type="button"
                className="text-[11px] text-slate-500 hover:underline"
                onClick={() => setStyle({ fillColor: null })}
              >
                {t('review.noFill')}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-600">
            <label className="flex items-center gap-1">
              {t('review.width')}
              <select
                className="h-5 rounded border border-slate-300 bg-white"
                value={style.strokeWidth}
                onChange={(e) => setStyle({ strokeWidth: Number(e.target.value) })}
                disabled={d}
              >
                {[0.5, 1, 2, 3, 4, 6, 8, 12].map((w) => (
                  <option key={w} value={w}>
                    {w} pt
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              {t('review.opacity')}
              <select
                className="h-5 rounded border border-slate-300 bg-white"
                value={style.opacity}
                onChange={(e) => setStyle({ opacity: Number(e.target.value) })}
                disabled={d}
              >
                {[1, 0.75, 0.5, 0.25].map((o) => (
                  <option key={o} value={o}>
                    {Math.round(o * 100)}%
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.stamps')}>
        <RibbonMenuButton
          icon={Stamp}
          label={
            tool === 'stamp'
              ? stamp.labelKey
                ? t(stamp.labelKey)
                : stamp.label!
              : t('ribbon.review.stamp')
          }
          disabled={d}
          testId="tool-stamp"
          entries={[
            ...BUILTIN_STAMPS.map((s) => ({
              label: t(s.labelKey!),
              onSelect: () => {
                setStamp(s);
                setTool('stamp');
              },
            })),
            'separator' as const,
            { icon: Image, label: t('review.customStamp'), onSelect: () => void pickStampImage() },
          ]}
        />
      </RibbonGroup>
    </>
  );
}

import { useTranslation } from 'react-i18next';
import { ArrowRight, Circle, Eraser, Highlighter, MessageSquare, MessageSquareQuote, Minus, Pencil, Pentagon, Square, Stamp, StickyNote, Strikethrough, TextCursorInput, Underline, Waypoints, WrapText } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';

export function ReviewTab() {
  const { t } = useTranslation();
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.textMarkup')}>
        <RibbonButton icon={Highlighter} label={t('ribbon.review.highlight')} disabled />
        <RibbonButton icon={Underline} label={t('ribbon.review.underline')} disabled />
        <RibbonButton icon={Strikethrough} label={t('ribbon.review.strikeout')} disabled />
        <RibbonButton icon={WrapText} label={t('ribbon.review.squiggly')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.comments')}>
        <RibbonButton icon={StickyNote} label={t('ribbon.review.note')} disabled />
        <RibbonButton icon={TextCursorInput} label={t('ribbon.review.textBox')} disabled />
        <RibbonButton icon={MessageSquareQuote} label={t('ribbon.review.callout')} disabled />
        <RibbonButton icon={MessageSquare} label={t('ribbon.review.comments')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.shapes')}>
        <RibbonButton icon={Square} label={t('ribbon.review.rectangle')} disabled />
        <RibbonButton icon={Circle} label={t('ribbon.review.ellipse')} disabled />
        <RibbonButton icon={Minus} label={t('ribbon.review.line')} disabled />
        <RibbonButton icon={ArrowRight} label={t('ribbon.review.arrow')} disabled />
        <RibbonButton icon={Pentagon} label={t('ribbon.review.polygon')} disabled />
        <RibbonButton icon={Waypoints} label={t('ribbon.review.polyline')} disabled />
        <RibbonButton icon={Pencil} label={t('ribbon.review.pencil')} disabled />
        <RibbonButton icon={Eraser} label={t('ribbon.review.eraser')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.stamps')}>
        <RibbonButton icon={Stamp} label={t('ribbon.review.stamp')} disabled />
      </RibbonGroup>
    </>
  );
}

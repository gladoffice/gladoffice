import { useTranslation } from 'react-i18next';
import { CircleDot, FileDown, FileUp, Layers2, List, RectangleHorizontal, RotateCcw, Signature, SquareCheck, SquareChevronDown, TextCursorInput } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';

export function FormsTab() {
  const { t } = useTranslation();
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.fields')}>
        <RibbonButton icon={TextCursorInput} label={t('ribbon.forms.textField')} disabled />
        <RibbonButton icon={SquareCheck} label={t('ribbon.forms.checkbox')} disabled />
        <RibbonButton icon={CircleDot} label={t('ribbon.forms.radio')} disabled />
        <RibbonButton icon={SquareChevronDown} label={t('ribbon.forms.combo')} disabled />
        <RibbonButton icon={List} label={t('ribbon.forms.list')} disabled />
        <RibbonButton icon={RectangleHorizontal} label={t('ribbon.forms.button')} disabled />
        <RibbonButton icon={Signature} label={t('ribbon.forms.signatureField')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.formData')}>
        <RibbonButton icon={FileUp} label={t('ribbon.forms.importData')} disabled />
        <RibbonButton icon={FileDown} label={t('ribbon.forms.exportData')} disabled />
        <RibbonButton icon={RotateCcw} label={t('ribbon.forms.reset')} disabled />
        <RibbonButton icon={Layers2} label={t('ribbon.forms.flatten')} disabled />
      </RibbonGroup>
    </>
  );
}

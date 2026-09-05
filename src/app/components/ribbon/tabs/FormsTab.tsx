import { useTranslation } from 'react-i18next';
import { CircleDot, FileDown, FileUp, Layers2, List, RectangleHorizontal, RotateCcw, Signature, SquareCheck, SquareChevronDown, TextCursorInput } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore, type Tool } from '@/app/stores/viewStore';
import { formActions } from '@/app/forms/formActions';

export function FormsTab() {
  const { t } = useTranslation();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const tool = useViewStore((s) => s.tool);
  const setTool = useViewStore((s) => s.setTool);
  const d = !hasDoc;
  const btn = (id: Tool, icon: typeof List, label: string, testId?: string, disabled?: boolean, hint?: string) => (
    <RibbonButton icon={icon} label={label} disabled={d || disabled} active={tool === id} onClick={() => setTool(tool === id ? 'hand' : id)} testId={testId} hint={hint} />
  );
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.fields')}>
        {btn('field-text', TextCursorInput, t('ribbon.forms.textField'), 'field-text')}
        {btn('field-checkbox', SquareCheck, t('ribbon.forms.checkbox'), 'field-checkbox')}
        {btn('field-radio', CircleDot, t('ribbon.forms.radio'))}
        {btn('field-combo', SquareChevronDown, t('ribbon.forms.combo'))}
        {btn('field-list', List, t('ribbon.forms.list'))}
        {btn('field-button', RectangleHorizontal, t('ribbon.forms.button'))}
        {btn('field-signature', Signature, t('ribbon.forms.signatureField'), 'field-signature', false, t('forms.signatureHint'))}
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.formData')}>
        <RibbonButton icon={FileUp} label={t('ribbon.forms.importData')} disabled={d} onClick={() => void formActions.importXfdf()} />
        <RibbonButton icon={FileDown} label={t('ribbon.forms.exportData')} disabled={d} onClick={() => void formActions.exportXfdf()} testId="forms-export" />
        <RibbonButton icon={RotateCcw} label={t('ribbon.forms.reset')} disabled={d} onClick={() => void formActions.reset()} />
        <RibbonButton icon={Layers2} label={t('ribbon.forms.flatten')} disabled={d} onClick={() => void formActions.flatten()} />
      </RibbonGroup>
    </>
  );
}

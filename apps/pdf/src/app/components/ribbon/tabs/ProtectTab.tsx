import { useTranslation } from 'react-i18next';
import {
  BadgeCheck,
  Eraser,
  FileKey2,
  KeyRound,
  Lock,
  LockOpen,
  ShieldCheck,
  SquareDashed,
  TextSelect,
} from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useViewStore, type Tool } from '@/app/stores/viewStore';
import { protectActions } from '@/app/protect/protectActions';
import { isEncrypted } from '@/engine/pdfium/security';

export function ProtectTab() {
  const { t } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => s.revision);
  const tool = useViewStore((s) => s.tool);
  const setTool = useViewStore((s) => s.setTool);
  const openDialog = useUiStore((s) => s.openDialog);
  const d = !doc;
  const encrypted = (() => {
    void revision;
    try {
      return !!doc && isEncrypted(doc);
    } catch {
      return false;
    }
  })();
  const toolBtn = (id: Tool, icon: typeof Lock, label: string, testId: string, hint?: string) => (
    <RibbonButton
      icon={icon}
      label={label}
      disabled={d}
      active={tool === id}
      onClick={() => setTool(tool === id ? 'hand' : id)}
      testId={testId}
      hint={hint}
    />
  );
  const removeMetadata = async () => {
    if (await protectActions.removeMetadata())
      useUiStore.getState().toast('success', t('protect.metadataRemoved'));
  };
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.security')}>
        <RibbonButton
          icon={Lock}
          label={t('ribbon.protect.password')}
          disabled={d || encrypted}
          onClick={() => openDialog('protect')}
          testId="protect-password"
          hint={encrypted ? t('protect.alreadyEncrypted') : undefined}
        />
        <RibbonButton
          icon={LockOpen}
          label={t('ribbon.protect.removeSecurity')}
          disabled={d || !encrypted}
          onClick={() => openDialog('removeSecurity')}
          testId="protect-remove-security"
        />
        <RibbonButton
          icon={Eraser}
          label={t('ribbon.protect.removeMetadata')}
          disabled={d}
          onClick={() => void removeMetadata()}
          testId="protect-remove-metadata"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.signatures')}>
        {toolBtn('sign', FileKey2, t('ribbon.protect.sign'), 'protect-sign', t('protect.signHint'))}
        <RibbonButton
          icon={BadgeCheck}
          label={t('ribbon.protect.certify')}
          disabled={d}
          onClick={() =>
            openDialog('sign', { pageIndex: useViewStore.getState().currentPage, certify: true })
          }
          testId="protect-certify"
          hint={t('protect.certifyHint')}
        />
        <RibbonButton
          icon={ShieldCheck}
          label={t('ribbon.protect.validate')}
          disabled={d}
          onClick={() => useViewStore.getState().setLeftPanel('signatures')}
          testId="protect-validate"
        />
        <RibbonButton
          icon={ShieldCheck}
          label={t('signatures.trustStore')}
          onClick={() => openDialog('trust')}
          testId="protect-trust"
        />
        <RibbonButton
          icon={KeyRound}
          label={t('ribbon.protect.digitalId')}
          onClick={() => openDialog('createId')}
          testId="protect-create-id"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.redaction')}>
        {toolBtn(
          'redact-text',
          TextSelect,
          t('ribbon.protect.redactText'),
          'protect-redact-text',
          t('protect.redactTextHint'),
        )}
        {toolBtn(
          'redact-area',
          SquareDashed,
          t('ribbon.protect.redactArea'),
          'protect-redact-area',
          t('protect.redactAreaHint'),
        )}
        <RibbonButton
          icon={Eraser}
          label={t('ribbon.protect.applyRedactions')}
          disabled={d}
          onClick={() => openDialog('applyRedactions')}
          testId="protect-apply-redactions"
        />
      </RibbonGroup>
    </>
  );
}

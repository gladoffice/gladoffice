import { useTranslation } from 'react-i18next';
import { BadgeCheck, Eraser, FileKey2, KeyRound, Lock, LockOpen, ShieldCheck, SquareDashed, TextSelect } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';

export function ProtectTab() {
  const { t } = useTranslation();
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.security')}>
        <RibbonButton icon={Lock} label={t('ribbon.protect.password')} disabled />
        <RibbonButton icon={LockOpen} label={t('ribbon.protect.removeSecurity')} disabled />
        <RibbonButton icon={Eraser} label={t('ribbon.protect.removeMetadata')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.signatures')}>
        <RibbonButton icon={FileKey2} label={t('ribbon.protect.sign')} disabled />
        <RibbonButton icon={BadgeCheck} label={t('ribbon.protect.certify')} disabled />
        <RibbonButton icon={ShieldCheck} label={t('ribbon.protect.validate')} disabled />
        <RibbonButton icon={KeyRound} label={t('ribbon.protect.digitalId')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.redaction')}>
        <RibbonButton icon={TextSelect} label={t('ribbon.protect.redactText')} disabled />
        <RibbonButton icon={SquareDashed} label={t('ribbon.protect.redactArea')} disabled />
        <RibbonButton icon={Eraser} label={t('ribbon.protect.applyRedactions')} disabled />
      </RibbonGroup>
    </>
  );
}

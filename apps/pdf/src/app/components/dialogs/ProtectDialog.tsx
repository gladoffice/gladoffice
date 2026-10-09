import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PERMISSION } from '@/engine/pdfium/security';
import { protectActions } from '@/app/protect/protectActions';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox, Field, TextInput } from './form';

const PERMS: { key: keyof typeof PERMISSION; label: string }[] = [
  { key: 'PRINT', label: 'print' },
  { key: 'PRINT_HIGH_QUALITY', label: 'printHighQuality' },
  { key: 'MODIFY', label: 'modify' },
  { key: 'ANNOTATE', label: 'annotate' },
  { key: 'FILL_FORMS', label: 'fillForms' },
  { key: 'COPY', label: 'copy' },
  { key: 'EXTRACT_ACCESSIBILITY', label: 'accessibility' },
  { key: 'ASSEMBLE', label: 'assemble' },
];

export function ProtectDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [user, setUser] = useState('');
  const [userConfirm, setUserConfirm] = useState('');
  const [owner, setOwner] = useState('');
  const [allowed, setAllowed] = useState<Set<string>>(
    () => new Set(['PRINT', 'PRINT_HIGH_QUALITY', 'COPY', 'EXTRACT_ACCESSIBILITY']),
  );
  const mismatch = user !== userConfirm;
  const ready = !mismatch && (user.length > 0 || owner.length > 0);
  const toggle = (key: string, on: boolean) => {
    const next = new Set(allowed);
    if (on) next.add(key);
    else next.delete(key);
    setAllowed(next);
  };
  const submit = async () => {
    let permissions = 0;
    for (const p of PERMS) if (allowed.has(p.key)) permissions |= PERMISSION[p.key];
    const ok = await protectActions.protect({
      userPassword: user,
      ownerPassword: owner,
      permissions,
    });
    if (ok) useUiStore.getState().toast('success', t('dialogs.protect.done'));
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.protect.title')}
      description={t('dialogs.protect.body')}
      testId="protect-dialog"
    >
      <div className="flex flex-col gap-3">
        <Field label={t('dialogs.protect.userPassword')} hint={t('dialogs.protect.userHint')}>
          <TextInput
            type="password"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            autoFocus
            data-testid="protect-user"
          />
        </Field>
        <Field label={t('dialogs.protect.confirm')}>
          <TextInput
            type="password"
            value={userConfirm}
            onChange={(e) => setUserConfirm(e.target.value)}
            data-testid="protect-user-confirm"
          />
        </Field>
        {mismatch && userConfirm && (
          <p className="text-[12px] text-red-600">{t('dialogs.protect.mismatch')}</p>
        )}
        <Field label={t('dialogs.protect.ownerPassword')} hint={t('dialogs.protect.ownerHint')}>
          <TextInput
            type="password"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            data-testid="protect-owner"
          />
        </Field>
        <div>
          <div className="mb-1 text-[12px] font-medium text-slate-700">
            {t('dialogs.protect.permissions')}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {PERMS.map((p) => (
              <Checkbox
                key={p.key}
                label={t(`dialogs.protect.perm.${p.label}`)}
                checked={allowed.has(p.key)}
                onChange={(on) => toggle(p.key, on)}
              />
            ))}
          </div>
        </div>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!ready}
          onClick={() => void submit()}
          testId="protect-submit"
        >
          {t('dialogs.protect.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

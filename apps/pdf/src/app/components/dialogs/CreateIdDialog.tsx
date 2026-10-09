import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { protectActions } from '@/app/protect/protectActions';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, NumberInput, Row, TextInput } from './form';

export function CreateIdDialog({
  onClose,
  payload,
}: {
  onClose: () => void;
  payload?: Record<string, unknown>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [org, setOrg] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [years, setYears] = useState(5);
  const ready = name.trim().length > 0 && password.length > 0 && password === confirm;
  const submit = async () => {
    const id = await protectActions.createId({
      name: name.trim(),
      email: email.trim() || undefined,
      organization: org.trim() || undefined,
      password,
      years,
    });
    if (id) {
      useUiStore.getState().toast('success', t('dialogs.createId.done', { name: id.subject }));
      onClose();
      // Return to the Sign dialog when we came from there.
      if (payload?.then === 'sign')
        useUiStore
          .getState()
          .openDialog('sign', payload.signPayload as Record<string, unknown> | undefined);
    }
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.createId.title')}
      description={t('dialogs.createId.body')}
      testId="create-id-dialog"
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void submit();
        }}
      >
        <Field label={t('dialogs.createId.name')}>
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            data-testid="create-id-name"
          />
        </Field>
        <Row>
          <Field label={t('dialogs.createId.email')} className="flex-1">
            <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t('dialogs.createId.organization')} className="flex-1">
            <TextInput value={org} onChange={(e) => setOrg(e.target.value)} />
          </Field>
        </Row>
        <Row>
          <Field label={t('dialogs.createId.password')} className="flex-1">
            <TextInput
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="create-id-password"
            />
          </Field>
          <Field label={t('dialogs.createId.confirm')} className="flex-1">
            <TextInput
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              data-testid="create-id-confirm"
            />
          </Field>
        </Row>
        {confirm && password !== confirm && (
          <p className="text-[12px] text-red-600">{t('dialogs.protect.mismatch')}</p>
        )}
        <Field label={t('dialogs.createId.validity')}>
          <NumberInput value={years} min={1} max={20} onChange={(n) => setYears(Math.round(n))} />
        </Field>
        <p className="text-[12px] text-slate-500">{t('dialogs.createId.selfSignedNote')}</p>
        <ModalButtons>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={!ready} testId="create-id-submit">
            {t('dialogs.createId.submit')}
          </Button>
        </ModalButtons>
      </form>
    </Modal>
  );
}

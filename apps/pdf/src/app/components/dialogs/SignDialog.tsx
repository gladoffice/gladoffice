import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Rect } from '@/engine/pdfium/links';
import { protectActions, useSignStore } from '@/app/protect/protectActions';
import { useUiStore } from '@/app/stores/uiStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { isSigned } from '@/app/document/saveDocument';
import { readPermissions } from '@/engine/pdfium/security';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox, Field, Row, SelectInput, TextInput } from './form.tsx';
import type { OpenedFile } from '@/platform';
import { getPlatform } from '@/platform';
import type { ValidationFiles } from '@/engine/sign/ltv';

export function SignDialog({
  onClose,
  payload,
}: {
  onClose: () => void;
  payload?: Record<string, unknown>;
}) {
  const { t } = useTranslation();
  const id = useSignStore((s) => s.id);
  const idLabel = useSignStore((s) => s.idLabel);
  const currentPage = useViewStore((s) => s.currentPage);
  const doc = useDocumentStore((s) => s.doc);
  const pageIndex = (payload?.pageIndex as number | undefined) ?? currentPage;
  const rect = payload?.rect as Rect | undefined;
  const [certify, setCertify] = useState(payload?.certify === true);
  const [level, setLevel] = useState<'1' | '2' | '3'>('2');
  const [reason, setReason] = useState('');
  const [location, setLocation] = useState('');
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [password, setPassword] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [timestamp, setTimestamp] = useState(false);
  const [timestampUrl, setTimestampUrl] = useState('');
  const [validationData, setValidationData] = useState<ValidationFiles>();
  const [submitting, setSubmitting] = useState(false);
  const alreadySigned = !!doc && isSigned(doc);
  const canCertify = !alreadySigned;
  const locked =
    !!doc &&
    (() => {
      try {
        return !readPermissions(doc).fillForms && !readPermissions(doc).modify;
      } catch {
        return false;
      }
    })();

  const pick = async () => {
    const f = await protectActions.pickIdFile();
    if (f) {
      setFile(f);
      setLoadError(null);
    }
  };
  const load = () => {
    if (!file) return;
    try {
      protectActions.loadId(file, password);
      setLoadError(null);
      setPassword('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  };
  const submit = async () => {
    if (!id || submitting) return;
    setSubmitting(true);
    try {
      const ok = await protectActions.sign({
        pageIndex,
        rect,
        reason: reason.trim() || undefined,
        location: location.trim() || undefined,
        timestampUrl: timestamp ? timestampUrl.trim() : undefined,
        validationData,
        certify: certify && canCertify ? (Number(level) as 1 | 2 | 3) : undefined,
      });
      if (ok) {
        useUiStore.getState().toast('success', t('dialogs.sign.done'));
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };
  const pickValidation = async () => {
    try {
      const files = await getPlatform().openFiles({
        multiple: true,
        filters: [
          { name: 'Validation data (DER)', extensions: ['cer', 'der', 'crt', 'crl', 'ocsp'] },
        ],
      });
      if (!files.length) return;
      const { parseValidationFiles } = await import('@/engine/sign/ltv');
      setValidationData(parseValidationFiles(files.map((f) => f.bytes)));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={certify ? t('dialogs.sign.certifyTitle') : t('dialogs.sign.title')}
      width="md"
      testId="sign-dialog"
    >
      <div className="flex flex-col gap-3">
        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 text-[12px] font-medium text-slate-700">
            {t('dialogs.sign.digitalId')}
          </div>
          {id ? (
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="min-w-0 flex-1 break-words" data-testid="sign-id-label">
                {idLabel}
                {id.selfSigned && (
                  <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">
                    {t('dialogs.sign.selfSigned')}
                  </span>
                )}
              </span>
              <Button onClick={() => useSignStore.getState().setId(null)}>
                {t('dialogs.sign.change')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => void pick()} testId="sign-pick-id">
                  {file ? file.name : t('dialogs.sign.chooseFile')}
                </Button>
                <TextInput
                  type="password"
                  placeholder={t('dialogs.sign.idPassword')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={!file}
                  data-testid="sign-id-password"
                  onKeyDown={(e) => e.key === 'Enter' && load()}
                  className="flex-1 basis-36"
                />
                <Button onClick={load} disabled={!file} testId="sign-load-id">
                  {t('dialogs.sign.load')}
                </Button>
              </div>
              {loadError && <p className="text-[12px] text-red-600">{loadError}</p>}
              <button
                type="button"
                className="self-start text-[12px] text-blue-700 hover:underline"
                data-testid="sign-create-id"
                onClick={() => {
                  onClose();
                  useUiStore
                    .getState()
                    .openDialog('createId', { then: 'sign', signPayload: payload });
                }}
              >
                {t('dialogs.sign.createNew')}
              </button>
            </div>
          )}
        </div>
        <p className="text-[12px] text-slate-600">
          {rect ? t('dialogs.sign.visible') : t('dialogs.sign.invisible')}
        </p>
        <Checkbox
          label={t('signatures.addTimestamp')}
          checked={timestamp}
          onChange={setTimestamp}
        />
        {timestamp && (
          <Field label={t('signatures.timestampServer')}>
            <TextInput
              value={timestampUrl}
              onChange={(e) => setTimestampUrl(e.target.value)}
              placeholder="https://"
            />
            <p className="mt-1 text-[11px] text-slate-500">{t('signatures.timestampHelp')}</p>
          </Field>
        )}
        <div className="flex items-center gap-2 text-[12px]">
          <Button onClick={() => void pickValidation()}>{t('signatures.addValidationData')}</Button>
          {validationData && (
            <>
              <span>
                {validationData.certificates.length +
                  validationData.crls.length +
                  validationData.ocsps.length}{' '}
                {t('signatures.evidenceFiles')}
              </span>
              <Button onClick={() => setValidationData(undefined)}>{t('common.clear')}</Button>
            </>
          )}
        </div>
        <p className="text-[11px] text-slate-500">{t('signatures.validationHelp')}</p>
        {id && loadError && (
          <p role="alert" className="text-[12px] text-red-600">
            {loadError}
          </p>
        )}
        <Row>
          <Field label={t('dialogs.sign.reason')} className="flex-1">
            <TextInput
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="sign-reason"
            />
          </Field>
          <Field label={t('dialogs.sign.location')} className="flex-1">
            <TextInput value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
        </Row>
        {canCertify ? (
          <div className="flex flex-col gap-2">
            <Checkbox
              label={t('dialogs.sign.certify')}
              checked={certify}
              onChange={setCertify}
              testId="sign-certify"
            />
            {certify && (
              <Field label={t('dialogs.sign.allowed')}>
                <SelectInput
                  value={level}
                  onChange={setLevel}
                  options={[
                    { value: '1', label: t('dialogs.sign.level1') },
                    { value: '2', label: t('dialogs.sign.level2') },
                    { value: '3', label: t('dialogs.sign.level3') },
                  ]}
                />
              </Field>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-slate-500">{t('dialogs.sign.alreadySigned')}</p>
        )}
        {locked && <p className="text-[12px] text-amber-700">{t('dialogs.sign.locked')}</p>}
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!id || submitting || (timestamp && !timestampUrl.trim())}
          onClick={() => void submit()}
          testId="sign-submit"
        >
          {certify ? t('dialogs.sign.certifySubmit') : t('dialogs.sign.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}

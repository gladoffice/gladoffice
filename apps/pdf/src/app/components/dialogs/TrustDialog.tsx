import { useState } from 'react';
import { UserFacingError, errorMessage } from '@/app/error-message';
import { useTranslation } from 'react-i18next';
import { getPlatform } from '@/platform';
import {
  inspectCertificates,
  useTrustStore,
  type TrustedCertificate,
} from '@/app/protect/trustStore';
import { Button, Modal, ModalButtons } from './Modal';

export function TrustDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const certificates = useTrustStore((s) => s.certificates);
  const [pending, setPending] = useState<TrustedCertificate[]>([]);
  const [error, setError] = useState('');
  const pick = async () => {
    try {
      const files = await getPlatform().openFiles({
        multiple: true,
        filters: [{ name: 'X.509', extensions: ['pem', 'crt', 'cer', 'der'] }],
      });
      setPending((await Promise.all(files.map((f) => inspectCertificates(f.bytes)))).flat());
      setError('');
    } catch (e) {
      setError(e instanceof UserFacingError ? e.message : t('signatures.certificateUnreadable'));
    }
  };
  const entry = (c: TrustedCertificate) => (
    <div>
      <div className="font-medium">{c.name}</div>
      <div className="text-slate-500">
        {t('signatures.expires', { date: new Date(c.expires).toLocaleDateString(i18n.language) })}
      </div>
      <div className="break-all font-mono text-[10px]">
        SHA-256: {c.fingerprint.match(/../g)?.join(':')}
      </div>
    </div>
  );
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('signatures.trustStore')}
      width="md"
      testId="trust-dialog"
    >
      <p className="mb-3 text-[12px] text-slate-600">{t('signatures.trustHelp')}</p>
      <div className="max-h-[340px] space-y-2 overflow-auto text-[12px]">
        {certificates.map((c) => (
          <div key={c.fingerprint} className="flex items-start gap-2 rounded border p-2">
            <div className="min-w-0 flex-1">{entry(c)}</div>
            <Button onClick={() => useTrustStore.getState().remove(c.fingerprint)}>
              {t('common.remove')}
            </Button>
          </div>
        ))}
        {pending.map((c) => (
          <div key={c.fingerprint} className="rounded border border-blue-300 bg-blue-50 p-2">
            {entry(c)}
          </div>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[12px] text-red-700">
          {error}
        </p>
      )}
      <ModalButtons>
        <Button onClick={() => void pick()}>{t('signatures.importCertificates')}</Button>
        {!!pending.length && (
          <Button
            variant="primary"
            onClick={() => {
              try {
                useTrustStore.getState().add(pending);
                setPending([]);
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          >
            {t('signatures.trustSelected')}
          </Button>
        )}
        <Button onClick={onClose}>{t('common.close')}</Button>
      </ModalButtons>
    </Modal>
  );
}

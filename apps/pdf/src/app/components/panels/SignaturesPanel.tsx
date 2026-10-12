import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, CircleAlert, CircleX, ShieldCheck, TriangleAlert } from 'lucide-react';
import clsx from 'clsx';
import { useDocumentStore } from '@/app/stores/documentStore';
import { protectActions } from '@/app/protect/protectActions';
import { useTrustStore } from '@/app/protect/trustStore';
import type { SignatureReport } from '@/engine/sign';

type Status = 'valid' | 'modified' | 'invalid' | 'untrusted';

function statusOf(r: SignatureReport): Status {
  if (!r.intact) return 'invalid';
  if (!r.coversWholeDocument) return 'modified';
  return r.trusted ? 'valid' : 'untrusted';
}

export function SignaturesPanel() {
  const { t, i18n } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => s.revision);
  const trusted = useTrustStore((s) => s.certificates);
  const [cache, setCache] = useState<{
    doc: typeof doc;
    revision: number;
    trusted: typeof trusted;
    reports: SignatureReport[];
    error?: string;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (doc)
      void protectActions
        .verifyDetailed()
        .then((reports) => {
          if (!cancelled) setCache({ doc, revision, trusted, reports });
        })
        .catch((e: unknown) => {
          if (!cancelled)
            setCache({
              doc,
              revision,
              trusted,
              reports: [],
              error: e instanceof Error ? e.message : String(e),
            });
        });
    return () => {
      cancelled = true;
    };
  }, [doc, revision, trusted]);
  const ready = cache?.doc === doc && cache.revision === revision && cache.trusted === trusted;
  const reports = ready ? cache.reports : [];

  if (!doc) return <div className="p-3 text-[12px] text-slate-500">{t('panels.empty')}</div>;
  if (!ready)
    return <div className="p-3 text-[12px] text-slate-500">{t('signatures.verifying')}</div>;
  if (cache?.error)
    return (
      <div role="alert" className="p-3 text-[12px] text-red-700">
        {cache.error}
      </div>
    );
  if (reports.length === 0)
    return <div className="p-3 text-[12px] text-slate-500">{t('signatures.none')}</div>;
  return (
    <div className="flex flex-col gap-2 overflow-auto p-2" data-testid="signatures-panel">
      {reports.map((r) => {
        const status = statusOf(r);
        const Icon =
          status === 'valid'
            ? ShieldCheck
            : status === 'modified' || status === 'untrusted'
              ? TriangleAlert
              : CircleX;
        return (
          <div
            key={r.index}
            className="rounded border border-slate-200 bg-white p-2 text-[12px]"
            data-testid={`signature-${r.index}`}
            data-status={status}
          >
            <div
              className={clsx(
                'flex items-center gap-1.5 font-medium',
                status === 'valid'
                  ? 'text-green-700'
                  : status === 'modified' || status === 'untrusted'
                    ? 'text-amber-700'
                    : 'text-red-700',
              )}
            >
              <Icon size={15} />
              <span>{t(`signatures.status.${status}`)}</span>
              {r.docMdp > 0 && (
                <span className="ml-auto flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-800">
                  <BadgeCheck size={12} /> {t('signatures.certified')}
                </span>
              )}
            </div>
            <div className="mt-1 text-slate-800">{r.signer || t('signatures.unknownSigner')}</div>
            {r.signingTime && (
              <div className="text-slate-500">{r.signingTime.toLocaleString(i18n.language)}</div>
            )}
            {r.reason && (
              <div className="text-slate-600">{t('signatures.reason', { reason: r.reason })}</div>
            )}
            <ul className="mt-1 space-y-0.5 text-slate-600">
              <li className="flex items-center gap-1">
                {r.intact ? (
                  <ShieldCheck size={12} className="text-green-600" />
                ) : (
                  <CircleX size={12} className="text-red-600" />
                )}
                {r.intact ? t('signatures.intact') : (r.error ?? t('signatures.notIntact'))}
              </li>
              <li className="flex items-center gap-1">
                {r.coversWholeDocument ? (
                  <ShieldCheck size={12} className="text-green-600" />
                ) : (
                  <TriangleAlert size={12} className="text-amber-600" />
                )}
                {r.coversWholeDocument ? t('signatures.unchanged') : t('signatures.changedAfter')}
              </li>
              <li className="flex items-center gap-1">
                {r.certificateValid ? (
                  <ShieldCheck size={12} className="text-green-600" />
                ) : (
                  <CircleAlert size={12} className="text-amber-600" />
                )}
                {r.certificateValid ? t('signatures.certValid') : t('signatures.certExpired')}
              </li>
              <li className="flex items-center gap-1">
                {!r.trusted ? (
                  <CircleAlert size={12} className="text-amber-600" />
                ) : (
                  <ShieldCheck size={12} className="text-green-600" />
                )}
                {r.selfSigned
                  ? t('signatures.selfSigned')
                  : t('signatures.issuedBy', { issuer: r.issuer })}
              </li>
              <li className={r.trusted ? 'text-green-700' : 'text-amber-700'}>
                {t(r.trusted ? 'signatures.trustedChain' : 'signatures.untrustedChain')}
              </li>
              {r.chainError && <li className="break-words text-slate-500">{r.chainError}</li>}
              {r.timestamp && (
                <li className={r.timestamp.trusted ? 'text-green-700' : 'text-amber-700'}>
                  {t(
                    r.timestamp.trusted
                      ? 'signatures.trustedTimestamp'
                      : 'signatures.untrustedTimestamp',
                  )}
                  {r.timestamp.time && ` · ${r.timestamp.time.toLocaleString(i18n.language)}`}
                  {r.timestamp.error && <div className="text-slate-500">{r.timestamp.error}</div>}
                </li>
              )}
              <li>{t(`signatures.ltv.${r.ltv ?? 'absent'}`)}</li>
              {r.docMdp > 0 && (
                <li className="text-slate-500">{t(`signatures.docMdp.${r.docMdp}`)}</li>
              )}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

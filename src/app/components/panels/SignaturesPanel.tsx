import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, CircleAlert, CircleX, ShieldCheck, TriangleAlert } from 'lucide-react';
import clsx from 'clsx';
import { useDocumentStore } from '@/app/stores/documentStore';
import { protectActions } from '@/app/protect/protectActions';
import type { SignatureReport } from '@/engine/sign';

type Status = 'valid' | 'modified' | 'invalid';

function statusOf(r: SignatureReport): Status {
  if (!r.intact) return 'invalid';
  if (!r.coversWholeDocument) return 'modified';
  return 'valid';
}

export function SignaturesPanel() {
  const { t } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => s.revision);
  // Verified once per document revision (derived during render, no effect).
  const [cache, setCache] = useState<{ doc: typeof doc; revision: number; reports: SignatureReport[] } | null>(null);
  if (!cache || cache.doc !== doc || cache.revision !== revision) {
    setCache({ doc, revision, reports: doc ? protectActions.verify() : [] });
  }
  const reports = cache && cache.doc === doc && cache.revision === revision ? cache.reports : [];

  if (!doc) return <div className="p-3 text-[12px] text-slate-500">{t('panels.empty')}</div>;
  if (reports.length === 0) return <div className="p-3 text-[12px] text-slate-500">{t('signatures.none')}</div>;
  return (
    <div className="flex flex-col gap-2 overflow-auto p-2" data-testid="signatures-panel">
      {reports.map((r) => {
        const status = statusOf(r);
        const Icon = status === 'valid' ? ShieldCheck : status === 'modified' ? TriangleAlert : CircleX;
        return (
          <div key={r.index} className="rounded border border-slate-200 bg-white p-2 text-[12px]" data-testid={`signature-${r.index}`} data-status={status}>
            <div className={clsx('flex items-center gap-1.5 font-medium', status === 'valid' ? 'text-green-700' : status === 'modified' ? 'text-amber-700' : 'text-red-700')}>
              <Icon size={15} />
              <span>{t(`signatures.status.${status}`)}</span>
              {r.docMdp > 0 && (
                <span className="ml-auto flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-800">
                  <BadgeCheck size={12} /> {t('signatures.certified')}
                </span>
              )}
            </div>
            <div className="mt-1 text-slate-800">{r.signer || t('signatures.unknownSigner')}</div>
            {r.signingTime && <div className="text-slate-500">{r.signingTime.toLocaleString()}</div>}
            {r.reason && <div className="text-slate-600">{t('signatures.reason', { reason: r.reason })}</div>}
            <ul className="mt-1 space-y-0.5 text-slate-600">
              <li className="flex items-center gap-1">
                {r.intact ? <ShieldCheck size={12} className="text-green-600" /> : <CircleX size={12} className="text-red-600" />}
                {r.intact ? t('signatures.intact') : (r.error ?? t('signatures.notIntact'))}
              </li>
              <li className="flex items-center gap-1">
                {r.coversWholeDocument ? <ShieldCheck size={12} className="text-green-600" /> : <TriangleAlert size={12} className="text-amber-600" />}
                {r.coversWholeDocument ? t('signatures.unchanged') : t('signatures.changedAfter')}
              </li>
              <li className="flex items-center gap-1">
                {r.certificateValid ? <ShieldCheck size={12} className="text-green-600" /> : <CircleAlert size={12} className="text-amber-600" />}
                {r.certificateValid ? t('signatures.certValid') : t('signatures.certExpired')}
              </li>
              <li className="flex items-center gap-1">
                {r.selfSigned ? <CircleAlert size={12} className="text-amber-600" /> : <ShieldCheck size={12} className="text-green-600" />}
                {r.selfSigned ? t('signatures.selfSigned') : t('signatures.issuedBy', { issuer: r.issuer })}
              </li>
              {r.docMdp > 0 && <li className="text-slate-500">{t(`signatures.docMdp.${r.docMdp}`)}</li>}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

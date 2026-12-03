// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Protect tab actions: security, redaction, signatures. */
import { t } from '@/app/i18n.svelte';
import { createStore } from '@/app/stores/store.svelte';
import type { Rect } from '@/engine/pdfium/links';
import { clearMetadata } from '@/engine/pdfium/metadata';
import {
  applyRedactions,
  listRedactions,
  markAreaRedaction,
  markTextRedaction,
} from '@/engine/pdfium/redact';
import {
  encryptDocument,
  isEncrypted,
  isOwnerUnlocked,
  removeEncryption,
} from '@/engine/pdfium/security';
import {
  createSelfSignedId,
  loadPkcs12,
  signDocument,
  verifySignatures,
  type DigitalId,
  type SignatureReport,
} from '@/engine/sign';
import type { SignOptions } from '@/engine/sign';
import { getPlatform, hostFetch, type OpenedFile } from '@/platform';
import { runBytesOp, runDocumentOp, type DocumentOpGuard } from '@/app/document/runDocumentOp';
import { errorMessage } from '@/app/error-message';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { trustedCertificateBytes } from './trustStore';

const P12_FILTER = { name: 'Digital ID', extensions: ['p12', 'pfx'] };

interface SignState {
  /** The digital ID loaded or created in this session. */
  id: DigitalId | null;
  idLabel: string;
  setId(id: DigitalId | null, label?: string): void;
}

export const signStore = createStore<SignState>((set) => ({
  id: null,
  idLabel: '',
  setId(id, label = '') {
    set({ id, idLabel: id ? label || id.subject : '' });
  },
}));

interface ProtectOptions {
  userPassword: string;
  ownerPassword: string;
  permissions: number;
}

export const protectActions = {
  // --- security ---------------------------------------------------------
  async protect(opts: ProtectOptions): Promise<boolean> {
    const owner = opts.ownerPassword || opts.userPassword;
    return runDocumentOp(
      'protect',
      (doc) =>
        encryptDocument(doc, {
          userPassword: opts.userPassword,
          ownerPassword: owner,
          permissions: opts.permissions,
        }),
      {
        password: opts.userPassword || null,
      },
    );
  },

  /** True when the current document needs an owner password before its security can be removed. */
  needsOwnerPassword(): boolean {
    const doc = documentStore.getState().doc;
    return !!doc && isEncrypted(doc) && !isOwnerUnlocked(doc);
  },

  async removeSecurity(ownerPassword?: string): Promise<boolean> {
    return runDocumentOp('removeSecurity', (doc) => removeEncryption(doc, ownerPassword), {
      save: (doc) => doc.saveWithoutSecurity(),
      password: null,
    });
  },

  async removeMetadata(guard: DocumentOpGuard = {}): Promise<boolean> {
    return runDocumentOp('removeMetadata', (doc) => clearMetadata(doc), guard);
  },

  // --- redaction --------------------------------------------------------
  markText(pageIndex: number, quads: Rect[]): Promise<boolean> {
    return runDocumentOp('redactMark', (doc) => {
      markTextRedaction(doc, pageIndex, quads);
    });
  },

  markArea(pageIndex: number, rect: Rect): Promise<boolean> {
    return runDocumentOp('redactMark', (doc) => {
      markAreaRedaction(doc, pageIndex, rect);
    });
  },

  redactionCount(): number {
    const doc = documentStore.getState().doc;
    if (!doc) return 0;
    try {
      return listRedactions(doc).length;
    } catch {
      return 0;
    }
  },

  applyRedactions(rasterizePages: boolean, guard: DocumentOpGuard = {}): Promise<boolean> {
    const password = documentStore.getState().password;
    return runBytesOp(
      'redactApply',
      async (bytes) => {
        // Work on a private document: a failed sanitisation cannot half-redact the viewer.
        const doc = await PdfDocument.open(bytes, password);
        try {
          if (!applyRedactions(doc, { rasterizePages })) return bytes;
          return doc.save();
        } finally {
          doc.dispose();
        }
      },
      guard,
    );
  },

  // --- signatures -------------------------------------------------------
  async pickIdFile(): Promise<OpenedFile | null> {
    const files = await getPlatform().openFiles({ filters: [P12_FILTER] });
    return files[0] ?? null;
  },

  loadId(file: OpenedFile, password: string): DigitalId {
    const id = loadPkcs12(file.bytes, password);
    signStore.getState().setId(id, `${id.subject} (${file.name})`);
    return id;
  },

  async createId(opts: {
    name: string;
    email?: string;
    organization?: string;
    password: string;
    years: number;
  }): Promise<DigitalId | null> {
    const ui = uiStore.getState();
    ui.setBusy('createId');
    try {
      const { id, p12 } = await createSelfSignedId({
        name: opts.name,
        email: opts.email,
        organization: opts.organization,
        password: opts.password,
        days: Math.round(opts.years * 365),
      });
      signStore.getState().setId(id, id.subject);
      const safe = opts.name.replace(/[^\w.-]+/g, '_') || 'digital-id';
      await getPlatform().saveAs(`${safe}.p12`, p12, [P12_FILTER]);
      return id;
    } catch (e) {
      ui.showError(t('dialogs.sign.digitalId'), errorMessage(e));
      return null;
    } finally {
      ui.setBusy(null);
    }
  },

  async sign(opts: Omit<SignOptions, 'id'>): Promise<boolean> {
    const id = signStore.getState().id;
    if (!id) return false;
    const ok = await runBytesOp('sign', (bytes) =>
      signDocument(bytes, {
        ...opts,
        id,
        trustedCertificates: trustedCertificateBytes(),
        ...(hostFetch() ? { fetch: hostFetch() } : {}),
      }),
    );
    if (ok) {
      viewStore.getState().setTool('hand');
      viewStore.getState().setLeftPanel('signatures');
    }
    return ok;
  },

  verify(): SignatureReport[] {
    const st = documentStore.getState();
    if (!st.doc || !st.file) return [];
    try {
      return verifySignatures(st.doc, st.file.bytes);
    } catch {
      return [];
    }
  },
  async verifyDetailed(): Promise<SignatureReport[]> {
    const { verifySignaturesDetailed } = await import('@/engine/sign/verifyDetailed');
    const st = documentStore.getState();
    if (!st.doc || !st.file) return [];
    return verifySignaturesDetailed(st.doc, st.file.bytes, trustedCertificateBytes());
  },
};

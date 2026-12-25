// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Protect tab actions: security, redaction, signatures. */
import { onPages } from '@/app/document/edits';
import { t } from '@/app/i18n.svelte';
import { createStore } from '@/app/stores/store.svelte';
import type { Rect } from '@/engine/pdfium/links';
import { clearMetadata } from '@/engine/pdfium/metadata';
import {
  applyRedactions,
  listRedactions,
  markAreaRedaction,
  markTextRedaction,
  redactedText,
} from '@/engine/pdfium/redact';
import { findTextPlaces, type Redacted } from '@/engine/pdfium/text-places';
import {
  encryptDocument,
  isEncrypted,
  isOwnerUnlocked,
  removeEncryption,
} from '@/engine/pdfium/security';
import type { DigitalId, SignatureReport, SignOptions } from '@/engine/sign';
import { encodeJpegInBrowser as encodeJpeg } from '@/engine/text/util/jpegEncoder';
import { getPlatform, hostFetch, type OpenedFile } from '@/platform';
import { readDocument, runBytesOp, runDocumentOp } from '@/app/document/runDocumentOp';
import type { DocumentOpGuard } from '@/app/document/runDocumentOp';
import { errorMessage, UserFacingError } from '@/app/error-message';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { trustedCertificateBytes } from './trustStore';

const P12_FILTER = { name: 'Digital ID', extensions: ['p12', 'pfx'] };

/** Signing and its library, loaded on use: most files are never signed. */
const signing = () =>
  import('@/engine/sign').catch((error: unknown) => {
    console.error(error);
    throw new UserFacingError(t('dialogs.error.unexpected'));
  });

interface SignState {
  /**
   * The unlocked digital ID, until a signature, the Sign dialog closing or another document
   * (docs/spec/pdf-digital-signatures.md, Private key lifetime).
   */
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

documentStore.subscribe((state, previous) => {
  if (state.doc !== previous.doc && signStore.getState().id) signStore.getState().setId(null);
});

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
      'protect: the password and the permissions',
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
    return runDocumentOp('protect: none', (doc) => removeEncryption(doc, ownerPassword), {
      save: (doc) => doc.rawSave({ withoutSecurity: true }),
      password: null,
    });
  },

  async removeMetadata(guard: DocumentOpGuard = {}): Promise<boolean> {
    return runDocumentOp('properties: all removed', (doc) => clearMetadata(doc), guard);
  },

  // --- redaction --------------------------------------------------------
  markText(pageIndex: number, quads: Rect[]): Promise<boolean> {
    return runDocumentOp(`redactMark: ${onPages([pageIndex])}`, (doc) => {
      markTextRedaction(doc, pageIndex, quads);
    });
  },

  markArea(pageIndex: number, rect: Rect): Promise<boolean> {
    return runDocumentOp(`redactMark: ${onPages([pageIndex])}`, (doc) => {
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

  /** Applies the marks, after marking `areas`; null when not done. */
  async applyRedactions(
    rasterizePages: boolean,
    guard: DocumentOpGuard = {},
    areas: { index: number; rect: Rect }[] = [],
  ): Promise<Redacted | null> {
    const password = documentStore.getState().password;
    let text = new Set<string>();
    let applied!: Awaited<ReturnType<typeof applyRedactions>>;
    const ok = await runBytesOp(
      'redactApply',
      async (bytes) => {
        // Work on a private document: a failed sanitisation cannot half-redact the viewer.
        const doc = await PdfDocument.open(bytes, password);
        try {
          for (const area of areas) markAreaRedaction(doc, area.index, area.rect);
          text = redactedText(doc);
          applied = await applyRedactions(doc, { rasterizePages, encodeJpeg });
          return applied.pages.length ? doc.save() : bytes;
        } finally {
          doc.dispose();
        }
      },
      guard,
    );
    if (!ok) return null;
    const places = await readDocument('redactApply', (doc) => findTextPlaces(doc, text));
    const pictures = applied.pictures.map((page) => page + 1);
    return places && { places, pictures, removed: applied.removed };
  },

  // --- signatures -------------------------------------------------------
  async pickIdFile(): Promise<OpenedFile | null> {
    const files = await getPlatform().openFiles({ filters: [P12_FILTER] });
    return files[0] ?? null;
  },

  async loadId(file: OpenedFile, password: string): Promise<DigitalId> {
    const { loadPkcs12 } = await signing();
    const id = await loadPkcs12(file.bytes, password);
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
      const { createSelfSignedId } = await signing();
      const { id, p12 } = await createSelfSignedId({
        name: opts.name,
        email: opts.email,
        organization: opts.organization,
        password: opts.password,
        days: Math.round(opts.years * 365),
      });
      const safe = opts.name.replace(/[^\w.-]+/g, '_') || 'digital-id';
      // An ID the user did not keep would be lost with the session: create nothing.
      if (!(await getPlatform().saveAs(`${safe}.p12`, p12, [P12_FILTER])).ok) return null;
      signStore.getState().setId(id, id.subject);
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
    const ok = await runBytesOp('sign: the document', async (bytes) =>
      (await signing()).signDocument(bytes, {
        ...opts,
        id,
        trustedCertificates: trustedCertificateBytes(),
        ...(hostFetch() ? { fetch: hostFetch() } : {}),
      }),
    );
    if (ok) {
      signStore.getState().setId(null);
      viewStore.getState().setTool('hand');
      viewStore.getState().setLeftPanel('signatures');
    }
    return ok;
  },

  /** Validates the document as it is now, edits included: the bytes the next save writes. */
  async verifyDetailed(): Promise<SignatureReport[]> {
    const { verifySignaturesDetailed } = await import('@/engine/sign/verifyDetailed');
    const { doc, file, password } = documentStore.getState();
    if (!doc || !file) return [];
    const bytes = await currentDocumentBytes();
    if (!bytes) return [];
    if (bytes === file.bytes)
      return verifySignaturesDetailed(doc, bytes, trustedCertificateBytes());
    const current = await PdfDocument.open(bytes, password);
    try {
      return await verifySignaturesDetailed(current, bytes, trustedCertificateBytes());
    } finally {
      current.dispose();
    }
  },
};

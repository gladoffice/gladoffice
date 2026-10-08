// SPDX-License-Identifier: Apache-2.0
/**
 * Build integration of the PDF editor into the GladOffice web build
 * (apps/web/vite.config.ts): the React Compiler and Tailwind for this app
 * only, its `@/` import alias, browser stand-ins for the Node-only corners of
 * the pdf2docx engine, and the OCR language files at a fixed static path.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindModule from '@tailwindcss/vite';
import type { Plugin, PluginOption } from 'vite';

const appRoot = dirname(fileURLToPath(import.meta.url)).replaceAll('\\', '/');
const src = `${appRoot}/src`;
const packages = resolve(appRoot, '../../packages').replaceAll('\\', '/');
const tessdata = `${appRoot}/assets/tessdata`;
/** Where OCR language data is served; see src/engine/ocr/browserAssets.ts. */
export const TESSDATA_PATH = 'pdf/tessdata';

const posix = (path: string) => path.replaceAll('\\', '/');
// The web config is bundled as CommonJS, where this ESM-only plugin arrives wrapped once more.
const tailwindcss = ((tailwindModule as unknown as { default?: typeof tailwindModule }).default ??
  tailwindModule) as typeof tailwindModule;

/** `@/…` imports from this app, and browser builds of the conversion engines. */
export function pdfResolve(): Plugin {
  return {
    name: 'gladoffice-pdf-resolve',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!importer) return null;
      const from = posix(importer);
      if (source.startsWith('@/') && from.startsWith(`${appRoot}/`)) {
        return this.resolve(`${src}/${source.slice(2)}`, importer, { skipSelf: true });
      }
      // node-forge requires Node's crypto only when it runs under Node.
      if (source === 'crypto' && from.includes('/node_modules/node-forge/')) return NO_NODE_CRYPTO;
      if (!from.startsWith(`${packages}/pdf2docx/src/`)) return null;
      if (source === 'node:zlib') return `${src}/engine/convert/browser/zlib.ts`;
      const target = posix(resolve(dirname(from), source));
      if (target === `${packages}/font-metrics/src/index`)
        return `${src}/engine/convert/browser/font-metrics.ts`;
      // pptx-engine's index adds a Node file writer; its browser entry has the rest.
      if (target === `${packages}/pptx-engine/src/index`)
        return `${packages}/pptx-engine/src/browser.ts`;
      return null;
    },
    load(id) {
      return id === NO_NODE_CRYPTO ? 'export default {};' : null;
    },
  };
}

const NO_NODE_CRYPTO = '\0gladoffice-pdf-no-node-crypto';

function ocrLanguageFiles(): Plugin {
  return {
    name: 'gladoffice-pdf-tessdata',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = new RegExp(`^/${TESSDATA_PATH}/([a-z_]+\\.traineddata\\.gz)$`).exec(
          request.url ?? '',
        );
        if (!match) return next();
        try {
          const bytes = readFileSync(`${tessdata}/${match[1]}`);
          response.setHeader('Content-Type', 'application/octet-stream');
          response.end(bytes);
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      for (const name of readdirSync(tessdata).filter((file) => file.endsWith('.traineddata.gz'))) {
        this.emitFile({
          type: 'asset',
          fileName: `${TESSDATA_PATH}/${name}`,
          source: readFileSync(`${tessdata}/${name}`),
        });
      }
    },
  };
}

/** Plugins for the page build. */
export function gladofficePdf(): PluginOption[] {
  return [
    pdfResolve(),
    react({
      include: new RegExp(`^${appRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/src/.*\\.tsx?$`),
      babel: { plugins: ['babel-plugin-react-compiler'] },
    }),
    tailwindcss(),
    ocrLanguageFiles(),
  ];
}

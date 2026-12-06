// SPDX-License-Identifier: Apache-2.0
// `clean` of a signed PDF (docs/spec/pdf-agent.md, Command line and MCP: Hidden data); the
// command line cannot sign a file, so this runs on the engine. The rest of clean is tested
// through the command (packages/cli/tests/pdf-clean.test.ts).
import { describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { signed } from './helpers/headless';
import { cleanPdfProperties } from '@/headless/hidden-data';

describe('PDF clean', () => {
  it('clean refuses a signed PDF', async () => {
    await expect(cleanPdfProperties(await signed())).rejects.toThrow(/signed PDF/);
  });
});

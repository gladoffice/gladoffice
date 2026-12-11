// SPDX-License-Identifier: Apache-2.0
// Timestamp servers over http (owner decision, 2026-11-13; docs/spec/architecture.md,
// Connections narrowed at startup): the desktop app sends the request itself and accepts
// exactly these well-known http servers; the web app keeps https only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DESKTOP_HTTP_TIMESTAMP_SERVERS, requestTimestamp } from '@/engine/sign/pki';

const ROOTS = [{}] as never[];
const signature = new Uint8Array([1, 2, 3]);
/** a host fetch that records the address and stops there */
const sent = () =>
  vi.fn(async (_url: string) => {
    throw new Error('sent');
  });

describe('timestamp servers over http', () => {
  it('the desktop app sends to exactly the well-known http servers', async () => {
    for (const url of [
      'http://timestamp.digicert.com',
      'http://timestamp.globalsign.com/tsa/r45standard',
      'http://timestamp.sectigo.com/',
      'http://freetsa.org/tsr',
    ]) {
      const fetcher = sent();
      await expect(
        requestTimestamp(signature, url, ROOTS, fetcher as unknown as typeof fetch, true),
      ).rejects.toThrow('sent');
      expect(fetcher).toHaveBeenCalledOnce();
    }
    for (const url of [
      'http://example.com/tsr',
      'http://timestamp.globalsign.com/tsa/r6advanced1',
      'http://freetsa.org/',
      'http://timestamp.digicert.com/?x=1',
      'http://timestamp.digicert.com:8080/',
    ]) {
      const fetcher = sent();
      await expect(
        requestTimestamp(signature, url, ROOTS, fetcher as unknown as typeof fetch, true),
      ).rejects.toThrow('must use HTTPS');
      expect(fetcher, url).not.toHaveBeenCalled();
    }
  });

  it('the web app refuses every http timestamp server before any request', async () => {
    const fetcher = sent();
    await expect(
      requestTimestamp(
        signature,
        'http://timestamp.digicert.com',
        ROOTS,
        fetcher as unknown as typeof fetch,
      ),
    ).rejects.toThrow('must use HTTPS');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("the desktop app's request check lists the same servers", () => {
    const rust = readFileSync(
      resolve(__dirname, '../../../desktop/native/core/src/fetch.rs'),
      'utf8',
    );
    const list = /HTTP_TIMESTAMP_SERVERS: \[&str; \d+\] = \[([\s\S]*?)\];/.exec(rust)?.[1] ?? '';
    expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([
      ...DESKTOP_HTTP_TIMESTAMP_SERVERS,
    ]);
  });
});

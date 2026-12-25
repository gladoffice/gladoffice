// SPDX-License-Identifier: Apache-2.0
import forge from 'node-forge';
import type { DigitalId } from '../../../src/engine/sign';

/** The certificate of an RSA digital ID as a PEM file has it. */
export function certificatePem(id: DigitalId): string {
  if (!('certificate' in id)) throw new Error('not an RSA digital ID');
  return forge.pki.certificateToPem(id.certificate);
}

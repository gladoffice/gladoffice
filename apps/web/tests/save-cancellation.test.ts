// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  EditorNotReadyError,
  SaveRefusedError,
  isPlatformCancellation,
  isSaveRefused,
} from '@gladoffice/platform'
import { captureFailure, captureFailureError } from '../src/protocol'

it('editor cancellation transport retains the request and rehydrates a platform cancellation', () => {
  const error = new DOMException('Cancelled by the reader', 'AbortError')
  const message = captureFailure(error, 'save-request', 'Cancelled by the reader')
  expect(message).toEqual({
    type: 'failed',
    requestId: 'save-request',
    message: 'Cancelled by the reader',
    cancelled: true,
  })
  expect(isPlatformCancellation(captureFailureError(message))).toBe(true)
})
it('ordinary serialization failures retain their message and remain failures', () => {
  const message = captureFailure(new Error('Cannot save'), 'save-request', 'Cannot save')
  expect(message.cancelled).toBeUndefined()
  const error = captureFailureError(message)
  expect(error.message).toBe('Cannot save')
  expect(isPlatformCancellation(error)).toBe(false)
})
it('nonboolean cancellation input cannot downgrade an ordinary serialization failure', () => {
  const error = captureFailureError({
    type: 'failed',
    message: 'Cannot save',
    cancelled: 'yes' as unknown as boolean,
  })
  expect(isPlatformCancellation(error)).toBe(false)
})
it('a refused save crosses the frame as refused', () => {
  const message = captureFailure(new SaveRefusedError('Refused'), 'save-request', 'Refused')
  expect(message).toEqual({
    type: 'failed',
    requestId: 'save-request',
    message: 'Refused',
    saveAs: true,
  })
  const error = captureFailureError(message)
  expect(isSaveRefused(error)).toBe(true)
  expect(error.message).toBe('Refused')
  expect(isSaveRefused(captureFailureError({ type: 'failed', message: 'x' }))).toBe(false)
})
it('an editor still opening its document answers a capture as not ready, without its own text', () => {
  const message = captureFailure(new EditorNotReadyError('Still opening'), 'save-request', 'x')
  expect(message).toEqual({
    type: 'failed',
    requestId: 'save-request',
    message: '',
    notReady: true,
  })
})

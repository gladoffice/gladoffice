// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: framework-free protection dialog contracts shared by Svelte and mount adapters.
import type { DocProtection, WriteProtection } from '@gladoffice/docx-engine'

/** Stable host failure reason; the UI translates it using its current language. */
export const PASSWORD_ENCRYPTION_UNAVAILABLE = 'password-encryption-unavailable'

/** Undefined leaves a setting unchanged; null removes it. */
export interface ProtectDialogResult {
  openPassword?: string | null
  writeProtection?: WriteProtection | null
  protection?: DocProtection | null
  removePersonalInfo?: boolean
}
export const PROTECTION_MODES = ['trackedChanges', 'comments', 'readOnly', 'forms'] as const
export type ProtectionMode = (typeof PROTECTION_MODES)[number]
export const MODE_LABEL_KEYS = {
  trackedChanges: 'appProtectModeTracked',
  comments: 'appProtectModeComments',
  readOnly: 'appProtectModeReadOnly',
  forms: 'appProtectModeForms',
} as const
/** Existing passwords are hash-only; retaining this untypable value keeps them unchanged. */
export const KEEP_PASSWORD = '\u0001'.repeat(8)

export interface ProtectDialogProps {
  encrypted: boolean
  writeProtection: WriteProtection | null
  protection: DocProtection | null
  removePersonalInfo: boolean
  onCancel(): void
  onApply(result: ProtectDialogResult): void | Promise<void>
  canEdit?: boolean
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}

export interface PasswordDialogProps {
  title: string
  body: string
  label: string
  placeholder?: string
  value: string
  error: string
  busy?: boolean
  submitLabel: string
  cancelLabel: string
  onChange(value: string): void
  onSubmit(): void | Promise<void>
  onCancel(): void
  returnFocus?: HTMLElement | null
}

export interface PasswordInputProps {
  value: string
  onChange(value: string): void
  onKeyDown?(event: KeyboardEvent): void
  autoFocus?: boolean
  disabled?: boolean
  maxLength?: number
  invalid?: boolean
  hideReveal?: boolean
  placeholder?: string
}

// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { Lang } from '@gladoffice/i18n'

/** The active UI language. Reading `locale.current` in markup or `$derived` re-renders on change. */
export const locale = $state({ current: 'en' as Lang })

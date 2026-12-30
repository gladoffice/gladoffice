// SPDX-License-Identifier: Apache-2.0
// A deck's slide masters and layouts as a .glad file gives them (gladoffice-file.ts).

/** the layout a layout was copied from (`MasterPage.copyOf`) */
function validCopyOf(v: unknown): boolean {
  const c = v as { id?: unknown; elements?: unknown } | null | undefined
  return (
    typeof c?.id === 'string' &&
    typeof c.elements === 'object' &&
    c.elements !== null &&
    !Array.isArray(c.elements) &&
    Object.values(c.elements).every((id) => typeof id === 'string')
  )
}

/** drops masters that are not well formed, all of them, and a malformed `copyOf` alone */
export function sanitizeMasters(
  raw: Record<string, unknown>,
  validElement: (el: unknown) => boolean,
): void {
  if (raw.masters === undefined) return
  const masters = Array.isArray(raw.masters) ? (raw.masters as unknown[]) : []
  const ok = masters.every((m) => {
    const r = m as Record<string, unknown> | null
    const page = r?.page as Record<string, unknown> | undefined
    return (
      !!r &&
      typeof r.id === 'string' &&
      typeof r.name === 'string' &&
      (r.kind === 'master' || r.kind === 'layout') &&
      (r.layout === undefined || typeof r.layout === 'string') &&
      (r.ownBackground === undefined || typeof r.ownBackground === 'boolean') &&
      (r.hidesMaster === undefined || typeof r.hidesMaster === 'boolean') &&
      !!page &&
      typeof page.id === 'string' &&
      (typeof page.background === 'string' ||
        (typeof page.background === 'object' && page.background !== null)) &&
      Array.isArray(page.elements) &&
      (page.elements as unknown[]).every((el) => validElement(el))
    )
  })
  if (!ok || !masters.length) delete raw.masters
  else
    for (const m of masters as Record<string, unknown>[])
      if (m.copyOf !== undefined && !validCopyOf(m.copyOf)) delete m.copyOf
}

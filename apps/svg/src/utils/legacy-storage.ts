/**
 * The editor was released as "SVG Motion" and stored its browser state under
 * `svgmotion.*` keys. Existing installs must keep their autosave and language
 * choice after the rename to "SVG Editor", so every reader of a renamed key
 * calls this once before its first read.
 */
export function migrateLegacyStorageKey(key: string, legacyKey: string): void {
  try {
    if (localStorage.getItem(key) !== null) return
    const legacyValue = localStorage.getItem(legacyKey)
    if (legacyValue === null) return
    localStorage.setItem(key, legacyValue)
    localStorage.removeItem(legacyKey)
  } catch {
    // A private or read-only storage area simply has nothing to migrate.
  }
}

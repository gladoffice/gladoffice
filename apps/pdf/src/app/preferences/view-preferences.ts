// SPDX-License-Identifier: Apache-2.0
export const VIEW_PREFERENCES_KEY = 'gladoffice-pdf-view-preferences';
export interface ViewPreferences {
  sidebarWidth: number;
  night: boolean;
  ribbonCollapsed: boolean;
  facing: boolean;
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const defaults: ViewPreferences = {
  sidebarWidth: 168,
  night: false,
  ribbonCollapsed: false,
  facing: false,
};

function storageOrNull(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function sidebarBounds(viewport: number): { min: number; max: number } {
  const max = Math.min(
    320,
    Math.max(0, Math.round((Number.isFinite(viewport) ? viewport : 800) * 0.4)),
  );
  return { min: Math.min(120, max), max };
}

export function clampSidebarWidth(width: number, viewport: number): number {
  const { min, max } = sidebarBounds(viewport);
  return Math.min(max, Math.max(min, Number.isFinite(width) ? width : defaults.sidebarWidth));
}

export function loadViewPreferences(
  storage: StorageLike | null = storageOrNull(),
): ViewPreferences {
  try {
    const value: unknown = JSON.parse(storage?.getItem(VIEW_PREFERENCES_KEY) ?? 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...defaults };
    const saved = value as Record<string, unknown>;
    return {
      sidebarWidth:
        typeof saved.sidebarWidth === 'number' && Number.isFinite(saved.sidebarWidth)
          ? clampSidebarWidth(saved.sidebarWidth, 800)
          : defaults.sidebarWidth,
      night: saved.night === true,
      ribbonCollapsed: saved.ribbonCollapsed === true,
      facing: saved.facing === true,
    };
  } catch {
    return { ...defaults };
  }
}

export function saveViewPreferences(
  patch: Partial<ViewPreferences>,
  storage: StorageLike | null = storageOrNull(),
): void {
  try {
    storage?.setItem(
      VIEW_PREFERENCES_KEY,
      JSON.stringify({ ...loadViewPreferences(storage), ...patch }),
    );
  } catch {
    /* Preferences remain usable when browser storage is unavailable. */
  }
}

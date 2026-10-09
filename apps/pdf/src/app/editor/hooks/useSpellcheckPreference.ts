import { useSyncExternalStore } from 'react';
import {
  getSpellcheckPreference,
  subscribeSpellcheck,
  type SpellcheckPreference,
} from '@/engine/text/util/spellcheck';

export function useSpellcheckPreference(): SpellcheckPreference {
  return useSyncExternalStore(
    subscribeSpellcheck,
    getSpellcheckPreference,
    getSpellcheckPreference,
  );
}

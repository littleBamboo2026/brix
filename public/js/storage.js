// Local draft and settings. `store` is injected: localStorage in the browser,
// a Map-backed stub in tests. The token never leaves this store.

import { serialize } from './model.js';

const DRAFT_KEY = 'brix.draft.v1';
const SETTINGS_KEY = 'brix.settings.v1';

export function createStorage(store) {
  const read = (key) => {
    try {
      const raw = store.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      store.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  const drop = (key) => {
    try {
      store.removeItem(key);
    } catch {
      /* storage unavailable: nothing to clean up */
    }
  };

  return {
    saveDraft(build) { return write(DRAFT_KEY, serialize(build)); },
    loadDraft() { return read(DRAFT_KEY); },
    clearDraft() { drop(DRAFT_KEY); },

    saveSettings(settings) { return write(SETTINGS_KEY, settings); },
    loadSettings() { return read(SETTINGS_KEY) || {}; },
    clearToken() {
      const settings = read(SETTINGS_KEY) || {};
      delete settings.token;
      return write(SETTINGS_KEY, settings);
    },
  };
}

import {
  DEFAULT_USER_SETTINGS,
  sanitizeUserSettings,
  type UserSettings,
} from '../../types/settings';
import { createLogger, formatError } from '../../utils/logger';

const logger = createLogger('StorageManager');

const SETTINGS_STORAGE_KEY = 'lazyhand_user_settings';

export interface SettingsStorageAdapter {
  load: () => Promise<Partial<UserSettings> | null>;
  save: (settings: UserSettings) => Promise<void>;
  clear: () => Promise<void>;
}

function createChromeSettingsAdapter(): SettingsStorageAdapter {
  return {
    load: async () => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return null;
      }
      const data = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
      const raw = data[SETTINGS_STORAGE_KEY];
      if (!raw || typeof raw !== 'object') {
        return null;
      }
      return raw as Partial<UserSettings>;
    },
    save: async (settings) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return;
      }
      await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
    },
    clear: async () => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return;
      }
      await chrome.storage.local.remove(SETTINGS_STORAGE_KEY);
    },
  };
}

/**
 * Persists user preferences in chrome.storage.local without storing active hardware state.
 */
export class StorageManager {
  private readonly adapter: SettingsStorageAdapter;
  private cached: UserSettings = sanitizeUserSettings(DEFAULT_USER_SETTINGS);

  constructor(adapter: SettingsStorageAdapter = createChromeSettingsAdapter()) {
    this.adapter = adapter;
  }

  public getCached(): UserSettings {
    return {
      ...this.cached,
      headSensitivity: { ...this.cached.headSensitivity },
    };
  }

  public async load(): Promise<UserSettings> {
    try {
      const raw = await this.adapter.load();
      this.cached = sanitizeUserSettings(raw);
    } catch (error) {
      logger.warn('Failed to load user settings.', formatError(error));
      this.cached = sanitizeUserSettings(DEFAULT_USER_SETTINGS);
    }
    return this.getCached();
  }

  public async update(partial: Partial<UserSettings>): Promise<UserSettings> {
    const merged: UserSettings = sanitizeUserSettings({
      ...this.cached,
      ...partial,
      headSensitivity: {
        ...this.cached.headSensitivity,
        ...(partial.headSensitivity ?? {}),
      },
    });
    this.cached = merged;

    try {
      await this.adapter.save(merged);
    } catch (error) {
      logger.warn('Failed to save user settings.', formatError(error));
    }

    return this.getCached();
  }

  public async reset(): Promise<UserSettings> {
    this.cached = sanitizeUserSettings(DEFAULT_USER_SETTINGS);
    try {
      await this.adapter.clear();
    } catch (error) {
      logger.warn('Failed to clear user settings.', formatError(error));
    }
    return this.getCached();
  }
}

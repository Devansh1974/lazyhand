import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleShortcutCommand } from '../background';
import { StorageManager, type SettingsStorageAdapter } from '../services/storage';
import { isExtensionMessage } from '../types/messages';
import {
  DEFAULT_USER_SETTINGS,
  sanitizeUserSettings,
  type UserSettings,
} from '../types/settings';

function createMemorySettingsAdapter(): SettingsStorageAdapter {
  let saved: Partial<UserSettings> | null = null;
  return {
    load: async () => saved,
    save: async (settings) => {
      saved = settings;
    },
    clear: async () => {
      saved = null;
    },
  };
}

describe('sanitizeUserSettings', () => {
  it('returns defaults for null or invalid input', () => {
    expect(sanitizeUserSettings(null)).toEqual(DEFAULT_USER_SETTINGS);
  });

  it('clamps out-of-range settings safely', () => {
    const sanitized = sanitizeUserSettings({
      lastSelectedMode: 'VOICE',
      scrollDistancePx: 99999,
      scrollSpeed: -5,
      headSensitivity: {
        downThresholdDeg: 100,
        upThresholdDeg: 1,
        neutralToleranceDeg: 0,
        cooldownMs: 50000,
      },
      voiceLanguage: 'en-GB',
      onboardingCompleted: true,
    });

    expect(sanitized.lastSelectedMode).toBe('VOICE');
    expect(sanitized.scrollDistancePx).toBe(2000);
    expect(sanitized.scrollSpeed).toBe(1);
    expect(sanitized.headSensitivity).toEqual({
      downThresholdDeg: 35,
      upThresholdDeg: 5,
      neutralToleranceDeg: 2,
      cooldownMs: 2000,
    });
    expect(sanitized.voiceLanguage).toBe('en-GB');
    expect(sanitized.onboardingCompleted).toBe(true);
  });
});

describe('StorageManager', () => {
  it('loads defaults, persists updates, and resets cleanly', async () => {
    const adapter = createMemorySettingsAdapter();
    const manager = new StorageManager(adapter);

    expect(await manager.load()).toEqual(DEFAULT_USER_SETTINGS);

    const updated = await manager.update({
      lastSelectedMode: 'VOICE',
      scrollDistancePx: 500,
      onboardingCompleted: true,
    });

    expect(updated.lastSelectedMode).toBe('VOICE');
    expect(updated.scrollDistancePx).toBe(500);
    expect(updated.onboardingCompleted).toBe(true);

    // Reload from same adapter simulates extension restart
    const reloaded = await new StorageManager(adapter).load();
    expect(reloaded.lastSelectedMode).toBe('VOICE');
    expect(reloaded.scrollDistancePx).toBe(500);

    const reset = await manager.reset();
    expect(reset).toEqual(DEFAULT_USER_SETTINGS);
  });
});

describe('shortcut commands', () => {
  const originalChrome = globalThis.chrome;

  afterEach(() => {
    globalThis.chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('validates COMMAND_SHORTCUT messages', () => {
    expect(
      isExtensionMessage({
        type: 'COMMAND_SHORTCUT',
        command: 'toggle-pause',
        timestamp: 1000,
      })
    ).toBe(true);

    expect(
      isExtensionMessage({
        type: 'COMMAND_SHORTCUT',
        command: 'unknown-cmd',
        timestamp: 1000,
      })
    ).toBe(false);
  });

  it('forwards valid Chrome commands and ignores unknown ones', async () => {
    const sendMessageMock = vi.fn().mockResolvedValue(undefined);
    globalThis.chrome = {
      runtime: {
        sendMessage: sendMessageMock,
      },
    } as unknown as typeof chrome;

    await handleShortcutCommand('toggle-pause');
    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'COMMAND_SHORTCUT',
        command: 'toggle-pause',
      })
    );

    await handleShortcutCommand('stop-mode');
    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'COMMAND_SHORTCUT',
        command: 'stop-mode',
      })
    );

    await handleShortcutCommand('unrelated');
    expect(sendMessageMock).toHaveBeenCalledTimes(2);
  });
});

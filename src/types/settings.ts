import { DEFAULT_SCROLL_CONFIG, SCROLL_LIMITS, clampNumber } from './actions';
import { DEFAULT_GESTURE_CONFIG } from './calibration';

export type PreferredInputMode = 'HEAD' | 'VOICE';

export interface HeadSensitivitySettings {
  downThresholdDeg: number;
  upThresholdDeg: number;
  neutralToleranceDeg: number;
  cooldownMs: number;
}

export interface UserSettings {
  lastSelectedMode: PreferredInputMode;
  headSensitivity: HeadSensitivitySettings;
  scrollDistancePx: number;
  scrollSpeed: number;
  voiceLanguage: string;
  onboardingCompleted: boolean;
}

export const SUPPORTED_VOICE_LANGUAGES = [
  'en-US',
  'en-GB',
  'en-AU',
  'en-IN',
  'en-CA',
] as const;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  lastSelectedMode: 'HEAD',
  headSensitivity: {
    downThresholdDeg: DEFAULT_GESTURE_CONFIG.downThresholdDeg,
    upThresholdDeg: DEFAULT_GESTURE_CONFIG.upThresholdDeg,
    neutralToleranceDeg: DEFAULT_GESTURE_CONFIG.neutralToleranceDeg,
    cooldownMs: DEFAULT_GESTURE_CONFIG.cooldownMs,
  },
  scrollDistancePx: DEFAULT_SCROLL_CONFIG.distancePx,
  scrollSpeed: DEFAULT_SCROLL_CONFIG.speed,
  voiceLanguage: 'en-US',
  onboardingCompleted: false,
};

export function sanitizeUserSettings(
  raw: Partial<UserSettings> | null | undefined
): UserSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_USER_SETTINGS,
      headSensitivity: { ...DEFAULT_USER_SETTINGS.headSensitivity },
    };
  }

  const lastSelectedMode: PreferredInputMode =
    raw.lastSelectedMode === 'VOICE' ? 'VOICE' : 'HEAD';

  const hs = raw.headSensitivity;
  const headSensitivity: HeadSensitivitySettings = {
    downThresholdDeg:
      typeof hs?.downThresholdDeg === 'number' &&
      Number.isFinite(hs.downThresholdDeg)
        ? clampNumber(hs.downThresholdDeg, 5, 35)
        : DEFAULT_USER_SETTINGS.headSensitivity.downThresholdDeg,
    upThresholdDeg:
      typeof hs?.upThresholdDeg === 'number' &&
      Number.isFinite(hs.upThresholdDeg)
        ? clampNumber(hs.upThresholdDeg, 5, 35)
        : DEFAULT_USER_SETTINGS.headSensitivity.upThresholdDeg,
    neutralToleranceDeg:
      typeof hs?.neutralToleranceDeg === 'number' &&
      Number.isFinite(hs.neutralToleranceDeg)
        ? clampNumber(hs.neutralToleranceDeg, 2, 12)
        : DEFAULT_USER_SETTINGS.headSensitivity.neutralToleranceDeg,
    cooldownMs:
      typeof hs?.cooldownMs === 'number' && Number.isFinite(hs.cooldownMs)
        ? clampNumber(hs.cooldownMs, 200, 2000)
        : DEFAULT_USER_SETTINGS.headSensitivity.cooldownMs,
  };

  const scrollDistancePx =
    typeof raw.scrollDistancePx === 'number' &&
    Number.isFinite(raw.scrollDistancePx)
      ? clampNumber(
          raw.scrollDistancePx,
          SCROLL_LIMITS.minDistancePx,
          SCROLL_LIMITS.maxDistancePx
        )
      : DEFAULT_USER_SETTINGS.scrollDistancePx;

  const scrollSpeed =
    typeof raw.scrollSpeed === 'number' && Number.isFinite(raw.scrollSpeed)
      ? clampNumber(
          raw.scrollSpeed,
          SCROLL_LIMITS.minSpeed,
          SCROLL_LIMITS.maxSpeed
        )
      : DEFAULT_USER_SETTINGS.scrollSpeed;

  const voiceLanguage =
    typeof raw.voiceLanguage === 'string' && raw.voiceLanguage.trim().length > 0
      ? raw.voiceLanguage.trim()
      : DEFAULT_USER_SETTINGS.voiceLanguage;

  const onboardingCompleted = Boolean(raw.onboardingCompleted);

  return {
    lastSelectedMode,
    headSensitivity,
    scrollDistancePx,
    scrollSpeed,
    voiceLanguage,
    onboardingCompleted,
  };
}

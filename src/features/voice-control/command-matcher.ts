import type { VoiceCommandAction } from '../../types/voice';

const COMMAND_DICTIONARY: Record<string, VoiceCommandAction> = {
  'scroll down': 'SCROLL_DOWN',
  'scroll up': 'SCROLL_UP',
  'stop scrolling': 'STOP_SCROLLING',
  'go to top': 'SCROLL_TOP',
  'go to bottom': 'SCROLL_BOTTOM',
  'scroll faster': 'INCREASE_SCROLL_SPEED',
  'scroll slower': 'DECREASE_SCROLL_SPEED',
  'pause lazyhand': 'PAUSE',
  'pause lazy hand': 'PAUSE',
  'resume lazyhand': 'RESUME',
  'resume lazy hand': 'RESUME',
};

/**
 * Normalizes raw speech-to-text transcripts for exact command lookup.
 */
export function normalizeTranscript(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,!?;:'"()\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a normalized final speech transcript against the predefined English command dictionary.
 * Returns null for unrelated or partial phrases.
 */
export function matchVoiceCommand(rawTranscript: string): VoiceCommandAction | null {
  if (typeof rawTranscript !== 'string') {
    return null;
  }
  const normalized = normalizeTranscript(rawTranscript);
  if (!normalized) {
    return null;
  }
  return COMMAND_DICTIONARY[normalized] ?? null;
}

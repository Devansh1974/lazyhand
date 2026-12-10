import type { VoiceCommandAction } from '../../types/voice';

const COMMAND_DICTIONARY: Record<string, VoiceCommandAction> = {
  // Scrolling
  'scroll down': 'SCROLL_DOWN',
  'scroll up': 'SCROLL_UP',
  'stop scrolling': 'STOP_SCROLLING',
  'go to top': 'SCROLL_TOP',
  'go to bottom': 'SCROLL_BOTTOM',
  'scroll faster': 'INCREASE_SCROLL_SPEED',
  'scroll slower': 'DECREASE_SCROLL_SPEED',
  // Mode control
  'pause lazyhand': 'PAUSE',
  'pause lazy hand': 'PAUSE',
  'resume lazyhand': 'RESUME',
  'resume lazy hand': 'RESUME',
  // Video & media controls
  'play video': 'VIDEO_PLAY',
  'pause video': 'VIDEO_PAUSE',
  mute: 'VIDEO_MUTE',
  unmute: 'VIDEO_UNMUTE',
  'skip forward': 'VIDEO_SKIP_FORWARD',
  rewind: 'VIDEO_REWIND',
  fullscreen: 'VIDEO_FULLSCREEN',
  'full screen': 'VIDEO_FULLSCREEN',
  'next video': 'VIDEO_NEXT',
  // Browser navigation & tabs
  'go back': 'NAV_BACK',
  'go forward': 'NAV_FORWARD',
  'refresh page': 'NAV_REFRESH',
  'next tab': 'TAB_NEXT',
  'previous tab': 'TAB_PREV',
  'close tab': 'TAB_CLOSE',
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

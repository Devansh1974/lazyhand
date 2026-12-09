export type VoiceCommandAction =
  | 'SCROLL_DOWN'
  | 'SCROLL_UP'
  | 'STOP_SCROLLING'
  | 'SCROLL_TOP'
  | 'SCROLL_BOTTOM'
  | 'INCREASE_SCROLL_SPEED'
  | 'DECREASE_SCROLL_SPEED'
  | 'PAUSE'
  | 'RESUME';

export type MicrophoneStatus =
  | 'idle'
  | 'requesting'
  | 'ready'
  | 'listening'
  | 'denied'
  | 'unavailable'
  | 'disconnected'
  | 'error';

export interface VoiceCommandEvent {
  command: VoiceCommandAction;
  transcript: string;
  confidence: number;
  timestamp: number;
}

export interface VoiceFeedback {
  micStatus: MicrophoneStatus;
  isListening: boolean;
  lastFinalPhrase: string;
  matchedCommand: VoiceCommandAction | null;
  error: string | null;
}

import { MicrophoneManager } from '../../services/microphone';
import type {
  MicrophoneStatus,
  VoiceCommandEvent,
  VoiceFeedback,
} from '../../types/voice';
import { createLogger, formatError } from '../../utils/logger';
import { matchVoiceCommand, normalizeTranscript } from './command-matcher';

const logger = createLogger('VoiceRecognitionEngine');

export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof globalThis === 'undefined') {
    return null;
  }
  const win = globalThis as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface VoiceEngineStartOptions {
  lang?: string;
  onCommand?: (event: VoiceCommandEvent) => void;
  onFeedback?: (feedback: VoiceFeedback) => void;
}

const MAX_CONSECUTIVE_RESTARTS = 5;
const RESTART_DELAY_MS = 250;

const FATAL_SPEECH_ERRORS = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
]);

/**
 * Manages Web Speech API recognition lifecycle, final-result deduplication,
 * command matching, and controlled restart without infinite loops.
 */
export class VoiceRecognitionEngine {
  private readonly microphoneManager = new MicrophoneManager();
  private readonly createRecognition: () => SpeechRecognitionLike | null;

  private recognition: SpeechRecognitionLike | null = null;
  private shouldRun = false;
  private isStarting = false;
  private isListening = false;
  private fatalError = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private consecutiveRestarts = 0;
  private processedIndices = new Set<number>();

  private lastFinalPhrase = '';
  private matchedCommand: VoiceCommandEvent['command'] | null = null;
  private lastError: string | null = null;

  private startOptions: VoiceEngineStartOptions | null = null;

  constructor(
    createRecognition: () => SpeechRecognitionLike | null = () => {
      const Ctor = getSpeechRecognitionConstructor();
      return Ctor ? new Ctor() : null;
    }
  ) {
    this.createRecognition = createRecognition;
  }

  public isActive(): boolean {
    return this.shouldRun;
  }

  public getMicStatus(): MicrophoneStatus {
    return this.microphoneManager.getStatus();
  }

  private emitFeedback(): void {
    this.startOptions?.onFeedback?.({
      micStatus: this.microphoneManager.getStatus(),
      isListening: this.isListening,
      lastFinalPhrase: this.lastFinalPhrase,
      matchedCommand: this.matchedCommand,
      error: this.lastError,
    });
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private detachRecognition(): void {
    if (!this.recognition) {
      return;
    }
    this.recognition.onstart = null;
    this.recognition.onresult = null;
    this.recognition.onerror = null;
    this.recognition.onend = null;
    try {
      this.recognition.abort();
    } catch {
      // Ignore abort errors during cleanup
    }
    this.recognition = null;
  }

  public async start(options: VoiceEngineStartOptions = {}): Promise<boolean> {
    if (this.shouldRun || this.isStarting) {
      logger.warn('Duplicate voice recognition start prevented.');
      return false;
    }

    const testInstance = this.createRecognition();
    if (!testInstance) {
      this.lastError =
        'Web Speech API (SpeechRecognition) is not supported in this browser.';
      this.startOptions = options;
      this.emitFeedback();
      return false;
    }

    this.isStarting = true;
    this.startOptions = options;
    this.lastError = null;
    this.lastFinalPhrase = '';
    this.matchedCommand = null;
    this.fatalError = false;
    this.consecutiveRestarts = 0;
    this.emitFeedback();

    try {
      const micResult = await this.microphoneManager.requestAccess();
      if (!micResult.ok) {
        this.lastError = micResult.error ?? 'Microphone access failed.';
        this.emitFeedback();
        return false;
      }

      // Guard if stop() was called while awaiting permission
      if (!this.isStarting) {
        this.microphoneManager.release();
        return false;
      }

      this.shouldRun = true;
      this.startRecognitionSession(testInstance, options.lang ?? 'en-US');
      return true;
    } catch (error) {
      this.lastError = formatError(error);
      await this.stop();
      return false;
    } finally {
      this.isStarting = false;
    }
  }

  private startRecognitionSession(
    instance: SpeechRecognitionLike,
    lang: string
  ): void {
    this.processedIndices.clear();
    instance.lang = lang;
    instance.continuous = true;
    instance.interimResults = true;
    instance.maxAlternatives = 1;

    instance.onstart = () => {
      this.isListening = true;
      this.microphoneManager.setStatus('listening');
      this.consecutiveRestarts = 0;
      this.emitFeedback();
    };

    instance.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result || !result.isFinal) {
          continue;
        }
        if (this.processedIndices.has(i)) {
          continue;
        }
        this.processedIndices.add(i);

        const alternative = result[0];
        if (!alternative) {
          continue;
        }

        const normalized = normalizeTranscript(alternative.transcript);
        this.lastFinalPhrase = normalized;
        const command = matchVoiceCommand(normalized);
        this.matchedCommand = command;

        if (command) {
          this.startOptions?.onCommand?.({
            command,
            transcript: normalized,
            confidence: alternative.confidence ?? 0,
            timestamp: Date.now(),
          });
        }

        this.emitFeedback();
      }
    };

    instance.onerror = (event) => {
      const code = event.error;
      if (FATAL_SPEECH_ERRORS.has(code)) {
        this.fatalError = true;
        this.shouldRun = false;
        this.isListening = false;
        this.microphoneManager.setStatus(
          code === 'not-allowed' || code === 'service-not-allowed'
            ? 'denied'
            : 'error'
        );
        this.lastError =
          code === 'not-allowed' || code === 'service-not-allowed'
            ? 'Speech recognition permission denied.'
            : 'Microphone audio capture failed.';
        logger.error(`Fatal speech recognition error: ${code}`);
        this.emitFeedback();
        return;
      }

      if (code === 'network') {
        this.lastError =
          'Speech recognition network error. Chrome Web Speech API requires internet access.';
      } else if (code === 'no-speech') {
        // Normal silence timeout; do not treat as an error message
        return;
      } else if (code !== 'aborted') {
        this.lastError = `Speech recognition error: ${code}`;
      }
      this.emitFeedback();
    };

    instance.onend = () => {
      this.isListening = false;
      this.processedIndices.clear();

      if (!this.shouldRun || this.fatalError) {
        this.detachRecognition();
        if (!this.fatalError) {
          this.microphoneManager.release();
        }
        this.emitFeedback();
        return;
      }

      this.consecutiveRestarts += 1;
      if (this.consecutiveRestarts > MAX_CONSECUTIVE_RESTARTS) {
        this.shouldRun = false;
        this.lastError =
          'Speech recognition disconnected repeatedly and was stopped.';
        this.detachRecognition();
        this.microphoneManager.release();
        this.emitFeedback();
        return;
      }

      this.microphoneManager.setStatus('disconnected');
      this.emitFeedback();

      this.clearRestartTimer();
      this.restartTimer = setTimeout(() => {
        if (!this.shouldRun || this.fatalError) {
          return;
        }
        const nextInstance = this.createRecognition();
        if (!nextInstance) {
          this.shouldRun = false;
          this.microphoneManager.release();
          this.emitFeedback();
          return;
        }
        this.detachRecognition();
        this.startRecognitionSession(nextInstance, lang);
      }, RESTART_DELAY_MS);
    };

    this.recognition = instance;
    instance.start();
  }

  public async stop(): Promise<void> {
    this.shouldRun = false;
    this.isStarting = false;
    this.isListening = false;
    this.clearRestartTimer();
    this.detachRecognition();
    this.processedIndices.clear();
    this.microphoneManager.release();
    this.emitFeedback();
    logger.info('VoiceRecognitionEngine stopped.');
  }
}

import type { MicrophoneStatus } from '../../types/voice';
import { createLogger, formatError } from '../../utils/logger';

const logger = createLogger('MicrophoneManager');

export interface MicrophoneAccessResult {
  ok: boolean;
  status: MicrophoneStatus;
  error?: string;
}

export function mapMicrophoneError(error: unknown): {
  status: MicrophoneStatus;
  message: string;
} {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return {
          status: 'denied',
          message:
            'Microphone permission denied. Allow microphone access in Chrome settings and try again.',
        };
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return {
          status: 'unavailable',
          message: 'No microphone detected. Connect a microphone and try again.',
        };
      case 'NotReadableError':
      case 'TrackStartError':
        return {
          status: 'error',
          message:
            'Microphone is in use by another application or could not be accessed.',
        };
      default:
        return {
          status: 'error',
          message: `Microphone error (${error.name}): ${error.message}`,
        };
    }
  }

  return {
    status: 'error',
    message: formatError(error),
  };
}

/**
 * Verifies microphone permission/availability without retaining raw audio streams.
 */
export class MicrophoneManager {
  private status: MicrophoneStatus = 'idle';
  private activeStream: MediaStream | null = null;

  public getStatus(): MicrophoneStatus {
    return this.status;
  }

  public setStatus(status: MicrophoneStatus): void {
    this.status = status;
  }

  public async requestAccess(): Promise<MicrophoneAccessResult> {
    if (this.status === 'requesting') {
      return {
        ok: false,
        status: this.status,
        error: 'Microphone permission request already in progress.',
      };
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      this.status = 'unavailable';
      return {
        ok: false,
        status: this.status,
        error: 'Microphone API (getUserMedia) is not available in this context.',
      };
    }

    this.status = 'requesting';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((track) => track.stop());
        this.status = 'unavailable';
        return {
          ok: false,
          status: this.status,
          error: 'No audio input track returned by microphone.',
        };
      }

      // Immediately release the verification stream; Web Speech API manages its own capture
      // and LazyHand must not retain raw audio streams.
      stream.getTracks().forEach((track) => track.stop());
      this.activeStream = null;
      this.status = 'ready';
      logger.info('Microphone access verified and verification stream released.');

      return {
        ok: true,
        status: this.status,
      };
    } catch (error) {
      this.release();
      const mapped = mapMicrophoneError(error);
      this.status = mapped.status;
      logger.error('Microphone access failed.', mapped.message);
      return {
        ok: false,
        status: this.status,
        error: mapped.message,
      };
    }
  }

  public release(): void {
    if (this.activeStream) {
      for (const track of this.activeStream.getTracks()) {
        track.stop();
      }
      this.activeStream = null;
    }
    this.status = 'idle';
    logger.info('Microphone resources released.');
  }
}

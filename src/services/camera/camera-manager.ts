import { createLogger, formatError } from '../../utils/logger';

const logger = createLogger('CameraManager');

export type CameraStatus =
  | 'idle'
  | 'starting'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'disconnected'
  | 'error';

export interface CameraStartOptions {
  videoElement: HTMLVideoElement;
  onUnexpectedStop?: (reason: string) => void;
}

export interface CameraStartResult {
  ok: boolean;
  status: CameraStatus;
  error?: string;
}

const DEFAULT_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 30, max: 30 },
  facingMode: 'user',
};

export function mapCameraError(error: unknown): {
  status: CameraStatus;
  message: string;
} {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return {
          status: 'denied',
          message:
            'Camera permission denied. Allow webcam access in Chrome settings and try again.',
        };
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return {
          status: 'unavailable',
          message: 'No webcam detected. Connect a camera and try again.',
        };
      case 'NotReadableError':
      case 'TrackStartError':
        return {
          status: 'error',
          message:
            'Webcam is in use by another application or could not be read.',
        };
      case 'OverconstrainedError':
        return {
          status: 'error',
          message: 'Webcam does not support the requested video constraints.',
        };
      default:
        return {
          status: 'error',
          message: `Camera error (${error.name}): ${error.message}`,
        };
    }
  }

  return {
    status: 'error',
    message: formatError(error),
  };
}

/**
 * Manages webcam permission, stream lifecycle, and hardware cleanup.
 */
export class CameraManager {
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private status: CameraStatus = 'idle';
  private trackEndedCleanup: (() => void) | null = null;

  public getStatus(): CameraStatus {
    return this.status;
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.videoElement;
  }

  public isStreamReady(): boolean {
    if (this.status !== 'active' || !this.stream || !this.videoElement) {
      return false;
    }
    const videoTracks = this.stream.getVideoTracks();
    const hasLiveTrack = videoTracks.some(
      (track) => track.readyState === 'live'
    );
    const minReadyState =
      typeof HTMLMediaElement !== 'undefined'
        ? HTMLMediaElement.HAVE_CURRENT_DATA
        : 2;
    return (
      hasLiveTrack &&
      this.videoElement.readyState >= minReadyState &&
      this.videoElement.videoWidth > 0 &&
      this.videoElement.videoHeight > 0
    );
  }

  public async start(options: CameraStartOptions): Promise<CameraStartResult> {
    if (this.status === 'starting' || this.status === 'active') {
      logger.warn('Duplicate camera initialization prevented.');
      return {
        ok: false,
        status: this.status,
        error: 'Camera is already active or starting.',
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
        error: 'Webcam API (getUserMedia) is not available in this context.',
      };
    }

    this.status = 'starting';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: DEFAULT_VIDEO_CONSTRAINTS,
        audio: false,
      });

      const videoTracks = stream.getVideoTracks();
      if (videoTracks.length === 0) {
        stream.getTracks().forEach((track) => track.stop());
        this.status = 'unavailable';
        return {
          ok: false,
          status: this.status,
          error: 'No video track returned by webcam.',
        };
      }

      const primaryTrack = videoTracks[0];
      const handleTrackEnded = (): void => {
        logger.warn('Webcam track ended unexpectedly.');
        void this.stop('disconnected');
        options.onUnexpectedStop?.('Webcam disconnected.');
      };

      primaryTrack.addEventListener('ended', handleTrackEnded);
      this.trackEndedCleanup = () => {
        primaryTrack.removeEventListener('ended', handleTrackEnded);
      };

      const video = options.videoElement;
      video.srcObject = stream;
      video.playsInline = true;
      video.muted = true;
      await video.play();

      this.stream = stream;
      this.videoElement = video;
      this.status = 'active';
      logger.info('Camera stream started.');

      return {
        ok: true,
        status: this.status,
      };
    } catch (error) {
      await this.stop();
      const mapped = mapCameraError(error);
      this.status = mapped.status;
      logger.error('Failed to start camera.', mapped.message);
      return {
        ok: false,
        status: this.status,
        error: mapped.message,
      };
    }
  }

  public async stop(nextStatus: CameraStatus = 'idle'): Promise<void> {
    if (this.trackEndedCleanup) {
      this.trackEndedCleanup();
      this.trackEndedCleanup = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.srcObject = null;
      this.videoElement = null;
    }

    this.status = nextStatus;
    logger.info(`Camera stopped (status: ${nextStatus}).`);
  }
}

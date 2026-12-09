import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import {
  CameraManager,
  type CameraStatus,
} from '../../services/camera/camera-manager';
import { createLogger, formatError } from '../../utils/logger';
import {
  estimateHeadPoseFromLandmarks,
  extractHeadPoseFromMatrix,
  type HeadPose,
} from './head-pose';

const logger = createLogger('HeadTracker');

export interface HeadTrackingTelemetry {
  faceDetected: boolean;
  pose: HeadPose | null;
  landmarkCount: number;
  hasTransformationMatrix: boolean;
  fps: number;
  cameraStatus: CameraStatus;
  timestamp: number;
}

export interface HeadTrackerStartOptions {
  videoElement: HTMLVideoElement;
  onTelemetry: (telemetry: HeadTrackingTelemetry) => void;
  onError?: (message: string) => void;
}

const TARGET_INTERVAL_MS = 33; // ~30 FPS cap to limit CPU usage

function resolveExtensionAssetUrl(relativePath: string): string {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(relativePath);
  }
  return `/${relativePath}`;
}

/**
 * Coordinates webcam capture and MediaPipe Face Landmarker inference
 * to emit real-time head orientation telemetry.
 */
export class HeadTracker {
  private readonly cameraManager = new CameraManager();
  private faceLandmarker: FaceLandmarker | null = null;
  private rafId: number | null = null;
  private isRunning = false;
  private isStarting = false;
  private lastVideoTime = -1;
  private lastInferenceTime = 0;
  private lastMonotonicTimestamp = 0;
  private fpsFrameCount = 0;
  private fpsWindowStart = 0;
  private currentFps = 0;

  public isActive(): boolean {
    return this.isRunning;
  }

  public getCameraStatus(): CameraStatus {
    return this.cameraManager.getStatus();
  }

  private async createFaceLandmarker(): Promise<FaceLandmarker> {
    const wasmPath = resolveExtensionAssetUrl('mediapipe/wasm');
    const modelPath = resolveExtensionAssetUrl(
      'mediapipe/models/face_landmarker.task'
    );

    const vision = await FilesetResolver.forVisionTasks(wasmPath);

    try {
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: true,
      });
    } catch (gpuError) {
      logger.warn(
        'GPU delegate initialization failed; falling back to CPU.',
        formatError(gpuError)
      );
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: true,
      });
    }
  }

  public async start(options: HeadTrackerStartOptions): Promise<boolean> {
    if (this.isRunning || this.isStarting) {
      logger.warn('HeadTracker is already running or starting.');
      return false;
    }

    this.isStarting = true;

    try {
      const cameraResult = await this.cameraManager.start({
        videoElement: options.videoElement,
        onUnexpectedStop: (reason) => {
          void this.stop();
          options.onError?.(reason);
        },
      });

      if (!cameraResult.ok) {
        options.onError?.(cameraResult.error ?? 'Failed to start camera.');
        return false;
      }

      if (!this.faceLandmarker) {
        this.faceLandmarker = await this.createFaceLandmarker();
        logger.info('MediaPipe FaceLandmarker initialized.');
      }

      // Guard in case stop() was called while model was loading
      if (!this.isStarting) {
        await this.stop();
        return false;
      }

      this.isRunning = true;
      this.lastVideoTime = -1;
      this.lastInferenceTime = 0;
      this.fpsFrameCount = 0;
      this.fpsWindowStart = performance.now();
      this.currentFps = 0;

      const processLoop = (): void => {
        if (!this.isRunning || !this.faceLandmarker) {
          return;
        }

        const now = performance.now();
        const video = this.cameraManager.getVideoElement();

        if (
          video &&
          this.cameraManager.isStreamReady() &&
          now - this.lastInferenceTime >= TARGET_INTERVAL_MS &&
          video.currentTime !== this.lastVideoTime
        ) {
          this.lastVideoTime = video.currentTime;
          this.lastInferenceTime = now;

          // MediaPipe detectForVideo requires strictly increasing integer/ms timestamps
          const timestampMs = Math.max(
            this.lastMonotonicTimestamp + 1,
            Math.round(now)
          );
          this.lastMonotonicTimestamp = timestampMs;

          try {
            const result = this.faceLandmarker.detectForVideo(
              video,
              timestampMs
            );

            this.fpsFrameCount += 1;
            const elapsed = now - this.fpsWindowStart;
            if (elapsed >= 1000) {
              this.currentFps = Math.round(
                (this.fpsFrameCount * 1000) / elapsed
              );
              this.fpsFrameCount = 0;
              this.fpsWindowStart = now;
            }

            const landmarks = result.faceLandmarks?.[0];
            const matrix = result.facialTransformationMatrixes?.[0];
            const faceDetected = Boolean(landmarks && landmarks.length > 0);

            const pose = faceDetected
              ? (extractHeadPoseFromMatrix(matrix) ??
                estimateHeadPoseFromLandmarks(landmarks))
              : null;

            options.onTelemetry({
              faceDetected,
              pose,
              landmarkCount: landmarks?.length ?? 0,
              hasTransformationMatrix: Boolean(matrix),
              fps: this.currentFps,
              cameraStatus: this.cameraManager.getStatus(),
              timestamp: Date.now(),
            });
          } catch (inferenceError) {
            logger.error(
              'FaceLandmarker inference error.',
              formatError(inferenceError)
            );
          }
        }

        if (this.isRunning) {
          this.rafId = window.requestAnimationFrame(processLoop);
        }
      };

      this.rafId = window.requestAnimationFrame(processLoop);
      return true;
    } catch (error) {
      const message = formatError(error);
      logger.error('Failed to start HeadTracker.', message);
      await this.stop();
      options.onError?.(message);
      return false;
    } finally {
      this.isStarting = false;
    }
  }

  public async stop(): Promise<void> {
    this.isStarting = false;
    this.isRunning = false;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.faceLandmarker) {
      this.faceLandmarker.close();
      this.faceLandmarker = null;
      logger.info('MediaPipe FaceLandmarker disposed.');
    }

    await this.cameraManager.stop();
    this.currentFps = 0;
  }
}

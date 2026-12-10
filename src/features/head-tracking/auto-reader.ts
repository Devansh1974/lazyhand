export interface AutoReaderOptions {
  /** Minimum downward deltaPitch (deg) to start slow continuous reading scroll. */
  minReadingTiltDeg?: number;
  /** Maximum downward deltaPitch (deg) before handing over to normal nod threshold. */
  maxReadingTiltDeg?: number;
  /** Interval in ms between continuous slow scroll steps. */
  intervalMs?: number;
  onScrollStep: () => void;
}

/**
 * Continuous slow-scroll reading mode triggered by holding a gentle downward tilt.
 */
export class AutoReaderController {
  private readonly minTiltDeg: number;
  private readonly maxTiltDeg: number;
  private readonly intervalMs: number;
  private readonly onScrollStep: () => void;

  private enabled = false;
  private lastStepTime = -Infinity;

  constructor(options: AutoReaderOptions) {
    this.minTiltDeg = options.minReadingTiltDeg ?? 5;
    this.maxTiltDeg = options.maxReadingTiltDeg ?? 11;
    this.intervalMs = options.intervalMs ?? 500;
    this.onScrollStep = options.onScrollStep;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.lastStepTime = -Infinity;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public processDeltaPitch(
    deltaPitch: number,
    faceDetected: boolean,
    timestamp: number
  ): boolean {
    if (!this.enabled || !faceDetected) {
      return false;
    }

    if (deltaPitch >= this.minTiltDeg && deltaPitch < this.maxTiltDeg) {
      if (timestamp - this.lastStepTime >= this.intervalMs) {
        this.lastStepTime = timestamp;
        this.onScrollStep();
        return true;
      }
    }

    return false;
  }
}

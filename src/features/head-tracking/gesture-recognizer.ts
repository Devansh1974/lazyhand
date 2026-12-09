import { clampNumber } from '../../types/actions';
import {
  DEFAULT_CALIBRATION_PROFILE,
  DEFAULT_GESTURE_CONFIG,
  type CalibrationProfile,
  type GestureConfig,
  type GestureEvent,
  type GestureState,
} from '../../types/calibration';
import type { HeadPose } from './head-pose';

/**
 * Converts continuous head-pose telemetry into discrete, non-repeating
 * nod gestures using EMA smoothing, hysteresis, cooldown, and face-loss pause.
 */
export class GestureRecognizer {
  private profile: CalibrationProfile;
  private config: GestureConfig;
  private state: GestureState = 'NEUTRAL';
  private smoothedPitch: number | null = null;
  private smoothedYaw: number | null = null;
  private smoothedRoll: number | null = null;
  private lastDeltaPitch = 0;
  private lastTriggerTime = -Infinity;
  private faceLostSince: number | null = null;

  constructor(
    profile: CalibrationProfile = DEFAULT_CALIBRATION_PROFILE,
    config: Partial<GestureConfig> = {}
  ) {
    this.profile = { ...profile };
    this.config = { ...DEFAULT_GESTURE_CONFIG, ...config };
  }

  public getState(): GestureState {
    return this.state;
  }

  public getLastDeltaPitch(): number {
    return this.lastDeltaPitch;
  }

  public updateProfile(profile: CalibrationProfile): void {
    this.profile = { ...profile };
    this.config = {
      ...this.config,
      downThresholdDeg: profile.downThresholdDeg,
      upThresholdDeg: profile.upThresholdDeg,
    };
  }

  public updateConfig(partial: Partial<GestureConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  public reset(): void {
    this.state = 'NEUTRAL';
    this.smoothedPitch = null;
    this.smoothedYaw = null;
    this.smoothedRoll = null;
    this.lastDeltaPitch = 0;
    this.lastTriggerTime = -Infinity;
    this.faceLostSince = null;
  }

  public processFrame(
    pose: HeadPose | null,
    timestamp: number
  ): GestureEvent | null {
    if (!pose) {
      if (this.faceLostSince === null) {
        this.faceLostSince = timestamp;
      }

      if (
        this.state !== 'PAUSED_FACE_LOST' &&
        timestamp - this.faceLostSince >= this.config.faceLossTimeoutMs
      ) {
        this.state = 'PAUSED_FACE_LOST';
        this.smoothedPitch = null;
        this.smoothedYaw = null;
        this.smoothedRoll = null;
        return {
          type: 'FACE_LOST',
          deltaPitch: this.lastDeltaPitch,
          smoothedPitch: this.profile.neutralPitch,
          timestamp,
        };
      }
      return null;
    }

    this.faceLostSince = null;

    const alpha = clampNumber(this.config.smoothingAlpha, 0.05, 1);
    this.smoothedPitch =
      this.smoothedPitch === null
        ? pose.pitch
        : alpha * pose.pitch + (1 - alpha) * this.smoothedPitch;
    this.smoothedYaw =
      this.smoothedYaw === null
        ? pose.yaw
        : alpha * pose.yaw + (1 - alpha) * this.smoothedYaw;
    this.smoothedRoll =
      this.smoothedRoll === null
        ? pose.roll
        : alpha * pose.roll + (1 - alpha) * this.smoothedRoll;

    const deltaPitch =
      Math.round((this.smoothedPitch - this.profile.neutralPitch) * 100) / 100;
    this.lastDeltaPitch = deltaPitch;

    const withinNeutralBand =
      Math.abs(deltaPitch) <= this.config.neutralToleranceDeg;

    if (this.state === 'PAUSED_FACE_LOST') {
      if (withinNeutralBand) {
        this.state = 'NEUTRAL';
        return {
          type: 'REARMED',
          deltaPitch,
          smoothedPitch: this.smoothedPitch,
          timestamp,
        };
      }
      return null;
    }

    if (this.state === 'TRIGGERED_DOWN' || this.state === 'TRIGGERED_UP') {
      if (withinNeutralBand) {
        this.state = 'NEUTRAL';
        return {
          type: 'REARMED',
          deltaPitch,
          smoothedPitch: this.smoothedPitch,
          timestamp,
        };
      }
      return null;
    }

    // Suppress nod triggers when head is turned or tilted significantly away from neutral
    const deltaYaw = Math.abs(this.smoothedYaw - this.profile.neutralYaw);
    const deltaRoll = Math.abs(this.smoothedRoll - this.profile.neutralRoll);
    if (
      deltaYaw > this.config.maxYawDeviationDeg ||
      deltaRoll > this.config.maxRollDeviationDeg
    ) {
      return null;
    }

    if (timestamp - this.lastTriggerTime < this.config.cooldownMs) {
      return null;
    }

    if (deltaPitch >= this.config.downThresholdDeg) {
      this.state = 'TRIGGERED_DOWN';
      this.lastTriggerTime = timestamp;
      return {
        type: 'NOD_DOWN',
        deltaPitch,
        smoothedPitch: this.smoothedPitch,
        timestamp,
      };
    }

    if (deltaPitch <= -this.config.upThresholdDeg) {
      this.state = 'TRIGGERED_UP';
      this.lastTriggerTime = timestamp;
      return {
        type: 'NOD_UP',
        deltaPitch,
        smoothedPitch: this.smoothedPitch,
        timestamp,
      };
    }

    return null;
  }
}

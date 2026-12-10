export interface CalibrationProfile {
  /** Neutral pitch in degrees when looking straight ahead. */
  neutralPitch: number;
  /** Neutral yaw in degrees when looking straight ahead. */
  neutralYaw: number;
  /** Neutral roll in degrees when looking straight ahead. */
  neutralRoll: number;
  /** Magnitude in degrees above neutral required to trigger nod-down. */
  downThresholdDeg: number;
  /** Magnitude in degrees above neutral required to trigger nod-up. */
  upThresholdDeg: number;
  /** Timestamp when calibration was completed (0 if default). */
  calibratedAt: number;
}

export interface GestureConfig {
  /** Positive pitch delta (deg) to trigger nod down. */
  downThresholdDeg: number;
  /** Positive magnitude of negative pitch delta (deg) to trigger nod up. */
  upThresholdDeg: number;
  /** Pitch delta band (deg) around neutral to re-arm gestures. */
  neutralToleranceDeg: number;
  /** Minimum milliseconds between consecutive gesture triggers. */
  cooldownMs: number;
  /** Exponential moving average factor (0..1]; higher = less smoothing. */
  smoothingAlpha: number;
  /** Milliseconds without a face before transitioning to PAUSED_FACE_LOST. */
  faceLossTimeoutMs: number;
  /** Max yaw deviation (deg) from neutral before suppressing nod gestures. */
  maxYawDeviationDeg: number;
  /** Max roll deviation (deg) from neutral before suppressing nod gestures. */
  maxRollDeviationDeg: number;
  /** Enable head roll tilt left/right for video rewind/skip. */
  enableHeadTiltMedia: boolean;
  /** Roll magnitude (deg) required to trigger tilt left/right media actions. */
  tiltThresholdDeg: number;
}

export type GestureEventType =
  | 'NOD_DOWN'
  | 'NOD_UP'
  | 'TILT_LEFT'
  | 'TILT_RIGHT'
  | 'FACE_LOST'
  | 'REARMED';

export type GestureState =
  | 'NEUTRAL'
  | 'TRIGGERED_DOWN'
  | 'TRIGGERED_UP'
  | 'TRIGGERED_TILT_LEFT'
  | 'TRIGGERED_TILT_RIGHT'
  | 'PAUSED_FACE_LOST';

export interface GestureEvent {
  type: GestureEventType;
  deltaPitch: number;
  smoothedPitch: number;
  timestamp: number;
}

export const DEFAULT_CALIBRATION_PROFILE: CalibrationProfile = {
  neutralPitch: 0,
  neutralYaw: 0,
  neutralRoll: 0,
  downThresholdDeg: 12,
  upThresholdDeg: 10,
  calibratedAt: 0,
};

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  downThresholdDeg: 12,
  upThresholdDeg: 10,
  neutralToleranceDeg: 4,
  cooldownMs: 700,
  smoothingAlpha: 0.35,
  faceLossTimeoutMs: 400,
  maxYawDeviationDeg: 25,
  maxRollDeviationDeg: 25,
  enableHeadTiltMedia: false,
  tiltThresholdDeg: 20,
};

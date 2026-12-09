import type { Matrix, NormalizedLandmark } from '@mediapipe/tasks-vision';

export interface HeadPose {
  /** Up/down rotation in degrees. Positive = nod down, negative = nod up. */
  pitch: number;
  /** Left/right rotation in degrees. */
  yaw: number;
  /** Side-to-side tilt in degrees. */
  roll: number;
  /** Source of the pose calculation. */
  source: 'matrix' | 'landmarks';
}

const RAD_TO_DEG = 180 / Math.PI;

function roundDegrees(radians: number): number {
  const degrees = radians * RAD_TO_DEG;
  const rounded = Math.round(degrees * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Extracts normalized Euler angles (pitch, yaw, roll in degrees) from a
 * MediaPipe 4x4 column-major facial transformation matrix.
 *
 * MediaPipe Face Landmarker coordinate convention:
 * - Matrix data is stored in column-major order (OpenGL/Eigen convention):
 *   col 0: [d[0], d[1], d[2], d[3]]
 *   col 1: [d[4], d[5], d[6], d[7]]
 *   col 2: [d[8], d[9], d[10], d[11]]
 *   col 3: [d[12], d[13], d[14], d[15]] (translation)
 * - +X points to the user's left (viewer's right in unmirrored frame)
 * - +Y points up (toward top of head)
 * - +Z points out of the face toward the camera
 *
 * Decomposes R = Rz(roll) * Ry(yaw) * Rx(pitch):
 * - Pitch > 0 when nodding down, < 0 when nodding up.
 */
export function extractHeadPoseFromMatrix(
  matrix: Pick<Matrix, 'rows' | 'columns' | 'data'> | undefined
): HeadPose | null {
  if (
    !matrix ||
    matrix.rows !== 4 ||
    matrix.columns !== 4 ||
    !Array.isArray(matrix.data) ||
    matrix.data.length < 16
  ) {
    return null;
  }

  const d = matrix.data;
  // Column-major 3x3 rotation submatrix extraction: R[row][col] = d[row + col * 4]
  const r00 = d[0];
  const r10 = d[1];
  const r20 = d[2];
  const r11 = d[5];
  const r21 = d[6];
  const r12 = d[9];
  const r22 = d[10];

  if (
    ![r00, r10, r20, r11, r21, r12, r22].every((v) => Number.isFinite(v))
  ) {
    return null;
  }

  const sy = Math.hypot(r00, r10);
  const isSingular = sy < 1e-6;

  let pitchRad: number;
  let yawRad: number;
  let rollRad: number;

  if (!isSingular) {
    pitchRad = Math.atan2(r21, r22);
    yawRad = Math.atan2(-r20, sy);
    rollRad = Math.atan2(r10, r00);
  } else {
    // Gimbal lock fallback when sy approaches zero
    pitchRad = Math.atan2(-r12, r11);
    yawRad = Math.atan2(-r20, sy);
    rollRad = 0;
  }

  return {
    pitch: roundDegrees(pitchRad),
    yaw: roundDegrees(yawRad),
    roll: roundDegrees(rollRad),
    source: 'matrix',
  };
}

/**
 * Geometric landmark-based fallback when a transformation matrix is unavailable.
 * Uses canonical MediaPipe face landmarks:
 * - 1: Nose tip
 * - 10: Forehead top
 * - 152: Chin bottom
 * - 33: Left eye outer corner
 * - 263: Right eye outer corner
 */
export function estimateHeadPoseFromLandmarks(
  landmarks: NormalizedLandmark[] | undefined
): HeadPose | null {
  if (!landmarks || landmarks.length < 264) {
    return null;
  }

  const nose = landmarks[1];
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];

  if (!nose || !forehead || !chin || !leftEye || !rightEye) {
    return null;
  }

  const faceHeight = Math.max(1e-4, chin.y - forehead.y);
  const faceMidY = (forehead.y + chin.y) / 2;
  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const eyeSpanX = Math.max(1e-4, Math.abs(rightEye.x - leftEye.x));

  // Nose vertical offset relative to face midpoint approximates pitch
  const pitchRatio = (nose.y - faceMidY) / faceHeight;
  const pitch = Math.round(pitchRatio * 90 * 100) / 100;

  // Nose horizontal offset relative to eye midpoint approximates yaw
  const yawRatio = (nose.x - eyeMidX) / eyeSpanX;
  const yaw = Math.round(yawRatio * 90 * 100) / 100;

  // Eye line slope approximates roll
  const rollRad = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);

  return {
    pitch,
    yaw,
    roll: roundDegrees(rollRad),
    source: 'landmarks',
  };
}

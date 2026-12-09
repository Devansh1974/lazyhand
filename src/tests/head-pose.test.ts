import { describe, expect, it } from 'vitest';
import {
  estimateHeadPoseFromLandmarks,
  extractHeadPoseFromMatrix,
} from '../features/head-tracking';

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Builds a 4x4 column-major matrix from a 3x3 rotation matrix.
 */
function toColumnMajor4x4(
  r00: number,
  r01: number,
  r02: number,
  r10: number,
  r11: number,
  r12: number,
  r20: number,
  r21: number,
  r22: number
) {
  return {
    rows: 4,
    columns: 4,
    data: [
      r00,
      r10,
      r20,
      0,
      r01,
      r11,
      r21,
      0,
      r02,
      r12,
      r22,
      0,
      0,
      0,
      0,
      1,
    ],
  };
}

describe('extractHeadPoseFromMatrix', () => {
  it('returns zero angles for identity matrix', () => {
    const pose = extractHeadPoseFromMatrix(
      toColumnMajor4x4(1, 0, 0, 0, 1, 0, 0, 0, 1)
    );
    expect(pose).toEqual({
      pitch: 0,
      yaw: 0,
      roll: 0,
      source: 'matrix',
    });
  });

  it('extracts positive pitch for downward nod (Rx)', () => {
    const rad = degToRad(20);
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const pose = extractHeadPoseFromMatrix(
      toColumnMajor4x4(1, 0, 0, 0, c, -s, 0, s, c)
    );

    expect(pose).not.toBeNull();
    expect(pose?.pitch).toBeCloseTo(20, 1);
    expect(pose?.yaw).toBeCloseTo(0, 1);
    expect(pose?.roll).toBeCloseTo(0, 1);
  });

  it('extracts negative pitch for upward nod (Rx)', () => {
    const rad = degToRad(-15);
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const pose = extractHeadPoseFromMatrix(
      toColumnMajor4x4(1, 0, 0, 0, c, -s, 0, s, c)
    );

    expect(pose).not.toBeNull();
    expect(pose?.pitch).toBeCloseTo(-15, 1);
  });

  it('extracts yaw (Ry) and roll (Rz)', () => {
    const yawRad = degToRad(25);
    const cy = Math.cos(yawRad);
    const sy = Math.sin(yawRad);
    const yawPose = extractHeadPoseFromMatrix(
      toColumnMajor4x4(cy, 0, sy, 0, 1, 0, -sy, 0, cy)
    );
    expect(yawPose?.yaw).toBeCloseTo(25, 1);

    const rollRad = degToRad(15);
    const cr = Math.cos(rollRad);
    const sr = Math.sin(rollRad);
    const rollPose = extractHeadPoseFromMatrix(
      toColumnMajor4x4(cr, -sr, 0, sr, cr, 0, 0, 0, 1)
    );
    expect(rollPose?.roll).toBeCloseTo(15, 1);
  });

  it('returns null for malformed matrices', () => {
    expect(extractHeadPoseFromMatrix(undefined)).toBeNull();
    expect(
      extractHeadPoseFromMatrix({ rows: 3, columns: 3, data: [1, 0, 0] })
    ).toBeNull();
    expect(
      extractHeadPoseFromMatrix({
        rows: 4,
        columns: 4,
        data: new Array(16).fill(Number.NaN),
      })
    ).toBeNull();
  });
});

describe('estimateHeadPoseFromLandmarks', () => {
  it('returns null when landmarks are missing or incomplete', () => {
    expect(estimateHeadPoseFromLandmarks(undefined)).toBeNull();
    expect(estimateHeadPoseFromLandmarks([])).toBeNull();
  });

  it('estimates near-zero pose for centered neutral landmarks', () => {
    const landmarks = Array.from({ length: 300 }, () => ({
      x: 0.5,
      y: 0.5,
      z: 0,
      visibility: 1,
    }));
    landmarks[10] = { x: 0.5, y: 0.2, z: 0, visibility: 1 }; // forehead
    landmarks[152] = { x: 0.5, y: 0.8, z: 0, visibility: 1 }; // chin
    landmarks[1] = { x: 0.5, y: 0.5, z: -0.1, visibility: 1 }; // nose
    landmarks[33] = { x: 0.35, y: 0.4, z: 0, visibility: 1 }; // left eye
    landmarks[263] = { x: 0.65, y: 0.4, z: 0, visibility: 1 }; // right eye

    const pose = estimateHeadPoseFromLandmarks(landmarks);
    expect(pose).toEqual({
      pitch: 0,
      yaw: 0,
      roll: 0,
      source: 'landmarks',
    });
  });
});

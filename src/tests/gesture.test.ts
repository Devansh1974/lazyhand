import { describe, expect, it } from 'vitest';
import {
  GestureRecognizer,
  type HeadPose,
} from '../features/head-tracking';
import { DEFAULT_CALIBRATION_PROFILE } from '../types/calibration';

function makePose(pitch: number, yaw = 0, roll = 0): HeadPose {
  return { pitch, yaw, roll, source: 'matrix' };
}

describe('GestureRecognizer', () => {
  it('triggers NOD_DOWN once, ignores held position, and rearms at neutral', () => {
    const recognizer = new GestureRecognizer(DEFAULT_CALIBRATION_PROFILE, {
      downThresholdDeg: 12,
      upThresholdDeg: 10,
      neutralToleranceDeg: 4,
      cooldownMs: 500,
      smoothingAlpha: 1, // direct response for deterministic test
    });

    // Small movement does not trigger
    expect(recognizer.processFrame(makePose(3), 100)).toBeNull();

    // Intentional downward nod triggers once
    const nod = recognizer.processFrame(makePose(15), 200);
    expect(nod?.type).toBe('NOD_DOWN');
    expect(recognizer.getState()).toBe('TRIGGERED_DOWN');

    // Holding head down does not re-trigger
    expect(recognizer.processFrame(makePose(16), 300)).toBeNull();
    expect(recognizer.processFrame(makePose(18), 900)).toBeNull();

    // Returning to neutral rearms
    const rearmed = recognizer.processFrame(makePose(1), 1000);
    expect(rearmed?.type).toBe('REARMED');
    expect(recognizer.getState()).toBe('NEUTRAL');

    // Another nod after cooldown triggers again
    const nod2 = recognizer.processFrame(makePose(14), 1100);
    expect(nod2?.type).toBe('NOD_DOWN');
  });

  it('triggers NOD_UP once and respects cooldown', () => {
    const recognizer = new GestureRecognizer(DEFAULT_CALIBRATION_PROFILE, {
      upThresholdDeg: 10,
      neutralToleranceDeg: 4,
      cooldownMs: 700,
      smoothingAlpha: 1,
    });

    const up = recognizer.processFrame(makePose(-12), 1000);
    expect(up?.type).toBe('NOD_UP');

    // Return to neutral quickly
    expect(recognizer.processFrame(makePose(0), 1200)?.type).toBe('REARMED');

    // Nod within cooldown window is suppressed
    expect(recognizer.processFrame(makePose(-12), 1400)).toBeNull();

    // Nod after cooldown triggers
    expect(recognizer.processFrame(makePose(-12), 1800)?.type).toBe('NOD_UP');
  });

  it('suppresses nod gestures when yaw or roll deviation is large', () => {
    const recognizer = new GestureRecognizer(DEFAULT_CALIBRATION_PROFILE, {
      downThresholdDeg: 12,
      maxYawDeviationDeg: 20,
      smoothingAlpha: 1,
    });

    // User looks sideways (+30 deg yaw) while pitching down
    expect(recognizer.processFrame(makePose(15, 30, 0), 100)).toBeNull();
    expect(recognizer.getState()).toBe('NEUTRAL');
  });

  it('pauses on face loss and requires neutral return to rearm', () => {
    const recognizer = new GestureRecognizer(DEFAULT_CALIBRATION_PROFILE, {
      faceLossTimeoutMs: 300,
      neutralToleranceDeg: 4,
      smoothingAlpha: 1,
    });

    // Brief single-frame drop does not pause immediately
    expect(recognizer.processFrame(null, 100)).toBeNull();
    // Past timeout emits FACE_LOST
    const lost = recognizer.processFrame(null, 450);
    expect(lost?.type).toBe('FACE_LOST');
    expect(recognizer.getState()).toBe('PAUSED_FACE_LOST');

    // Face returns tilted -> stays paused until neutral
    expect(recognizer.processFrame(makePose(15), 500)).toBeNull();
    expect(recognizer.getState()).toBe('PAUSED_FACE_LOST');

    // Face returns to neutral -> rearms
    const rearmed = recognizer.processFrame(makePose(0), 600);
    expect(rearmed?.type).toBe('REARMED');
    expect(recognizer.getState()).toBe('NEUTRAL');
  });
});

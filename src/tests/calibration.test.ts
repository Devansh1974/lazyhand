import { describe, expect, it } from 'vitest';
import {
  CalibrationManager,
  type CalibrationStorageAdapter,
} from '../features/calibration';
import type { HeadPose } from '../features/head-tracking';
import {
  DEFAULT_CALIBRATION_PROFILE,
  type CalibrationProfile,
} from '../types/calibration';

function createMemoryStorage(): CalibrationStorageAdapter {
  let stored: CalibrationProfile | null = null;
  return {
    load: async () => stored,
    save: async (profile) => {
      stored = profile;
    },
    clear: async () => {
      stored = null;
    },
  };
}

function makePose(pitch: number, yaw = 0, roll = 0): HeadPose {
  return { pitch, yaw, roll, source: 'matrix' };
}

describe('CalibrationManager', () => {
  it('completes 3-step calibration and saves personalized thresholds', async () => {
    const storage = createMemoryStorage();
    const manager = new CalibrationManager(storage);
    manager.startCalibration();

    for (let i = 0; i < 12; i++) {
      manager.addSample(makePose(2));
    }
    const neutralRes = await manager.finalizeCurrentStep();
    expect(neutralRes.ok).toBe(true);
    expect(manager.getCurrentStep()).toBe('down');

    for (let i = 0; i < 10; i++) {
      manager.addSample(makePose(22)); // +20 deg from neutral
    }
    const downRes = await manager.finalizeCurrentStep();
    expect(downRes.ok).toBe(true);
    expect(manager.getCurrentStep()).toBe('up');

    for (let i = 0; i < 10; i++) {
      manager.addSample(makePose(-14)); // -16 deg from neutral
    }
    const upRes = await manager.finalizeCurrentStep();
    expect(upRes.ok).toBe(true);
    expect(manager.getCurrentStep()).toBe('complete');
    expect(upRes.profile).toMatchObject({
      neutralPitch: 2,
      downThresholdDeg: 13, // round(20 * 0.65)
      upThresholdDeg: 10, // round(16 * 0.65)
    });

    // Reloading from storage restores the saved profile
    const reloaded = await new CalibrationManager(storage).loadProfile();
    expect(reloaded.neutralPitch).toBe(2);
    expect(reloaded.downThresholdDeg).toBe(13);
  });

  it('rejects insufficient or unstable neutral samples', async () => {
    const manager = new CalibrationManager(createMemoryStorage());
    manager.startCalibration();

    manager.addSample(makePose(0));
    const tooFew = await manager.finalizeCurrentStep();
    expect(tooFew.ok).toBe(false);
    expect(tooFew.error).toContain('at least 10');

    // Add wildly oscillating samples
    for (let i = 0; i < 10; i++) {
      manager.addSample(makePose(i % 2 === 0 ? -15 : 15));
    }
    const unstable = await manager.finalizeCurrentStep();
    expect(unstable.ok).toBe(false);
    expect(unstable.error).toContain('unstable');
  });

  it('rejects insufficient downward excursion and supports reset', async () => {
    const storage = createMemoryStorage();
    const manager = new CalibrationManager(storage);
    manager.startCalibration();

    for (let i = 0; i < 10; i++) {
      manager.addSample(makePose(0));
    }
    await manager.finalizeCurrentStep();

    for (let i = 0; i < 8; i++) {
      manager.addSample(makePose(2)); // Only 2 deg down
    }
    const tooSmall = await manager.finalizeCurrentStep();
    expect(tooSmall.ok).toBe(false);
    expect(tooSmall.error).toContain('too small');

    const reset = await manager.resetProfile();
    expect(reset).toEqual(DEFAULT_CALIBRATION_PROFILE);
  });
});

import { clampNumber } from '../../types/actions';
import {
  DEFAULT_CALIBRATION_PROFILE,
  type CalibrationProfile,
} from '../../types/calibration';
import { createLogger, formatError } from '../../utils/logger';
import type { HeadPose } from '../head-tracking/head-pose';

const logger = createLogger('CalibrationManager');

const STORAGE_KEY = 'lazyhand_calibration_profile';

export type CalibrationStep = 'idle' | 'neutral' | 'down' | 'up' | 'complete';

export interface CalibrationStorageAdapter {
  load: () => Promise<CalibrationProfile | null>;
  save: (profile: CalibrationProfile) => Promise<void>;
  clear: () => Promise<void>;
}

function createChromeStorageAdapter(): CalibrationStorageAdapter {
  return {
    load: async () => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return null;
      }
      const result = await chrome.storage.local.get(STORAGE_KEY);
      const raw = result[STORAGE_KEY];
      if (!raw || typeof raw !== 'object') {
        return null;
      }
      return raw as CalibrationProfile;
    },
    save: async (profile) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return;
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: profile });
    },
    clear: async () => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return;
      }
      await chrome.storage.local.remove(STORAGE_KEY);
    },
  };
}

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function standardDeviation(values: number[], avg: number): number {
  const variance =
    values.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}

export interface StepCompletionResult {
  ok: boolean;
  error?: string;
  profile?: CalibrationProfile;
}

/**
 * Guides neutral, downward, and upward head-pose calibration,
 * rejecting unstable or insufficient sample sets.
 */
export class CalibrationManager {
  private readonly storage: CalibrationStorageAdapter;
  private profile: CalibrationProfile = { ...DEFAULT_CALIBRATION_PROFILE };
  private currentStep: CalibrationStep = 'idle';
  private samples: HeadPose[] = [];
  private draftNeutral: { pitch: number; yaw: number; roll: number } | null =
    null;
  private draftDownThreshold: number | null = null;

  constructor(storage: CalibrationStorageAdapter = createChromeStorageAdapter()) {
    this.storage = storage;
  }

  public getProfile(): CalibrationProfile {
    return { ...this.profile };
  }

  public getCurrentStep(): CalibrationStep {
    return this.currentStep;
  }

  public getSampleCount(): number {
    return this.samples.length;
  }

  public async loadProfile(): Promise<CalibrationProfile> {
    try {
      const saved = await this.storage.load();
      if (
        saved &&
        Number.isFinite(saved.neutralPitch) &&
        Number.isFinite(saved.downThresholdDeg) &&
        Number.isFinite(saved.upThresholdDeg)
      ) {
        this.profile = { ...saved };
      }
    } catch (error) {
      logger.warn('Failed to load calibration profile.', formatError(error));
    }
    return this.getProfile();
  }

  public async resetProfile(): Promise<CalibrationProfile> {
    this.profile = { ...DEFAULT_CALIBRATION_PROFILE };
    this.currentStep = 'idle';
    this.samples = [];
    this.draftNeutral = null;
    this.draftDownThreshold = null;
    try {
      await this.storage.clear();
    } catch (error) {
      logger.warn('Failed to clear calibration profile.', formatError(error));
    }
    return this.getProfile();
  }

  public startCalibration(): void {
    this.currentStep = 'neutral';
    this.samples = [];
    this.draftNeutral = null;
    this.draftDownThreshold = null;
  }

  public cancelCalibration(): void {
    this.currentStep = 'idle';
    this.samples = [];
    this.draftNeutral = null;
    this.draftDownThreshold = null;
  }

  public addSample(pose: HeadPose | null): void {
    if (
      this.currentStep === 'idle' ||
      this.currentStep === 'complete' ||
      !pose
    ) {
      return;
    }
    this.samples.push(pose);
  }

  public async finalizeCurrentStep(): Promise<StepCompletionResult> {
    switch (this.currentStep) {
      case 'neutral':
        return this.finalizeNeutralStep();
      case 'down':
        return this.finalizeDownStep();
      case 'up':
        return this.finalizeUpStep();
      default:
        return {
          ok: false,
          error: 'No active calibration step to finalize.',
        };
    }
  }

  private finalizeNeutralStep(): StepCompletionResult {
    if (this.samples.length < 10) {
      return {
        ok: false,
        error: `Need at least 10 stable frames for neutral (got ${this.samples.length}).`,
      };
    }

    const pitches = this.samples.map((s) => s.pitch);
    const yaws = this.samples.map((s) => s.yaw);
    const rolls = this.samples.map((s) => s.roll);

    const avgPitch = mean(pitches);
    const pitchStd = standardDeviation(pitches, avgPitch);

    if (pitchStd > 3.5) {
      this.samples = [];
      return {
        ok: false,
        error: `Head movement too unstable (std=${pitchStd.toFixed(1)}°). Hold still and retry.`,
      };
    }

    this.draftNeutral = {
      pitch: Math.round(avgPitch * 100) / 100,
      yaw: Math.round(mean(yaws) * 100) / 100,
      roll: Math.round(mean(rolls) * 100) / 100,
    };
    this.samples = [];
    this.currentStep = 'down';

    return { ok: true };
  }

  private finalizeDownStep(): StepCompletionResult {
    if (!this.draftNeutral) {
      return { ok: false, error: 'Neutral position must be calibrated first.' };
    }
    if (this.samples.length < 8) {
      return {
        ok: false,
        error: `Need at least 8 frames for downward nod (got ${this.samples.length}).`,
      };
    }

    const pitches = this.samples.map((s) => s.pitch);
    const avgPitch = mean(pitches);
    const pitchStd = standardDeviation(pitches, avgPitch);

    if (pitchStd > 4.5) {
      this.samples = [];
      return {
        ok: false,
        error: 'Downward nod was too unstable. Hold a comfortable down pose and retry.',
      };
    }

    const excursion = avgPitch - this.draftNeutral.pitch;
    if (excursion < 6) {
      this.samples = [];
      return {
        ok: false,
        error: `Downward movement too small (${excursion.toFixed(1)}°). Nod further down and retry.`,
      };
    }

    // Use 65% of comfortable max excursion for reliable everyday triggering
    this.draftDownThreshold = Math.round(clampNumber(excursion * 0.65, 6, 35));
    this.samples = [];
    this.currentStep = 'up';

    return { ok: true };
  }

  private async finalizeUpStep(): Promise<StepCompletionResult> {
    if (!this.draftNeutral || this.draftDownThreshold === null) {
      return {
        ok: false,
        error: 'Neutral and downward steps must be completed first.',
      };
    }
    if (this.samples.length < 8) {
      return {
        ok: false,
        error: `Need at least 8 frames for upward nod (got ${this.samples.length}).`,
      };
    }

    const pitches = this.samples.map((s) => s.pitch);
    const avgPitch = mean(pitches);
    const pitchStd = standardDeviation(pitches, avgPitch);

    if (pitchStd > 4.5) {
      this.samples = [];
      return {
        ok: false,
        error: 'Upward nod was too unstable. Hold a comfortable up pose and retry.',
      };
    }

    const excursion = this.draftNeutral.pitch - avgPitch;
    if (excursion < 5) {
      this.samples = [];
      return {
        ok: false,
        error: `Upward movement too small (${excursion.toFixed(1)}°). Tilt further up and retry.`,
      };
    }

    const upThresholdDeg = Math.round(clampNumber(excursion * 0.65, 5, 35));

    const completed: CalibrationProfile = {
      neutralPitch: this.draftNeutral.pitch,
      neutralYaw: this.draftNeutral.yaw,
      neutralRoll: this.draftNeutral.roll,
      downThresholdDeg: this.draftDownThreshold,
      upThresholdDeg,
      calibratedAt: Date.now(),
    };

    this.profile = completed;
    this.samples = [];
    this.currentStep = 'complete';

    try {
      await this.storage.save(completed);
    } catch (error) {
      logger.warn('Failed to persist calibration profile.', formatError(error));
    }

    return {
      ok: true,
      profile: this.getProfile(),
    };
  }
}

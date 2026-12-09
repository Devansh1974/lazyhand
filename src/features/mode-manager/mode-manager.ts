import type { ControlMode } from '../../types/mode';
import { createLogger, formatError } from '../../utils/logger';

const logger = createLogger('ModeManager');

export interface EngineAdapter {
  start: () => Promise<boolean>;
  stop: () => Promise<void>;
  isActive: () => boolean;
}

export interface ModeManagerState {
  mode: ControlMode;
  lastInputMode: 'HEAD' | 'VOICE' | null;
  isTransitioning: boolean;
  error: string | null;
}

export interface ModeTransitionResult {
  ok: boolean;
  mode: ControlMode;
  error?: string;
}

export type ModeStateListener = (state: ModeManagerState) => void;

/**
 * Enforces strict mutual exclusion between Head Mode and Voice Mode
 * via serialized asynchronous transitions.
 */
export class ModeManager {
  private readonly headEngine: EngineAdapter;
  private readonly voiceEngine: EngineAdapter;
  private readonly listeners = new Set<ModeStateListener>();

  private state: ModeManagerState = {
    mode: 'IDLE',
    lastInputMode: null,
    isTransitioning: false,
    error: null,
  };

  private transitionQueue: Promise<ModeTransitionResult> = Promise.resolve({
    ok: true,
    mode: 'IDLE',
  });

  constructor(headEngine: EngineAdapter, voiceEngine: EngineAdapter) {
    this.headEngine = headEngine;
    this.voiceEngine = voiceEngine;
  }

  public getState(): ModeManagerState {
    return { ...this.state };
  }

  public subscribe(listener: ModeStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private enqueue(
    task: () => Promise<ModeTransitionResult>
  ): Promise<ModeTransitionResult> {
    const next = this.transitionQueue.then(task, task);
    this.transitionQueue = next;
    return next;
  }

  private async stopAllEnginesAndVerify(): Promise<void> {
    if (this.headEngine.isActive()) {
      await this.headEngine.stop();
    }
    if (this.voiceEngine.isActive()) {
      await this.voiceEngine.stop();
    }

    if (this.headEngine.isActive() || this.voiceEngine.isActive()) {
      throw new Error(
        'Failed to release active hardware engine before mode transition.'
      );
    }
  }

  public setMode(
    target: 'IDLE' | 'HEAD' | 'VOICE' | 'PAUSED'
  ): Promise<ModeTransitionResult> {
    return this.enqueue(() => this.performTransition(target));
  }

  public pause(): Promise<ModeTransitionResult> {
    return this.setMode('PAUSED');
  }

  public resume(): Promise<ModeTransitionResult> {
    return this.enqueue(async () => {
      const target = this.state.lastInputMode;
      if (!target) {
        return this.performTransition('IDLE');
      }
      return this.performTransition(target);
    });
  }

  public fail(errorMessage: string): Promise<ModeTransitionResult> {
    return this.enqueue(async () => {
      this.state = { ...this.state, isTransitioning: true };
      this.emitState();

      try {
        await this.stopAllEnginesAndVerify();
      } catch (cleanupError) {
        logger.error(
          'Cleanup error during fail transition.',
          formatError(cleanupError)
        );
      }

      this.state = {
        ...this.state,
        mode: 'ERROR',
        isTransitioning: false,
        error: errorMessage,
      };
      this.emitState();
      return { ok: false, mode: 'ERROR', error: errorMessage };
    });
  }

  public async dispose(): Promise<void> {
    await this.setMode('IDLE');
    this.listeners.clear();
  }

  private async performTransition(
    target: 'IDLE' | 'HEAD' | 'VOICE' | 'PAUSED'
  ): Promise<ModeTransitionResult> {
    if (this.state.mode === target && !this.state.error) {
      return { ok: true, mode: this.state.mode };
    }

    this.state = { ...this.state, isTransitioning: true, error: null };
    this.emitState();

    try {
      await this.stopAllEnginesAndVerify();

      if (target === 'IDLE') {
        this.state = {
          mode: 'IDLE',
          lastInputMode: null,
          isTransitioning: false,
          error: null,
        };
        this.emitState();
        return { ok: true, mode: 'IDLE' };
      }

      if (target === 'PAUSED') {
        this.state = {
          ...this.state,
          mode: 'PAUSED',
          isTransitioning: false,
          error: null,
        };
        this.emitState();
        return { ok: true, mode: 'PAUSED' };
      }

      if (target === 'HEAD') {
        const started = await this.headEngine.start();
        if (!started || this.voiceEngine.isActive()) {
          await this.stopAllEnginesAndVerify();
          const err = 'Failed to start Head Mode cleanly.';
          this.state = {
            ...this.state,
            mode: 'ERROR',
            isTransitioning: false,
            error: err,
          };
          this.emitState();
          return { ok: false, mode: 'ERROR', error: err };
        }

        this.state = {
          mode: 'HEAD',
          lastInputMode: 'HEAD',
          isTransitioning: false,
          error: null,
        };
        this.emitState();
        return { ok: true, mode: 'HEAD' };
      }

      // target === 'VOICE'
      const started = await this.voiceEngine.start();
      if (!started || this.headEngine.isActive()) {
        await this.stopAllEnginesAndVerify();
        const err = 'Failed to start Voice Mode cleanly.';
        this.state = {
          ...this.state,
          mode: 'ERROR',
          isTransitioning: false,
          error: err,
        };
        this.emitState();
        return { ok: false, mode: 'ERROR', error: err };
      }

      this.state = {
        mode: 'VOICE',
        lastInputMode: 'VOICE',
        isTransitioning: false,
        error: null,
      };
      this.emitState();
      return { ok: true, mode: 'VOICE' };
    } catch (error) {
      const message = formatError(error);
      logger.error(`Mode transition to ${target} failed.`, message);
      try {
        await this.stopAllEnginesAndVerify();
      } catch {
        // Best-effort cleanup
      }
      this.state = {
        ...this.state,
        mode: 'ERROR',
        isTransitioning: false,
        error: message,
      };
      this.emitState();
      return { ok: false, mode: 'ERROR', error: message };
    }
  }
}

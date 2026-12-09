import { describe, expect, it } from 'vitest';
import { ModeManager, type EngineAdapter } from '../features/mode-manager';

function createTrackedEngine(
  name: string,
  timeline: string[],
  otherEngineActive: () => boolean,
  options: { failStart?: boolean; delayMs?: number } = {}
): EngineAdapter {
  let active = false;
  const delay = () =>
    options.delayMs
      ? new Promise<void>((r) => setTimeout(r, options.delayMs))
      : Promise.resolve();

  return {
    start: async () => {
      await delay();
      if (otherEngineActive()) {
        throw new Error(`${name} started while other engine was still active!`);
      }
      if (options.failStart) {
        return false;
      }
      active = true;
      timeline.push(`${name}:start`);
      return true;
    },
    stop: async () => {
      await delay();
      active = false;
      timeline.push(`${name}:stop`);
    },
    isActive: () => active,
  };
}

describe('ModeManager', () => {
  it('enforces strict mutual exclusion across all mode transitions', async () => {
    const timeline: string[] = [];
    let headActive = false;
    let voiceActive = false;

    const headEngine: EngineAdapter = {
      start: async () => {
        expect(voiceActive).toBe(false);
        headActive = true;
        timeline.push('head:start');
        return true;
      },
      stop: async () => {
        headActive = false;
        timeline.push('head:stop');
      },
      isActive: () => headActive,
    };

    const voiceEngine: EngineAdapter = {
      start: async () => {
        expect(headActive).toBe(false);
        voiceActive = true;
        timeline.push('voice:start');
        return true;
      },
      stop: async () => {
        voiceActive = false;
        timeline.push('voice:stop');
      },
      isActive: () => voiceActive,
    };

    const manager = new ModeManager(headEngine, voiceEngine);

    // Idle -> Head
    expect((await manager.setMode('HEAD')).mode).toBe('HEAD');
    expect(headEngine.isActive()).toBe(true);
    expect(voiceEngine.isActive()).toBe(false);

    // Head -> Voice (must stop Head before starting Voice)
    expect((await manager.setMode('VOICE')).mode).toBe('VOICE');
    expect(headEngine.isActive()).toBe(false);
    expect(voiceEngine.isActive()).toBe(true);

    // Voice -> Head
    expect((await manager.setMode('HEAD')).mode).toBe('HEAD');
    expect(headEngine.isActive()).toBe(true);
    expect(voiceEngine.isActive()).toBe(false);

    // Head -> Paused -> Head
    expect((await manager.pause()).mode).toBe('PAUSED');
    expect(headEngine.isActive()).toBe(false);
    expect(voiceEngine.isActive()).toBe(false);
    expect((await manager.resume()).mode).toBe('HEAD');
    expect(headEngine.isActive()).toBe(true);

    // Head -> Voice -> Paused -> Voice
    await manager.setMode('VOICE');
    await manager.pause();
    expect(voiceEngine.isActive()).toBe(false);
    expect((await manager.resume()).mode).toBe('VOICE');
    expect(voiceEngine.isActive()).toBe(true);

    // Any mode -> Idle
    expect((await manager.setMode('IDLE')).mode).toBe('IDLE');
    expect(headEngine.isActive()).toBe(false);
    expect(voiceEngine.isActive()).toBe(false);

    expect(timeline).toEqual([
      'head:start',
      'head:stop',
      'voice:start',
      'voice:stop',
      'head:start',
      'head:stop',
      'head:start',
      'head:stop',
      'voice:start',
      'voice:stop',
      'voice:start',
      'voice:stop',
    ]);
  });

  it('serializes rapid concurrent mode switches without racing', async () => {
    const timeline: string[] = [];
    let headRef!: EngineAdapter;
    let voiceRef!: EngineAdapter;

    headRef = createTrackedEngine(
      'head',
      timeline,
      () => voiceRef.isActive(),
      { delayMs: 10 }
    );
    voiceRef = createTrackedEngine(
      'voice',
      timeline,
      () => headRef.isActive(),
      { delayMs: 10 }
    );

    const manager = new ModeManager(headRef, voiceRef);

    // Fire rapid unawaited switches
    const p1 = manager.setMode('HEAD');
    const p2 = manager.setMode('VOICE');
    const p3 = manager.setMode('HEAD');
    const p4 = manager.setMode('IDLE');

    const results = await Promise.all([p1, p2, p3, p4]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(manager.getState().mode).toBe('IDLE');
    expect(headRef.isActive()).toBe(false);
    expect(voiceRef.isActive()).toBe(false);
  });

  it('transitions to ERROR and releases hardware when start fails or fail() is called', async () => {
    const timeline: string[] = [];
    let voiceRef!: EngineAdapter;
    const headEngine = createTrackedEngine(
      'head',
      timeline,
      () => voiceRef?.isActive() ?? false,
      { failStart: true }
    );
    voiceRef = createTrackedEngine(
      'voice',
      timeline,
      () => headEngine.isActive()
    );

    const manager = new ModeManager(headEngine, voiceRef);

    const failedStart = await manager.setMode('HEAD');
    expect(failedStart.ok).toBe(false);
    expect(failedStart.mode).toBe('ERROR');
    expect(headEngine.isActive()).toBe(false);

    // Recover from ERROR into VOICE, then fail()
    expect((await manager.setMode('VOICE')).ok).toBe(true);
    expect(voiceRef.isActive()).toBe(true);

    const failedRuntime = await manager.fail('Microphone disconnected.');
    expect(failedRuntime.mode).toBe('ERROR');
    expect(failedRuntime.error).toBe('Microphone disconnected.');
    expect(voiceRef.isActive()).toBe(false);
  });
});

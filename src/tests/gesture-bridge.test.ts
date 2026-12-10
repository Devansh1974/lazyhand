import { describe, expect, it, vi } from 'vitest';
import {
  GestureActionBridge,
  mapGestureEventToAction,
} from '../features/head-tracking';
import type { GestureEvent } from '../types/calibration';

function makeEvent(type: GestureEvent['type']): GestureEvent {
  return {
    type,
    deltaPitch: 12,
    smoothedPitch: 12,
    timestamp: 1000,
  };
}

describe('mapGestureEventToAction', () => {
  it('maps nod and face-loss events to scroll actions', () => {
    expect(mapGestureEventToAction(makeEvent('NOD_DOWN'))).toBe('SCROLL_DOWN');
    expect(mapGestureEventToAction(makeEvent('NOD_UP'))).toBe('SCROLL_UP');
    expect(mapGestureEventToAction(makeEvent('FACE_LOST'))).toBe(
      'STOP_SCROLLING'
    );
    expect(mapGestureEventToAction(makeEvent('REARMED'))).toBeNull();
  });
});

describe('GestureActionBridge', () => {
  it('dispatches mapped actions with user scroll config', async () => {
    const sendAction = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        action: 'SCROLL_DOWN',
        scrollY: 400,
        maxScrollY: 2000,
        stopped: false,
      },
    });
    const onResult = vi.fn();

    const bridge = new GestureActionBridge({
      sendAction,
      getScrollConfig: () => ({ distancePx: 400, speed: 4 }),
      onResult,
    });

    await bridge.handleGestureEvent(makeEvent('NOD_DOWN'));

    expect(sendAction).toHaveBeenCalledWith({
      action: 'SCROLL_DOWN',
      config: { distancePx: 400, speed: 4 },
      showHud: true,
    });
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it('ignores REARMED events and skips dispatch when paused', async () => {
    const sendAction = vi.fn();
    const bridge = new GestureActionBridge({
      sendAction,
      getScrollConfig: () => ({ distancePx: 320, speed: 3 }),
    });

    expect(await bridge.handleGestureEvent(makeEvent('REARMED'))).toBeNull();
    expect(sendAction).not.toHaveBeenCalled();

    bridge.setEnabled(false);
    expect(await bridge.handleGestureEvent(makeEvent('NOD_DOWN'))).toBeNull();
    expect(sendAction).not.toHaveBeenCalled();
  });

  it('prevents overlapping duplicate dispatches while one is in flight', async () => {
    let resolvePending!: () => void;
    const pendingPromise = new Promise<{ ok: true }>((resolve) => {
      resolvePending = () => resolve({ ok: true });
    });

    const sendAction = vi.fn().mockReturnValue(pendingPromise);
    const bridge = new GestureActionBridge({
      sendAction,
      getScrollConfig: () => ({ distancePx: 320, speed: 3 }),
    });

    const firstCall = bridge.handleGestureEvent(makeEvent('NOD_DOWN'));
    const secondCall = bridge.handleGestureEvent(makeEvent('NOD_DOWN'));

    expect(await secondCall).toBeNull();
    expect(sendAction).toHaveBeenCalledTimes(1);

    resolvePending();
    await firstCall;
  });
});

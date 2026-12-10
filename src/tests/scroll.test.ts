import { describe, expect, it } from 'vitest';
import { handleContentMessage } from '../content';
import {
  createScrollController,
  type ScrollEnvironment,
} from '../content/scroll-controller';

function createFakeScrollEnv(initialY = 0, maxY = 2000) {
  let scrollY = initialY;
  let currentTime = 0;
  let nextFrameId = 1;
  const scheduled = new Map<number, (ts: number) => void>();
  const cancelledIds: number[] = [];

  const env: ScrollEnvironment = {
    getTarget: () => ({
      getScrollY: () => scrollY,
      getMaxScrollY: () => maxY,
      setScrollY: (y: number) => {
        scrollY = y;
      },
    }),
    now: () => currentTime,
    requestFrame: (cb) => {
      const id = nextFrameId++;
      scheduled.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      cancelledIds.push(id);
      scheduled.delete(id);
    },
  };

  const advanceFrames = (stepMs: number, count: number): void => {
    for (let i = 0; i < count; i++) {
      currentTime += stepMs;
      const entries = Array.from(scheduled.entries());
      scheduled.clear();
      for (const [, cb] of entries) {
        cb(currentTime);
      }
    }
  };

  return {
    env,
    getScrollY: () => scrollY,
    getScheduledCount: () => scheduled.size,
    getCancelledIds: () => cancelledIds,
    advanceFrames,
  };
}

describe('createScrollController', () => {
  it('scrolls down and up within [0, maxScrollY]', () => {
    const fake = createFakeScrollEnv(0, 1000);
    const controller = createScrollController(fake.env);

    const downRes = controller.execute({
      action: 'SCROLL_DOWN',
      config: { distancePx: 400, speed: 3 },
    });
    expect(downRes.scrollY).toBe(400);
    expect(controller.isAnimating()).toBe(true);

    fake.advanceFrames(100, 10);
    expect(Math.round(fake.getScrollY())).toBe(400);
    expect(controller.isAnimating()).toBe(false);

    const upRes = controller.execute({
      action: 'SCROLL_UP',
      config: { distancePx: 600, speed: 3 },
    });
    expect(upRes.scrollY).toBe(0);

    fake.advanceFrames(100, 10);
    expect(Math.round(fake.getScrollY())).toBe(0);
  });

  it('scrolls to top and bottom', () => {
    const fake = createFakeScrollEnv(300, 1500);
    const controller = createScrollController(fake.env);

    const bottomRes = controller.execute({ action: 'SCROLL_BOTTOM' });
    expect(bottomRes.scrollY).toBe(1500);
    fake.advanceFrames(100, 10);
    expect(Math.round(fake.getScrollY())).toBe(1500);

    const topRes = controller.execute({ action: 'SCROLL_TOP' });
    expect(topRes.scrollY).toBe(0);
    fake.advanceFrames(100, 10);
    expect(Math.round(fake.getScrollY())).toBe(0);
  });

  it('cancels previous animation when repeated commands arrive', () => {
    const fake = createFakeScrollEnv(0, 2000);
    const controller = createScrollController(fake.env);

    controller.execute({
      action: 'SCROLL_DOWN',
      config: { distancePx: 300, speed: 2 },
    });
    expect(fake.getScheduledCount()).toBe(1);

    controller.execute({
      action: 'SCROLL_DOWN',
      config: { distancePx: 300, speed: 2 },
    });
    // Previous frame was cancelled and only one new frame is active
    expect(fake.getCancelledIds()).toEqual([1]);
    expect(fake.getScheduledCount()).toBe(1);
  });

  it('stops active scrolling immediately on STOP_SCROLLING', () => {
    const fake = createFakeScrollEnv(0, 2000);
    const controller = createScrollController(fake.env);

    controller.execute({
      action: 'SCROLL_DOWN',
      config: { distancePx: 800, speed: 1 },
    });
    fake.advanceFrames(50, 2);
    const midY = fake.getScrollY();
    expect(midY).toBeGreaterThan(0);
    expect(midY).toBeLessThan(800);

    const stopRes = controller.execute({ action: 'STOP_SCROLLING' });
    expect(stopRes.stopped).toBe(true);
    expect(controller.isAnimating()).toBe(false);

    fake.advanceFrames(100, 5);
    expect(fake.getScrollY()).toBe(midY);
  });
});

describe('handleContentMessage EXECUTE_ACTION', () => {
  it('executes scroll action through injected controller', async () => {
    const fake = createFakeScrollEnv(100, 1000);
    const controller = createScrollController(fake.env);

    const res = await handleContentMessage(
      {
        type: 'EXECUTE_ACTION',
        timestamp: 1000,
        payload: {
          action: 'SCROLL_DOWN',
          config: { distancePx: 250, speed: 3 },
          showHud: false,
        },
      },
      controller
    );

    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      action: 'SCROLL_DOWN',
      scrollY: 350,
      maxScrollY: 1000,
      stopped: false,
    });
  });
});

import {
  clampNumber,
  normalizeScrollConfig,
  type ScrollActionPayload,
  type ScrollExecutionResult,
} from '../types/actions';

export interface ScrollableTarget {
  getScrollY: () => number;
  getMaxScrollY: () => number;
  setScrollY: (y: number) => void;
}

export interface ScrollEnvironment {
  getTarget: () => ScrollableTarget;
  now: () => number;
  requestFrame: (cb: (timestamp: number) => void) => number;
  cancelFrame: (id: number) => void;
}

function createDefaultTarget(): ScrollableTarget {
  const scrollingEl = document.scrollingElement ?? document.documentElement;

  const getMaxRootScroll = (): number => {
    const scrollHeight = scrollingEl?.scrollHeight ?? 0;
    return Math.max(0, scrollHeight - window.innerHeight);
  };

  if (getMaxRootScroll() > 0) {
    return {
      getScrollY: () => window.scrollY || scrollingEl?.scrollTop || 0,
      getMaxScrollY: getMaxRootScroll,
      setScrollY: (y: number) => {
        window.scrollTo({ top: y, behavior: 'auto' });
      },
    };
  }

  // Fallback for pages that lock body scroll and use a main scrollable container.
  const containers = Array.from(
    document.querySelectorAll<HTMLElement>('main, [role="main"], div, section')
  );
  const nested = containers.find((el) => {
    if (el.scrollHeight <= el.clientHeight + 4) {
      return false;
    }
    const style = window.getComputedStyle(el);
    return style.overflowY === 'auto' || style.overflowY === 'scroll';
  });

  if (nested) {
    return {
      getScrollY: () => nested.scrollTop,
      getMaxScrollY: () => Math.max(0, nested.scrollHeight - nested.clientHeight),
      setScrollY: (y: number) => {
        nested.scrollTop = y;
      },
    };
  }

  return {
    getScrollY: () => window.scrollY || scrollingEl?.scrollTop || 0,
    getMaxScrollY: getMaxRootScroll,
    setScrollY: (y: number) => {
      window.scrollTo({ top: y, behavior: 'auto' });
    },
  };
}

function createDefaultEnvironment(): ScrollEnvironment {
  return {
    getTarget: createDefaultTarget,
    now: () => performance.now(),
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (id) => window.cancelAnimationFrame(id),
  };
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export interface ScrollController {
  execute: (payload: ScrollActionPayload) => ScrollExecutionResult;
  stop: () => ScrollExecutionResult;
  isAnimating: () => boolean;
}

/**
 * Manages smooth, cancellable webpage scrolling without stacking repeated commands.
 */
export function createScrollController(
  env: ScrollEnvironment = createDefaultEnvironment()
): ScrollController {
  let activeFrameId: number | null = null;

  const cancelAnimation = (): void => {
    if (activeFrameId !== null) {
      env.cancelFrame(activeFrameId);
      activeFrameId = null;
    }
  };

  const stop = (): ScrollExecutionResult => {
    const wasAnimating = activeFrameId !== null;
    cancelAnimation();
    const target = env.getTarget();
    return {
      action: 'STOP_SCROLLING',
      scrollY: target.getScrollY(),
      maxScrollY: target.getMaxScrollY(),
      stopped: wasAnimating,
    };
  };

  const animateTo = (
    target: ScrollableTarget,
    destinationY: number,
    durationMs: number
  ): void => {
    const startY = target.getScrollY();
    const deltaY = destinationY - startY;

    if (Math.abs(deltaY) < 1) {
      target.setScrollY(destinationY);
      return;
    }

    const startTime = env.now();

    const step = (timestamp: number): void => {
      const elapsed = Math.max(0, timestamp - startTime);
      const progress = clampNumber(elapsed / durationMs, 0, 1);
      const eased = easeOutCubic(progress);
      target.setScrollY(startY + deltaY * eased);

      if (progress < 1) {
        activeFrameId = env.requestFrame(step);
      } else {
        activeFrameId = null;
      }
    };

    activeFrameId = env.requestFrame(step);
  };

  const execute = (payload: ScrollActionPayload): ScrollExecutionResult => {
    if (payload.action === 'STOP_SCROLLING') {
      return stop();
    }

    // Always cancel any in-flight animation before starting a new scroll command.
    cancelAnimation();

    const config = normalizeScrollConfig(payload.config);
    const target = env.getTarget();
    const currentY = target.getScrollY();
    const maxScrollY = target.getMaxScrollY();

    let destinationY = currentY;
    let isJump = false;

    switch (payload.action) {
      case 'SCROLL_DOWN':
        destinationY = clampNumber(currentY + config.distancePx, 0, maxScrollY);
        break;
      case 'SCROLL_UP':
        destinationY = clampNumber(currentY - config.distancePx, 0, maxScrollY);
        break;
      case 'SCROLL_TOP':
        destinationY = 0;
        isJump = true;
        break;
      case 'SCROLL_BOTTOM':
        destinationY = maxScrollY;
        isJump = true;
        break;
    }

    const travelDistance = Math.abs(destinationY - currentY);
    const pixelsPerMs = 0.4 + (config.speed - 1) * 0.45;
    const durationMs = isJump
      ? clampNumber(travelDistance / (pixelsPerMs * 2), 180, 700)
      : clampNumber(travelDistance / pixelsPerMs, 120, 650);

    animateTo(target, destinationY, durationMs);

    return {
      action: payload.action,
      scrollY: destinationY,
      maxScrollY,
      stopped: false,
    };
  };

  return {
    execute,
    stop,
    isAnimating: () => activeFrameId !== null,
  };
}

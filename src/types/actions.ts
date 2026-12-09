export type ScrollActionType =
  | 'SCROLL_UP'
  | 'SCROLL_DOWN'
  | 'SCROLL_TOP'
  | 'SCROLL_BOTTOM'
  | 'STOP_SCROLLING';

export interface ScrollConfig {
  /** Scroll distance in pixels for relative up/down actions. */
  distancePx: number;
  /** Scroll speed level from 1 (slowest) to 5 (fastest). */
  speed: number;
}

export interface ScrollActionPayload {
  action: ScrollActionType;
  config?: Partial<ScrollConfig>;
}

export interface ScrollExecutionResult {
  action: ScrollActionType;
  scrollY: number;
  maxScrollY: number;
  stopped: boolean;
}

export const DEFAULT_SCROLL_CONFIG: ScrollConfig = {
  distancePx: 320,
  speed: 3,
};

export const SCROLL_LIMITS = {
  minDistancePx: 40,
  maxDistancePx: 2000,
  minSpeed: 1,
  maxSpeed: 5,
} as const;

const VALID_SCROLL_ACTIONS = new Set<string>([
  'SCROLL_UP',
  'SCROLL_DOWN',
  'SCROLL_TOP',
  'SCROLL_BOTTOM',
  'STOP_SCROLLING',
]);

export function isScrollActionType(value: unknown): value is ScrollActionType {
  return typeof value === 'string' && VALID_SCROLL_ACTIONS.has(value);
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

export function normalizeScrollConfig(
  partial?: Partial<ScrollConfig>
): ScrollConfig {
  const distancePx =
    typeof partial?.distancePx === 'number' &&
    Number.isFinite(partial.distancePx)
      ? clampNumber(
          partial.distancePx,
          SCROLL_LIMITS.minDistancePx,
          SCROLL_LIMITS.maxDistancePx
        )
      : DEFAULT_SCROLL_CONFIG.distancePx;

  const speed =
    typeof partial?.speed === 'number' && Number.isFinite(partial.speed)
      ? clampNumber(partial.speed, SCROLL_LIMITS.minSpeed, SCROLL_LIMITS.maxSpeed)
      : DEFAULT_SCROLL_CONFIG.speed;

  return { distancePx, speed };
}

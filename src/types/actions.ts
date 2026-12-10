export type ScrollActionType =
  | 'SCROLL_UP'
  | 'SCROLL_DOWN'
  | 'SCROLL_TOP'
  | 'SCROLL_BOTTOM'
  | 'STOP_SCROLLING';

export type MediaActionType =
  | 'VIDEO_PLAY'
  | 'VIDEO_PAUSE'
  | 'VIDEO_MUTE'
  | 'VIDEO_UNMUTE'
  | 'VIDEO_SKIP_FORWARD'
  | 'VIDEO_REWIND'
  | 'VIDEO_FULLSCREEN'
  | 'VIDEO_NEXT';

export type BrowserNavActionType =
  | 'NAV_BACK'
  | 'NAV_FORWARD'
  | 'NAV_REFRESH'
  | 'TAB_NEXT'
  | 'TAB_PREV'
  | 'TAB_CLOSE';

export type ExtensionActionType =
  | ScrollActionType
  | MediaActionType
  | BrowserNavActionType;

export interface ScrollConfig {
  /** Scroll distance in pixels for relative up/down actions. */
  distancePx: number;
  /** Scroll speed level from 1 (slowest) to 5 (fastest). */
  speed: number;
}

export interface ActionPayload {
  action: ExtensionActionType;
  config?: Partial<ScrollConfig>;
  showHud?: boolean;
  hudLabel?: string;
}

export type ScrollActionPayload = ActionPayload;

export interface ScrollExecutionResult {
  action: ExtensionActionType;
  scrollY: number;
  maxScrollY: number;
  stopped: boolean;
  detail?: string;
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

const SCROLL_ACTIONS = new Set<string>([
  'SCROLL_UP',
  'SCROLL_DOWN',
  'SCROLL_TOP',
  'SCROLL_BOTTOM',
  'STOP_SCROLLING',
]);

const MEDIA_ACTIONS = new Set<string>([
  'VIDEO_PLAY',
  'VIDEO_PAUSE',
  'VIDEO_MUTE',
  'VIDEO_UNMUTE',
  'VIDEO_SKIP_FORWARD',
  'VIDEO_REWIND',
  'VIDEO_FULLSCREEN',
  'VIDEO_NEXT',
]);

const BROWSER_NAV_ACTIONS = new Set<string>([
  'NAV_BACK',
  'NAV_FORWARD',
  'NAV_REFRESH',
  'TAB_NEXT',
  'TAB_PREV',
  'TAB_CLOSE',
]);

export function isScrollActionType(value: unknown): value is ScrollActionType {
  return typeof value === 'string' && SCROLL_ACTIONS.has(value);
}

export function isMediaActionType(value: unknown): value is MediaActionType {
  return typeof value === 'string' && MEDIA_ACTIONS.has(value);
}

export function isBrowserNavActionType(
  value: unknown
): value is BrowserNavActionType {
  return typeof value === 'string' && BROWSER_NAV_ACTIONS.has(value);
}

export function isExtensionActionType(
  value: unknown
): value is ExtensionActionType {
  return (
    isScrollActionType(value) ||
    isMediaActionType(value) ||
    isBrowserNavActionType(value)
  );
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

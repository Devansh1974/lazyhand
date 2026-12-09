import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchScrollAction, isRestrictedTabUrl } from '../core';
import {
  DEFAULT_SCROLL_CONFIG,
  isScrollActionType,
  normalizeScrollConfig,
  SCROLL_LIMITS,
} from '../types/actions';
import { isExtensionMessage } from '../types/messages';

describe('scroll action validation & config', () => {
  it('validates supported scroll action types', () => {
    expect(isScrollActionType('SCROLL_UP')).toBe(true);
    expect(isScrollActionType('SCROLL_DOWN')).toBe(true);
    expect(isScrollActionType('SCROLL_TOP')).toBe(true);
    expect(isScrollActionType('SCROLL_BOTTOM')).toBe(true);
    expect(isScrollActionType('STOP_SCROLLING')).toBe(true);
    expect(isScrollActionType('EVAL_JS')).toBe(false);
    expect(isScrollActionType(null)).toBe(false);
  });

  it('normalizes and clamps scroll config values', () => {
    expect(normalizeScrollConfig()).toEqual(DEFAULT_SCROLL_CONFIG);
    expect(
      normalizeScrollConfig({ distancePx: 10, speed: 99 })
    ).toEqual({
      distancePx: SCROLL_LIMITS.minDistancePx,
      speed: SCROLL_LIMITS.maxSpeed,
    });
    expect(
      normalizeScrollConfig({ distancePx: 5000, speed: -2 })
    ).toEqual({
      distancePx: SCROLL_LIMITS.maxDistancePx,
      speed: SCROLL_LIMITS.minSpeed,
    });
  });

  it('validates EXECUTE_ACTION messages', () => {
    expect(
      isExtensionMessage({
        type: 'EXECUTE_ACTION',
        timestamp: 1000,
        payload: { action: 'SCROLL_DOWN' },
      })
    ).toBe(true);

    expect(
      isExtensionMessage({
        type: 'EXECUTE_ACTION',
        timestamp: 1000,
        payload: { action: 'INVALID' },
      })
    ).toBe(false);
  });

  it('detects restricted browser URLs', () => {
    expect(isRestrictedTabUrl('chrome://extensions')).toBe(true);
    expect(isRestrictedTabUrl('https://chromewebstore.google.com/detail/x')).toBe(true);
    expect(isRestrictedTabUrl('https://example.com')).toBe(false);
    expect(isRestrictedTabUrl(undefined)).toBe(false);
  });
});

describe('dispatchScrollAction', () => {
  const originalChrome = globalThis.chrome;
  let queryMock: ReturnType<typeof vi.fn<() => Promise<chrome.tabs.Tab[]>>>;
  let sendMessageMock: ReturnType<
    typeof vi.fn<(tabId: number, message: unknown) => Promise<unknown>>
  >;

  beforeEach(() => {
    queryMock = vi.fn<() => Promise<chrome.tabs.Tab[]>>();
    sendMessageMock =
      vi.fn<(tabId: number, message: unknown) => Promise<unknown>>();

    globalThis.chrome = {
      tabs: {
        query: queryMock,
        sendMessage: sendMessageMock,
      },
    } as unknown as typeof chrome;
  });

  afterEach(() => {
    globalThis.chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('rejects unsupported actions before querying tabs', async () => {
    const res = await dispatchScrollAction({
      action: 'INVALID' as never,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toBe('Invalid or unsupported scroll action.');
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('returns clear error when no active tab exists', async () => {
    queryMock.mockResolvedValue([]);

    const res = await dispatchScrollAction({ action: 'SCROLL_DOWN' });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('No active browser tab found.');
  });

  it('returns clear error for restricted pages', async () => {
    queryMock.mockResolvedValue([
      { id: 7, url: 'chrome://settings' } as chrome.tabs.Tab,
    ]);

    const res = await dispatchScrollAction({ action: 'SCROLL_DOWN' });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('restricted browser');
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('dispatches validated action to the current active tab only', async () => {
    queryMock.mockResolvedValueOnce([
      { id: 10, url: 'https://example.com/a' } as chrome.tabs.Tab,
    ]);
    sendMessageMock.mockResolvedValue({
      ok: true,
      data: {
        action: 'SCROLL_DOWN',
        scrollY: 320,
        maxScrollY: 2000,
        stopped: false,
      },
    });

    const first = await dispatchScrollAction({
      action: 'SCROLL_DOWN',
      config: { distancePx: 320, speed: 3 },
    });
    expect(first.ok).toBe(true);
    expect(sendMessageMock).toHaveBeenLastCalledWith(
      10,
      expect.objectContaining({
        type: 'EXECUTE_ACTION',
        payload: {
          action: 'SCROLL_DOWN',
          config: { distancePx: 320, speed: 3 },
        },
      })
    );

    // Simulate user switching to another tab
    queryMock.mockResolvedValueOnce([
      { id: 25, url: 'https://example.com/b' } as chrome.tabs.Tab,
    ]);

    await dispatchScrollAction({ action: 'SCROLL_UP' });
    expect(sendMessageMock).toHaveBeenLastCalledWith(
      25,
      expect.objectContaining({ type: 'EXECUTE_ACTION' })
    );
  });

  it('injects content script and retries when receiving end does not exist', async () => {
    const executeScriptMock = vi.fn().mockResolvedValue([]);
    (chrome as unknown as { scripting: unknown }).scripting = {
      executeScript: executeScriptMock,
    };

    queryMock.mockResolvedValue([
      { id: 99, url: 'https://en.wikipedia.org/wiki/India' } as chrome.tabs.Tab,
    ]);
    sendMessageMock
      .mockRejectedValueOnce(
        new Error('Could not establish connection. Receiving end does not exist.')
      )
      .mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'SCROLL_DOWN',
          scrollY: 320,
          maxScrollY: 5000,
          stopped: false,
        },
      });

    const res = await dispatchScrollAction({ action: 'SCROLL_DOWN' });
    expect(executeScriptMock).toHaveBeenCalledWith({
      target: { tabId: 99 },
      files: ['content.js'],
    });
    expect(res.ok).toBe(true);
    expect(res.data?.scrollY).toBe(320);
  });
});

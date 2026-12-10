import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleBackgroundMessage } from '../background';
import { handleContentMessage } from '../content';
import { isExtensionMessage } from '../types/messages';
import { formatError } from '../utils/logger';

describe('isExtensionMessage', () => {
  it('accepts valid extension messages', () => {
    expect(
      isExtensionMessage({ type: 'PING_BACKGROUND', timestamp: Date.now() })
    ).toBe(true);
    expect(
      isExtensionMessage({ type: 'PING_CONTENT', timestamp: 123456 })
    ).toBe(true);
    expect(
      isExtensionMessage({
        type: 'CHECK_CONTENT_CONNECTION',
        timestamp: 123456,
      })
    ).toBe(true);
  });

  it('rejects malformed or unknown messages', () => {
    expect(isExtensionMessage(null)).toBe(false);
    expect(isExtensionMessage('PING_BACKGROUND')).toBe(false);
    expect(isExtensionMessage({ type: 'UNKNOWN', timestamp: 123 })).toBe(false);
    expect(isExtensionMessage({ type: 'PING_BACKGROUND' })).toBe(false);
    expect(
      isExtensionMessage({ type: 'PING_BACKGROUND', timestamp: Number.NaN })
    ).toBe(false);
  });
});

describe('formatError', () => {
  it('formats Error instances, strings, and objects safely', () => {
    expect(formatError(new Error('Boom'))).toBe('Boom');
    expect(formatError('Plain error')).toBe('Plain error');
    expect(formatError({ code: 500 })).toBe('{"code":500}');
  });
});

describe('handleBackgroundMessage', () => {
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
      runtime: {
        getManifest: vi.fn(() => ({ version: '0.1.0' })),
      },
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

  it('responds to PING_BACKGROUND with version metadata', async () => {
    const res = await handleBackgroundMessage({
      type: 'PING_BACKGROUND',
      timestamp: 1000,
    });

    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      source: 'background',
      version: '0.1.0',
    });
  });

  it('returns clear error when no active tab is found', async () => {
    queryMock.mockResolvedValue([]);

    const res = await handleBackgroundMessage({
      type: 'CHECK_CONTENT_CONNECTION',
      timestamp: 1000,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toBe('No active browser tab found.');
  });

  it('forwards PING_CONTENT to the active tab and returns its response', async () => {
    queryMock.mockResolvedValue([{ id: 42 } as chrome.tabs.Tab]);
    sendMessageMock.mockResolvedValue({
      ok: true,
      data: {
        source: 'content',
        url: 'https://example.com',
        title: 'Example Domain',
        timestamp: 2000,
      },
    });

    const res = await handleBackgroundMessage({
      type: 'CHECK_CONTENT_CONNECTION',
      timestamp: 1000,
    });

    expect(sendMessageMock).toHaveBeenCalledWith(
      42,
      expect.objectContaining({ type: 'PING_CONTENT' })
    );
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      source: 'content',
      url: 'https://example.com',
      title: 'Example Domain',
    });
  });

  it('rejects invalid message payloads', async () => {
    const res = await handleBackgroundMessage({ bad: true });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Invalid extension message format.');
  });
});

describe('handleContentMessage', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  beforeEach(() => {
    globalThis.window = {
      location: { href: 'https://example.org/article' },
    } as unknown as Window & typeof globalThis;
    globalThis.document = {
      title: 'Test Article',
    } as unknown as Document;
  });

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  });

  it('responds to PING_CONTENT with page metadata', async () => {
    const res = await handleContentMessage({
      type: 'PING_CONTENT',
      timestamp: 1000,
    });

    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      source: 'content',
      url: 'https://example.org/article',
      title: 'Test Article',
    });
  });

  it('rejects unsupported message types', async () => {
    const res = await handleContentMessage({
      type: 'PING_BACKGROUND',
      timestamp: 1000,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toContain('Unsupported message type');
  });
});

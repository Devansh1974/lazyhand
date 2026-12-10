import {
  isMediaActionType,
  isScrollActionType,
  type ScrollExecutionResult,
} from '../types/actions';
import {
  isExtensionMessage,
  type ContentHealthData,
  type ExtensionResponse,
} from '../types/messages';
import { createLogger, formatError } from '../utils/logger';
import { showHudToast } from './hud-toast';
import { createMediaController, type MediaController } from './media-controller';
import {
  createScrollController,
  type ScrollController,
} from './scroll-controller';

const logger = createLogger('Content');

declare global {
  interface Window {
    __lazyHandContentInitialized?: boolean;
  }
}

let defaultScrollController: ScrollController | null = null;
let defaultMediaController: MediaController | null = null;

function getDefaultScrollController(): ScrollController {
  if (!defaultScrollController) {
    defaultScrollController = createScrollController();
  }
  return defaultScrollController;
}

function getDefaultMediaController(): MediaController {
  if (!defaultMediaController) {
    defaultMediaController = createMediaController();
  }
  return defaultMediaController;
}

const ACTION_LABELS: Record<string, string> = {
  SCROLL_UP: 'Scroll Up',
  SCROLL_DOWN: 'Scroll Down',
  SCROLL_TOP: 'Go to Top',
  SCROLL_BOTTOM: 'Go to Bottom',
  STOP_SCROLLING: 'Stopped',
  VIDEO_PLAY: 'Video: Play',
  VIDEO_PAUSE: 'Video: Pause',
  VIDEO_MUTE: 'Video: Muted',
  VIDEO_UNMUTE: 'Video: Unmuted',
  VIDEO_SKIP_FORWARD: 'Video: +10s',
  VIDEO_REWIND: 'Video: -10s',
  VIDEO_FULLSCREEN: 'Video: Fullscreen',
  VIDEO_NEXT: 'Video: Next',
};

export async function handleContentMessage(
  message: unknown,
  scrollController?: ScrollController,
  mediaController?: MediaController
): Promise<ExtensionResponse<ContentHealthData | ScrollExecutionResult>> {
  if (!isExtensionMessage(message)) {
    return {
      ok: false,
      error: 'Invalid extension message format.',
    };
  }

  if (message.type === 'PING_CONTENT') {
    return {
      ok: true,
      data: {
        source: 'content',
        url: window.location.href,
        title: document.title,
        timestamp: Date.now(),
      },
    };
  }

  if (message.type === 'SHOW_HUD') {
    showHudToast(message.text);
    return { ok: true };
  }

  if (message.type === 'EXECUTE_ACTION') {
    const { action, showHud = true, hudLabel } = message.payload;

    if (isScrollActionType(action)) {
      const activeScroll = scrollController ?? getDefaultScrollController();
      const result = activeScroll.execute(message.payload);
      if (showHud) {
        showHudToast(hudLabel ?? `LazyHand: ${ACTION_LABELS[action] ?? action}`);
      }
      return {
        ok: true,
        data: result,
      };
    }

    if (isMediaActionType(action)) {
      const activeMedia = mediaController ?? getDefaultMediaController();
      const result = await activeMedia.execute(action);
      if (result.ok && showHud) {
        showHudToast(hudLabel ?? `LazyHand: ${ACTION_LABELS[action] ?? action}`);
      }
      return result;
    }

    return {
      ok: false,
      error: `Action ${action} is not handled by content script.`,
    };
  }

  return {
    ok: false,
    error: `Unsupported message type for content script: ${message.type}`,
  };
}

function initContentScript(): void {
  if (typeof window === 'undefined' || window.__lazyHandContentInitialized) {
    return;
  }

  window.__lazyHandContentInitialized = true;

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      void (async () => {
        try {
          const response = await handleContentMessage(message);
          sendResponse(response);
        } catch (error) {
          logger.error(
            'Error handling content script message.',
            formatError(error)
          );
          sendResponse({ ok: false, error: formatError(error) });
        }
      })();
      return true;
    });

    logger.debug('Content script initialized.');
  }
}

initContentScript();

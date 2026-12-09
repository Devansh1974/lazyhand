import type { ScrollExecutionResult } from '../types/actions';
import {
  isExtensionMessage,
  type ContentHealthData,
  type ExtensionResponse,
} from '../types/messages';
import { createLogger, formatError } from '../utils/logger';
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

function getDefaultScrollController(): ScrollController {
  if (!defaultScrollController) {
    defaultScrollController = createScrollController();
  }
  return defaultScrollController;
}

export function handleContentMessage(
  message: unknown,
  controller?: ScrollController
): ExtensionResponse<ContentHealthData | ScrollExecutionResult> {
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

  if (message.type === 'EXECUTE_ACTION') {
    const activeController = controller ?? getDefaultScrollController();
    const result = activeController.execute(message.payload);
    return {
      ok: true,
      data: result,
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
      try {
        const response = handleContentMessage(message);
        sendResponse(response);
      } catch (error) {
        logger.error('Error handling content script message.', formatError(error));
        sendResponse({ ok: false, error: formatError(error) });
      }
      return false;
    });

    logger.debug('Content script initialized.');
  }
}

initContentScript();

import { sendTabMessage } from '../services/messaging/runtime';
import {
  isScrollActionType,
  normalizeScrollConfig,
  type ScrollActionPayload,
  type ScrollExecutionResult,
} from '../types/actions';
import type { ExtensionResponse } from '../types/messages';
import { createLogger, formatError } from '../utils/logger';

const logger = createLogger('ActionDispatcher');

const RESTRICTED_URL_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'devtools://',
  'view-source:',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

export function isRestrictedTabUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  const normalized = url.toLowerCase();
  return RESTRICTED_URL_PREFIXES.some((prefix) =>
    normalized.startsWith(prefix)
  );
}

/**
 * Validates a scroll action payload and dispatches it to the currently active tab.
 */
export async function dispatchScrollAction(
  payload: ScrollActionPayload
): Promise<ExtensionResponse<ScrollExecutionResult>> {
  if (!payload || !isScrollActionType(payload.action)) {
    return {
      ok: false,
      error: 'Invalid or unsupported scroll action.',
    };
  }

  const normalizedConfig = normalizeScrollConfig(payload.config);

  try {
    const tabs = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    const activeTab = tabs[0];

    if (!activeTab || activeTab.id === undefined) {
      return {
        ok: false,
        error: 'No active browser tab found.',
      };
    }

    if (isRestrictedTabUrl(activeTab.url)) {
      return {
        ok: false,
        error: 'Cannot scroll restricted browser or Chrome Web Store pages.',
      };
    }

    let response = await sendTabMessage<ScrollExecutionResult>(activeTab.id, {
      type: 'EXECUTE_ACTION',
      timestamp: Date.now(),
      payload: {
        action: payload.action,
        config: normalizedConfig,
      },
    });

    // If the tab was already open before the extension loaded, inject content.js once and retry.
    if (
      !response.ok &&
      response.error?.includes('Receiving end does not exist') &&
      chrome.scripting?.executeScript
    ) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          files: ['content.js'],
        });
        response = await sendTabMessage<ScrollExecutionResult>(activeTab.id, {
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: {
            action: payload.action,
            config: normalizedConfig,
          },
        });
      } catch (injectError) {
        logger.warn(
          'Fallback content script injection failed.',
          formatError(injectError)
        );
      }
    }

    if (!response.ok) {
      logger.warn('Content script failed to execute action.', response.error);
      return {
        ok: false,
        error:
          response.error ??
          'Unable to reach this page. It may be restricted or need a refresh.',
      };
    }

    return response;
  } catch (error) {
    const message = formatError(error);
    logger.error('Failed to dispatch scroll action.', message);
    return {
      ok: false,
      error: message,
    };
  }
}

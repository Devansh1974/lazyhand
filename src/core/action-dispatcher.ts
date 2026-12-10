import { sendTabMessage } from '../services/messaging/runtime';
import {
  isBrowserNavActionType,
  isExtensionActionType,
  normalizeScrollConfig,
  type ActionPayload,
  type BrowserNavActionType,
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

async function executeBrowserNavAction(
  action: BrowserNavActionType,
  activeTab: chrome.tabs.Tab
): Promise<ExtensionResponse<ScrollExecutionResult>> {
  const tabId = activeTab.id;
  if (tabId === undefined) {
    return { ok: false, error: 'No active browser tab found.' };
  }

  switch (action) {
    case 'NAV_BACK':
      await chrome.tabs.goBack(tabId);
      return {
        ok: true,
        data: { action, scrollY: 0, maxScrollY: 0, stopped: false, detail: 'Back' },
      };

    case 'NAV_FORWARD':
      await chrome.tabs.goForward(tabId);
      return {
        ok: true,
        data: {
          action,
          scrollY: 0,
          maxScrollY: 0,
          stopped: false,
          detail: 'Forward',
        },
      };

    case 'NAV_REFRESH':
      await chrome.tabs.reload(tabId);
      return {
        ok: true,
        data: {
          action,
          scrollY: 0,
          maxScrollY: 0,
          stopped: false,
          detail: 'Refreshed',
        },
      };

    case 'TAB_NEXT':
    case 'TAB_PREV': {
      const windowTabs = await chrome.tabs.query({
        windowId: activeTab.windowId,
      });
      if (windowTabs.length <= 1) {
        return {
          ok: true,
          data: {
            action,
            scrollY: 0,
            maxScrollY: 0,
            stopped: false,
            detail: 'Only one tab open',
          },
        };
      }
      const currentIdx = windowTabs.findIndex((t) => t.id === tabId);
      const offset = action === 'TAB_NEXT' ? 1 : -1;
      const nextIdx =
        (currentIdx + offset + windowTabs.length) % windowTabs.length;
      const targetTab = windowTabs[nextIdx];
      if (targetTab?.id !== undefined) {
        await chrome.tabs.update(targetTab.id, { active: true });
      }
      return {
        ok: true,
        data: {
          action,
          scrollY: 0,
          maxScrollY: 0,
          stopped: false,
          detail: targetTab?.title ?? 'Switched tab',
        },
      };
    }

    case 'TAB_CLOSE':
      await chrome.tabs.remove(tabId);
      return {
        ok: true,
        data: {
          action,
          scrollY: 0,
          maxScrollY: 0,
          stopped: false,
          detail: 'Closed tab',
        },
      };
  }
}

/**
 * Validates an action payload and dispatches it to the active tab or browser tabs API.
 */
export async function dispatchScrollAction(
  payload: ActionPayload
): Promise<ExtensionResponse<ScrollExecutionResult>> {
  if (!payload || !isExtensionActionType(payload.action)) {
    return {
      ok: false,
      error: 'Invalid or unsupported action.',
    };
  }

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

    if (isBrowserNavActionType(payload.action)) {
      return await executeBrowserNavAction(payload.action, activeTab);
    }

    if (isRestrictedTabUrl(activeTab.url)) {
      return {
        ok: false,
        error: 'Cannot control restricted browser or Chrome Web Store pages.',
      };
    }

    const normalizedConfig = normalizeScrollConfig(payload.config);
    const outgoingPayload: ActionPayload = {
      action: payload.action,
      config: normalizedConfig,
      showHud: payload.showHud,
      hudLabel: payload.hudLabel,
    };

    let response = await sendTabMessage<ScrollExecutionResult>(activeTab.id, {
      type: 'EXECUTE_ACTION',
      timestamp: Date.now(),
      payload: outgoingPayload,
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
          payload: outgoingPayload,
        });
      } catch (injectError) {
        const injectMsg = formatError(injectError);
        logger.warn('Fallback content script injection failed.', injectMsg);
        if (
          injectMsg.toLowerCase().includes('cannot access') ||
          injectMsg.toLowerCase().includes('restricted')
        ) {
          return {
            ok: false,
            error:
              'This page is restricted by Chrome (e.g. chrome:// or Web Store) and cannot be controlled.',
          };
        }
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
    logger.error('Failed to dispatch action.', message);
    return {
      ok: false,
      error: message,
    };
  }
}

export const dispatchAction = dispatchScrollAction;

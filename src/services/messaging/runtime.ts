import type { ExtensionMessage, ExtensionResponse } from '../../types/messages';
import { formatError } from '../../utils/logger';

/**
 * Sends a typed message to the background service worker (or other extension page).
 */
export async function sendRuntimeMessage<T = unknown>(
  message: ExtensionMessage
): Promise<ExtensionResponse<T>> {
  try {
    const response = (await chrome.runtime.sendMessage(message)) as
      | ExtensionResponse<T>
      | undefined;

    if (!response || typeof response.ok !== 'boolean') {
      return {
        ok: false,
        error: 'No valid response received from extension runtime.',
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: formatError(error),
    };
  }
}

/**
 * Sends a typed message to a specific tab's content script.
 */
export async function sendTabMessage<T = unknown>(
  tabId: number,
  message: ExtensionMessage
): Promise<ExtensionResponse<T>> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, message)) as
      | ExtensionResponse<T>
      | undefined;

    if (!response || typeof response.ok !== 'boolean') {
      return {
        ok: false,
        error: 'No valid response received from content script.',
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: formatError(error),
    };
  }
}

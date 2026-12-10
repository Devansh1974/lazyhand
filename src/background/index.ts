import { dispatchScrollAction } from '../core';
import { sendTabMessage } from '../services/messaging/runtime';
import type { ScrollExecutionResult } from '../types/actions';
import {
  isExtensionMessage,
  type ActiveTabInfo,
  type BackgroundHealthData,
  type ContentHealthData,
  type ExtensionResponse,
  type ShortcutCommandId,
} from '../types/messages';
import { createLogger, formatError } from '../utils/logger';

const logger = createLogger('Background');

async function configureSidePanel(): Promise<void> {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    logger.info('Side panel behavior configured (openPanelOnActionClick: true).');
  } catch (error) {
    logger.error('Failed to configure side panel behavior.', formatError(error));
  }
}

export async function handleBackgroundMessage(
  message: unknown
): Promise<
  ExtensionResponse<
    | BackgroundHealthData
    | ContentHealthData
    | ScrollExecutionResult
    | ActiveTabInfo
  >
> {
  if (!isExtensionMessage(message)) {
    return {
      ok: false,
      error: 'Invalid extension message format.',
    };
  }

  switch (message.type) {
    case 'PING_BACKGROUND': {
      const version = chrome.runtime.getManifest().version;
      return {
        ok: true,
        data: {
          source: 'background',
          timestamp: Date.now(),
          version,
        },
      };
    }

    case 'CHECK_CONTENT_CONNECTION': {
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

        const response = await sendTabMessage<ContentHealthData>(activeTab.id, {
          type: 'PING_CONTENT',
          timestamp: Date.now(),
        });

        if (!response.ok) {
          return {
            ok: false,
            error:
              response.error ??
              'Content script is not reachable on this tab (page may be restricted or need reload).',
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

    case 'EXECUTE_ACTION': {
      return dispatchScrollAction(message.payload);
    }

    case 'GET_ACTIVE_TAB_INFO': {
      try {
        const tabs = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        const activeTab = tabs[0];
        if (!activeTab || activeTab.id === undefined) {
          return { ok: false, error: 'No active browser tab found.' };
        }
        let hostname: string | null = null;
        if (activeTab.url) {
          try {
            hostname = new URL(activeTab.url).hostname || null;
          } catch {
            hostname = null;
          }
        }
        return {
          ok: true,
          data: {
            tabId: activeTab.id,
            hostname,
            url: activeTab.url ?? null,
            title: activeTab.title ?? null,
          },
        };
      } catch (error) {
        return { ok: false, error: formatError(error) };
      }
    }

    default:
      return {
        ok: false,
        error: `Unsupported message type for background: ${message.type}`,
      };
  }
}

export async function handleShortcutCommand(command: string): Promise<void> {
  if (command !== 'toggle-pause' && command !== 'stop-mode') {
    return;
  }

  const typedCommand: ShortcutCommandId = command;
  try {
    await chrome.runtime.sendMessage({
      type: 'COMMAND_SHORTCUT',
      command: typedCommand,
      timestamp: Date.now(),
    });
  } catch {
    // Side panel may be closed; no active receiver is expected in that case.
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onInstalled.addListener(() => {
    logger.info('Extension installed/updated.');
    void configureSidePanel();
  });

  chrome.runtime.onStartup.addListener(() => {
    logger.info('Extension startup.');
    void configureSidePanel();
  });

  if (chrome.commands?.onCommand) {
    chrome.commands.onCommand.addListener((command) => {
      void handleShortcutCommand(command);
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      const response = await handleBackgroundMessage(message);
      sendResponse(response);
    })().catch((error: unknown) => {
      logger.error('Unhandled error in background message listener.', formatError(error));
      sendResponse({ ok: false, error: formatError(error) });
    });

    return true;
  });

  void configureSidePanel();
}

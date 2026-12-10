import {
  isExtensionActionType,
  type ActionPayload,
} from './actions';

export type MessageTarget = 'background' | 'content' | 'sidepanel';

export interface PingBackgroundMessage {
  type: 'PING_BACKGROUND';
  timestamp: number;
}

export interface PingContentMessage {
  type: 'PING_CONTENT';
  timestamp: number;
}

export interface CheckContentConnectionMessage {
  type: 'CHECK_CONTENT_CONNECTION';
  timestamp: number;
}

export interface ExecuteActionMessage {
  type: 'EXECUTE_ACTION';
  timestamp: number;
  payload: ActionPayload;
}

export interface GetActiveTabInfoMessage {
  type: 'GET_ACTIVE_TAB_INFO';
  timestamp: number;
}

export interface ActiveTabInfo {
  tabId: number;
  hostname: string | null;
  url: string | null;
  title: string | null;
}

export interface ShowHudMessage {
  type: 'SHOW_HUD';
  text: string;
  timestamp: number;
}

export type ShortcutCommandId = 'toggle-pause' | 'stop-mode';

export interface CommandShortcutMessage {
  type: 'COMMAND_SHORTCUT';
  command: ShortcutCommandId;
  timestamp: number;
}

export type ExtensionMessage =
  | PingBackgroundMessage
  | PingContentMessage
  | CheckContentConnectionMessage
  | ExecuteActionMessage
  | GetActiveTabInfoMessage
  | ShowHudMessage
  | CommandShortcutMessage;

export interface ExtensionResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface BackgroundHealthData {
  source: 'background';
  timestamp: number;
  version: string;
}

export interface ContentHealthData {
  source: 'content';
  url: string;
  title: string;
  timestamp: number;
}

const VALID_MESSAGE_TYPES = new Set<string>([
  'PING_BACKGROUND',
  'PING_CONTENT',
  'CHECK_CONTENT_CONNECTION',
  'EXECUTE_ACTION',
  'GET_ACTIVE_TAB_INFO',
  'SHOW_HUD',
  'COMMAND_SHORTCUT',
]);

/**
 * Runtime type guard to validate incoming extension messages before processing.
 */
export function isExtensionMessage(value: unknown): value is ExtensionMessage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.type !== 'string' ||
    !VALID_MESSAGE_TYPES.has(candidate.type) ||
    typeof candidate.timestamp !== 'number' ||
    !Number.isFinite(candidate.timestamp)
  ) {
    return false;
  }

  if (candidate.type === 'EXECUTE_ACTION') {
    const payload = candidate.payload;
    if (typeof payload !== 'object' || payload === null) {
      return false;
    }
    const actionPayload = payload as Record<string, unknown>;
    return isExtensionActionType(actionPayload.action);
  }

  if (candidate.type === 'SHOW_HUD') {
    return typeof candidate.text === 'string';
  }

  if (candidate.type === 'COMMAND_SHORTCUT') {
    return (
      candidate.command === 'toggle-pause' || candidate.command === 'stop-mode'
    );
  }

  return true;
}

import {
  isScrollActionType,
  type ScrollActionPayload,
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
  payload: ScrollActionPayload;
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
    return isScrollActionType(actionPayload.action);
  }

  if (candidate.type === 'COMMAND_SHORTCUT') {
    return (
      candidate.command === 'toggle-pause' || candidate.command === 'stop-mode'
    );
  }

  return true;
}

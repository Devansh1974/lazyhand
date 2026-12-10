import type {
  ActionPayload,
  ExtensionActionType,
  ScrollConfig,
  ScrollExecutionResult,
} from '../../types/actions';
import type { GestureEvent } from '../../types/calibration';
import type { ExtensionResponse } from '../../types/messages';

export function mapGestureEventToAction(
  event: GestureEvent
): ExtensionActionType | null {
  switch (event.type) {
    case 'NOD_DOWN':
      return 'SCROLL_DOWN';
    case 'NOD_UP':
      return 'SCROLL_UP';
    case 'TILT_RIGHT':
      return 'VIDEO_SKIP_FORWARD';
    case 'TILT_LEFT':
      return 'VIDEO_REWIND';
    case 'FACE_LOST':
      return 'STOP_SCROLLING';
    case 'REARMED':
      return null;
  }
}

export interface GestureActionBridgeOptions {
  sendAction: (
    payload: ActionPayload
  ) => Promise<ExtensionResponse<ScrollExecutionResult>>;
  getScrollConfig: () => ScrollConfig;
  getShowHud?: () => boolean;
  onResult?: (
    action: ExtensionActionType,
    response: ExtensionResponse<ScrollExecutionResult>
  ) => void;
}

/**
 * Bridges discrete gesture events to typed action dispatches,
 * preventing overlapping duplicate messages.
 */
export class GestureActionBridge {
  private readonly options: GestureActionBridgeOptions;
  private enabled = true;
  private isDispatching = false;

  constructor(options: GestureActionBridgeOptions) {
    this.options = options;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public async handleGestureEvent(
    event: GestureEvent
  ): Promise<ExtensionResponse<ScrollExecutionResult> | null> {
    if (!this.enabled) {
      return null;
    }

    const action = mapGestureEventToAction(event);
    if (!action) {
      return null;
    }

    if (this.isDispatching) {
      return null;
    }

    this.isDispatching = true;
    try {
      const response = await this.options.sendAction({
        action,
        config: this.options.getScrollConfig(),
        showHud: this.options.getShowHud?.() ?? true,
      });
      this.options.onResult?.(action, response);
      return response;
    } finally {
      this.isDispatching = false;
    }
  }
}

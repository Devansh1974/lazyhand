import type {
  MediaActionType,
  ScrollExecutionResult,
} from '../types/actions';
import { formatError } from '../utils/logger';

export interface VideoElementLike {
  paused: boolean;
  ended: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  play: () => Promise<void>;
  pause: () => void;
  requestFullscreen?: () => Promise<void>;
  getBoundingClientRect?: () => { width: number; height: number };
}

export interface MediaEnvironment {
  findVideo: () => VideoElementLike | null;
  findNextButton: () => { click: () => void } | null;
  isFullscreen: () => boolean;
  exitFullscreen: () => Promise<void>;
}

function createDefaultMediaEnv(): MediaEnvironment {
  return {
    findVideo: () => {
      const videos = Array.from(document.querySelectorAll('video'));
      if (videos.length === 0) {
        return null;
      }
      const playing = videos.find((v) => !v.paused && !v.ended);
      if (playing) {
        return playing;
      }
      // Prefer largest visible video element
      return videos.reduce((best, current) => {
        const bestRect = best.getBoundingClientRect();
        const curRect = current.getBoundingClientRect();
        const bestArea = bestRect.width * bestRect.height;
        const curArea = curRect.width * curRect.height;
        return curArea > bestArea ? current : best;
      });
    },
    findNextButton: () => {
      return document.querySelector<HTMLElement>(
        '.ytp-next-button, button[aria-label*="Next video" i], a[aria-label*="Next video" i], button[data-testid="next-button"]'
      );
    },
    isFullscreen: () => Boolean(document.fullscreenElement),
    exitFullscreen: async () => {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    },
  };
}

export interface MediaController {
  execute: (
    action: MediaActionType
  ) => Promise<{ ok: boolean; data?: ScrollExecutionResult; error?: string }>;
}

const SKIP_SECONDS = 10;

export function createMediaController(
  env: MediaEnvironment = createDefaultMediaEnv()
): MediaController {
  const execute = async (
    action: MediaActionType
  ): Promise<{ ok: boolean; data?: ScrollExecutionResult; error?: string }> => {
    if (action === 'VIDEO_NEXT') {
      const nextBtn = env.findNextButton();
      if (!nextBtn) {
        return {
          ok: false,
          error: 'No next-video control found on this page.',
        };
      }
      nextBtn.click();
      return {
        ok: true,
        data: {
          action,
          scrollY: 0,
          maxScrollY: 0,
          stopped: false,
          detail: 'Next video triggered',
        },
      };
    }

    const video = env.findVideo();
    if (!video) {
      return {
        ok: false,
        error: 'No active video player found on this page.',
      };
    }

    try {
      switch (action) {
        case 'VIDEO_PLAY':
          await video.play();
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: 'Playing',
            },
          };

        case 'VIDEO_PAUSE':
          video.pause();
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: 'Paused',
            },
          };

        case 'VIDEO_MUTE':
          video.muted = true;
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: 'Muted',
            },
          };

        case 'VIDEO_UNMUTE':
          video.muted = false;
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: 'Unmuted',
            },
          };

        case 'VIDEO_SKIP_FORWARD': {
          const maxTime =
            Number.isFinite(video.duration) && video.duration > 0
              ? video.duration
              : Infinity;
          video.currentTime = Math.min(
            maxTime,
            video.currentTime + SKIP_SECONDS
          );
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: `+${SKIP_SECONDS}s`,
            },
          };
        }

        case 'VIDEO_REWIND':
          video.currentTime = Math.max(0, video.currentTime - SKIP_SECONDS);
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: `-${SKIP_SECONDS}s`,
            },
          };

        case 'VIDEO_FULLSCREEN':
          if (env.isFullscreen()) {
            await env.exitFullscreen();
            return {
              ok: true,
              data: {
                action,
                scrollY: 0,
                maxScrollY: 0,
                stopped: false,
                detail: 'Exited fullscreen',
              },
            };
          }
          if (!video.requestFullscreen) {
            return {
              ok: false,
              error: 'Fullscreen is not supported for this video element.',
            };
          }
          await video.requestFullscreen();
          return {
            ok: true,
            data: {
              action,
              scrollY: 0,
              maxScrollY: 0,
              stopped: false,
              detail: 'Entered fullscreen',
            },
          };
      }
    } catch (error) {
      return {
        ok: false,
        error: formatError(error),
      };
    }
  };

  return { execute };
}

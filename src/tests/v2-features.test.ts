import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMediaController,
  type VideoElementLike,
} from '../content/media-controller';
import { dispatchScrollAction } from '../core';
import {
  AutoReaderController,
  GestureRecognizer,
  mapGestureEventToAction,
  type HeadPose,
} from '../features/head-tracking';
import { matchVoiceCommand } from '../features/voice-control';
import { DEFAULT_CALIBRATION_PROFILE } from '../types/calibration';
import { sanitizeUserSettings } from '../types/settings';

function makePose(pitch: number, yaw = 0, roll = 0): HeadPose {
  return { pitch, yaw, roll, source: 'matrix' };
}

describe('MediaController', () => {
  it('controls HTML5 video playback, mute, seek, fullscreen, and next', async () => {
    const video: VideoElementLike = {
      paused: true,
      ended: false,
      muted: false,
      currentTime: 25,
      duration: 100,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      requestFullscreen: vi.fn().mockResolvedValue(undefined),
    };
    const nextBtn = { click: vi.fn() };
    let fullscreen = false;

    const controller = createMediaController({
      findVideo: () => video,
      findNextButton: () => nextBtn,
      isFullscreen: () => fullscreen,
      exitFullscreen: vi.fn().mockResolvedValue(undefined),
    });

    expect((await controller.execute('VIDEO_PLAY')).ok).toBe(true);
    expect(video.play).toHaveBeenCalledTimes(1);

    expect((await controller.execute('VIDEO_PAUSE')).ok).toBe(true);
    expect(video.pause).toHaveBeenCalledTimes(1);

    await controller.execute('VIDEO_MUTE');
    expect(video.muted).toBe(true);
    await controller.execute('VIDEO_UNMUTE');
    expect(video.muted).toBe(false);

    await controller.execute('VIDEO_SKIP_FORWARD');
    expect(video.currentTime).toBe(35);

    await controller.execute('VIDEO_REWIND');
    expect(video.currentTime).toBe(25);

    await controller.execute('VIDEO_FULLSCREEN');
    expect(video.requestFullscreen).toHaveBeenCalledTimes(1);

    await controller.execute('VIDEO_NEXT');
    expect(nextBtn.click).toHaveBeenCalledTimes(1);
  });

  it('returns clear error when no video is present', async () => {
    const controller = createMediaController({
      findVideo: () => null,
      findNextButton: () => null,
      isFullscreen: () => false,
      exitFullscreen: vi.fn(),
    });

    const res = await controller.execute('VIDEO_PLAY');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('No active video');
  });
});

describe('Voice commands for media & navigation', () => {
  it('matches all new media and browser navigation commands', () => {
    expect(matchVoiceCommand('Play video')).toBe('VIDEO_PLAY');
    expect(matchVoiceCommand('Pause video')).toBe('VIDEO_PAUSE');
    expect(matchVoiceCommand('Mute')).toBe('VIDEO_MUTE');
    expect(matchVoiceCommand('Unmute')).toBe('VIDEO_UNMUTE');
    expect(matchVoiceCommand('Skip forward')).toBe('VIDEO_SKIP_FORWARD');
    expect(matchVoiceCommand('Rewind')).toBe('VIDEO_REWIND');
    expect(matchVoiceCommand('Fullscreen')).toBe('VIDEO_FULLSCREEN');
    expect(matchVoiceCommand('Next video')).toBe('VIDEO_NEXT');
    expect(matchVoiceCommand('Go back')).toBe('NAV_BACK');
    expect(matchVoiceCommand('Go forward')).toBe('NAV_FORWARD');
    expect(matchVoiceCommand('Refresh page')).toBe('NAV_REFRESH');
    expect(matchVoiceCommand('Next tab')).toBe('TAB_NEXT');
    expect(matchVoiceCommand('Previous tab')).toBe('TAB_PREV');
    expect(matchVoiceCommand('Close tab')).toBe('TAB_CLOSE');
  });
});

describe('Head tilt media & AutoReaderController', () => {
  it('detects TILT_RIGHT and TILT_LEFT when enabled and maps to media seek', () => {
    const recognizer = new GestureRecognizer(DEFAULT_CALIBRATION_PROFILE, {
      enableHeadTiltMedia: true,
      tiltThresholdDeg: 20,
      neutralToleranceDeg: 4,
      cooldownMs: 300,
      smoothingAlpha: 1,
    });

    const right = recognizer.processFrame(makePose(0, 0, 22), 100);
    expect(right?.type).toBe('TILT_RIGHT');
    expect(mapGestureEventToAction(right!)).toBe('VIDEO_SKIP_FORWARD');

    expect(recognizer.processFrame(makePose(0, 0, 0), 200)?.type).toBe(
      'REARMED'
    );

    const left = recognizer.processFrame(makePose(0, 0, -24), 500);
    expect(left?.type).toBe('TILT_LEFT');
    expect(mapGestureEventToAction(left!)).toBe('VIDEO_REWIND');
  });

  it('triggers periodic Auto-Reader steps only in gentle downward tilt band', () => {
    const onScrollStep = vi.fn();
    const autoReader = new AutoReaderController({
      minReadingTiltDeg: 5,
      maxReadingTiltDeg: 11,
      intervalMs: 400,
      onScrollStep,
    });

    autoReader.setEnabled(true);

    // Too small -> no step
    expect(autoReader.processDeltaPitch(2, true, 100)).toBe(false);
    // In band -> fires
    expect(autoReader.processDeltaPitch(7, true, 200)).toBe(true);
    // Within interval -> suppressed
    expect(autoReader.processDeltaPitch(7, true, 400)).toBe(false);
    // Past interval -> fires
    expect(autoReader.processDeltaPitch(7, true, 650)).toBe(true);
    // Face lost -> suppressed
    expect(autoReader.processDeltaPitch(7, false, 1200)).toBe(false);
    expect(onScrollStep).toHaveBeenCalledTimes(2);
  });
});

describe('Browser navigation & tab switching dispatch', () => {
  const originalChrome = globalThis.chrome;

  afterEach(() => {
    globalThis.chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('dispatches NAV_BACK, NAV_REFRESH, and TAB_NEXT via chrome.tabs', async () => {
    const goBack = vi.fn().mockResolvedValue(undefined);
    const reload = vi.fn().mockResolvedValue(undefined);
    const update = vi.fn().mockResolvedValue(undefined);
    const query = vi
      .fn()
      .mockResolvedValue([
        { id: 1, windowId: 10, title: 'Tab 1' },
        { id: 2, windowId: 10, title: 'Tab 2' },
      ]);

    globalThis.chrome = {
      tabs: { query, goBack, reload, update },
    } as unknown as typeof chrome;

    expect((await dispatchScrollAction({ action: 'NAV_BACK' })).ok).toBe(true);
    expect(goBack).toHaveBeenCalledWith(1);

    expect((await dispatchScrollAction({ action: 'NAV_REFRESH' })).ok).toBe(
      true
    );
    expect(reload).toHaveBeenCalledWith(1);

    expect((await dispatchScrollAction({ action: 'TAB_NEXT' })).ok).toBe(true);
    expect(update).toHaveBeenCalledWith(2, { active: true });
  });
});

describe('Per-site profiles & v2 settings sanitization', () => {
  it('sanitizes v2 flags and siteProfiles map', () => {
    const settings = sanitizeUserSettings({
      autoReaderEnabled: true,
      enableHeadTiltMedia: true,
      showHudToast: false,
      siteProfiles: {
        'EN.WIKIPEDIA.ORG': { distancePx: 500, speed: 4 },
      },
    });

    expect(settings.autoReaderEnabled).toBe(true);
    expect(settings.enableHeadTiltMedia).toBe(true);
    expect(settings.showHudToast).toBe(false);
    expect(settings.siteProfiles['en.wikipedia.org']).toEqual({
      distancePx: 500,
      speed: 4,
    });
  });
});

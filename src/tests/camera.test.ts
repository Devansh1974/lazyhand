import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraManager, mapCameraError } from '../services/camera';

describe('mapCameraError', () => {
  it('maps DOMException camera errors to clear statuses', () => {
    expect(
      mapCameraError(new DOMException('Denied', 'NotAllowedError')).status
    ).toBe('denied');
    expect(
      mapCameraError(new DOMException('Missing', 'NotFoundError')).status
    ).toBe('unavailable');
    expect(
      mapCameraError(new DOMException('Busy', 'NotReadableError')).status
    ).toBe('error');
  });
});

describe('CameraManager', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('starts stream, prevents duplicate start, and releases tracks on stop', async () => {
    const stopTrackMock = vi.fn();
    const addListenerMock = vi.fn();
    const removeListenerMock = vi.fn();
    const fakeTrack = {
      readyState: 'live',
      stop: stopTrackMock,
      addEventListener: addListenerMock,
      removeEventListener: removeListenerMock,
    } as unknown as MediaStreamTrack;

    const fakeStream = {
      getVideoTracks: () => [fakeTrack],
      getTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue(
      fakeStream
    );

    const fakeVideo = {
      srcObject: null as MediaStream | null,
      playsInline: false,
      muted: false,
      readyState: 4,
      videoWidth: 640,
      videoHeight: 480,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    } as unknown as HTMLVideoElement;

    const manager = new CameraManager();
    const startResult = await manager.start({ videoElement: fakeVideo });

    expect(startResult.ok).toBe(true);
    expect(manager.getStatus()).toBe('active');
    expect(manager.isStreamReady()).toBe(true);

    // Duplicate start must be blocked
    const dupResult = await manager.start({ videoElement: fakeVideo });
    expect(dupResult.ok).toBe(false);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);

    await manager.stop();
    expect(stopTrackMock).toHaveBeenCalledTimes(1);
    expect(removeListenerMock).toHaveBeenCalledTimes(1);
    expect(fakeVideo.srcObject).toBeNull();
    expect(manager.getStatus()).toBe('idle');
    expect(manager.isStreamReady()).toBe(false);
  });

  it('handles permission denial gracefully', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(
      new DOMException('Permission denied', 'NotAllowedError')
    );

    const fakeVideo = {
      pause: vi.fn(),
      srcObject: null,
    } as unknown as HTMLVideoElement;

    const manager = new CameraManager();
    const result = await manager.start({ videoElement: fakeVideo });

    expect(result.ok).toBe(false);
    expect(result.status).toBe('denied');
    expect(result.error).toContain('permission denied');
  });
});

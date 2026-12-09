import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  matchVoiceCommand,
  normalizeTranscript,
  VoiceRecognitionEngine,
  type SpeechRecognitionLike,
} from '../features/voice-control';
import { MicrophoneManager } from '../services/microphone';

describe('voice command matcher', () => {
  it('normalizes punctuation, casing, and whitespace', () => {
    expect(normalizeTranscript('  Scroll Down!  ')).toBe('scroll down');
    expect(normalizeTranscript('Go   to  TOP.')).toBe('go to top');
  });

  it('matches all 9 predefined commands', () => {
    expect(matchVoiceCommand('Scroll down')).toBe('SCROLL_DOWN');
    expect(matchVoiceCommand('Scroll up!')).toBe('SCROLL_UP');
    expect(matchVoiceCommand('Stop scrolling.')).toBe('STOP_SCROLLING');
    expect(matchVoiceCommand('Go to top')).toBe('SCROLL_TOP');
    expect(matchVoiceCommand('Go to bottom')).toBe('SCROLL_BOTTOM');
    expect(matchVoiceCommand('Scroll faster')).toBe('INCREASE_SCROLL_SPEED');
    expect(matchVoiceCommand('Scroll slower')).toBe('DECREASE_SCROLL_SPEED');
    expect(matchVoiceCommand('Pause LazyHand')).toBe('PAUSE');
    expect(matchVoiceCommand('Pause lazy hand')).toBe('PAUSE');
    expect(matchVoiceCommand('Resume LazyHand')).toBe('RESUME');
    expect(matchVoiceCommand('Resume lazy hand')).toBe('RESUME');
  });

  it('ignores partial or unrelated phrases', () => {
    expect(matchVoiceCommand('scroll')).toBeNull();
    expect(matchVoiceCommand('please scroll down now')).toBeNull();
    expect(matchVoiceCommand('open new tab')).toBeNull();
    expect(matchVoiceCommand('')).toBeNull();
  });
});

describe('MicrophoneManager', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('verifies audio access and immediately releases verification tracks', async () => {
    const stopMock = vi.fn();
    const fakeTrack = { stop: stopMock } as unknown as MediaStreamTrack;
    const fakeStream = {
      getAudioTracks: () => [fakeTrack],
      getTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
    });

    const manager = new MicrophoneManager();
    const result = await manager.requestAccess();

    expect(result.ok).toBe(true);
    expect(result.status).toBe('ready');
    expect(stopMock).toHaveBeenCalledTimes(1);
  });

  it('maps permission denial and missing microphone errors', async () => {
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi
          .fn()
          .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
          .mockRejectedValueOnce(new DOMException('Missing', 'NotFoundError')),
      },
    });

    const manager = new MicrophoneManager();
    const denied = await manager.requestAccess();
    expect(denied.ok).toBe(false);
    expect(denied.status).toBe('denied');

    const unavailable = await manager.requestAccess();
    expect(unavailable.ok).toBe(false);
    expect(unavailable.status).toBe('unavailable');
  });
});

describe('VoiceRecognitionEngine', () => {
  beforeEach(() => {
    const stopMock = vi.fn();
    const fakeTrack = { stop: stopMock } as unknown as MediaStreamTrack;
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue({
          getAudioTracks: () => [fakeTrack],
          getTracks: () => [fakeTrack],
        }),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function createFakeRecognition(): SpeechRecognitionLike & {
    abortMock: ReturnType<typeof vi.fn>;
    startMock: ReturnType<typeof vi.fn>;
  } {
    const startMock = vi.fn();
    const abortMock = vi.fn();
    return {
      lang: '',
      continuous: false,
      interimResults: false,
      maxAlternatives: 1,
      onstart: null,
      onresult: null,
      onerror: null,
      onend: null,
      start: startMock,
      stop: vi.fn(),
      abort: abortMock,
      startMock,
      abortMock,
    };
  }

  it('executes only final results and deduplicates identical resultIndex', async () => {
    const fake = createFakeRecognition();
    const onCommand = vi.fn();
    const engine = new VoiceRecognitionEngine(() => fake);

    const started = await engine.start({ onCommand });
    expect(started).toBe(true);
    fake.onstart?.();

    // Interim result must not trigger command
    fake.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal: false,
          length: 1,
          0: { transcript: 'scroll down', confidence: 0.9 },
        },
      },
    });
    expect(onCommand).not.toHaveBeenCalled();

    // Final result triggers once
    fake.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal: true,
          length: 1,
          0: { transcript: 'Scroll down!', confidence: 0.95 },
        },
      },
    });
    expect(onCommand).toHaveBeenCalledTimes(1);
    expect(onCommand).toHaveBeenCalledWith(
      expect.objectContaining({ command: 'SCROLL_DOWN' })
    );

    // Duplicate emission for same resultIndex 0 is ignored
    fake.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal: true,
          length: 1,
          0: { transcript: 'Scroll down!', confidence: 0.95 },
        },
      },
    });
    expect(onCommand).toHaveBeenCalledTimes(1);

    await engine.stop();
    expect(fake.abortMock).toHaveBeenCalledTimes(1);
    expect(engine.isActive()).toBe(false);
  });

  it('caps consecutive restarts to prevent infinite restart loops', async () => {
    vi.useFakeTimers();
    const instances: ReturnType<typeof createFakeRecognition>[] = [];
    const engine = new VoiceRecognitionEngine(() => {
      const inst = createFakeRecognition();
      instances.push(inst);
      return inst;
    });

    await engine.start();
    expect(engine.isActive()).toBe(true);

    // Simulate 6 immediate disconnections without onstart resetting counter
    for (let i = 0; i < 6; i++) {
      const current = instances[instances.length - 1];
      current?.onend?.();
      vi.advanceTimersByTime(300);
    }

    expect(engine.isActive()).toBe(false);
  });

  it('stops cleanly on fatal not-allowed error', async () => {
    const fake = createFakeRecognition();
    const engine = new VoiceRecognitionEngine(() => fake);

    await engine.start();
    fake.onerror?.({ error: 'not-allowed' });
    fake.onend?.();

    expect(engine.isActive()).toBe(false);
    expect(engine.getMicStatus()).toBe('denied');
  });
});

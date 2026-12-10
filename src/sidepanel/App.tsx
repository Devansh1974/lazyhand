import { useEffect, useRef, useState } from 'react';
import {
  CalibrationManager,
  type CalibrationStep,
} from '../features/calibration';
import {
  AutoReaderController,
  GestureActionBridge,
  GestureRecognizer,
  HeadTracker,
  type HeadTrackingTelemetry,
} from '../features/head-tracking';
import {
  ModeManager,
  type ModeManagerState,
} from '../features/mode-manager';
import { VoiceRecognitionEngine } from '../features/voice-control';
import type { CameraStatus } from '../services/camera';
import { sendRuntimeMessage } from '../services/messaging/runtime';
import { StorageManager } from '../services/storage';
import {
  DEFAULT_SCROLL_CONFIG,
  SCROLL_LIMITS,
  type ScrollActionType,
  type ScrollConfig,
  type ScrollExecutionResult,
} from '../types/actions';
import {
  DEFAULT_CALIBRATION_PROFILE,
  DEFAULT_GESTURE_CONFIG,
  type CalibrationProfile,
  type GestureConfig,
  type GestureEvent,
  type GestureState,
} from '../types/calibration';
import {
  isExtensionMessage,
  type ActiveTabInfo,
  type BackgroundHealthData,
  type ContentHealthData,
} from '../types/messages';
import {
  DEFAULT_USER_SETTINGS,
  SUPPORTED_VOICE_LANGUAGES,
  type PreferredInputMode,
} from '../types/settings';
import type { VoiceCommandEvent, VoiceFeedback } from '../types/voice';
import { createLogger, formatError } from '../utils/logger';

const logger = createLogger('SidePanel');

interface DiagnosticState {
  status: 'idle' | 'loading' | 'success' | 'error';
  message: string;
}

const CALIBRATION_INSTRUCTIONS: Record<CalibrationStep, string> = {
  idle: 'Personalize neutral head position and nod thresholds.',
  neutral: 'Look straight ahead comfortably, then click Capture Neutral.',
  down: 'Nod comfortably down and hold briefly, then click Capture Down.',
  up: 'Tilt comfortably up and hold briefly, then click Capture Up.',
  complete: 'Calibration saved.',
};

export default function App() {
  const [modeState, setModeState] = useState<ModeManagerState>({
    mode: 'IDLE',
    lastInputMode: null,
    isTransitioning: false,
    error: null,
  });

  const [showCommandsModal, setShowCommandsModal] = useState(false);

  const [distancePx, setDistancePx] = useState<number>(
    DEFAULT_SCROLL_CONFIG.distancePx
  );
  const [speed, setSpeed] = useState<number>(DEFAULT_SCROLL_CONFIG.speed);
  const [scrollStatus, setScrollStatus] = useState<DiagnosticState>({
    status: 'idle',
    message: 'Ready',
  });
  const [bgStatus, setBgStatus] = useState<DiagnosticState>({
    status: 'idle',
    message: 'Not tested yet',
  });
  const [contentStatus, setContentStatus] = useState<DiagnosticState>({
    status: 'idle',
    message: 'Not tested yet',
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const headTrackerRef = useRef<HeadTracker | null>(null);
  const voiceEngineRef = useRef<VoiceRecognitionEngine | null>(null);
  const modeManagerRef = useRef<ModeManager | null>(null);
  const calibrationRef = useRef<CalibrationManager>(new CalibrationManager());
  const storageRef = useRef<StorageManager>(new StorageManager());
  const recognizerRef = useRef<GestureRecognizer>(new GestureRecognizer());

  const [preferredMode, setPreferredMode] = useState<PreferredInputMode>(
    DEFAULT_USER_SETTINGS.lastSelectedMode
  );
  const [voiceLanguage, setVoiceLanguage] = useState<string>(
    DEFAULT_USER_SETTINGS.voiceLanguage
  );
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean>(
    DEFAULT_USER_SETTINGS.onboardingCompleted
  );
  const [autoReaderEnabled, setAutoReaderEnabled] = useState<boolean>(
    DEFAULT_USER_SETTINGS.autoReaderEnabled
  );
  const [enableHeadTiltMedia, setEnableHeadTiltMedia] = useState<boolean>(
    DEFAULT_USER_SETTINGS.enableHeadTiltMedia
  );
  const [showHudToast, setShowHudToast] = useState<boolean>(
    DEFAULT_USER_SETTINGS.showHudToast
  );
  const [siteProfiles, setSiteProfiles] = useState<
    Record<string, ScrollConfig>
  >(DEFAULT_USER_SETTINGS.siteProfiles);
  const [activeHostname, setActiveHostname] = useState<string | null>(null);

  const voiceLanguageRef = useRef<string>(voiceLanguage);
  voiceLanguageRef.current = voiceLanguage;
  const showHudToastRef = useRef<boolean>(showHudToast);
  showHudToastRef.current = showHudToast;
  const siteProfilesRef = useRef<Record<string, ScrollConfig>>(siteProfiles);
  siteProfilesRef.current = siteProfiles;
  const activeHostnameRef = useRef<string | null>(activeHostname);
  activeHostnameRef.current = activeHostname;

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<HeadTrackingTelemetry | null>(
    null
  );

  const [profile, setProfile] = useState<CalibrationProfile>(
    DEFAULT_CALIBRATION_PROFILE
  );
  const [calibrationStep, setCalibrationStep] =
    useState<CalibrationStep>('idle');
  const [calibrationSamples, setCalibrationSamples] = useState(0);
  const [calibrationError, setCalibrationError] = useState<string | null>(null);

  const [gestureConfig, setGestureConfig] = useState<GestureConfig>(
    DEFAULT_GESTURE_CONFIG
  );
  const [gestureState, setGestureState] = useState<GestureState>('NEUTRAL');
  const [deltaPitch, setDeltaPitch] = useState<number>(0);
  const [lastGesture, setLastGesture] = useState<GestureEvent | null>(null);

  const [voiceFeedback, setVoiceFeedback] = useState<VoiceFeedback>({
    micStatus: 'idle',
    isListening: false,
    lastFinalPhrase: '',
    matchedCommand: null,
    error: null,
  });
  const [lastVoiceEvent, setLastVoiceEvent] =
    useState<VoiceCommandEvent | null>(null);

  const distanceRef = useRef<number>(distancePx);
  const speedRef = useRef<number>(speed);
  distanceRef.current = distancePx;
  speedRef.current = speed;

  const getEffectiveScrollConfig = (): ScrollConfig => {
    const host = activeHostnameRef.current;
    if (host && siteProfilesRef.current[host]) {
      return siteProfilesRef.current[host];
    }
    return {
      distancePx: distanceRef.current,
      speed: speedRef.current,
    };
  };

  const autoReaderRef = useRef<AutoReaderController | null>(null);
  if (!autoReaderRef.current) {
    autoReaderRef.current = new AutoReaderController({
      onScrollStep: () => {
        void sendRuntimeMessage<ScrollExecutionResult>({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: {
            action: 'SCROLL_DOWN',
            config: { distancePx: 140, speed: 2 },
            showHud: false,
          },
        });
      },
    });
  }

  const bridgeRef = useRef<GestureActionBridge | null>(null);
  if (!bridgeRef.current) {
    bridgeRef.current = new GestureActionBridge({
      sendAction: (payload) =>
        sendRuntimeMessage<ScrollExecutionResult>({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload,
        }),
      getScrollConfig: getEffectiveScrollConfig,
      getShowHud: () => showHudToastRef.current,
      onResult: (action, response) => {
        if (response.ok && response.data) {
          setScrollStatus({
            status: 'success',
            message: `Head -> ${action}: ${response.data.detail ?? `y=${Math.round(response.data.scrollY)} / ${Math.round(response.data.maxScrollY)}`}`,
          });
        } else {
          setScrollStatus({
            status: 'error',
            message: response.error ?? `Head -> ${action} failed`,
          });
        }
      },
    });
  }

  const handleVoiceCommand = async (
    event: VoiceCommandEvent
  ): Promise<void> => {
    setLastVoiceEvent(event);

    switch (event.command) {
      case 'INCREASE_SCROLL_SPEED':
        setSpeed((prev) => {
          const next = Math.min(SCROLL_LIMITS.maxSpeed, prev + 1);
          void storageRef.current.update({ scrollSpeed: next });
          return next;
        });
        setScrollStatus({
          status: 'success',
          message: 'Voice -> Increased scroll speed',
        });
        return;

      case 'DECREASE_SCROLL_SPEED':
        setSpeed((prev) => {
          const next = Math.max(SCROLL_LIMITS.minSpeed, prev - 1);
          void storageRef.current.update({ scrollSpeed: next });
          return next;
        });
        setScrollStatus({
          status: 'success',
          message: 'Voice -> Decreased scroll speed',
        });
        return;

      case 'PAUSE':
        await modeManagerRef.current?.pause();
        return;

      case 'RESUME':
        await modeManagerRef.current?.resume();
        return;

      default: {
        const response = await sendRuntimeMessage<ScrollExecutionResult>({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: {
            action: event.command,
            config: getEffectiveScrollConfig(),
            showHud: showHudToastRef.current,
          },
        });
        if (response.ok && response.data) {
          setScrollStatus({
            status: 'success',
            message: `Voice -> ${event.command}: ${response.data.detail ?? `y=${Math.round(response.data.scrollY)} / ${Math.round(response.data.maxScrollY)}`}`,
          });
        } else {
          setScrollStatus({
            status: 'error',
            message: response.error ?? `Voice -> ${event.command} failed`,
          });
        }
      }
    }
  };

  useEffect(() => {
    const tracker = new HeadTracker();
    const voiceEngine = new VoiceRecognitionEngine();
    headTrackerRef.current = tracker;
    voiceEngineRef.current = voiceEngine;

    const manager = new ModeManager(
      {
        start: async () => {
          const videoElement = videoRef.current;
          if (!videoElement) {
            return false;
          }
          setTrackingError(null);
          setCameraStatus('starting');
          recognizerRef.current.reset();
          setGestureState('NEUTRAL');
          bridgeRef.current?.setEnabled(true);

          const started = await tracker.start({
            videoElement,
            onTelemetry: (frame) => {
              setTelemetry(frame);
              setCameraStatus(frame.cameraStatus);

              const step = calibrationRef.current.getCurrentStep();
              if (step === 'neutral' || step === 'down' || step === 'up') {
                calibrationRef.current.addSample(frame.pose);
                setCalibrationSamples(calibrationRef.current.getSampleCount());
                return;
              }

              const event = recognizerRef.current.processFrame(
                frame.pose,
                frame.timestamp
              );
              const nextDelta = recognizerRef.current.getLastDeltaPitch();
              setGestureState(recognizerRef.current.getState());
              setDeltaPitch(nextDelta);

              if (event) {
                setLastGesture(event);
                void bridgeRef.current?.handleGestureEvent(event);
              } else if (recognizerRef.current.getState() === 'NEUTRAL') {
                autoReaderRef.current?.processDeltaPitch(
                  nextDelta,
                  frame.faceDetected,
                  frame.timestamp
                );
              }
            },
            onError: (message) => {
              setTrackingError(message);
              setCameraStatus(tracker.getCameraStatus());
              void manager.fail(message);
            },
          });

          setCameraStatus(tracker.getCameraStatus());
          return started;
        },
        stop: async () => {
          await tracker.stop();
          calibrationRef.current.cancelCalibration();
          setCalibrationStep('idle');
          setCalibrationSamples(0);
          recognizerRef.current.reset();
          setGestureState('NEUTRAL');
          setCameraStatus('idle');
          setTelemetry(null);
        },
        isActive: () => tracker.isActive(),
      },
      {
        start: async () => {
          return voiceEngine.start({
            lang: voiceLanguageRef.current,
            onFeedback: (feedback) => {
              setVoiceFeedback(feedback);
              if (feedback.error && !voiceEngine.isActive()) {
                void manager.fail(feedback.error);
              }
            },
            onCommand: (event) => {
              void handleVoiceCommand(event);
            },
          });
        },
        stop: async () => {
          await voiceEngine.stop();
        },
        isActive: () => voiceEngine.isActive(),
      }
    );

    modeManagerRef.current = manager;
    const unsubscribe = manager.subscribe(setModeState);

    void Promise.all([
      calibrationRef.current.loadProfile(),
      storageRef.current.load(),
    ]).then(([loadedProfile, loadedSettings]) => {
      setProfile(loadedProfile);
      recognizerRef.current.updateProfile(loadedProfile);

      setPreferredMode(loadedSettings.lastSelectedMode);
      setDistancePx(loadedSettings.scrollDistancePx);
      setSpeed(loadedSettings.scrollSpeed);
      setVoiceLanguage(loadedSettings.voiceLanguage);
      setOnboardingCompleted(loadedSettings.onboardingCompleted);
      setAutoReaderEnabled(loadedSettings.autoReaderEnabled);
      setEnableHeadTiltMedia(loadedSettings.enableHeadTiltMedia);
      setShowHudToast(loadedSettings.showHudToast);
      setSiteProfiles(loadedSettings.siteProfiles);
      autoReaderRef.current?.setEnabled(loadedSettings.autoReaderEnabled);

      const mergedGestureConfig = {
        ...DEFAULT_GESTURE_CONFIG,
        ...loadedSettings.headSensitivity,
        enableHeadTiltMedia: loadedSettings.enableHeadTiltMedia,
      };
      recognizerRef.current.updateConfig(mergedGestureConfig);
      setGestureConfig(mergedGestureConfig);
    });

    const refreshActiveSite = (): void => {
      void sendRuntimeMessage<ActiveTabInfo>({
        type: 'GET_ACTIVE_TAB_INFO',
        timestamp: Date.now(),
      }).then((res) => {
        if (res.ok && res.data) {
          setActiveHostname(res.data.hostname);
        }
      });
    };
    refreshActiveSite();

    const handleTabActivated = (): void => refreshActiveSite();
    const handleTabUpdated = (
      _tabId: number,
      changeInfo: chrome.tabs.OnUpdatedInfo
    ): void => {
      if (changeInfo.status === 'complete' || changeInfo.url) {
        refreshActiveSite();
      }
    };

    if (typeof chrome !== 'undefined' && chrome.tabs?.onActivated) {
      chrome.tabs.onActivated.addListener(handleTabActivated);
      chrome.tabs.onUpdated.addListener(handleTabUpdated);
    }

    const handleRuntimeShortcut = (message: unknown): void => {
      if (!isExtensionMessage(message) || message.type !== 'COMMAND_SHORTCUT') {
        return;
      }
      const currentMode = manager.getState().mode;
      if (message.command === 'toggle-pause') {
        if (currentMode === 'HEAD' || currentMode === 'VOICE') {
          void manager.pause();
        } else if (currentMode === 'PAUSED') {
          void manager.resume();
        }
      } else if (message.command === 'stop-mode') {
        void manager.setMode('IDLE');
      }
    };

    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener(handleRuntimeShortcut);
    }

    return () => {
      if (typeof chrome !== 'undefined' && chrome.tabs?.onActivated) {
        chrome.tabs.onActivated.removeListener(handleTabActivated);
        chrome.tabs.onUpdated.removeListener(handleTabUpdated);
      }
      if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
        chrome.runtime.onMessage.removeListener(handleRuntimeShortcut);
      }
      unsubscribe();
      void manager.dispose();
      modeManagerRef.current = null;
      headTrackerRef.current = null;
      voiceEngineRef.current = null;
    };
  }, []);

  const updateGestureSetting = <K extends keyof GestureConfig>(
    key: K,
    value: GestureConfig[K]
  ): void => {
    setGestureConfig((prev) => {
      const next = { ...prev, [key]: value };
      recognizerRef.current.updateConfig({ [key]: value });
      void storageRef.current.update({
        headSensitivity: {
          downThresholdDeg: next.downThresholdDeg,
          upThresholdDeg: next.upThresholdDeg,
          neutralToleranceDeg: next.neutralToleranceDeg,
          cooldownMs: next.cooldownMs,
        },
      });
      return next;
    });
  };

  const handleActivateMode = async (
    target: PreferredInputMode
  ): Promise<void> => {
    setPreferredMode(target);
    await storageRef.current.update({ lastSelectedMode: target });
    await modeManagerRef.current?.setMode(target);
  };

  const handleOpenPermissionsTab = (): void => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      const url = chrome.runtime.getURL('permissions.html');
      void chrome.tabs.create({ url });
    }
  };

  const handleResetAllSettings = async (): Promise<void> => {
    const resetSettings = await storageRef.current.reset();
    const resetProfile = await calibrationRef.current.resetProfile();
    setProfile(resetProfile);
    setPreferredMode(resetSettings.lastSelectedMode);
    setDistancePx(resetSettings.scrollDistancePx);
    setSpeed(resetSettings.scrollSpeed);
    setVoiceLanguage(resetSettings.voiceLanguage);
    setOnboardingCompleted(resetSettings.onboardingCompleted);
    setAutoReaderEnabled(resetSettings.autoReaderEnabled);
    setEnableHeadTiltMedia(resetSettings.enableHeadTiltMedia);
    setShowHudToast(resetSettings.showHudToast);
    setSiteProfiles(resetSettings.siteProfiles);
    autoReaderRef.current?.setEnabled(resetSettings.autoReaderEnabled);

    const nextGesture = {
      ...DEFAULT_GESTURE_CONFIG,
      ...resetSettings.headSensitivity,
      enableHeadTiltMedia: resetSettings.enableHeadTiltMedia,
    };
    recognizerRef.current.updateProfile(resetProfile);
    recognizerRef.current.updateConfig(nextGesture);
    recognizerRef.current.reset();
    setGestureConfig(nextGesture);
  };

  const handleRefreshSite = async (): Promise<void> => {
    const res = await sendRuntimeMessage<ActiveTabInfo>({
      type: 'GET_ACTIVE_TAB_INFO',
      timestamp: Date.now(),
    });
    if (res.ok && res.data) {
      setActiveHostname(res.data.hostname);
    }
  };

  const handleSaveSiteProfile = async (): Promise<void> => {
    if (!activeHostname) return;
    const nextProfiles = {
      ...siteProfiles,
      [activeHostname]: { distancePx, speed },
    };
    setSiteProfiles(nextProfiles);
    await storageRef.current.update({ siteProfiles: nextProfiles });
  };

  const handleClearSiteProfile = async (): Promise<void> => {
    if (!activeHostname || !siteProfiles[activeHostname]) return;
    const nextProfiles = { ...siteProfiles };
    delete nextProfiles[activeHostname];
    setSiteProfiles(nextProfiles);
    await storageRef.current.update({ siteProfiles: nextProfiles });
  };

  const handleStartCalibration = (): void => {
    setCalibrationError(null);
    bridgeRef.current?.setEnabled(false);
    calibrationRef.current.startCalibration();
    setCalibrationStep('neutral');
    setCalibrationSamples(0);
  };

  const handleCaptureCalibrationStep = async (): Promise<void> => {
    setCalibrationError(null);
    const result = await calibrationRef.current.finalizeCurrentStep();
    setCalibrationSamples(calibrationRef.current.getSampleCount());

    if (!result.ok) {
      setCalibrationError(result.error ?? 'Calibration step failed.');
      return;
    }

    const nextStep = calibrationRef.current.getCurrentStep();
    setCalibrationStep(nextStep);

    if (result.profile) {
      setProfile(result.profile);
      recognizerRef.current.updateProfile(result.profile);
      recognizerRef.current.reset();
      bridgeRef.current?.setEnabled(true);
      setGestureConfig((prev) => ({
        ...prev,
        downThresholdDeg: result.profile!.downThresholdDeg,
        upThresholdDeg: result.profile!.upThresholdDeg,
      }));
    }
  };

  const handleResetCalibration = async (): Promise<void> => {
    setCalibrationError(null);
    const reset = await calibrationRef.current.resetProfile();
    setProfile(reset);
    setCalibrationStep('idle');
    setCalibrationSamples(0);
    recognizerRef.current.updateProfile(reset);
    recognizerRef.current.reset();
    setGestureConfig((prev) => ({
      ...prev,
      downThresholdDeg: reset.downThresholdDeg,
      upThresholdDeg: reset.upThresholdDeg,
    }));
  };

  const handleScrollAction = async (action: ScrollActionType): Promise<void> => {
    setScrollStatus({ status: 'loading', message: `Sending ${action}...` });
    try {
      const response = await sendRuntimeMessage<ScrollExecutionResult>({
        type: 'EXECUTE_ACTION',
        timestamp: Date.now(),
        payload: {
          action,
          config: getEffectiveScrollConfig(),
          showHud: showHudToast,
        },
      });

      if (response.ok && response.data) {
        setScrollStatus({
          status: 'success',
          message: `${response.data.action}: y=${Math.round(response.data.scrollY)} / ${Math.round(response.data.maxScrollY)}`,
        });
      } else {
        setScrollStatus({
          status: 'error',
          message: response.error ?? 'Action failed',
        });
      }
    } catch (error) {
      const errMsg = formatError(error);
      logger.error('Scroll action failed.', errMsg);
      setScrollStatus({ status: 'error', message: errMsg });
    }
  };

  const handlePingBackground = async (): Promise<void> => {
    setBgStatus({ status: 'loading', message: 'Pinging background...' });
    try {
      const response = await sendRuntimeMessage<BackgroundHealthData>({
        type: 'PING_BACKGROUND',
        timestamp: Date.now(),
      });

      if (response.ok && response.data) {
        setBgStatus({
          status: 'success',
          message: `Connected (v${response.data.version})`,
        });
      } else {
        setBgStatus({
          status: 'error',
          message: response.error ?? 'Unknown background error',
        });
      }
    } catch (error) {
      const errMsg = formatError(error);
      logger.error('Background ping failed.', errMsg);
      setBgStatus({ status: 'error', message: errMsg });
    }
  };

  const handlePingContent = async (): Promise<void> => {
    setContentStatus({ status: 'loading', message: 'Pinging active tab...' });
    try {
      const response = await sendRuntimeMessage<ContentHealthData>({
        type: 'CHECK_CONTENT_CONNECTION',
        timestamp: Date.now(),
      });

      if (response.ok && response.data) {
        setContentStatus({
          status: 'success',
          message: `Connected: ${response.data.title || response.data.url}`,
        });
      } else {
        setContentStatus({
          status: 'error',
          message: response.error ?? 'Content script unreachable',
        });
      }
    } catch (error) {
      const errMsg = formatError(error);
      logger.error('Content ping failed.', errMsg);
      setContentStatus({ status: 'error', message: errMsg });
    }
  };

  const isHeadActive = modeState.mode === 'HEAD';
  const isVoiceActive = modeState.mode === 'VOICE';
  const isPaused = modeState.mode === 'PAUSED';

  return (
    <main className="min-h-screen bg-slate-950 p-3.5 text-slate-100">
      <header className="mb-3.5 flex items-center justify-between border-b border-slate-800/80 pb-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-white">
            LazyHand
          </h1>
          <p className="text-[11px] text-slate-400">
            Hands-free head &amp; voice control
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            title="View all gestures & voice commands"
            aria-label="Commands Guide"
            onClick={() => setShowCommandsModal((prev) => !prev)}
            className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-semibold transition ${
              showCommandsModal
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white'
            }`}
          >
            ?
          </button>

          <span
            className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
              isHeadActive || isVoiceActive
                ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : isPaused
                  ? 'border-slate-600 bg-slate-800 text-slate-200'
                  : modeState.mode === 'ERROR'
                    ? 'border-rose-500/40 bg-rose-950/60 text-rose-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {modeState.isTransitioning ? 'SWITCHING' : modeState.mode}
          </span>
        </div>
      </header>

      {showCommandsModal && (
        <section className="mb-3.5 space-y-2.5 rounded-xl border border-indigo-500/40 bg-slate-900 p-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-indigo-300">
              Commands &amp; Gestures Guide
            </h2>
            <button
              type="button"
              onClick={() => setShowCommandsModal(false)}
              className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700"
            >
              Close
            </button>
          </div>

          <div className="space-y-1">
            <p className="font-medium text-slate-200">Head Mode</p>
            <ul className="space-y-0.5 text-[11px] text-slate-400">
              <li>• Nod down / up → Scroll down / up</li>
              <li>• Return to neutral → Re-arm next gesture</li>
              <li>• Gentle down tilt (Auto-Reader ON) → Slow auto-scroll</li>
              <li>• Tilt left / right (Head Tilt Media ON) → Video -10s / +10s</li>
            </ul>
          </div>

          <div className="space-y-1">
            <p className="font-medium text-slate-200">Voice Commands</p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              <strong className="text-slate-300">Scroll:</strong> Scroll down,
              Scroll up, Stop scrolling, Go to top, Go to bottom, Scroll faster,
              Scroll slower
            </p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              <strong className="text-slate-300">Video:</strong> Play video,
              Pause video, Mute, Unmute, Skip forward, Rewind, Fullscreen, Next
              video
            </p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              <strong className="text-slate-300">Browser:</strong> Go back, Go
              forward, Refresh page, Next tab, Previous tab, Close tab, Pause
              LazyHand, Resume LazyHand
            </p>
          </div>

          <div className="border-t border-slate-800 pt-1.5 text-[11px] text-slate-400">
            Shortcuts: <span className="font-mono text-slate-200">Alt+Shift+P</span>{' '}
            (Pause/Resume) ·{' '}
            <span className="font-mono text-slate-200">Alt+Shift+S</span> (Stop)
          </div>
        </section>
      )}

      {!onboardingCompleted && (
        <section className="mb-3.5 rounded-xl border border-indigo-500/30 bg-indigo-950/25 p-3 text-xs">
          <div className="mb-1 flex items-center justify-between font-medium text-indigo-300">
            <span>Quick Start</span>
            <button
              type="button"
              onClick={() => {
                setOnboardingCompleted(true);
                void storageRef.current.update({ onboardingCompleted: true });
              }}
              className="rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] text-white hover:bg-indigo-500"
            >
              Got it
            </button>
          </div>
          <p className="text-[11px] text-slate-300">
            Choose Head Mode or Voice Mode to start. Click{' '}
            <span className="font-mono text-indigo-300">?</span> anytime to view
            all gestures and voice commands.
          </p>
        </section>
      )}

      <section className="mb-3.5 space-y-2.5 rounded-xl border border-slate-800/80 bg-slate-900/90 p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Input Mode
          </h2>
          <span className="font-mono text-[11px] text-slate-400">
            Default: {preferredMode}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={modeState.isTransitioning || isHeadActive}
            onClick={() => void handleActivateMode('HEAD')}
            className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
              isHeadActive
                ? 'border border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40'
            }`}
          >
            {isHeadActive ? 'Head Active' : 'Head Mode'}
          </button>

          <button
            type="button"
            disabled={modeState.isTransitioning || isVoiceActive}
            onClick={() => void handleActivateMode('VOICE')}
            className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
              isVoiceActive
                ? 'border border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40'
            }`}
          >
            {isVoiceActive ? 'Voice Active' : 'Voice Mode'}
          </button>

          {isPaused ? (
            <button
              type="button"
              disabled={modeState.isTransitioning}
              onClick={() => void modeManagerRef.current?.resume()}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40"
            >
              Resume ({modeState.lastInputMode ?? 'IDLE'})
            </button>
          ) : (
            <button
              type="button"
              disabled={
                modeState.isTransitioning || (!isHeadActive && !isVoiceActive)
              }
              onClick={() => void modeManagerRef.current?.pause()}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              Pause
            </button>
          )}

          <button
            type="button"
            disabled={modeState.isTransitioning || modeState.mode === 'IDLE'}
            onClick={() => void modeManagerRef.current?.setMode('IDLE')}
            className="rounded-lg border border-rose-500/30 bg-rose-950/50 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-900/60 disabled:opacity-40"
          >
            Stop
          </button>
        </div>

        <div className="flex justify-between font-mono text-[11px] text-slate-400">
          <span>
            Camera:{' '}
            <strong
              className={isHeadActive ? 'text-emerald-400' : 'text-slate-500'}
            >
              {isHeadActive ? 'ON' : 'OFF'}
            </strong>
          </span>
          <span>
            Mic:{' '}
            <strong
              className={isVoiceActive ? 'text-emerald-400' : 'text-slate-500'}
            >
              {isVoiceActive ? 'ON' : 'OFF'}
            </strong>
          </span>
        </div>

        {modeState.error && (
          <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-950/50 p-2.5 text-xs text-rose-200">
            <p className="break-words">{modeState.error}</p>
            {(cameraStatus === 'denied' ||
              voiceFeedback.micStatus === 'denied' ||
              modeState.error.toLowerCase().includes('permission denied')) && (
              <button
                type="button"
                onClick={handleOpenPermissionsTab}
                className="w-full rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Grant Camera / Mic Permission in Tab
              </button>
            )}
          </div>
        )}
      </section>

      <section className="mb-3.5 space-y-2.5 rounded-xl border border-slate-800/80 bg-slate-900/90 p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Head Tracking
          </h2>
          <span className="font-mono text-[11px] text-slate-400">
            {telemetry ? `${telemetry.fps} fps` : cameraStatus}
          </span>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-800 bg-black">
          <video
            ref={videoRef}
            muted
            playsInline
            className="h-28 w-full -scale-x-100 object-cover"
          />
        </div>

        {trackingError && (
          <p className="break-words rounded-lg border border-rose-500/30 bg-rose-950/50 p-2 text-xs text-rose-300">
            {trackingError}
          </p>
        )}

        <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
          <span className="text-slate-400">Face Detected:</span>
          <span
            className={`text-right ${
              telemetry?.faceDetected ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            {telemetry ? (telemetry.faceDetected ? 'Yes' : 'No') : '—'}
          </span>

          <span className="text-slate-400">Pitch / ΔPitch:</span>
          <span className="text-right text-slate-200">
            {telemetry?.pose
              ? `${telemetry.pose.pitch.toFixed(1)}° / ${deltaPitch.toFixed(1)}°`
              : '—'}
          </span>

          <span className="text-slate-400">Gesture State:</span>
          <span className="text-right text-indigo-300">{gestureState}</span>

          <span className="text-slate-400">Last Event:</span>
          <span className="text-right text-slate-200">
            {lastGesture ? lastGesture.type : '—'}
          </span>
        </div>
      </section>

      <section className="mb-3.5 space-y-2 rounded-xl border border-slate-800/80 bg-slate-900/90 p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Voice Control
          </h2>
          <select
            aria-label="Voice language"
            value={voiceLanguage}
            disabled={isVoiceActive}
            onChange={(e) => {
              const lang = e.target.value;
              setVoiceLanguage(lang);
              void storageRef.current.update({ voiceLanguage: lang });
            }}
            className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-200 disabled:opacity-50"
          >
            {SUPPORTED_VOICE_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
          <span className="text-slate-400">Status:</span>
          <span
            className={`text-right ${
              voiceFeedback.isListening ? 'text-emerald-400' : 'text-slate-300'
            }`}
          >
            {voiceFeedback.isListening ? 'Listening' : voiceFeedback.micStatus}
          </span>

          <span className="text-slate-400">Heard:</span>
          <span className="truncate text-right text-slate-200">
            {voiceFeedback.lastFinalPhrase || '—'}
          </span>

          <span className="text-slate-400">Command:</span>
          <span className="text-right text-indigo-300">
            {lastVoiceEvent?.command ?? voiceFeedback.matchedCommand ?? '—'}
          </span>
        </div>

        {voiceFeedback.error && (
          <p className="break-words rounded-lg border border-rose-500/30 bg-rose-950/50 p-2 text-xs text-rose-300">
            {voiceFeedback.error}
          </p>
        )}

        <p className="text-[11px] text-slate-500">
          Web Speech API may use remote browser speech services. No raw audio is
          stored.
        </p>
      </section>

      <section className="mb-3.5 space-y-2.5 rounded-xl border border-slate-800/80 bg-slate-900/90 p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Calibration &amp; Tuning
          </h2>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={!isHeadActive}
              onClick={handleStartCalibration}
              className="rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              Calibrate
            </button>
            <button
              type="button"
              onClick={() => void handleResetCalibration()}
              className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              Reset
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-300">
          {CALIBRATION_INSTRUCTIONS[calibrationStep]}
          {(calibrationStep === 'neutral' ||
            calibrationStep === 'down' ||
            calibrationStep === 'up') &&
            ` (samples: ${calibrationSamples})`}
        </p>

        {(calibrationStep === 'neutral' ||
          calibrationStep === 'down' ||
          calibrationStep === 'up') && (
          <button
            type="button"
            onClick={() => void handleCaptureCalibrationStep()}
            className="w-full rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            {calibrationStep === 'neutral'
              ? 'Capture Neutral'
              : calibrationStep === 'down'
                ? 'Capture Down'
                : 'Capture Up'}
          </button>
        )}

        {calibrationError && (
          <p className="text-xs text-rose-400">{calibrationError}</p>
        )}

        <div className="space-y-1.5 border-t border-slate-800 pt-2">
          <div className="flex justify-between font-mono text-[11px] text-slate-400">
            <span>Neutral Pitch</span>
            <span className="text-slate-200">
              {profile.neutralPitch.toFixed(1)}°
            </span>
          </div>

          <label className="block text-[11px] text-slate-300">
            <div className="flex justify-between">
              <span>Down Threshold</span>
              <span className="font-mono">{gestureConfig.downThresholdDeg}°</span>
            </div>
            <input
              type="range"
              min={5}
              max={30}
              step={1}
              value={gestureConfig.downThresholdDeg}
              onChange={(e) =>
                updateGestureSetting('downThresholdDeg', Number(e.target.value))
              }
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block text-[11px] text-slate-300">
            <div className="flex justify-between">
              <span>Up Threshold</span>
              <span className="font-mono">{gestureConfig.upThresholdDeg}°</span>
            </div>
            <input
              type="range"
              min={5}
              max={30}
              step={1}
              value={gestureConfig.upThresholdDeg}
              onChange={(e) =>
                updateGestureSetting('upThresholdDeg', Number(e.target.value))
              }
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block text-[11px] text-slate-300">
            <div className="flex justify-between">
              <span>Neutral Tolerance</span>
              <span className="font-mono">
                ±{gestureConfig.neutralToleranceDeg}°
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={10}
              step={1}
              value={gestureConfig.neutralToleranceDeg}
              onChange={(e) =>
                updateGestureSetting(
                  'neutralToleranceDeg',
                  Number(e.target.value)
                )
              }
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block text-[11px] text-slate-300">
            <div className="flex justify-between">
              <span>Cooldown</span>
              <span className="font-mono">{gestureConfig.cooldownMs} ms</span>
            </div>
            <input
              type="range"
              min={250}
              max={1500}
              step={50}
              value={gestureConfig.cooldownMs}
              onChange={(e) =>
                updateGestureSetting('cooldownMs', Number(e.target.value))
              }
              className="w-full accent-indigo-500"
            />
          </label>
        </div>

        <div className="space-y-1.5 border-t border-slate-800 pt-2 text-[11px] text-slate-300">
          <label className="flex items-center justify-between gap-2">
            <span>Auto-Reader (gentle tilt scroll)</span>
            <input
              type="checkbox"
              checked={autoReaderEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setAutoReaderEnabled(checked);
                autoReaderRef.current?.setEnabled(checked);
                void storageRef.current.update({ autoReaderEnabled: checked });
              }}
              className="accent-indigo-500"
            />
          </label>

          <label className="flex items-center justify-between gap-2">
            <span>Head Tilt Media (left/right ±10s)</span>
            <input
              type="checkbox"
              checked={enableHeadTiltMedia}
              onChange={(e) => {
                const checked = e.target.checked;
                setEnableHeadTiltMedia(checked);
                recognizerRef.current.updateConfig({
                  enableHeadTiltMedia: checked,
                });
                void storageRef.current.update({
                  enableHeadTiltMedia: checked,
                });
              }}
              className="accent-indigo-500"
            />
          </label>

          <label className="flex items-center justify-between gap-2">
            <span>On-Page HUD Toast</span>
            <input
              type="checkbox"
              checked={showHudToast}
              onChange={(e) => {
                const checked = e.target.checked;
                setShowHudToast(checked);
                void storageRef.current.update({ showHudToast: checked });
              }}
              className="accent-indigo-500"
            />
          </label>
        </div>
      </section>

      <section className="mb-3.5 space-y-2.5 rounded-xl border border-slate-800/80 bg-slate-900/90 p-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Scroll Controls &amp; Site Profile
        </h2>

        <div className="space-y-2">
          <label className="block text-[11px] text-slate-300">
            <div className="mb-0.5 flex justify-between">
              <span>Distance</span>
              <span className="font-mono">{distancePx} px</span>
            </div>
            <input
              type="range"
              min={SCROLL_LIMITS.minDistancePx}
              max={1200}
              step={20}
              value={distancePx}
              onChange={(e) => {
                const next = Number(e.target.value);
                setDistancePx(next);
                void storageRef.current.update({ scrollDistancePx: next });
              }}
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block text-[11px] text-slate-300">
            <div className="mb-0.5 flex justify-between">
              <span>Speed</span>
              <span className="font-mono">{speed} / 5</span>
            </div>
            <input
              type="range"
              min={SCROLL_LIMITS.minSpeed}
              max={SCROLL_LIMITS.maxSpeed}
              step={1}
              value={speed}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSpeed(next);
                void storageRef.current.update({ scrollSpeed: next });
              }}
              className="w-full accent-indigo-500"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleScrollAction('SCROLL_UP')}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
          >
            Scroll Up
          </button>
          <button
            type="button"
            onClick={() => void handleScrollAction('SCROLL_DOWN')}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
          >
            Scroll Down
          </button>
          <button
            type="button"
            onClick={() => void handleScrollAction('SCROLL_TOP')}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Go to Top
          </button>
          <button
            type="button"
            onClick={() => void handleScrollAction('SCROLL_BOTTOM')}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Go to Bottom
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleScrollAction('STOP_SCROLLING')}
          className="w-full rounded-lg border border-rose-500/30 bg-rose-950/50 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-900/60"
        >
          Stop Scrolling
        </button>

        <div className="space-y-1.5 border-t border-slate-800 pt-2 text-xs">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="truncate font-mono">
              Site: {activeHostname ?? 'Restricted / Chrome page'}
              {activeHostname && siteProfiles[activeHostname] ? ' (custom)' : ''}
            </span>
            <button
              type="button"
              onClick={() => void handleRefreshSite()}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              Detect
            </button>
          </div>
          {activeHostname && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleSaveSiteProfile()}
                className="flex-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
              >
                Save for Site
              </button>
              {siteProfiles[activeHostname] && (
                <button
                  type="button"
                  onClick={() => void handleClearSiteProfile()}
                  className="rounded-md border border-rose-500/30 bg-rose-950/40 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-900/50"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>

        <p
          className={`break-words text-[11px] ${
            scrollStatus.status === 'success'
              ? 'text-emerald-400'
              : scrollStatus.status === 'error'
                ? 'text-rose-400'
                : 'text-slate-400'
          }`}
        >
          {scrollStatus.message}
        </p>
      </section>

      <details className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3 text-xs">
        <summary className="cursor-pointer select-none text-xs font-medium text-slate-400 hover:text-slate-200">
          Shortcuts, Diagnostics &amp; Reset
        </summary>

        <div className="mt-3 space-y-3">
          <div className="flex items-center justify-between">
            <div className="font-mono text-[11px] text-slate-400">
              Pause: <span className="text-slate-200">Alt+Shift+P</span> · Stop:{' '}
              <span className="text-slate-200">Alt+Shift+S</span>
            </div>
            <button
              type="button"
              onClick={() => void handleResetAllSettings()}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              Reset All
            </button>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-300">
                Background Service Worker
              </span>
              <button
                type="button"
                onClick={() => void handlePingBackground()}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                Ping
              </button>
            </div>
            <p
              className={`text-[11px] ${
                bgStatus.status === 'success'
                  ? 'text-emerald-400'
                  : bgStatus.status === 'error'
                    ? 'text-rose-400'
                    : 'text-slate-400'
              }`}
            >
              {bgStatus.message}
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-300">
                Active Tab Content Script
              </span>
              <button
                type="button"
                onClick={() => void handlePingContent()}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                Ping
              </button>
            </div>
            <p
              className={`break-words text-[11px] ${
                contentStatus.status === 'success'
                  ? 'text-emerald-400'
                  : contentStatus.status === 'error'
                    ? 'text-rose-400'
                    : 'text-slate-400'
              }`}
            >
              {contentStatus.message}
            </p>
          </div>
        </div>
      </details>
    </main>
  );
}

import '../sidepanel/index.css';

const statusEl = document.getElementById('status');
const btnCamera = document.getElementById('btn-camera');
const btnMic = document.getElementById('btn-mic');

function setStatus(message: string, isError = false): void {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.className = isError
    ? 'mt-4 rounded border border-rose-800 bg-rose-950/50 p-3 text-sm text-rose-300'
    : 'mt-4 rounded border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-300';
}

async function requestPermission(kind: 'camera' | 'microphone'): Promise<void> {
  try {
    const constraints: MediaStreamConstraints =
      kind === 'camera'
        ? { video: true, audio: false }
        : { audio: true, video: false };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    // Stop tracks immediately; Chrome remembers the origin permission grant.
    stream.getTracks().forEach((track) => track.stop());

    setStatus(
      `${kind === 'camera' ? 'Camera' : 'Microphone'} permission granted! You can close this tab and click ${kind === 'camera' ? 'Head Mode' : 'Voice Mode'} in the LazyHand Side Panel.`
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Permission request failed.';
    setStatus(
      `Could not grant ${kind} permission: ${message}. Check Chrome site/extension settings and macOS System Settings -> Privacy & Security.`,
      true
    );
  }
}

btnCamera?.addEventListener('click', () => {
  void requestPermission('camera');
});

btnMic?.addEventListener('click', () => {
  void requestPermission('microphone');
});

const HUD_ELEMENT_ID = 'lazyhand-hud-toast';
const HUD_DURATION_MS = 1400;

let hideTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Displays a non-intrusive, auto-fading visual status pill in the bottom-right corner.
 */
export function showHudToast(text: string): void {
  if (typeof document === 'undefined' || !document.body) {
    return;
  }

  let el = document.getElementById(HUD_ELEMENT_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = HUD_ELEMENT_ID;
    Object.assign(el.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '2147483647',
      pointerEvents: 'none',
      padding: '8px 14px',
      borderRadius: '9999px',
      background: 'rgba(15, 23, 42, 0.92)',
      color: '#f8fafc',
      border: '1px solid rgba(148, 163, 184, 0.35)',
      fontFamily:
        'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: '12px',
      fontWeight: '600',
      letterSpacing: '0.01em',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
      transition: 'opacity 180ms ease',
      opacity: '0',
    });
    document.body.appendChild(el);
  }

  el.textContent = text;
  el.style.opacity = '1';

  if (hideTimer !== null) {
    clearTimeout(hideTimer);
  }
  hideTimer = setTimeout(() => {
    if (el) {
      el.style.opacity = '0';
    }
    hideTimer = null;
  }, HUD_DURATION_MS);
}

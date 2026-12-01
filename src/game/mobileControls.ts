import type { TouchControlMode } from './types';

export interface TouchDragSession {
  activePointerId: number | null;
  anchorClientX: number;
  anchorRoadX: number;
}

export interface ResponsiveCameraAdjustment {
  /** Additional vertical FOV degrees to preserve horizontal 4-lane visibility on portrait screens. */
  extraFov: number;
  /** Extra chase-camera Z pullback (meters) so the car sits cleanly above bottom touch controls. */
  chasePullBack: number;
  /** Extra chase-camera Y elevation (meters) to improve forward traffic sightlines in portrait. */
  chaseLiftY: number;
  /** Multiplier on title-screen lateral look offset (1 on desktop, near 0 on portrait to center car). */
  titleLookOffsetScale: number;
  /** Extra title-screen camera Z pullback (meters) so the full hypercar fits inside portrait width. */
  titleExtraDistZ: number;
  /** Extra title-screen camera Y elevation (meters) to lift the car cleanly above mobile garage dock. */
  titleLiftY: number;
  /** Vertical look-target offset on title screen (negative tilts view slightly down so car sits higher). */
  titleLookOffsetY: number;
  /** Extra pullback for the Rival Dossier camera in portrait viewports. */
  rivalPullBack: number;
}

export const DEFAULT_TOUCH_CONTROL_MODE: TouchControlMode = 'drag';
export const DEFAULT_TOUCH_SENSITIVITY = 1.15;
export const MIN_TOUCH_SENSITIVITY = 0.6;
export const MAX_TOUCH_SENSITIVITY = 1.8;

export function clampTouchSensitivity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_TOUCH_SENSITIVITY;
  }
  return Math.max(MIN_TOUCH_SENSITIVITY, Math.min(MAX_TOUCH_SENSITIVITY, value));
}

export function normalizeTouchControlMode(value: unknown): TouchControlMode {
  return value === 'buttons' ? 'buttons' : 'drag';
}

export function createTouchDragSession(): TouchDragSession {
  return {
    activePointerId: null,
    anchorClientX: 0,
    anchorRoadX: 0,
  };
}

/**
 * Claims an incoming touch pointer for relative steering ONLY when no steering finger
 * is currently active, preventing a second thumb (e.g. tapping NOS/BRK) from hijacking steering.
 */
export function beginTouchDrag(
  session: TouchDragSession,
  pointerId: number,
  clientX: number,
  currentRoadX: number,
): boolean {
  if (session.activePointerId !== null && session.activePointerId !== pointerId) {
    return false;
  }
  session.activePointerId = pointerId;
  session.anchorClientX = clientX;
  session.anchorRoadX = currentRoadX;
  return true;
}

/**
 * Computes a smooth, relative lateral road target from thumb displacement so initial touch
 * never jerks the car across lanes. Returns null if the event belongs to a different finger.
 */
export function updateTouchDrag(
  session: TouchDragSession,
  pointerId: number,
  clientX: number,
  viewportWidth: number,
  sensitivity: number,
  maxRoadX: number,
): number | null {
  if (session.activePointerId !== pointerId) {
    return null;
  }
  const safeWidth = Math.max(220, viewportWidth);
  const clampedSens = clampTouchSensitivity(sensitivity);
  const deltaNorm = (clientX - session.anchorClientX) / safeWidth;
  // A comfortable ~42% screen thumb sweep traverses the entire 4-lane highway width at 1.15x sensitivity
  const roadDelta = deltaNorm * (maxRoadX * 2.55) * clampedSens;
  const rawTarget = session.anchorRoadX + roadDelta;

  // Softly re-anchor if user drags past the guardrail so reversing direction responds immediately
  if (rawTarget > maxRoadX) {
    session.anchorRoadX = maxRoadX;
    session.anchorClientX = clientX;
    return maxRoadX;
  }
  if (rawTarget < -maxRoadX) {
    session.anchorRoadX = -maxRoadX;
    session.anchorClientX = clientX;
    return -maxRoadX;
  }
  return rawTarget;
}

/**
 * Releases the active steering drag session only when the matching finger lifts or cancels.
 */
export function endTouchDrag(session: TouchDragSession, pointerId: number): boolean {
  if (session.activePointerId !== pointerId) {
    return false;
  }
  session.activePointerId = null;
  return true;
}

export function resetTouchDrag(session: TouchDragSession): void {
  session.activePointerId = null;
  session.anchorClientX = 0;
  session.anchorRoadX = 0;
}

/**
 * Computes smooth aspect-ratio camera compensation so portrait smartphones (aspect ~0.46)
 * preserve clear 4-lane horizontal visibility and center the hypercar above the mobile garage dock,
 * while landscape desktops (aspect >= 1.15) remain 100% untouched.
 */
export function computeResponsiveCameraAdjustment(aspect: number): ResponsiveCameraAdjustment {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 1.77;
  // 0 on landscape/desktop (>= 1.15), smoothly ramps to 1 on narrow portrait phones (<= 0.48)
  const rawPortrait = (1.15 - safeAspect) / (1.15 - 0.48);
  const p = Math.max(0, Math.min(1, rawPortrait));
  // Smoothstep easing for seamless orientation rotation
  const s = p * p * (3 - 2 * p);

  return {
    extraFov: s * 20,
    chasePullBack: s * 2.25,
    chaseLiftY: s * 0.68,
    titleLookOffsetScale: 1 - s,
    titleExtraDistZ: s * 1.35,
    titleLiftY: s * 0.65,
    titleLookOffsetY: -s * 1.95,
    rivalPullBack: s * 2.1,
  };
}

/**
 * Triggers a lightweight mobile haptic vibration pulse if supported by the browser.
 * Safe no-op on desktop browsers and iOS Safari without vibration API.
 */
export function triggerMobileHaptic(pattern: number | number[]): void {
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(pointer: coarse)').matches
    ) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration permission or unsupported platform errors
  }
}

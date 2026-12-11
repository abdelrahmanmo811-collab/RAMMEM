import type {
  GestureState,
  Point2D,
  TrackingSnapshot,
} from '../types/game';
import {
  loadFullHandCalibration,
  type FullHandCalibrationProfile,
} from './fullHandCalibrationService';
import { isFullHandGesturesEnabled } from './fullHandFeatureFlags';
import {
  FullHandInteractionEngine,
  type FullHandInteractionAction,
  type FullHandStepResult,
} from './fullHandGestureService';
import { GestureRecognizer } from './gestureService';
import type { HandDetectionFrame } from './handTrackingService';

export type ActiveGesturePipelineMode = 'legacy_pinch' | 'full_hand';

export interface GestureAdapterProcessOptions {
  /** Optional explicit override used by developer sandbox; defaults to feature flag */
  forceMode?: ActiveGesturePipelineMode;
  /** Optional target hit hint to suppress empty-air full-hand grasps when no object is hovered */
  canGrabAtCursor?: boolean | ((cursorNorm: Point2D) => boolean);
  /** Optional deterministic timestamp for unit tests */
  nowMs?: number;
}

export interface GestureAdapterOutput {
  mode: ActiveGesturePipelineMode;
  snapshot: TrackingSnapshot;
  action: FullHandInteractionAction;
  /** Full diagnostic details when mode === 'full_hand', null in legacy pinch mode */
  fullHand: FullHandStepResult | null;
}

/**
 * Safe Compatibility Adapter between legacy GestureRecognizer (thumb-index pinch)
 * and Phase 4 FullHandInteractionEngine.
 *
 * When FULL_HAND_GESTURES_ENABLED is false (default), delegates 100% directly to
 * the untouched legacy GestureRecognizer with identical behavior.
 */
export class GestureModeAdapter {
  private legacyRecognizer = new GestureRecognizer();
  private fullHandEngine = new FullHandInteractionEngine();
  private prevLegacyGesture: GestureState = 'idle';
  private lastMode: ActiveGesturePipelineMode = 'legacy_pinch';

  public reset(): void {
    this.legacyRecognizer.reset();
    this.fullHandEngine.reset();
    this.prevLegacyGesture = 'idle';
  }

  public refreshCalibration(profile?: FullHandCalibrationProfile): void {
    this.fullHandEngine.setCalibration(profile ?? loadFullHandCalibration());
  }

  public processFrame(
    frame: HandDetectionFrame,
    options?: GestureAdapterProcessOptions
  ): GestureAdapterOutput {
    const mode: ActiveGesturePipelineMode =
      options?.forceMode ??
      (isFullHandGesturesEnabled() ? 'full_hand' : 'legacy_pinch');

    if (mode !== this.lastMode) {
      this.legacyRecognizer.reset();
      this.fullHandEngine.reset();
      this.prevLegacyGesture = 'idle';
      this.lastMode = mode;
    }

    if (mode === 'legacy_pinch') {
      const snap = this.legacyRecognizer.process(
        frame.landmarks,
        frame.handedness
      );
      let action: FullHandInteractionAction = 'none';
      if (snap.handDetected) {
        if (this.prevLegacyGesture === 'idle' && snap.gesture === 'pinching') {
          action = 'grab';
        } else if (snap.gesture === 'pinching') {
          action = 'hold';
        } else if (this.prevLegacyGesture === 'pinching' && snap.gesture === 'idle') {
          action = 'release';
        }
        this.prevLegacyGesture = snap.gesture;
      } else if (this.prevLegacyGesture === 'pinching' && snap.gesture === 'idle') {
        action = 'release';
        this.prevLegacyGesture = 'idle';
      }

      return {
        mode: 'legacy_pinch',
        snapshot: snap,
        action,
        fullHand: null,
      };
    }

    // Full-Hand Intelligence Mode
    const step = this.fullHandEngine.step({
      landmarks: frame.landmarks,
      worldLandmarks: frame.worldLandmarks,
      handedness: frame.handedness,
      handednessScore: frame.handednessScore,
      nowMs: frame.timestampMs ?? options?.nowMs,
      canGrabAtCursor: options?.canGrabAtCursor,
    });

    const snapshot: TrackingSnapshot = {
      handDetected:
        step.observation.gestureClass !== 'NO_HAND' &&
        step.observation.mirroredLandmarks.length >= 21,
      handedness: step.observation.handedness,
      landmarks: step.observation.mirroredLandmarks,
      cursor: step.cursor,
      pinchRatio: step.observation.pinchRatio,
      gesture: step.isHolding ? 'pinching' : 'idle',
      wristAngleDeg: step.wristAngleDeg,
      stabilityScore: step.stabilityScore,
      movementRange: step.movementRange,
    };

    return {
      mode: 'full_hand',
      snapshot,
      action: step.action,
      fullHand: step,
    };
  }
}

import type {
  HandLandmarkPoint,
  Point2D,
} from '../types/game';
import {
  loadFullHandCalibration,
  type FullHandCalibrationProfile,
} from './fullHandCalibrationService';

export type FullHandGestureClass =
  | 'OPEN_HAND'
  | 'NATURAL_GRASP'
  | 'PRECISION_GRASP'
  | 'RELAXED_HAND'
  | 'UNCERTAIN'
  | 'NO_HAND';

export type FullHandMachineState =
  | 'NO_HAND'
  | 'TRACKING'
  | 'READY'
  | 'GRAB_CANDIDATE'
  | 'GRABBED'
  | 'MOVING'
  | 'ROTATING'
  | 'RELEASE_CANDIDATE'
  | 'UNCERTAIN'
  | 'RECOVERING'
  | 'COOLDOWN';

export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';

export type FingerMetricMap = Record<FingerName, number>;

export interface PalmOrientationInfo {
  /** Reliable in-plane roll angle in degrees (-60..60, mirrored camera space) */
  rollDeg: number;
  /** Coarse pitch indicator (-90..90) for tracking reliability awareness */
  pitchDeg: number;
  /** Coarse yaw indicator (-90..90) for edge-on posture awareness */
  yawDeg: number;
  /** Normal Z facing score [-1..1]; near 0 means edge-on/sideways palm */
  facingScore: number;
}

export interface FullHandObservation {
  gestureClass: FullHandGestureClass;
  confidence: number;
  trackingQuality: number;
  fingerFlexion: FingerMetricMap;
  fingerExtension: FingerMetricMap;
  fingerReliability: FingerMetricMap;
  thumbOpposition: number;
  pinchRatio: number;
  palmCenter: Point2D;
  palmScale: number;
  palmOrientation: PalmOrientationInfo;
  velocityNorm: number;
  usedWorldLandmarks: boolean;
  occludedFingers: FingerName[];
  mirroredLandmarks: HandLandmarkPoint[];
  handedness: 'Left' | 'Right' | null;
}

export type FullHandInteractionAction =
  | 'none'
  | 'grab'
  | 'hold'
  | 'release'
  | 'cancel'
  | 'freeze';

export interface FullHandEngineConfig {
  minValidConfidence: number;
  minReliableFingers: number;
  minVisibilityThreshold: number;
  precisionPinchEnterRatio: number;
  precisionPinchExitRatio: number;
  naturalGraspMinFlexion: number;
  naturalGraspMaxFlexion: number;
  naturalGraspMinThumbOpposition: number;
  unopposedFistFlexionCutoff: number;
  openHandMinExtension: number;
  grabConfirmMs: number;
  releaseConfirmMs: number;
  uncertainFreezeGraceMs: number;
  trackingLossCancelMs: number;
  recoverConfirmMs: number;
  cooldownMs: number;
  cursorSmoothingAlpha: number;
  rotationSmoothingAlpha: number;
  moveDeadZoneNorm: number;
  rotateDeadZoneDeg: number;
  maxJumpDistScale: number;
}

export const DEFAULT_FULL_HAND_CONFIG: FullHandEngineConfig = {
  minValidConfidence: 0.48,
  minReliableFingers: 2,
  minVisibilityThreshold: 0.32,
  precisionPinchEnterRatio: 0.42,
  precisionPinchExitRatio: 0.56,
  naturalGraspMinFlexion: 0.38,
  naturalGraspMaxFlexion: 0.9,
  naturalGraspMinThumbOpposition: 0.42,
  unopposedFistFlexionCutoff: 0.91,
  openHandMinExtension: 0.68,
  grabConfirmMs: 70,
  releaseConfirmMs: 85,
  uncertainFreezeGraceMs: 320,
  trackingLossCancelMs: 950,
  recoverConfirmMs: 80,
  cooldownMs: 170,
  cursorSmoothingAlpha: 0.34,
  rotationSmoothingAlpha: 0.24,
  moveDeadZoneNorm: 0.0045,
  rotateDeadZoneDeg: 4.5,
  maxJumpDistScale: 1.65,
};

export interface FullHandStepInput {
  landmarks: HandLandmarkPoint[];
  worldLandmarks?: HandLandmarkPoint[];
  handedness: 'Left' | 'Right' | null;
  handednessScore?: number | null;
  nowMs?: number;
  /** Optional hint from interaction target lookup; when false, empty-air grabs are suppressed */
  canGrabAtCursor?: boolean | ((cursorNorm: Point2D) => boolean);
}

export interface FullHandStepResult {
  state: FullHandMachineState;
  previousState: FullHandMachineState;
  action: FullHandInteractionAction;
  observation: FullHandObservation;
  cursor: Point2D;
  wristAngleDeg: number;
  rotationDeltaDeg: number;
  isHolding: boolean;
  stabilityScore: number;
  movementRange: number;
}

const FINGER_INDICES: Record<Exclude<FingerName, 'thumb'>, [number, number, number, number]> = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function dist3(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

function dist2(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function jointAngleDeg(
  a: HandLandmarkPoint,
  b: HandLandmarkPoint,
  c: HandLandmarkPoint
): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const baz = (a.z ?? 0) - (b.z ?? 0);
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const bcz = (c.z ?? 0) - (b.z ?? 0);

  const magBa = Math.hypot(bax, bay, baz);
  const magBc = Math.hypot(bcx, bcy, bcz);
  if (magBa < 1e-6 || magBc < 1e-6) return 180;

  const cos = clamp((bax * bcx + bay * bcy + baz * bcz) / (magBa * magBc), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

function isFinitePoint(pt: HandLandmarkPoint | undefined): pt is HandLandmarkPoint {
  return Boolean(
    pt &&
      Number.isFinite(pt.x) &&
      Number.isFinite(pt.y) &&
      Number.isFinite(pt.z ?? 0)
  );
}

function landmarkReliability(
  pt: HandLandmarkPoint | undefined,
  minVis: number,
  checkImageBounds: boolean
): number {
  if (!isFinitePoint(pt)) return 0;
  let score = 1.0;

  if (typeof pt.visibility === 'number' && Number.isFinite(pt.visibility)) {
    if (pt.visibility < minVis) return 0;
    score *= clamp((pt.visibility - minVis * 0.5) / (1 - minVis * 0.5), 0.15, 1);
  }
  if (typeof pt.presence === 'number' && Number.isFinite(pt.presence)) {
    if (pt.presence < minVis) return 0;
    score *= clamp(pt.presence, 0.2, 1);
  }
  if (checkImageBounds) {
    if (pt.x < -0.18 || pt.x > 1.18 || pt.y < -0.18 || pt.y > 1.18) {
      return 0;
    }
    if (pt.x < 0 || pt.x > 1 || pt.y < 0 || pt.y > 1) {
      score *= 0.65;
    }
  }
  return clamp(score, 0, 1);
}

function hasValidWorldSet(world?: HandLandmarkPoint[]): world is HandLandmarkPoint[] {
  if (!world || world.length < 21) return false;
  for (let i = 0; i < 21; i += 1) {
    if (!isFinitePoint(world[i])) return false;
  }
  const palm = dist3(world[0], world[9]);
  return palm > 0.02 && palm < 0.45;
}

function normalizeAngleDelta(targetDeg: number, currentDeg: number): number {
  return ((((targetDeg - currentDeg) % 360) + 540) % 360) - 180;
}

export class FullHandClassifier {
  private prevPalmCenter: Point2D | null = null;
  private prevTimestampMs = 0;
  private calibration: FullHandCalibrationProfile;

  constructor(
    private config: FullHandEngineConfig = DEFAULT_FULL_HAND_CONFIG,
    calibration?: FullHandCalibrationProfile
  ) {
    this.calibration = calibration ?? loadFullHandCalibration();
  }

  public setCalibration(profile: FullHandCalibrationProfile): void {
    this.calibration = { ...profile };
  }

  public reset(): void {
    this.prevPalmCenter = null;
    this.prevTimestampMs = 0;
  }

  public classifyFrame(
    landmarks: HandLandmarkPoint[],
    handedness: 'Left' | 'Right' | null,
    options?: {
      worldLandmarks?: HandLandmarkPoint[];
      handednessScore?: number | null;
      nowMs?: number;
      calibration?: FullHandCalibrationProfile;
    }
  ): FullHandObservation {
    if (options?.calibration) {
      this.calibration = options.calibration;
    }
    const nowMs = options?.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());

    const emptyMetrics: FingerMetricMap = {
      thumb: 0,
      index: 0,
      middle: 0,
      ring: 0,
      pinky: 0,
    };

    if (!landmarks || landmarks.length < 21) {
      this.prevPalmCenter = null;
      this.prevTimestampMs = nowMs;
      return {
        gestureClass: 'NO_HAND',
        confidence: 0,
        trackingQuality: 0,
        fingerFlexion: { ...emptyMetrics },
        fingerExtension: { ...emptyMetrics },
        fingerReliability: { ...emptyMetrics },
        thumbOpposition: 0,
        pinchRatio: 1,
        palmCenter: { x: 0.5, y: 0.5 },
        palmScale: 0,
        palmOrientation: { rollDeg: 0, pitchDeg: 0, yawDeg: 0, facingScore: 1 },
        velocityNorm: 0,
        usedWorldLandmarks: false,
        occludedFingers: ['thumb', 'index', 'middle', 'ring', 'pinky'],
        mirroredLandmarks: [],
        handedness: null,
      };
    }

    const useWorld = hasValidWorldSet(options?.worldLandmarks);
    const geom = useWorld ? options!.worldLandmarks! : landmarks;

    // 1. Palm scale & image-space mirrored palm center (invariant to pixel resolution)
    const imgPalmNodes = [0, 5, 9, 13, 17].map((idx) => landmarks[idx]);
    let imgPalmValid = 0;
    let sumImgX = 0;
    let sumImgY = 0;
    let palmAnchorRel = 0;

    for (const pt of imgPalmNodes) {
      const r = landmarkReliability(pt, this.config.minVisibilityThreshold, true);
      if (r > 0) {
        imgPalmValid += 1;
        sumImgX += pt.x;
        sumImgY += pt.y;
        palmAnchorRel += r;
      }
    }

    const imgPalmScale =
      isFinitePoint(landmarks[0]) && isFinitePoint(landmarks[9])
        ? Math.max(
            dist2(landmarks[0], landmarks[9]),
            isFinitePoint(landmarks[5]) && isFinitePoint(landmarks[17])
              ? dist2(landmarks[5], landmarks[17]) * 0.95
              : 0
          )
        : 0;

    const geomPalmScale =
      isFinitePoint(geom[0]) && isFinitePoint(geom[9])
        ? Math.max(
            dist3(geom[0], geom[9]),
            isFinitePoint(geom[5]) && isFinitePoint(geom[17])
              ? dist3(geom[5], geom[17]) * 0.95
              : 0
          )
        : 0;

    const mirroredPalmCenter: Point2D =
      imgPalmValid > 0
        ? {
            x: clamp(1 - sumImgX / imgPalmValid, 0, 1),
            y: clamp(sumImgY / imgPalmValid, 0, 1),
          }
        : { x: 0.5, y: 0.5 };

    // Sudden impossible jump protection
    let dtSec = 1 / 30;
    let velocityNorm = 0;
    let discontinuityPenalty = 0;
    if (this.prevPalmCenter && imgPalmScale >= 0.03) {
      dtSec = Math.max(0.008, (nowMs - this.prevTimestampMs) / 1000);
      const jump = Math.hypot(
        mirroredPalmCenter.x - this.prevPalmCenter.x,
        mirroredPalmCenter.y - this.prevPalmCenter.y
      );
      const jumpInScales = jump / imgPalmScale;
      velocityNorm = jumpInScales / dtSec;
      if (jumpInScales > this.config.maxJumpDistScale && dtSec < 0.12) {
        discontinuityPenalty = clamp((jumpInScales - this.config.maxJumpDistScale) * 0.55, 0, 0.55);
      }
    }
    this.prevPalmCenter = mirroredPalmCenter;
    this.prevTimestampMs = nowMs;

    const mirroredLandmarks: HandLandmarkPoint[] = landmarks.map((pt) => ({
      x: isFinitePoint(pt) ? 1 - pt.x : 0.5,
      y: isFinitePoint(pt) ? pt.y : 0.5,
      z: isFinitePoint(pt) ? pt.z : 0,
      visibility: pt.visibility,
      presence: pt.presence,
    }));

    // Degenerate or invisible palm core -> UNCERTAIN
    if (imgPalmValid < 3 || imgPalmScale < 0.028 || geomPalmScale < 0.015) {
      return {
        gestureClass: 'UNCERTAIN',
        confidence: 0.15,
        trackingQuality: 0.15,
        fingerFlexion: { ...emptyMetrics },
        fingerExtension: { ...emptyMetrics },
        fingerReliability: { ...emptyMetrics },
        thumbOpposition: 0,
        pinchRatio: 1,
        palmCenter: mirroredPalmCenter,
        palmScale: imgPalmScale,
        palmOrientation: { rollDeg: 0, pitchDeg: 0, yawDeg: 0, facingScore: 0 },
        velocityNorm,
        usedWorldLandmarks: useWorld,
        occludedFingers: ['thumb', 'index', 'middle', 'ring', 'pinky'],
        mirroredLandmarks,
        handedness,
      };
    }

    const palmQuality = palmAnchorRel / 5;

    // 2. Palm orientation (mirrored wrist->middle-MCP roll is symmetric for Left & Right; 3D normal warns if edge-on)
    const dxAxis = (1 - landmarks[9].x) - (1 - landmarks[0].x);
    const dyAxis = landmarks[9].y - landmarks[0].y;
    const rawRollDeg = clamp((Math.atan2(dxAxis, -dyAxis) * 180) / Math.PI, -60, 60);

    // 3D normal vector of palm triangle (0 -> 5) x (0 -> 17)
    const v1x = geom[5].x - geom[0].x;
    const v1y = geom[5].y - geom[0].y;
    const v1z = (geom[5].z ?? 0) - (geom[0].z ?? 0);
    const v2x = geom[17].x - geom[0].x;
    const v2y = geom[17].y - geom[0].y;
    const v2z = (geom[17].z ?? 0) - (geom[0].z ?? 0);
    const nx = v1y * v2z - v1z * v2y;
    const ny = v1z * v2x - v1x * v2z;
    const nz = v1x * v2y - v1y * v2x;
    const nMag = Math.max(1e-6, Math.hypot(nx, ny, nz));
    const facingScore = clamp(Math.abs(nz) / nMag, 0, 1);
    const yawDeg = clamp((Math.asin(clamp(nx / nMag, -1, 1)) * 180) / Math.PI, -90, 90);
    const pitchDeg = clamp((Math.asin(clamp(ny / nMag, -1, 1)) * 180) / Math.PI, -90, 90);

    // 3. Per-finger flexion, extension, and occlusion reliability
    const fingerFlexion: FingerMetricMap = { ...emptyMetrics };
    const fingerExtension: FingerMetricMap = { ...emptyMetrics };
    const fingerReliability: FingerMetricMap = { ...emptyMetrics };
    const occludedFingers: FingerName[] = [];

    for (const fname of ['index', 'middle', 'ring', 'pinky'] as const) {
      const [mcpIdx, pipIdx, dipIdx, tipIdx] = FINGER_INDICES[fname];
      const rMcp = landmarkReliability(landmarks[mcpIdx], this.config.minVisibilityThreshold, true);
      const rPip = landmarkReliability(landmarks[pipIdx], this.config.minVisibilityThreshold, true);
      const rDip = landmarkReliability(landmarks[dipIdx], this.config.minVisibilityThreshold, true);
      const rTip = landmarkReliability(landmarks[tipIdx], this.config.minVisibilityThreshold, true);

      let rel = (rMcp + rPip * 1.2 + rDip * 1.2 + rTip * 1.4) / 4.8;
      // Anatomical sanity: total segment length shouldn't collapse near 0
      const segLen =
        dist3(geom[mcpIdx], geom[pipIdx]) +
        dist3(geom[pipIdx], geom[dipIdx]) +
        dist3(geom[dipIdx], geom[tipIdx]);
      if (segLen < geomPalmScale * 0.22 || segLen > geomPalmScale * 2.4) {
        rel *= 0.2;
      }

      rel = clamp(rel, 0, 1);
      fingerReliability[fname] = rel;
      if (rel < 0.45) {
        occludedFingers.push(fname);
      }

      const ang1 = jointAngleDeg(geom[mcpIdx], geom[pipIdx], geom[dipIdx]);
      const ang2 = jointAngleDeg(geom[pipIdx], geom[dipIdx], geom[tipIdx]);
      const flexPip = clamp((168 - ang1) / 88, 0, 1);
      const flexDip = clamp((170 - ang2) / 85, 0, 1);

      const tipToWristNorm = dist3(geom[tipIdx], geom[0]) / geomPalmScale;
      const tipToMcpNorm = dist3(geom[tipIdx], geom[mcpIdx]) / geomPalmScale;
      // Open hand tipToWrist ~ 1.75-2.0, curled ~ 0.85-1.2
      const distFlex = clamp((1.72 - tipToWristNorm) / 0.8, 0, 1);
      // Tip tucked closely toward palm base also boosts flexion
      const mcpFlex = clamp((0.88 - tipToMcpNorm) / 0.56, 0, 1);

      const flexion = clamp(
        0.42 * flexPip + 0.25 * flexDip + 0.23 * distFlex + 0.1 * mcpFlex,
        0,
        1
      );
      fingerFlexion[fname] = flexion;
      fingerExtension[fname] = clamp(1 - flexion, 0, 1);
    }

    // 4. Separate thumb anatomical model (CMC-MCP-IP-TIP + opposition toward finger cage)
    const rThumb = [1, 2, 3, 4].map((idx) =>
      landmarkReliability(landmarks[idx], this.config.minVisibilityThreshold, true)
    );
    const thumbRel = clamp(
      (rThumb[0] + rThumb[1] * 1.1 + rThumb[2] * 1.2 + rThumb[3] * 1.5) / 4.8,
      0,
      1
    );
    fingerReliability.thumb = thumbRel;
    if (thumbRel < 0.45) {
      occludedFingers.push('thumb');
    }

    const thumbMcpAng = jointAngleDeg(geom[1], geom[2], geom[3]);
    const thumbIpAng = jointAngleDeg(geom[2], geom[3], geom[4]);
    const thumbCurl = clamp(
      0.5 * clamp((168 - thumbIpAng) / 68, 0, 1) +
        0.5 * clamp((166 - thumbMcpAng) / 55, 0, 1),
      0,
      1
    );
    const thumbTipToPinkyMcp = dist3(geom[4], geom[17]) / geomPalmScale;
    const thumbAcrossPalm = clamp((1.22 - thumbTipToPinkyMcp) / 0.68, 0, 1);
    fingerFlexion.thumb = clamp(0.6 * thumbCurl + 0.4 * thumbAcrossPalm, 0, 1);
    fingerExtension.thumb = clamp(1 - fingerFlexion.thumb, 0, 1);

    // Thumb opposition measures how well thumb tip aligns across index/middle grip plane
    const pinchRatio = dist3(geom[4], geom[8]) / geomPalmScale;
    const thumbToMiddleTip = dist3(geom[4], geom[12]) / geomPalmScale;
    const thumbToIndexDip = dist3(geom[4], geom[7]) / geomPalmScale;
    const thumbToMiddlePip = dist3(geom[4], geom[10]) / geomPalmScale;
    const thumbToIndexMcp = dist3(geom[4], geom[5]) / geomPalmScale;
    const thumbForwardZ = ((geom[5].z ?? 0) - (geom[4].z ?? 0)) / geomPalmScale;

    const minCageDist = Math.min(
      pinchRatio,
      thumbToMiddleTip * 1.05,
      thumbToIndexDip * 1.08
    );
    const proximityToFingers = clamp((0.88 - minCageDist) / 0.56, 0, 1);
    // Thumb collapsed flat against index knuckle side without projecting forward is tucked, not opposing tips
    const tuckedAgainstKnucklePenalty =
      thumbToIndexMcp < 0.34 && thumbForwardZ < 0.14
        ? 0.45
        : thumbToIndexMcp < 0.34 && pinchRatio > 0.55 && thumbToMiddlePip < 0.42
          ? 0.35
          : 0;
    const thumbOpposition = clamp(
      proximityToFingers * 0.65 + thumbAcrossPalm * 0.35 - tuckedAgainstKnucklePenalty,
      0,
      1
    );

    // 5. Overall Tracking Quality & Confidence
    const reliableNonThumb = (['index', 'middle', 'ring', 'pinky'] as const).filter(
      (f) => fingerReliability[f] >= 0.45
    );
    const reliableAvg =
      (['thumb', 'index', 'middle', 'ring', 'pinky'] as const).reduce(
        (s, f) => s + fingerReliability[f],
        0
      ) / 5;
    const handednessWeight =
      typeof options?.handednessScore === 'number' && Number.isFinite(options.handednessScore)
        ? clamp(options.handednessScore, 0.3, 1)
        : 0.92;
    const edgeOnPenalty = facingScore < 0.24 ? (0.24 - facingScore) * 2.2 : 0;

    const trackingQuality = clamp(
      (palmQuality * 0.4 + reliableAvg * 0.45 + handednessWeight * 0.15) -
        discontinuityPenalty -
        edgeOnPenalty,
      0,
      1
    );

    // Optional light calibration normalization shift (strictly bounded for safety)
    const openCalibShift =
      this.calibration.neutralOpenFlexion !== null
        ? clamp(this.calibration.neutralOpenFlexion - 0.16, -0.1, 0.1)
        : 0;
    const graspCalibShift =
      this.calibration.naturalGraspFlexion !== null
        ? clamp(this.calibration.naturalGraspFlexion - 0.64, -0.1, 0.1)
        : 0;

    // 6. Classify Natural Hand Pose
    let gestureClass: FullHandGestureClass = 'RELAXED_HAND';
    let classConfidence = trackingQuality;

    if (
      trackingQuality < this.config.minValidConfidence ||
      reliableNonThumb.length < this.config.minReliableFingers ||
      fingerReliability.thumb < 0.3 ||
      facingScore < 0.18
    ) {
      gestureClass = 'UNCERTAIN';
      classConfidence = trackingQuality;
    } else {
      const avgReliableFlexion =
        reliableNonThumb.reduce((s, f) => s + fingerFlexion[f], 0) /
        reliableNonThumb.length;
      const avgReliableExtension = 1 - avgReliableFlexion;
      const outerReliable = reliableNonThumb.filter((f) => f !== 'index');
      const outerExtension =
        outerReliable.length > 0
          ? outerReliable.reduce((s, f) => s + fingerExtension[f], 0) /
            outerReliable.length
          : 0.5;

      const precisionActive =
        fingerReliability.index >= 0.45 &&
        pinchRatio <= this.config.precisionPinchEnterRatio &&
        outerExtension >= 0.38;

      const sortedFlexDesc = reliableNonThumb
        .map((f) => fingerFlexion[f])
        .sort((a, b) => b - a);
      const gripSlice = sortedFlexDesc.slice(0, Math.min(3, sortedFlexDesc.length));
      const gripFlexion =
        gripSlice.reduce((s, v) => s + v, 0) / gripSlice.length;

      // Distinguish tucked unopposed dead-fist from intentional grasping cup
      const unopposedTightFist =
        (thumbToIndexMcp < 0.30 && thumbForwardZ < 0.12 && gripFlexion >= 0.65) ||
        (avgReliableFlexion >= this.config.unopposedFistFlexionCutoff &&
          (thumbOpposition < 0.52 || pinchedIntoSideOfKnuckle(thumbToIndexMcp, pinchRatio)));

      const graspMin = this.config.naturalGraspMinFlexion + graspCalibShift;
      const graspMax = this.config.naturalGraspMaxFlexion;
      const naturalGraspActive =
        !unopposedTightFist &&
        gripFlexion >= graspMin &&
        gripFlexion <= graspMax &&
        thumbOpposition >= this.config.naturalGraspMinThumbOpposition;

      const openThreshold = clamp(
        this.config.openHandMinExtension - openCalibShift,
        0.52,
        0.78
      );
      const openActive =
        avgReliableExtension >= openThreshold &&
        pinchRatio >= 0.45 &&
        thumbOpposition < 0.55;

      if (precisionActive) {
        gestureClass = 'PRECISION_GRASP';
        const pinchClarity = clamp(
          (this.config.precisionPinchExitRatio - pinchRatio) /
            Math.max(0.1, this.config.precisionPinchExitRatio - 0.15),
          0.4,
          1
        );
        classConfidence = clamp(trackingQuality * (0.65 + 0.35 * pinchClarity), 0, 1);
      } else if (naturalGraspActive) {
        gestureClass = 'NATURAL_GRASP';
        const centerFit = 1 - Math.min(1, Math.abs(avgReliableFlexion - 0.64) / 0.38);
        classConfidence = clamp(
          trackingQuality * (0.6 + 0.2 * thumbOpposition + 0.2 * centerFit),
          0,
          1
        );
      } else if (openActive) {
        gestureClass = 'OPEN_HAND';
        classConfidence = clamp(
          trackingQuality * (0.6 + 0.4 * clamp((avgReliableExtension - 0.5) / 0.5, 0, 1)),
          0,
          1
        );
      } else {
        gestureClass = 'RELAXED_HAND';
        classConfidence = clamp(trackingQuality * 0.85, 0, 1);
      }
    }

    const calibratedRollDeg = clamp(
      rawRollDeg - this.calibration.neutralPalmRollDeg,
      -55,
      55
    );

    return {
      gestureClass,
      confidence: classConfidence,
      trackingQuality,
      fingerFlexion,
      fingerExtension,
      fingerReliability,
      thumbOpposition,
      pinchRatio,
      palmCenter: mirroredPalmCenter,
      palmScale: imgPalmScale,
      palmOrientation: {
        rollDeg: calibratedRollDeg,
        pitchDeg,
        yawDeg,
        facingScore,
      },
      velocityNorm,
      usedWorldLandmarks: useWorld,
      occludedFingers,
      mirroredLandmarks,
      handedness,
    };
  }
}

function pinchedIntoSideOfKnuckle(
  thumbToIndexMcp: number,
  pinchRatio: number
): boolean {
  return thumbToIndexMcp < 0.35 && pinchRatio > 0.52;
}

/**
 * Full-Hand Temporal Interaction State Machine.
 * Translates natural hand observations into stable, jump-free Grab/Move/Rotate/Release/Cancel events.
 */
export class FullHandInteractionEngine {
  private classifier: FullHandClassifier;
  private state: FullHandMachineState = 'NO_HAND';
  private smoothedCursor: Point2D | null = null;
  private smoothedWristAngleDeg = 0;
  private prevStepWristAngleDeg = 0;
  private recentDeltas: number[] = [];
  private minVisited: Point2D = { x: 1, y: 1 };
  private maxVisited: Point2D = { x: 0, y: 0 };

  private grabCandidateSinceMs: number | null = null;
  private releaseCandidateSinceMs: number | null = null;
  private uncertainSinceMs: number | null = null;
  private recoverSinceMs: number | null = null;
  private cooldownUntilMs = 0;
  private activeGrabMode: 'PRECISION_GRASP' | 'NATURAL_GRASP' | null = null;

  constructor(
    private config: FullHandEngineConfig = DEFAULT_FULL_HAND_CONFIG,
    calibration?: FullHandCalibrationProfile
  ) {
    this.classifier = new FullHandClassifier(config, calibration);
  }

  public setCalibration(profile: FullHandCalibrationProfile): void {
    this.classifier.setCalibration(profile);
  }

  public getState(): FullHandMachineState {
    return this.state;
  }

  public reset(): void {
    this.classifier.reset();
    this.state = 'NO_HAND';
    this.smoothedCursor = null;
    this.smoothedWristAngleDeg = 0;
    this.prevStepWristAngleDeg = 0;
    this.recentDeltas = [];
    this.minVisited = { x: 1, y: 1 };
    this.maxVisited = { x: 0, y: 0 };
    this.grabCandidateSinceMs = null;
    this.releaseCandidateSinceMs = null;
    this.uncertainSinceMs = null;
    this.recoverSinceMs = null;
    this.cooldownUntilMs = 0;
    this.activeGrabMode = null;
  }

  private isHeldState(s: FullHandMachineState): boolean {
    return (
      s === 'GRABBED' ||
      s === 'MOVING' ||
      s === 'ROTATING' ||
      s === 'RELEASE_CANDIDATE' ||
      s === 'RECOVERING'
    );
  }

  public step(input: FullHandStepInput): FullHandStepResult {
    const nowMs =
      input.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const previousState = this.state;
    const obs = this.classifier.classifyFrame(input.landmarks, input.handedness, {
      worldLandmarks: input.worldLandmarks,
      handednessScore: input.handednessScore,
      nowMs,
    });

    const isGraspPose =
      obs.gestureClass === 'NATURAL_GRASP' ||
      obs.gestureClass === 'PRECISION_GRASP';
    const isReleasePose =
      obs.gestureClass === 'OPEN_HAND' ||
      (this.activeGrabMode === 'PRECISION_GRASP' &&
        obs.gestureClass === 'RELAXED_HAND' &&
        obs.pinchRatio > this.config.precisionPinchExitRatio);

    let action: FullHandInteractionAction = 'none';
    let rotationDeltaDeg = 0;

    // 1. Handle tracking loss or uncertain observation first
    if (obs.gestureClass === 'NO_HAND' || obs.gestureClass === 'UNCERTAIN') {
      if (this.isHeldState(previousState) || previousState === 'UNCERTAIN') {
        if (this.uncertainSinceMs === null) {
          this.uncertainSinceMs = nowMs;
        }
        const lostDuration = nowMs - this.uncertainSinceMs;
        if (lostDuration >= this.config.trackingLossCancelMs) {
          // Prolonged tracking loss -> safely cancel grab instead of accidentally placing piece
          this.activeGrabMode = null;
          this.grabCandidateSinceMs = null;
          this.releaseCandidateSinceMs = null;
          this.recoverSinceMs = null;
          this.uncertainSinceMs = null;
          this.cooldownUntilMs = nowMs + this.config.cooldownMs;
          this.state = obs.gestureClass === 'NO_HAND' ? 'NO_HAND' : 'COOLDOWN';
          action = 'cancel';
        } else {
          // Freeze held object cleanly during brief occlusion / frame drop
          this.state = previousState === 'RECOVERING' || obs.gestureClass === 'NO_HAND'
            ? 'UNCERTAIN'
            : 'UNCERTAIN';
          action = 'freeze';
        }
      } else {
        this.grabCandidateSinceMs = null;
        this.releaseCandidateSinceMs = null;
        this.uncertainSinceMs = null;
        this.state = obs.gestureClass === 'NO_HAND' ? 'NO_HAND' : 'UNCERTAIN';
      }

      return {
        state: this.state,
        previousState,
        action,
        observation: obs,
        cursor: this.smoothedCursor ?? { x: 0.5, y: 0.5 },
        wristAngleDeg: this.smoothedWristAngleDeg,
        rotationDeltaDeg: 0,
        isHolding: this.isHeldState(this.state) || this.state === 'UNCERTAIN' && this.activeGrabMode !== null,
        stabilityScore: this.computeStability(),
        movementRange: this.computeMovementRange(),
      };
    }

    // 2. Reliable hand observation -> update padded mirrored cursor & smoothed roll
    const cursorSource =
      obs.gestureClass === 'PRECISION_GRASP' && obs.mirroredLandmarks.length >= 9
        ? {
            x: (obs.mirroredLandmarks[4].x + obs.mirroredLandmarks[8].x) * 0.5,
            y: (obs.mirroredLandmarks[4].y + obs.mirroredLandmarks[8].y) * 0.5,
          }
        : obs.palmCenter;

    const mappedX = clamp((cursorSource.x - 0.12) / 0.76, 0.02, 0.98);
    const mappedY = clamp((cursorSource.y - 0.1) / 0.8, 0.02, 0.98);

    let cursorStep = 0;
    if (!this.smoothedCursor) {
      this.smoothedCursor = { x: mappedX, y: mappedY };
    } else {
      const alpha =
        previousState === 'UNCERTAIN'
          ? this.config.cursorSmoothingAlpha * 0.5
          : this.config.cursorSmoothingAlpha;
      const nextX = this.smoothedCursor.x + alpha * (mappedX - this.smoothedCursor.x);
      const nextY = this.smoothedCursor.y + alpha * (mappedY - this.smoothedCursor.y);
      cursorStep = Math.hypot(nextX - this.smoothedCursor.x, nextY - this.smoothedCursor.y);
      this.recentDeltas.push(cursorStep);
      if (this.recentDeltas.length > 24) this.recentDeltas.shift();
      this.smoothedCursor = { x: nextX, y: nextY };
    }

    this.minVisited.x = Math.min(this.minVisited.x, this.smoothedCursor.x);
    this.minVisited.y = Math.min(this.minVisited.y, this.smoothedCursor.y);
    this.maxVisited.x = Math.max(this.maxVisited.x, this.smoothedCursor.x);
    this.maxVisited.y = Math.max(this.maxVisited.y, this.smoothedCursor.y);

    // Angle wrapping & smoothing around rollDeg
    const angleDiff = normalizeAngleDelta(
      obs.palmOrientation.rollDeg,
      this.smoothedWristAngleDeg
    );
    const nextWrist =
      this.smoothedWristAngleDeg + this.config.rotationSmoothingAlpha * angleDiff;
    const rawDeltaAngle = nextWrist - this.prevStepWristAngleDeg;
    this.smoothedWristAngleDeg = clamp(nextWrist, -55, 55);

    // 3. Recovery from UNCERTAIN while holding
    if (this.activeGrabMode !== null && previousState === 'UNCERTAIN') {
      if (this.recoverSinceMs === null) {
        this.recoverSinceMs = nowMs;
      }
      if (nowMs - this.recoverSinceMs < this.config.recoverConfirmMs) {
        this.state = 'RECOVERING';
        action = 'freeze';
        this.prevStepWristAngleDeg = this.smoothedWristAngleDeg;
        return {
          state: this.state,
          previousState,
          action,
          observation: obs,
          cursor: this.smoothedCursor,
          wristAngleDeg: this.smoothedWristAngleDeg,
          rotationDeltaDeg: 0,
          isHolding: true,
          stabilityScore: this.computeStability(),
          movementRange: this.computeMovementRange(),
        };
      }
      this.uncertainSinceMs = null;
      this.recoverSinceMs = null;
      this.state = 'GRABBED';
      action = 'hold';
      this.prevStepWristAngleDeg = this.smoothedWristAngleDeg;
    }

    this.uncertainSinceMs = null;
    this.recoverSinceMs = null;

    // 4. Cooldown after release / cancel
    if (previousState === 'COOLDOWN') {
      if (nowMs < this.cooldownUntilMs) {
        this.state = 'COOLDOWN';
        this.prevStepWristAngleDeg = this.smoothedWristAngleDeg;
        return {
          state: this.state,
          previousState,
          action: 'none',
          observation: obs,
          cursor: this.smoothedCursor,
          wristAngleDeg: this.smoothedWristAngleDeg,
          rotationDeltaDeg: 0,
          isHolding: false,
          stabilityScore: this.computeStability(),
          movementRange: this.computeMovementRange(),
        };
      }
      this.state = 'READY';
    }

    // 5. Held states -> check release hysteresis vs hold/move/rotate
    if (this.activeGrabMode !== null) {
      if (isReleasePose) {
        if (this.releaseCandidateSinceMs === null) {
          this.releaseCandidateSinceMs = nowMs;
        }
        if (nowMs - this.releaseCandidateSinceMs >= this.config.releaseConfirmMs) {
          this.activeGrabMode = null;
          this.releaseCandidateSinceMs = null;
          this.grabCandidateSinceMs = null;
          this.cooldownUntilMs = nowMs + this.config.cooldownMs;
          this.state = 'COOLDOWN';
          action = 'release';
          this.prevStepWristAngleDeg = this.smoothedWristAngleDeg;
          return {
            state: this.state,
            previousState,
            action,
            observation: obs,
            cursor: this.smoothedCursor,
            wristAngleDeg: this.smoothedWristAngleDeg,
            rotationDeltaDeg: 0,
            isHolding: false,
            stabilityScore: this.computeStability(),
            movementRange: this.computeMovementRange(),
          };
        }
        this.state = 'RELEASE_CANDIDATE';
        action = 'hold';
      } else {
        this.releaseCandidateSinceMs = null;
        if (Math.abs(rawDeltaAngle) >= this.config.rotateDeadZoneDeg && obs.palmOrientation.facingScore >= 0.32) {
          this.state = 'ROTATING';
          rotationDeltaDeg = rawDeltaAngle;
          this.prevStepWristAngleDeg = this.smoothedWristAngleDeg;
        } else if (cursorStep >= this.config.moveDeadZoneNorm) {
          this.state = 'MOVING';
        } else {
          this.state = 'GRABBED';
        }
        action = 'hold';
      }

      return {
        state: this.state,
        previousState,
        action,
        observation: obs,
        cursor: this.smoothedCursor,
        wristAngleDeg: this.smoothedWristAngleDeg,
        rotationDeltaDeg,
        isHolding: true,
        stabilityScore: this.computeStability(),
        movementRange: this.computeMovementRange(),
      };
    }

    // 6. Idle / Tracking / Ready -> Grab candidate transitions
    const canGrabNow = isGraspPose
      ? typeof input.canGrabAtCursor === 'function'
        ? input.canGrabAtCursor(this.smoothedCursor)
        : input.canGrabAtCursor !== false
      : false;
    if (canGrabNow) {
      if (this.grabCandidateSinceMs === null) {
        this.grabCandidateSinceMs = nowMs;
      }
      if (nowMs - this.grabCandidateSinceMs >= this.config.grabConfirmMs) {
        this.activeGrabMode =
          obs.gestureClass === 'PRECISION_GRASP' ? 'PRECISION_GRASP' : 'NATURAL_GRASP';
        this.grabCandidateSinceMs = null;
        this.releaseCandidateSinceMs = null;
        this.prevStepWristAngleDeg = this.smoothedWristAngleDeg;
        this.state = 'GRABBED';
        action = 'grab';
      } else {
        this.state = 'GRAB_CANDIDATE';
      }
    } else {
      this.grabCandidateSinceMs = null;
      this.state =
        previousState === 'NO_HAND' || previousState === 'TRACKING'
          ? obs.gestureClass === 'OPEN_HAND' || obs.gestureClass === 'RELAXED_HAND'
            ? 'READY'
            : 'TRACKING'
          : 'READY';
    }

    return {
      state: this.state,
      previousState,
      action,
      observation: obs,
      cursor: this.smoothedCursor,
      wristAngleDeg: this.smoothedWristAngleDeg,
      rotationDeltaDeg: 0,
      isHolding: this.isHeldState(this.state),
      stabilityScore: this.computeStability(),
      movementRange: this.computeMovementRange(),
    };
  }

  private computeStability(): number {
    if (this.recentDeltas.length < 4) return 0.85;
    const mean =
      this.recentDeltas.reduce((acc, v) => acc + v, 0) / this.recentDeltas.length;
    const variance =
      this.recentDeltas.reduce((acc, v) => acc + (v - mean) ** 2, 0) /
      this.recentDeltas.length;
    return clamp(1 - Math.sqrt(variance) * 28, 0.2, 1);
  }

  private computeMovementRange(): number {
    if (this.maxVisited.x <= this.minVisited.x) return 0;
    const spanX = this.maxVisited.x - this.minVisited.x;
    const spanY = this.maxVisited.y - this.minVisited.y;
    return clamp((spanX + spanY) * 0.65, 0, 1);
  }
}

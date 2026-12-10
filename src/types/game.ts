export type Language = 'ar' | 'en';

export type ScreenId =
  | 'menu'
  | 'intro'
  | 'calibration'
  | 'game'
  | 'dashboard'
  | 'victory';

export type ControlMode = 'camera' | 'mouse';

export type DifficultyLevel = 'assisted' | 'balanced' | 'precision' | 'master';

export type PieceId =
  | 'forehead'
  | 'left_eye'
  | 'right_eye'
  | 'nose'
  | 'cheeks'
  | 'lower_face';

export type GestureState = 'idle' | 'pinching';

export interface Point2D {
  x: number;
  y: number;
}

export interface HandLandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface TrackingSnapshot {
  handDetected: boolean;
  handedness: 'Left' | 'Right' | null;
  landmarks: HandLandmarkPoint[];
  /** Normalized cursor position in [0, 1] mirrored horizontally for natural screen control */
  cursor: Point2D;
  /** Raw pinch ratio (thumb-index distance / palm scale) */
  pinchRatio: number;
  /** Stable hysteresis pinch state */
  gesture: GestureState;
  /** Smoothed wrist roll angle in degrees (-45..45) */
  wristAngleDeg: number;
  /** Movement jitter/stability index in [0, 1] where 1 is perfectly steady */
  stabilityScore: number;
  /** Estimated range of hand movement covered in [0, 1] */
  movementRange: number;
}

export interface PuzzlePieceState {
  id: PieceId;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  rotationDeg: number;
  targetRotationDeg: number;
  width: number;
  height: number;
  placed: boolean;
  attempts: number;
  lastErrorFeedbackAt: number;
  placedAt?: number;
}

export interface AttemptRecord {
  id: string;
  pieceId: PieceId;
  timestamp: number;
  success: boolean;
  /** Normalized [0, 1] positional/rotational proximity at drop */
  accuracy: number;
  /** Normalized [0, 1] cursor trajectory smoothness */
  stability: number;
  /** Normalized [0, 1] path efficiency vs direct route */
  movementControl: number;
  /** Normalized [0, 1] speed relative to par time */
  timeEfficiency: number;
  /** Weighted adaptive formula score in [0, 1] */
  compositeScore: number;
  durationMs: number;
  distanceErrorPx: number;
  difficultyLevel: DifficultyLevel;
}

export interface AdaptiveParams {
  level: DifficultyLevel;
  snapTolerancePx: number;
  rotationToleranceDeg: number;
  pieceScale: number;
  guidanceOpacity: number;
  magnetStrength: number;
}

export interface AdaptiveAdjustmentLog {
  timestamp: number;
  attemptIndex: number;
  previousLevel: DifficultyLevel;
  newLevel: DifficultyLevel;
  score: number;
  reasonAr: string;
  reasonEn: string;
}

export interface SessionRecord {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  controlMode: ControlMode;
  completedPieces: number;
  totalPieces: number;
  totalAttempts: number;
  successfulAttempts: number;
  accuracyPercent: number;
  averagePlacementTimeMs: number;
  stabilityScorePercent: number;
  finalDifficulty: DifficultyLevel;
  attempts: AttemptRecord[];
  difficultyHistory: AdaptiveAdjustmentLog[];
}

export interface GameSettings {
  language: Language;
  voiceEnabled: boolean;
  sfxEnabled: boolean;
  musicEnabled: boolean;
  wristRotationEnabled: boolean;
  preferredControlMode: ControlMode;
}

import type {
  AdaptiveAdjustmentLog,
  AdaptiveParams,
  AttemptRecord,
  DifficultyLevel,
  PieceId,
} from '../types/game';

const DIFFICULTY_PRESETS: Record<DifficultyLevel, AdaptiveParams> = {
  assisted: {
    level: 'assisted',
    snapTolerancePx: 74,
    rotationToleranceDeg: 28,
    pieceScale: 1.08,
    guidanceOpacity: 0.78,
    magnetStrength: 0.35,
  },
  balanced: {
    level: 'balanced',
    snapTolerancePx: 54,
    rotationToleranceDeg: 20,
    pieceScale: 1.0,
    guidanceOpacity: 0.45,
    magnetStrength: 0.18,
  },
  precision: {
    level: 'precision',
    snapTolerancePx: 40,
    rotationToleranceDeg: 14,
    pieceScale: 0.96,
    guidanceOpacity: 0.24,
    magnetStrength: 0.08,
  },
  master: {
    level: 'master',
    snapTolerancePx: 29,
    rotationToleranceDeg: 10,
    pieceScale: 0.92,
    guidanceOpacity: 0.12,
    magnetStrength: 0,
  },
};

const LEVEL_ORDER: DifficultyLevel[] = ['assisted', 'balanced', 'precision', 'master'];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export interface AttemptEvaluationInput {
  pieceId: PieceId;
  success: boolean;
  distanceErrorPx: number;
  rotationErrorDeg: number;
  durationMs: number;
  /** Path length divided by direct Euclidean travel distance (>= 1.0) */
  pathEfficiencyRatio: number;
  /** Average stability sample during drag [0, 1] */
  stabilitySample: number;
}

export interface AdaptiveEvaluationResult {
  attempt: AttemptRecord;
  params: AdaptiveParams;
  adjustment: AdaptiveAdjustmentLog | null;
}

export class AdaptiveAIEngine {
  private currentLevel: DifficultyLevel = 'balanced';
  private attempts: AttemptRecord[] = [];
  private adjustmentLog: AdaptiveAdjustmentLog[] = [];
  private consecutiveSuccesses = 0;
  private consecutiveFailures = 0;

  public reset(initialLevel: DifficultyLevel = 'balanced'): void {
    this.currentLevel = initialLevel;
    this.attempts = [];
    this.adjustmentLog = [];
    this.consecutiveSuccesses = 0;
    this.consecutiveFailures = 0;
  }

  public getParams(): AdaptiveParams {
    return { ...DIFFICULTY_PRESETS[this.currentLevel] };
  }

  public getAttempts(): AttemptRecord[] {
    return [...this.attempts];
  }

  public getAdjustmentLog(): AdaptiveAdjustmentLog[] {
    return [...this.adjustmentLog];
  }

  /**
   * Evaluates a placement attempt using the exact weighted performance formula:
   * Score = 0.30 * Accuracy + 0.25 * Stability + 0.25 * MovementControl + 0.20 * TimeEfficiency
   */
  public evaluateAttempt(input: AttemptEvaluationInput): AdaptiveEvaluationResult {
    const activeParams = DIFFICULTY_PRESETS[this.currentLevel];

    // 1. Accuracy [0, 1]
    const posScore = clamp01(1 - input.distanceErrorPx / (activeParams.snapTolerancePx * 2.2));
    const rotScore = clamp01(1 - input.rotationErrorDeg / 45);
    const accuracy = clamp01(posScore * 0.78 + rotScore * 0.22);

    // 2. Stability [0, 1]
    const stability = clamp01(input.stabilitySample);

    // 3. MovementControl [0, 1] — 1.0 when path matches straight direct line, drops as wandering grows
    const excessRatio = Math.max(0, input.pathEfficiencyRatio - 1);
    const movementControl = clamp01(1 - excessRatio * 0.42);

    // 4. TimeEfficiency [0, 1] — par target ~5.5 seconds per fragment
    const durationSec = Math.max(0.8, input.durationMs / 1000);
    const timeEfficiency = clamp01(1 - Math.max(0, durationSec - 3.5) / 14);

    const compositeScore = clamp01(
      0.3 * accuracy +
        0.25 * stability +
        0.25 * movementControl +
        0.2 * timeEfficiency
    );

    const attempt: AttemptRecord = {
      id: `att_${Date.now()}_${this.attempts.length + 1}`,
      pieceId: input.pieceId,
      timestamp: Date.now(),
      success: input.success,
      accuracy,
      stability,
      movementControl,
      timeEfficiency,
      compositeScore,
      durationMs: Math.round(input.durationMs),
      distanceErrorPx: Math.round(input.distanceErrorPx),
      difficultyLevel: this.currentLevel,
    };

    this.attempts.push(attempt);

    if (input.success) {
      this.consecutiveSuccesses += 1;
      this.consecutiveFailures = 0;
    } else {
      this.consecutiveFailures += 1;
      this.consecutiveSuccesses = 0;
    }

    const adjustment = this.maybeAdaptDifficulty();

    return {
      attempt,
      params: this.getParams(),
      adjustment,
    };
  }

  private maybeAdaptDifficulty(): AdaptiveAdjustmentLog | null {
    const recent = this.attempts.slice(-3);
    const rollingScore =
      recent.reduce((sum, a) => sum + a.compositeScore, 0) / recent.length;
    const currentIdx = LEVEL_ORDER.indexOf(this.currentLevel);

    // Step down assistance if player is struggling
    if (
      (this.consecutiveFailures >= 2 || (recent.length >= 2 && rollingScore < 0.48)) &&
      currentIdx > 0
    ) {
      const nextLevel = LEVEL_ORDER[currentIdx - 1];
      const latest = this.attempts[this.attempts.length - 1];
      const reasonAr =
        this.consecutiveFailures >= 2
          ? `تم رصد ${this.consecutiveFailures} محاولات غير مكتملة متتالية — تم توسيع نطاق الالتقاط وإظهار دليل أوضح.`
          : `انخفض مؤشر الأداء إلى ${(rollingScore * 100).toFixed(0)}% — تم تخفيف الدقة المطلوبة وزيادة التوجيه البصري.`;
      const reasonEn =
        this.consecutiveFailures >= 2
          ? `${this.consecutiveFailures} consecutive missed drops detected — widened snap tolerance and increased visual guides.`
          : `Rolling score eased to ${(rollingScore * 100).toFixed(0)}% — increased snap tolerance and visual guidance.`;

      const log: AdaptiveAdjustmentLog = {
        timestamp: Date.now(),
        attemptIndex: this.attempts.length,
        previousLevel: this.currentLevel,
        newLevel: nextLevel,
        score: latest.compositeScore,
        reasonAr,
        reasonEn,
      };
      this.currentLevel = nextLevel;
      this.consecutiveFailures = 0;
      this.adjustmentLog.push(log);
      return log;
    }

    // Step up challenge gradually if player demonstrates strong accuracy & stability
    if (
      this.consecutiveSuccesses >= 2 &&
      rollingScore >= 0.72 &&
      currentIdx < LEVEL_ORDER.length - 1
    ) {
      const nextLevel = LEVEL_ORDER[currentIdx + 1];
      const latest = this.attempts[this.attempts.length - 1];
      const reasonAr = `حقق أداؤك ${(rollingScore * 100).toFixed(0)}% مع دقة وثبات مرتفعين — تم تقليل المساعدة ورفع دقة التطابق المطلوبة.`;
      const reasonEn = `Strong ${(rollingScore * 100).toFixed(0)}% composite accuracy & stability — tightened snap precision and reduced visual hints.`;

      const log: AdaptiveAdjustmentLog = {
        timestamp: Date.now(),
        attemptIndex: this.attempts.length,
        previousLevel: this.currentLevel,
        newLevel: nextLevel,
        score: latest.compositeScore,
        reasonAr,
        reasonEn,
      };
      this.currentLevel = nextLevel;
      this.consecutiveSuccesses = 0;
      this.adjustmentLog.push(log);
      return log;
    }

    return null;
  }
}

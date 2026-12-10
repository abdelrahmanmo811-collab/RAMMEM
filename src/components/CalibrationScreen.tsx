import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Hand,
  Loader2,
  MousePointer2,
  RefreshCw,
} from 'lucide-react';
import { TRANSLATIONS } from '../i18n/translations';
import { cameraService, type CameraErrorCode } from '../services/cameraService';
import {
  GestureRecognizer,
  HAND_CONNECTIONS,
} from '../services/gestureService';
import { handTrackingService } from '../services/handTrackingService';
import type { ControlMode, Language, TrackingSnapshot } from '../types/game';

interface CalibrationScreenProps {
  language: Language;
  onStartGame: (mode: ControlMode) => void;
  onBack: () => void;
}

type CalibPhase =
  | 'idle'
  | 'requesting'
  | 'loading_model'
  | 'ready'
  | 'error';

export function CalibrationScreen({
  language,
  onStartGame,
  onBack,
}: CalibrationScreenProps) {
  const t = TRANSLATIONS[language];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const recognizerRef = useRef(new GestureRecognizer());
  const rafRef = useRef<number | null>(null);

  interface CalibHudState {
    handDetected: boolean;
    handedness: 'Left' | 'Right' | null;
    gesture: 'idle' | 'pinching';
    pinchStrengthPercent: number;
  }

  const [phase, setPhase] = useState<CalibPhase>('idle');
  const [errorCode, setErrorCode] = useState<CameraErrorCode | null>(null);
  const [pinchVerified, setPinchVerified] = useState(false);
  const [hudState, setHudState] = useState<CalibHudState>({
    handDetected: false,
    handedness: null,
    gesture: 'idle',
    pinchStrengthPercent: 0,
  });

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const drawLandmarks = useCallback((snap: TrackingSnapshot) => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!snap.handDetected || snap.landmarks.length < 21) return;

    const w = canvas.width;
    const h = canvas.height;

    // Draw bone skeleton
    ctx.strokeStyle =
      snap.gesture === 'pinching' ? '#149A9A' : 'rgba(232, 201, 106, 0.85)';
    ctx.lineWidth = 2.5;
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = snap.landmarks[a];
      const pb = snap.landmarks[b];
      ctx.beginPath();
      ctx.moveTo(pa.x * w, pa.y * h);
      ctx.lineTo(pb.x * w, pb.y * h);
      ctx.stroke();
    }

    // Highlight pinch vector (thumb tip 4 <-> index tip 8)
    const thumb = snap.landmarks[4];
    const index = snap.landmarks[8];
    ctx.beginPath();
    ctx.strokeStyle = snap.gesture === 'pinching' ? '#4AE3E3' : '#D4AF37';
    ctx.lineWidth = snap.gesture === 'pinching' ? 4 : 2;
    ctx.setLineDash([4, 4]);
    ctx.moveTo(thumb.x * w, thumb.y * h);
    ctx.lineTo(index.x * w, index.y * h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw 21 landmark nodes
    snap.landmarks.forEach((pt, idx) => {
      const isPinchTip = idx === 4 || idx === 8;
      ctx.beginPath();
      ctx.arc(pt.x * w, pt.y * h, isPinchTip ? 6.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = isPinchTip
        ? snap.gesture === 'pinching'
          ? '#149A9A'
          : '#F6E2A5'
        : '#D4AF37';
      ctx.fill();
      ctx.strokeStyle = '#090807';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
  }, []);

  const runTrackingLoop = useCallback(() => {
    const tick = () => {
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        const frame = handTrackingService.detectFrame(video);
        if (frame) {
          const next = recognizerRef.current.process(
            frame.landmarks,
            frame.handedness
          );
          const nextPinchPct = next.handDetected
            ? Math.round(Math.max(0, Math.min(100, ((0.9 - next.pinchRatio) / 0.6) * 100)))
            : 0;
          setHudState((prev) => {
            if (
              prev.handDetected === next.handDetected &&
              prev.handedness === next.handedness &&
              prev.gesture === next.gesture &&
              prev.pinchStrengthPercent === nextPinchPct
            ) {
              return prev;
            }
            return {
              handDetected: next.handDetected,
              handedness: next.handedness,
              gesture: next.gesture,
              pinchStrengthPercent: nextPinchPct,
            };
          });
          if (next.handDetected && next.gesture === 'pinching') {
            setPinchVerified((prev) => (prev ? prev : true));
          }
          drawLandmarks(next);
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    stopLoop();
    rafRef.current = requestAnimationFrame(tick);
  }, [drawLandmarks, stopLoop]);

  const mountedRef = useRef(true);
  const initTokenRef = useRef(0);

  const initCameraAndModel = useCallback(async () => {
    const token = ++initTokenRef.current;
    stopLoop();
    recognizerRef.current.reset();
    handTrackingService.resetVideoClock();
    setPinchVerified(false);
    setErrorCode(null);
    setPhase('requesting');

    const { stream, errorCode: camErr } = await cameraService.requestCamera();
    if (!mountedRef.current || token !== initTokenRef.current) {
      if (stream && !mountedRef.current) {
        cameraService.stopCamera();
      }
      return;
    }

    if (!stream || camErr) {
      setErrorCode(camErr ?? 'generic');
      setPhase('error');
      return;
    }

    if (videoRef.current) {
      try {
        await cameraService.attachToVideo(videoRef.current, stream);
      } catch {
        if (!mountedRef.current || token !== initTokenRef.current) return;
        setErrorCode('generic');
        setPhase('error');
        return;
      }
    }

    if (!mountedRef.current || token !== initTokenRef.current) return;
    setPhase('loading_model');
    try {
      await handTrackingService.initialize();
      if (!mountedRef.current || token !== initTokenRef.current) return;
      setPhase('ready');
      runTrackingLoop();
    } catch {
      if (!mountedRef.current || token !== initTokenRef.current) return;
      setErrorCode('generic');
      setPhase('error');
    }
  }, [runTrackingLoop, stopLoop]);

  useEffect(() => {
    mountedRef.current = true;
    void initCameraAndModel();
    return () => {
      mountedRef.current = false;
      initTokenRef.current += 1;
      stopLoop();
    };
  }, [initCameraAndModel, stopLoop]);

  const pinchStrengthPercent = hudState.pinchStrengthPercent;

  const statusText = (() => {
    if (phase === 'idle') return t.calibration.statusIdle;
    if (phase === 'requesting') return t.calibration.statusRequesting;
    if (phase === 'loading_model') return t.calibration.statusLoadingModel;
    if (phase === 'error') {
      if (errorCode === 'denied') return t.calibration.statusErrorDenied;
      if (errorCode === 'not_found') return t.calibration.statusErrorNoDevice;
      return t.calibration.statusErrorGeneric;
    }
    return hudState.handDetected
      ? t.calibration.statusHandDetected
      : t.calibration.statusReadyNoHand;
  })();

  return (
    <section className="mx-auto max-w-6xl px-6 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#E8C96A] sm:text-3xl">
            {t.calibration.title}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#A89B82]">
            {t.calibration.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg border border-[#D4AF37]/25 px-4 py-2 text-sm text-[#A89B82] transition-colors hover:text-[#EDE3CE] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t.intro.backBtn}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Live Webcam + 21-Landmark Canvas */}
        <div className="lg:col-span-7">
          <div className="relative overflow-hidden rounded-2xl border border-[#D4AF37]/25 bg-[#12100D]">
            <div className="relative aspect-[4/3] w-full bg-[#090807]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full -scale-x-100 object-cover"
              />
              <canvas
                ref={overlayRef}
                width={640}
                height={480}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              {phase !== 'ready' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#090807]/85 p-6 text-center">
                  {phase === 'error' ? (
                    <AlertTriangle
                      className="mb-3 h-10 w-10 text-[#E8C96A]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Loader2
                      className="mb-3 h-9 w-9 animate-spin text-[#D4AF37]"
                      aria-hidden="true"
                    />
                  )}
                  <p className="max-w-md text-sm leading-relaxed text-[#EDE3CE]">
                    {statusText}
                  </p>
                  {phase === 'error' && (
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => void initCameraAndModel()}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#D4AF37]/40 bg-[#1B1712] px-4 py-2.5 text-sm font-semibold text-[#E8C96A] hover:bg-[#262018] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>{t.calibration.requestCameraBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          cameraService.stopCamera();
                          onStartGame('mouse');
                        }}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#D4AF37] px-5 py-2.5 text-sm font-bold text-[#090807] hover:bg-[#E8C96A] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <MousePointer2 className="h-4 w-4" aria-hidden="true" />
                        <span>{t.calibration.useMouseBtn}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Detection Status Bar (non-hue-only: icon + text + tabular count) */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#D4AF37]/15 bg-[#1B1712] px-5 py-3.5 text-sm">
              <div className="flex items-center gap-2.5">
                {hudState.handDetected ? (
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[#149A9A]"
                    aria-hidden="true"
                  />
                ) : (
                  <Hand
                    className="h-4 w-4 shrink-0 text-[#A89B82]"
                    aria-hidden="true"
                  />
                )}
                <span
                  className={
                    hudState.handDetected ? 'font-semibold text-[#EDE3CE]' : 'text-[#A89B82]'
                  }
                >
                  {statusText}
                </span>
              </div>

              <div className="flex items-center gap-4 text-xs text-[#A89B82] tabular-nums">
                <span>
                  {t.calibration.landmarksCount}:{' '}
                  <strong className="font-mono text-[#E8C96A]">
                    {hudState.handDetected ? '21/21' : '0/21'}
                  </strong>
                </span>
                {hudState.handedness && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.calibration.handednessLabel}:{' '}
                      <strong className="text-[#EDE3CE]">
                        {hudState.handedness}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Pinch Verification & Controls */}
        <div className="flex flex-col justify-between gap-6 rounded-2xl border border-[#D4AF37]/20 bg-[#12100D] p-6 lg:col-span-5">
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-xl font-bold text-[#E8C96A]">
                {t.calibration.pinchTitle}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#C7B99D]">
                {t.calibration.pinchDesc}
              </p>
            </div>

            <div className="space-y-2 border-t border-[#D4AF37]/15 pt-4">
              <div className="flex items-center justify-between text-xs text-[#A89B82]">
                <span>{t.calibration.pinchMeterLabel}</span>
                <span className="font-mono tabular-nums text-[#E8C96A]">
                  {hudState.handDetected ? `${pinchStrengthPercent}%` : '0%'}
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-[#262018]">
                <div
                  className="h-full transition-all duration-100"
                  style={{
                    width: `${hudState.handDetected ? pinchStrengthPercent : 0}%`,
                    backgroundColor:
                      hudState.gesture === 'pinching' ? '#149A9A' : '#D4AF37',
                  }}
                />
              </div>
            </div>

            <div
              className={`flex items-center gap-3 rounded-xl border px-4 py-3.5 text-sm ${
                pinchVerified
                  ? 'border-[#149A9A]/50 bg-[#149A9A]/10 text-[#EDE3CE]'
                  : 'border-[#D4AF37]/20 bg-[#1B1712] text-[#A89B82]'
              }`}
            >
              {pinchVerified ? (
                <CheckCircle2
                  className="h-5 w-5 shrink-0 text-[#149A9A]"
                  aria-hidden="true"
                />
              ) : (
                <Hand
                  className="h-5 w-5 shrink-0 text-[#E8C96A]"
                  aria-hidden="true"
                />
              )}
              <span>
                {pinchVerified
                  ? t.calibration.pinchTestSuccess
                  : t.calibration.pinchTestPrompt}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-[#D4AF37]/15 pt-5">
            <button
              type="button"
              onClick={() => onStartGame('camera')}
              disabled={phase !== 'ready'}
              className="w-full rounded-lg bg-[#D4AF37] px-5 py-3.5 text-sm font-bold text-[#090807] transition-colors hover:bg-[#E8C96A] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {t.calibration.continueBtn}
            </button>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void initCameraAndModel()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#D4AF37]/30 bg-[#1B1712] px-4 py-2.5 text-xs font-semibold text-[#EDE3CE] transition-colors hover:bg-[#262018] whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.calibration.recalibrateBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  cameraService.stopCamera();
                  onStartGame('mouse');
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#149A9A]/40 bg-[#1B1712] px-4 py-2.5 text-xs font-semibold text-[#EDE3CE] transition-colors hover:border-[#149A9A] whitespace-nowrap cursor-pointer"
              >
                <MousePointer2 className="h-3.5 w-3.5 text-[#149A9A]" aria-hidden="true" />
                <span>{t.calibration.useMouseBtn}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

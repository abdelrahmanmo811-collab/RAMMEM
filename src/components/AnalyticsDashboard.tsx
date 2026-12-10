import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Play, Trash2 } from 'lucide-react';
import { DIFFICULTY_LABELS, TRANSLATIONS } from '../i18n/translations';
import type { DifficultyLevel, Language, SessionRecord } from '../types/game';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler
);

interface AnalyticsDashboardProps {
  language: Language;
  sessions: SessionRecord[];
  onPlayNow: () => void;
  onClearHistory: () => void;
  onBackMenu: () => void;
}

const DIFFICULTY_SCORE_MAP: Record<DifficultyLevel, number> = {
  assisted: 25,
  balanced: 50,
  precision: 75,
  master: 100,
};

export function AnalyticsDashboard({
  language,
  sessions,
  onPlayNow,
  onClearHistory,
  onBackMenu,
}: AnalyticsDashboardProps) {
  const t = TRANSLATIONS[language];
  const [selectedId, setSelectedId] = useState<string>(sessions[0]?.id ?? '');

  const lineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const barCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lineChartRef = useRef<Chart | null>(null);
  const barChartRef = useRef<Chart | null>(null);

  const selectedSession = useMemo(() => {
    if (sessions.length === 0) return null;
    return sessions.find((s) => s.id === selectedId) ?? sessions[0];
  }, [selectedId, sessions]);

  // Real early-vs-late comparison split
  const comparisonData = useMemo(() => {
    if (!selectedSession || selectedSession.attempts.length < 2) return null;
    const list = selectedSession.attempts;
    const mid = Math.floor(list.length / 2);
    const early = list.slice(0, mid);
    const later = list.slice(mid);

    const avg = (arr: typeof list, key: 'accuracy' | 'stability' | 'movementControl' | 'compositeScore') =>
      Math.round((arr.reduce((s, a) => s + a[key], 0) / arr.length) * 100);

    return {
      early: [
        avg(early, 'accuracy'),
        avg(early, 'stability'),
        avg(early, 'movementControl'),
        avg(early, 'compositeScore'),
      ],
      later: [
        avg(later, 'accuracy'),
        avg(later, 'stability'),
        avg(later, 'movementControl'),
        avg(later, 'compositeScore'),
      ],
    };
  }, [selectedSession]);

  // Build Chart.js Line Chart (Performance & Difficulty Progression)
  useEffect(() => {
    if (lineChartRef.current) {
      lineChartRef.current.destroy();
      lineChartRef.current = null;
    }

    const canvas = lineCanvasRef.current;
    if (!canvas || !selectedSession || selectedSession.attempts.length === 0) {
      return;
    }

    const labels = selectedSession.attempts.map((_, idx) => `#${idx + 1}`);
    const compositeSeries = selectedSession.attempts.map((a) =>
      Math.round(a.compositeScore * 100)
    );
    const accuracySeries = selectedSession.attempts.map((a) =>
      Math.round(a.accuracy * 100)
    );
    const difficultySeries = selectedSession.attempts.map(
      (a) => DIFFICULTY_SCORE_MAP[a.difficultyLevel]
    );

    lineChartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: t.dashboard.metricComposite,
            data: compositeSeries,
            borderColor: '#E8C96A',
            backgroundColor: 'rgba(232, 201, 106, 0.14)',
            tension: 0.3,
            fill: true,
            pointRadius: 4,
          },
          {
            label: t.dashboard.metricAccuracy,
            data: accuracySeries,
            borderColor: '#149A9A',
            backgroundColor: 'transparent',
            tension: 0.25,
            pointRadius: 3.5,
          },
          {
            label: t.game.difficultyLabel,
            data: difficultySeries,
            borderColor: '#B87D3B',
            borderDash: [5, 5],
            stepped: true,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            min: 0,
            max: 100,
            grid: { color: 'rgba(212, 175, 55, 0.08)' },
            ticks: { color: '#A89B82' },
          },
          x: {
            grid: { color: 'rgba(212, 175, 55, 0.06)' },
            ticks: { color: '#A89B82' },
          },
        },
        plugins: {
          legend: {
            labels: { color: '#EDE3CE', boxWidth: 12 },
          },
        },
      },
    });

    return () => {
      lineChartRef.current?.destroy();
      lineChartRef.current = null;
    };
  }, [selectedSession, t.dashboard.metricAccuracy, t.dashboard.metricComposite, t.game.difficultyLabel]);

  // Build Chart.js Bar Chart (Early vs Later Attempts)
  useEffect(() => {
    if (barChartRef.current) {
      barChartRef.current.destroy();
      barChartRef.current = null;
    }

    const canvas = barCanvasRef.current;
    if (!canvas || !comparisonData) return;

    barChartRef.current = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: [
          t.dashboard.metricAccuracy,
          t.dashboard.metricStability,
          t.dashboard.metricControl,
          t.dashboard.metricComposite,
        ],
        datasets: [
          {
            label: t.dashboard.chartEarlyLabel,
            data: comparisonData.early,
            backgroundColor: 'rgba(168, 155, 130, 0.65)',
            borderColor: '#A89B82',
            borderWidth: 1,
            borderRadius: 6,
          },
          {
            label: t.dashboard.chartLaterLabel,
            data: comparisonData.later,
            backgroundColor: 'rgba(212, 175, 55, 0.85)',
            borderColor: '#F6E2A5',
            borderWidth: 1,
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            min: 0,
            max: 100,
            grid: { color: 'rgba(212, 175, 55, 0.08)' },
            ticks: { color: '#A89B82' },
          },
          x: {
            grid: { display: false },
            ticks: { color: '#EDE3CE' },
          },
        },
        plugins: {
          legend: {
            labels: { color: '#EDE3CE', boxWidth: 12 },
          },
        },
      },
    });

    return () => {
      barChartRef.current?.destroy();
      barChartRef.current = null;
    };
  }, [comparisonData, t.dashboard]);

  if (sessions.length === 0 || !selectedSession) {
    return (
      <section className="mx-auto flex min-h-[calc(100vh-80px)] max-w-4xl items-center px-6 py-12">
        <div className="w-full rounded-2xl border border-[#D4AF37]/25 bg-[#12100D] p-10 text-center">
          <h1 className="font-display text-3xl font-bold text-[#E8C96A]">
            {t.dashboard.emptyTitle}
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#A89B82]">
            {t.dashboard.emptyDesc}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onPlayNow}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3 text-sm font-bold text-[#090807] hover:bg-[#E8C96A] cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>{t.dashboard.playNowBtn}</span>
            </button>
            <button
              type="button"
              onClick={onBackMenu}
              className="rounded-lg border border-[#D4AF37]/25 px-5 py-3 text-sm font-medium text-[#EDE3CE] hover:bg-[#1B1712] cursor-pointer"
            >
              {t.dashboard.backMenuBtn}
            </button>
          </div>
          <p className="mt-6 text-xs text-[#A89B82]">{t.dashboard.disclaimer}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-7xl px-6 py-8">
      {/* Header + Session Selector */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#E8C96A] sm:text-3xl">
            {t.dashboard.title}
          </h1>
          <p className="mt-1 text-sm text-[#A89B82]">{t.dashboard.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs text-[#A89B82]">
            <span className="me-2">{t.dashboard.sessionSelector}</span>
            <select
              value={selectedSession.id}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-lg border border-[#D4AF37]/30 bg-[#1B1712] px-3 py-2 text-xs text-[#EDE3CE] focus:outline-none"
            >
              {sessions.map((s, idx) => (
                <option key={s.id} value={s.id}>
                  {idx === 0 ? `${t.dashboard.latestSession} · ` : `${t.dashboard.sessionLabel} #${sessions.length - idx} · `}
                  {new Date(s.startedAt).toLocaleString(
                    language === 'ar' ? 'ar-EG' : 'en-US',
                    { dateStyle: 'short', timeStyle: 'short' }
                  )}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E07A5F]/35 bg-[#1B1712] px-3.5 py-2 text-xs font-semibold text-[#F4B8A8] hover:bg-[#2A1812] whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.dashboard.clearHistoryBtn}</span>
          </button>
        </div>
      </div>

      {/* 6 Real Session KPI Blocks */}
      <div className="mb-8 grid grid-cols-2 gap-4 rounded-2xl border border-[#D4AF37]/20 bg-[#12100D] p-6 sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <div className="text-xs text-[#A89B82]">{t.dashboard.kpiCompleted}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#E8C96A] tabular-nums">
            {selectedSession.completedPieces}/{selectedSession.totalPieces}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#A89B82]">{t.dashboard.kpiAccuracy}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#EDE3CE] tabular-nums">
            {selectedSession.accuracyPercent}%
          </div>
        </div>
        <div>
          <div className="text-xs text-[#A89B82]">{t.dashboard.kpiAvgTime}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#EDE3CE] tabular-nums">
            {selectedSession.averagePlacementTimeMs > 0
              ? `${(selectedSession.averagePlacementTimeMs / 1000).toFixed(1)}s`
              : '—'}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#A89B82]">{t.dashboard.kpiAttempts}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#EDE3CE] tabular-nums">
            {selectedSession.totalAttempts}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#A89B82]">{t.dashboard.kpiSuccesses}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#149A9A] tabular-nums">
            {selectedSession.successfulAttempts}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#A89B82]">{t.dashboard.kpiStability}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#149A9A] tabular-nums">
            {selectedSession.stabilityScorePercent}%
          </div>
        </div>
      </div>

      {/* Chart.js Real Telemetry Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#D4AF37]/20 bg-[#12100D] p-6 lg:col-span-7">
          <h2 className="font-display text-lg font-bold text-[#E8C96A]">
            {t.dashboard.chartDifficultyTitle}
          </h2>
          <div className="mt-4 h-72 w-full">
            {selectedSession.attempts.length > 0 ? (
              <canvas ref={lineCanvasRef} />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-[#A89B82]">
                {t.dashboard.emptyDesc}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[#D4AF37]/20 bg-[#12100D] p-6 lg:col-span-5">
          <h2 className="font-display text-lg font-bold text-[#E8C96A]">
            {t.dashboard.chartComparisonTitle}
          </h2>
          <div className="mt-4 h-72 w-full">
            {comparisonData ? (
              <canvas ref={barCanvasRef} />
            ) : (
              <div className="flex h-full items-center justify-center text-center text-sm text-[#A89B82]">
                {language === 'ar'
                  ? 'أكمل محاولتين على الأقل في الجلسة لعرض مقارنة المبكرة مقابل المتأخرة.'
                  : 'Complete at least 2 attempts in a session to compare early vs. later performance.'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Adaptive AI Adjustment Log */}
      <div className="mt-6 rounded-2xl border border-[#D4AF37]/20 bg-[#12100D] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/15 pb-3">
          <h2 className="font-display text-lg font-bold text-[#E8C96A]">
            {t.dashboard.aiLogTitle}
          </h2>
          <span className="text-xs text-[#A89B82]">
            {t.victory.finalDifficultyLabel}:{' '}
            <strong className="text-[#149A9A]">
              {DIFFICULTY_LABELS[selectedSession.finalDifficulty][language]}
            </strong>
          </span>
        </div>

        {selectedSession.difficultyHistory.length === 0 ? (
          <p className="mt-4 text-sm text-[#A89B82]">{t.dashboard.noAdjustments}</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#D4AF37]/10">
            {selectedSession.difficultyHistory.map((log, i) => (
              <li
                key={i}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="text-[#EDE3CE]">
                  <span className="font-mono text-xs text-[#E8C96A]">
                    #{log.attemptIndex}
                  </span>{' '}
                  · {language === 'ar' ? log.reasonAr : log.reasonEn}
                </div>
                <div className="text-xs text-[#149A9A]">
                  {DIFFICULTY_LABELS[log.previousLevel][language]} →{' '}
                  {DIFFICULTY_LABELS[log.newLevel][language]}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#D4AF37]/15 pt-4 text-xs text-[#A89B82]">
        <p>{t.dashboard.disclaimer}</p>
        <button
          type="button"
          onClick={onPlayNow}
          className="rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#090807] hover:bg-[#E8C96A] cursor-pointer"
        >
          {t.nav.startAction}
        </button>
      </div>
    </section>
  );
}

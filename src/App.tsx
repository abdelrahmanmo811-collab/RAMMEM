import { useCallback, useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { AmbientParticles } from './components/AmbientParticles';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { CalibrationScreen } from './components/CalibrationScreen';
import { GameScreen } from './components/GameScreen';
import { HowToPlayModal } from './components/HowToPlayModal';
import { IntroScreen } from './components/IntroScreen';
import { MainMenuScreen } from './components/MainMenuScreen';
import { SettingsModal } from './components/SettingsModal';
import { TopBar } from './components/TopBar';
import { VictoryScreen } from './components/VictoryScreen';
import { TRANSLATIONS } from './i18n/translations';
import { audioService } from './services/audioService';
import { cameraService } from './services/cameraService';
import {
  clearAllSessions,
  loadSessions,
  loadSettings,
  saveSessionRecord,
  saveSettings,
} from './services/storageService';
import { voiceService } from './services/voiceService';
import type {
  ControlMode,
  GameSettings,
  ScreenId,
  SessionRecord,
} from './types/game';

export default function App() {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [screen, setScreen] = useState<ScreenId>('menu');
  const [controlMode, setControlMode] = useState<ControlMode>(
    () => loadSettings().preferredControlMode
  );
  const [sessions, setSessions] = useState<SessionRecord[]>(() => loadSessions());
  const [latestVictorySession, setLatestVictorySession] =
    useState<SessionRecord | null>(null);
  const [showHowTo, setShowHowTo] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [narrationSubtitle, setNarrationSubtitle] = useState<string | null>(null);
  const [gameKey, setGameKey] = useState(1);

  const t = TRANSLATIONS[settings.language];

  // Sync HTML lang + RTL/LTR direction and audio/voice preferences
  useEffect(() => {
    document.documentElement.lang = settings.language;
    document.documentElement.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
    audioService.configure(settings.sfxEnabled, settings.musicEnabled);
    voiceService.setEnabled(settings.voiceEnabled);
    saveSettings(settings);
  }, [settings]);

  // Listen for voice narration text captions (works even when Web Speech voices are absent)
  useEffect(() => {
    return voiceService.onNarrationText((text) => {
      setNarrationSubtitle(text);
    });
  }, []);

  // Stop webcam when returning to non-camera screens
  const navigateTo = useCallback((next: ScreenId) => {
    if (next !== 'calibration' && next !== 'game') {
      cameraService.stopCamera();
      audioService.stopAmbient();
    }
    setScreen(next);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleLanguage = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      language: prev.language === 'ar' ? 'en' : 'ar',
    }));
  }, []);

  const handleClearHistory = useCallback(() => {
    clearAllSessions();
    setSessions([]);
  }, []);

  const handleStartFromCalibration = useCallback((mode: ControlMode) => {
    setControlMode(mode);
    setSettings((prev) => ({ ...prev, preferredControlMode: mode }));
    setGameKey((k) => k + 1);
    setScreen('game');
  }, []);

  const handleVictory = useCallback((session: SessionRecord) => {
    const updated = saveSessionRecord(session);
    setSessions(updated);
    setLatestVictorySession(session);
    cameraService.stopCamera();
    setScreen('victory');
  }, []);

  const handleExitToDashboard = useCallback((session: SessionRecord) => {
    if (session.totalAttempts > 0) {
      const updated = saveSessionRecord(session);
      setSessions(updated);
    }
    cameraService.stopCamera();
    audioService.stopAmbient();
    setScreen('dashboard');
  }, []);

  return (
    <div
      dir={settings.language === 'ar' ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#090807] text-[#EDE3CE]"
    >
      <AmbientParticles />

      <TopBar
        language={settings.language}
        activeScreen={screen}
        onNavigate={navigateTo}
        onOpenHowTo={() => setShowHowTo(true)}
        onOpenSettings={() => setShowSettings(true)}
        onStartAction={() => navigateTo('intro')}
      />

      <main className="relative z-10">
        {screen === 'menu' && (
          <MainMenuScreen
            language={settings.language}
            onToggleLanguage={handleToggleLanguage}
            onStartRestoration={() => navigateTo('intro')}
            onOpenHowTo={() => setShowHowTo(true)}
            onOpenSettings={() => setShowSettings(true)}
            onOpenAnalytics={() => navigateTo('dashboard')}
          />
        )}

        {screen === 'intro' && (
          <IntroScreen
            language={settings.language}
            onContinue={() => navigateTo('calibration')}
            onBack={() => navigateTo('menu')}
            onPlayNarration={() =>
              voiceService.speak(t.speech.gameStart, settings.language)
            }
          />
        )}

        {screen === 'calibration' && (
          <CalibrationScreen
            language={settings.language}
            onStartGame={handleStartFromCalibration}
            onBack={() => navigateTo('intro')}
          />
        )}

        {screen === 'game' && (
          <GameScreen
            key={gameKey}
            language={settings.language}
            settings={settings}
            controlMode={controlMode}
            onChangeControlMode={setControlMode}
            onToggleAudio={() =>
              handleUpdateSettings({
                sfxEnabled: !settings.sfxEnabled,
                musicEnabled: !settings.musicEnabled,
              })
            }
            onToggleVoice={() =>
              handleUpdateSettings({ voiceEnabled: !settings.voiceEnabled })
            }
            onCompleteVictory={handleVictory}
            onExitToDashboard={handleExitToDashboard}
          />
        )}

        {screen === 'victory' && latestVictorySession && (
          <VictoryScreen
            language={settings.language}
            session={latestVictorySession}
            onRestart={() => {
              setGameKey((k) => k + 1);
              setScreen('calibration');
            }}
            onViewAnalytics={() => navigateTo('dashboard')}
            onBackMenu={() => navigateTo('menu')}
          />
        )}

        {screen === 'dashboard' && (
          <AnalyticsDashboard
            language={settings.language}
            sessions={sessions}
            onPlayNow={() => navigateTo('intro')}
            onClearHistory={handleClearHistory}
            onBackMenu={() => navigateTo('menu')}
          />
        )}
      </main>

      {/* Accessible Voice Narration Text Caption Banner */}
      {narrationSubtitle && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-40 flex max-w-xl -translate-x-1/2 items-center gap-2.5 rounded-xl border border-[#D4AF37]/40 bg-[#12100D]/95 px-5 py-3 text-sm text-[#F6E2A5] shadow-2xl backdrop-blur-md"
        >
          <Volume2 className="h-4 w-4 shrink-0 text-[#149A9A]" aria-hidden="true" />
          <span>{narrationSubtitle}</span>
        </div>
      )}

      {showHowTo && (
        <HowToPlayModal
          language={settings.language}
          onClose={() => setShowHowTo(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onClearHistory={handleClearHistory}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

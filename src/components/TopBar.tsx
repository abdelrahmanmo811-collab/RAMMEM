import { TRANSLATIONS } from '../i18n/translations';
import type { Language, ScreenId } from '../types/game';

interface TopBarProps {
  language: Language;
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onOpenHowTo: () => void;
  onOpenSettings: () => void;
  onStartAction: () => void;
}

export function TopBar({
  language,
  activeScreen,
  onNavigate,
  onOpenHowTo,
  onOpenSettings,
  onStartAction,
}: TopBarProps) {
  const t = TRANSLATIONS[language];

  return (
    <header className="relative z-30 border-b border-[#D4AF37]/20 bg-[#090807]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-3.5">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('menu')}
          className="font-display text-xl font-bold tracking-wide text-[#E8C96A] transition-colors hover:text-[#F6E2A5] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#149A9A] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t.brandTitle}
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A89B82]"
        >
          <button
            type="button"
            onClick={() => onNavigate('menu')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeScreen === 'menu'
                ? 'border-[#D4AF37] text-[#EDE3CE]'
                : 'border-transparent hover:text-[#EDE3CE]'
            }`}
          >
            {t.nav.menu}
          </button>
          <button
            type="button"
            onClick={onOpenHowTo}
            className="py-1 border-b-2 border-transparent transition-colors hover:text-[#EDE3CE] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.nav.howToPlay}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeScreen === 'dashboard'
                ? 'border-[#D4AF37] text-[#EDE3CE]'
                : 'border-transparent hover:text-[#EDE3CE]'
            }`}
          >
            {t.nav.analytics}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="py-1 border-b-2 border-transparent transition-colors hover:text-[#EDE3CE] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.nav.settings}
          </button>
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onStartAction}
            className="rounded-lg bg-[#D4AF37] px-5 py-2.5 text-sm font-semibold text-[#090807] transition-colors hover:bg-[#E8C96A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#149A9A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.nav.startAction}
          </button>
        </div>
      </div>
    </header>
  );
}

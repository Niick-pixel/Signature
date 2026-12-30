import { Chrome } from '@/components/shell/Chrome';
import { CockpitAuto } from '@/components/cockpit/CockpitLauncher';
import { AppTimeTracker } from '@/components/shell/AppTimeTracker';
import { THEME_BOOTSTRAP } from '@/lib/themes';
import { WELCOME_BOOTSTRAP } from '@/lib/welcomeCover';
import { BreakevenBand } from '@/components/shell/BreakevenBand';
import type { Metadata } from 'next';
import './globals.css';
import '@/lib/glass/kit/glass.css';
import { BottomLeftControls } from '@/components/shell/SettingsPanel';
import { DailyWelcome } from '@/components/shell/DailyWelcome';
import { WhatsNew } from '@/components/shell/WhatsNew';
import { GlassLight } from '@/components/shell/GlassLight';
import { HoldDrag } from '@/components/glass/HoldDrag';
import { LiquidEngine } from '@/components/glass/LiquidEngine';
import { PayoutMoment } from '@/components/prop/PayoutMoment';
import { ShareSheet } from '@/components/share/ShareSheet';
import { AccountWizard } from '@/components/accounts/AccountWizard';
import { PreferencesProvider } from '@/components/shell/PreferencesProvider';
import { ThemeToggle } from '@/components/shell/ThemeToggle';
import { ThemeStudio } from '@/components/shell/ThemeStudio';
import { MarketReadWindow } from '@/components/market/MarketReadWindow';
import { MorningCheckIn } from '@/components/shell/MorningCheckIn';
import { ReminderPoller } from '@/components/shell/Reminders';
import { GoalsSheet } from '@/components/goals/GoalsSheet';
import { BeforeSheet } from '@/components/review/HomeReview';
import { LiveRefresh } from '@/components/shell/LiveRefresh';
import { Warmup } from '@/components/shell/Warmup';
import { TitleBar } from '@/components/shell/TitleBar';
import { Contained } from '@/components/shell/Contained';
import { Shortcuts } from '@/components/shell/Shortcuts';
import { NavTransitions } from '@/components/shell/NavTransitions';
import { Tooltips } from '@/components/shell/Tooltips';
import { DatePicker } from '@/components/ui/DatePicker';
import { SideRail } from '@/components/shell/SideRail';
import { ConfirmProvider } from '@/components/ui/Confirm';
import { BoardLayer } from '@/components/whiteboard/BoardLayer';
import { WeekendReview } from '@/components/path/WeekendReview';
import { RedDayPrompt } from '@/components/path/RedDayPrompt';
import { TodayPanel } from '@/components/today/TodayPanel';
import { Watermark } from '@/components/personal/Watermark';
import { Backdrop } from '@/components/personal/Backdrop';
import { HideMoney } from '@/components/shell/HideMoney';
import { NavMove } from '@/components/shell/NavMove';
import { Wallpaper } from '@/components/glass/Wallpaper';
import { StudyTimerWidget } from '@/components/study/StudyTimerWidget';
import { FocusMode } from '@/components/study/FocusMode';
import { StartScreen } from '@/components/dashboard/StartScreen';
import { SavedNotice } from '@/components/review/SavedNotice';

export const metadata: Metadata = {
  title: 'Signature',
  description: 'Local-only iFVG trade journal.',
};

/*
  THEME_BOOTSTRAP (lib/themes) runs before first paint, so a dark theme never
  flashes cream and a light one never flashes dark. The OS setting is
  deliberately ignored: the app opens the way you left it.
*/
export default function RootLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  return (
    // The bootstrap script below sets data-theme before React hydrates, which
    // is by definition a server/client mismatch on this one element.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
        <script dangerouslySetInnerHTML={{ __html: WELCOME_BOOTSTRAP }} />
        <BreakevenBand />
      </head>
      <body>
        <PreferencesProvider>
          <ConfirmProvider>
          <Chrome before={<>
          {/* The tabs down the left, when Settings → Appearance → Navigation says so. */}
          <SideRail />
          {/* The title bar, pinned: drawn once for every screen, so switching tabs never rebuilds it. */}
          <Contained name="Title bar"><TitleBar /></Contained>
          </>} after={<>
          {/* The whiteboard, mounted once and kept alive — see PersistentBoard. */}
          <BoardLayer />
          {/* New trade, over the current screen — see components/capture/CaptureSheet. */}
          {modal}
          {/* Theme above settings, bottom-left, on every screen. */}
          <BottomLeftControls>
            <ThemeToggle />
          </BottomLeftControls>
          <MorningCheckIn />
          <MarketReadWindow />
          {/* Once a day, when the app is the window in use: your P&L counting up, and two ways in. */}
          <DailyWelcome />
          {/* Once, after updating to a new release line (lib/whatsNew.ts); Settings → Updates reopens it. */}
          <WhatsNew />
          {/* Liquid glass: the light follows the pointer across the cards. */}
          <GlassLight />
          {/* Liquid glass: real refraction on the controls, at the level this machine can draw. */}
          <LiquidEngine />
          <HoldDrag />
          {/* A day, week or month as a picture to save or copy (Share on the calendar, a day, Home). */}
          <ShareSheet />
          {/* A payout marked paid: one screen for it (Settings → Prop turns it off). */}
          <PayoutMoment />
          <AccountWizard />
          {/* Every part of the look in one window (the theme button's panel, Settings, L). */}
          <ThemeStudio />
          {/* The cockpit, at the NY AM open (Settings → Morning). */}
          <CockpitAuto />
          <ReminderPoller />
          <AppTimeTracker />
          <GoalsSheet />
          <BeforeSheet />
          <LiveRefresh />
          <Warmup />
          {/* Saturdays and Sundays: how the week went on the Path. */}
          <WeekendReview />
          {/* After a red day: the page, asked for once, quietly. */}
          <RedDayPrompt />
          {/* The review engine: before the session, and once it is closed (lib/review). */}
          {/* The Today panel on the right (Settings → Today panel). */}
          <TodayPanel />
          {/* Phase 5: your background, the study timer, and focus mode. */}
          <Backdrop />
          <Wallpaper />
          <NavMove />
          <HideMoney />
          {/* The mark, faint, behind every screen (Settings → Appearance). */}
          <Watermark />
          <StudyTimerWidget />
          <FocusMode />
          <StartScreen />
          <SavedNotice />
          <Shortcuts />
          {/* Every move between screens, animated — see lib/nav.ts. */}
          <NavTransitions />
          </>}>
          {children}
          </Chrome>
          {/* Every title="…" hint, drawn in the theme with a small spring. */}
          <Tooltips />
          <DatePicker />
          </ConfirmProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}

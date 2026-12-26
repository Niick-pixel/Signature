'use client';
import { markStale } from './freshness';

/**
 * Per-machine display preferences.
 *
 * These are deliberately not in the database: they describe how this screen
 * should look, not what happened in the market. Keeping them in localStorage
 * means a copy of the journal carried to another machine brings the trades and
 * leaves the furniture behind.
 */
export interface Preferences {
  /** Multiplies every font size in the app — on top of Fit to screen. */
  textScale: number;
  /**
   * Scale the whole interface with the window, so a 2560px monitor gets
   * larger text and a laptop a tighter layout. Desktop app only; a browser
   * has its own Ctrl +/-.
   */
  fitScreen: boolean;
  /** Card size on the whiteboard. */
  boardDensity: 'compact' | 'normal' | 'roomy';
  /** Dotted lines joining trades that share a reason. */
  showReasonEdges: boolean;
  /** Dashed lines joining losses that share a target type. */
  showLeakEdges: boolean;
  /** The dot grid behind the board. */
  showGrid: boolean;
  /** Fade trades you passed on rather than took. */
  dimPassed: boolean;
  /** Skip entrance and layout animation. */
  reduceMotion: boolean;
  /**
   * How the surfaces are drawn (globals.css, data-glass). Liquid: frosted, catching the light under the pointer,
   * cards lifting on hover. Classic: each theme as it was drawn. Solid: opaque panels, no blur — the lightest to draw.
   */
  glassStyle: 'liquid' | 'classic' | 'solid';
  /** Share cards (components/share/ShareSheet): the last background and shape chosen. */
  shareBackground: 'aurora' | 'ember' | 'graphite' | 'paper' | 'theme' | 'wallpaper' | 'picture';
  /** The picture chosen from your share pictures (data/share-pictures), by file name. */
  sharePicture: string | null;
  shareFormat: 'wide' | 'square';
  /** The mark, large and faint, behind every screen. */
  watermark: boolean;
  /** The daily welcome: once a day, your P&L counting up and two ways in (components/shell/DailyWelcome). */
  dailyWelcome: boolean;
  /** The daily welcome's own wallpaper (a photo or a loop from Personalization's files), and how much the theme veils it. */
  welcomeWallpaper: { name: string; kind: 'image' | 'video' } | null;
  welcomeDim: number;
  /** RICH / RISK behind the daily welcome (components/shell/RichRisk); a wallpaper of your own takes its place. */
  welcomeWord: boolean;
  /** On RICH / RISK: a glass lens that moves between the two endings by itself, your results on one and your limits on the other; or the word at rest. */
  welcomeStyle: 'lens' | 'still';
  /** The line under the logo as the welcome opens. Empty: the logo alone. */
  welcomeSlogan: string;
  /**
   * Open the morning check-in by itself on the first screen of a trading day. Off by default: it waits in the
   * title bar (or M). A new key — the old `askCheckIn` was on in every saved set of preferences, so a new
   * default alone would not have reached anyone.
   */
  checkInPopup: boolean;
  /** Open the cockpit (a small window above the charts) at 9:20 New York time on a trading day. */
  cockpitAuto: boolean;
  /** The Cockpit button in the title bar (and in Today's plan). Off: the cockpit is out of sight entirely. */
  cockpitButton: boolean;
  /**
   * The order-book heatmap the chart prep opens for its liquidity step. Any
   * link works; it opens in the browser, outside the app.
   */
  heatmapUrl: string;
  /**
   * Filter combinations worth returning to — "all rule breaks", "all A+
   * losers". Stored per machine with the rest of the furniture, because they
   * describe how I want to look at the journal rather than what happened in it.
   */
  savedViews: SavedView[];

  /* --------------------------------------------- Dashboard and Today (Phase 1) */
  /** The screen the app opens on. */
  startScreen: 'board' | 'dashboard';
  /** Blur every money figure (the dashboard, the Today panel, Stats) — for screen shares. */
  hidePnl: boolean;
  /** Which trades the Dashboard counts. */
  dashWorld: 'real' | 'backtest' | 'all';
  /** Chosen accounts (account, or account|label). Empty: the world above decides. */
  dashAccounts: string[];
  /** The Dashboard's other filters: a period ending today, sessions, directions (empty: all). */
  /** The journal's one filter, shared by the Dashboard, Stats and the Calendar (components/filters/JournalFilters). */
  dashFilters: { period: 'all' | 'week' | 'month' | '30' | '90' | 'year'; sessions: string[]; dirs: string[]; pregraded: boolean };
  /** What Premium / EQ / Discount is read against in the plan builders (stored on each plan). */
  openRef: 'pd' | 'overnight' | '4h';
  /** Lead with dollars or with R. */
  dashUnit: 'money' | 'r';
  /** Each Dashboard block, on or off. */
  dashBlocks: Record<DashBlock, boolean>;
  /** The bottom row: cards, in order, narrow (1) or wide (2). */
  dashRow: DashSlot[];
  /** The discipline score's axes, on or off (off axes leave the average). */
  scoreAxes: Record<ScoreAxis, boolean>;
  /** The Today panel on the right: off, on the Dashboard, or on every screen. */
  sidebar: 'off' | 'dashboard' | 'everywhere';
  /** Its sections, on or off. */
  sidebarSections: Record<SidebarSection, boolean>;
  /** The pre-entry checklist in the Today panel, ticked fresh each day. */
  checklistItems: string[];
  /** Phase 2. Where a trade opens from the Dashboard, the Today panel and Stats: its own page, or the board's panel. */
  openTradeIn: 'page' | 'board';
  /** The trade page's sections, on or off. */
  tradeSections: Record<TradeSection, boolean>;
  /** Minutes of chart shown before entry and after exit. */
  chartPad: 15 | 30 | 60 | 120;
  /** Signature Grade: seconds Step 1 gives to decide. */
  decisionSeconds: number;
  /** Signature Grade: the clock per account. On for backtests; off where trades are logged after they end. */
  timedDecision: Record<string, boolean>;
  /** Signature Grade: a soft chime when the clock runs out (it never decides for you). */
  decisionChime: boolean;
  /** How the whiteboard arranges its groups (lib/layout ARRANGEMENTS). */
  boardArrangement: 'grid' | 'orbit' | 'sizes' | 'columns';
  /** Executions import: the platform (or detect), the clock its file is written in, and how to match. */
  importPlatform: 'auto' | 'tradovate' | 'ninjatrader' | 'rithmic' | 'generic';
  importZone: 'journal' | 'America/New_York' | 'America/Chicago' | 'UTC';
  /** A round trip matches a trade entered within this many minutes. */
  importWindow: number;
  /** Fill only empty fields (false), or replace what the trade holds (true). */
  importOverwrite: boolean;
  /** Write P&L net of fees (true) or gross (false). */
  importPnlAfterFees: boolean;
  /** Round-turn dollars per contract, used when the file carries no commission. 0 = none. */
  importFeePerContract: number;
  /** Link stored, unlinked executions to trades logged later (the "Log it" path), on its own. */
  importAutoLink: boolean;
  /** Phase 3. The Prop tab in the title bar. Off by default: the hub is on the Path page and key 6. */
  propTab: boolean;
  /** Set once the Prop tab has been moved off the title bar for everyone (it was on by default). */
  propTabMoved: boolean;
  /** The process heatmap was added to the Dashboard's bottom row once (2026-11). */
  processRowAdded: boolean;
  planCardAdded: boolean;
  /** Which day a trade counts on for firm rules: its calendar date, or the futures session (6pm New York). */
  propDayBoundary: 'calendar' | 'cme';
  /** Warn when this share (%) of the drawdown or daily limit is all that is left. */
  propWarnPct: number;
  /** The payout animation, when a payout is marked paid (components/prop/PayoutMoment). */
  payoutMoment: boolean;
  /** Show passed, failed and archived accounts in the hub. */
  propShowEnded: boolean;
  /** Phase 4. Analytics: which tab opens, which trades, and how it reads them. */
  analyticsTab: AnalyticsTab;
  analyticsWorld: 'real' | 'backtest' | 'all';
  /** Fewer trades than this is an "early signal": shown, never ranked best or worst. */
  analyticsMinN: number;
  /** The dial and heatmap in New York time, or the journal's own clock. */
  analyticsClock: 'ny' | 'local';
  /** Trades at or after this hour (journal clock) count as late. */
  analyticsLateHour: number;
  /** Words looked for in the writing on the Psychology tab. */
  analyticsWords: string[];
  /** Minutes either side of a high-impact event that count as "near the news". */
  newsWindow: number;
  /** How many of your own sentences Ask quotes back. */
  askQuotes: number;
  /** Mistake cost and What if: which stretch they read. */
  behaviourSince: 'quarter' | '90' | 'all';
  /** What if: the rules switched on. */
  whatIfRules: string[];
  /** Tilt: a quiet line in the Today panel after a loss. */
  tiltWatch: boolean;
  /** Phase 5. The Study tab in the title bar. */
  studyTab: boolean;
  /** The Strategies tab (061). */
  strategyTab: boolean;
  /** Where the tabs live: across the title bar, or a slim rail down the left. */
  nav: 'top' | 'side';
  /** The side rail with its labels showing (wider), or icons only. */
  railLabels: boolean;
  /** Pages run to the window's edges (full), or sit in a centred column as before. */
  pageWidth: 'full' | 'centred';
  /** Before the daily range: minutes a day for the streak. Kept so old settings still read; studyMin replaced it. */
  studyGoal: number;
  /** The daily study range: the minimum keeps the streak, past the maximum the app says rest. */
  studyMin: number;
  studyMax: number;
  /** The timer's length (0: it just counts up), and a soft chime when it is reached. */
  studyTimerLength: number;
  studyChime: boolean;
  /** Time study on the app's clock, or on your own timer (the cube): the app then reminds you to set it and logs each block. */
  studyClock: 'app' | 'cube';
  /** The block your own timer is set to. */
  cubeMinutes: number;
  /** Personalization: your own background, how much the theme veils it, and where it shows. */
  background: { name: string; kind: 'image' | 'video' } | null;
  bgDim: number;
  bgWhere: 'pages' | 'dashboard';
  /** An accent of your own (hex), over the theme's. Null: the theme's. */
  accent: string | null;
  /** The type: the theme's own, or one of a few faces already on the computer. */
  font: FontChoice;
  /** Whole looks, saved and brought back in one click. */
  looks: Look[];
  /** The quote of the day: from the classics, your own lessons, both, or none — and where it shows. */
  quoteSource: QuoteSource;
  quoteOnDashboard: boolean;
  quoteInStudy: boolean;
  customQuotes: string[];
}

/** Where the daily line comes from: traders' quotes and tips (default), only one of them, your own lessons, all, or none. */
export type QuoteSource = 'traders' | 'quotes' | 'tips' | 'mine' | 'all' | 'off';
export const FONT_CHOICES = ['theme', 'system', 'humanist', 'serif', 'rounded', 'mono'] as const;
export type FontChoice = (typeof FONT_CHOICES)[number];
export const FONT_LABEL: Record<FontChoice, string> = { theme: "The theme's", system: 'System', humanist: 'Humanist', serif: 'Serif', rounded: 'Rounded', mono: 'Mono' };
/** Faces already on the machine — nothing downloaded, so the app works offline as ever. */
export const FONT_STACK: Record<Exclude<FontChoice, 'theme'>, string> = {
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  humanist: "Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', source-sans-pro, sans-serif",
  serif: "'Iowan Old Style', 'Palatino Linotype', 'URW Palladio L', P052, Georgia, serif",
  rounded: "ui-rounded, 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Quicksand, Comfortaa, Manjari, 'Arial Rounded MT', 'Arial Rounded MT Bold', Calibri, source-sans-pro, sans-serif",
  mono: "ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, 'DejaVu Sans Mono', monospace",
};
/** A whole look, saved (lib/looks). The glass came with the theme studio: looks saved before it carry none and leave the glass as it is. */
export interface Look { id: string; name: string; theme: string; accent: string | null; font: FontChoice; glass?: Preferences['glassStyle']; background: Preferences['background']; bgDim: number; textScale: number }
/**
 * Accent swatches, by hue. The first row is deep (read on the light themes), the second light (read on the
 * dark ones, Smoke and Nightfall); the studio warns when a pick is hard to read on the theme in use.
 */
export const ACCENT_NAMES: Record<string, string> = {
  '#8a5205': 'Bronze', '#b07d2b': 'Ochre', '#9e3e1e': 'Rust', '#a35a2a': 'Copper', '#802222': 'Oxblood', '#a8405e': 'Rose',
  '#7a2e63': 'Plum', '#5b4a8a': 'Violet', '#3f4aa8': 'Indigo', '#23416b': 'Navy', '#2f5d7c': 'Steel blue', '#0f6e8c': 'Ocean',
  '#1f6f6b': 'Teal', '#425e34': 'Moss', '#6b6a1f': 'Olive', '#3b3b3b': 'Graphite',
  '#f2b880': 'Peach', '#f497b6': 'Pink', '#c8a2ff': 'Lavender', '#9db4ff': 'Periwinkle', '#7cc4ff': 'Sky', '#8fd3c1': 'Mint',
  '#d8d27a': 'Straw', '#e6e1d8': 'Bone',
};
export const ACCENT_PRESETS = Object.keys(ACCENT_NAMES);

export const ANALYTICS_TABS = ['time', 'confluences', 'psychology', 'mistakes', 'whatif', 'tilt', 'news', 'ask'] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];
export const ANALYTICS_TAB_LABEL: Record<AnalyticsTab, string> = { time: 'Time', confluences: 'Confluences', psychology: 'Psychology', mistakes: 'Mistake cost', whatif: 'What if', tilt: 'Tilt', news: 'News', ask: 'Ask your journal' };
export const DEFAULT_WORDS = ['fear', 'fomo', 'revenge', 'rushed', 'impatient', 'hesitat', 'bored', 'tired', 'confident', 'calm', 'greedy', 'frustrat'];

export const TRADE_SECTIONS = ['metrics', 'chips', 'chart', 'executions', 'shots', 'rules', 'notes'] as const;
export type TradeSection = (typeof TRADE_SECTIONS)[number];
export const TRADE_SECTION_LABEL: Record<TradeSection, string> = {
  metrics: 'Numbers (planned vs actual R, time held, fees)', chips: 'Plan, confluences and tags', chart: 'Price chart',
  executions: 'Executions (fills)', shots: 'Screenshots', rules: 'Rules kept / broken', notes: 'Explanation and lesson',
};

export const DASH_BLOCKS = ['hero', 'tiles', 'chart', 'week', 'score', 'recent', 'prop'] as const;
/** The blocks still switched on and off; the bottom row is built from DASH_CARDS instead. */
export const DASH_FIXED_BLOCKS = ['hero', 'tiles', 'chart', 'week'] as const;

/**
 * The Dashboard's bottom row: up to four cards from this catalogue, in your
 * order, each narrow or wide. A card with nothing to show (no prop accounts)
 * steps aside and the others widen — no gaps.
 */
export const DASH_CARDS = ['plan', 'score', 'recent', 'prop', 'process', 'study', 'goals', 'fix', 'month', 'news', 'quote'] as const;
export type DashCard = (typeof DASH_CARDS)[number];
export const DASH_ROW_MAX = 5;
export interface DashSlot { id: DashCard; size: 1 | 2 }
export const DASH_CARD_INFO: Record<DashCard, { label: string; hint: string }> = {
  plan: { label: "Today's plan", hint: 'The session plan once saved: the Read badges, the news blackout and A and B in one line each. Read-only.' },
  score: { label: 'Discipline score', hint: 'The score and its axes.' },
  recent: { label: 'Recent trades', hint: 'The last five, click to open.' },
  prop: { label: 'Prop accounts', hint: 'Room left on each active account. Hidden when you have none.' },
  process: { label: 'Process', hint: 'Twelve weeks of process rings as a heatmap, today against its rings, and the streak.' },
  study: { label: 'Study', hint: 'Minutes today, the study streak, flashcards due.' },
  goals: { label: 'Goals', hint: 'Each goal, its streak, and today.' },
  fix: { label: 'One focus', hint: 'The mistake that costs you most, worked on for 20 trades, then before against after. Information, never a signal.' },
  month: { label: 'This month', hint: 'Every day of the month, by what it made or lost.' },
  news: { label: "Today's news", hint: 'High and medium releases today, in your currencies.' },
  quote: { label: "Today's line", hint: 'The quote of the day, as a card.' },
};
export const DEFAULT_DASH_ROW: DashSlot[] = [{ id: 'plan', size: 1 }, { id: 'score', size: 2 }, { id: 'process', size: 2 }, { id: 'recent', size: 2 }, { id: 'prop', size: 1 }];
/** Once: Today's plan joins a saved row, first, when it is not there yet. */
export const withPlanCard = (row: DashSlot[]): DashSlot[] => (row.some((x) => x.id === 'plan') ? row : [{ id: 'plan' as const, size: 1 as const }, ...row].slice(0, DASH_ROW_MAX));

/** Once: the process heatmap joins a saved row after the score, when there is room and it is not there yet. */
export function withProcess(row: DashSlot[]): DashSlot[] {
  if (row.some((s) => s.id === 'process') || row.length >= DASH_ROW_MAX) return row;
  const at = row.findIndex((s) => s.id === 'score');
  const next = [...row];
  next.splice(at + 1, 0, { id: 'process', size: 2 });
  return next;
}
export function parseDashRow(raw: unknown, blocks?: Partial<Record<string, boolean>>): DashSlot[] {
  if (!Array.isArray(raw)) {
    // Before the row was modular: the three blocks that were switched on.
    return blocks ? DEFAULT_DASH_ROW.filter((s) => blocks[s.id] !== false) : DEFAULT_DASH_ROW;
  }
  const seen = new Set<string>();
  return raw.flatMap((x) => {
    const id = (x as DashSlot)?.id;
    if (!(DASH_CARDS as readonly string[]).includes(id) || seen.has(id)) return [];
    seen.add(id);
    return [{ id, size: (x as DashSlot).size === 1 ? 1 : 2 } as DashSlot];
  }).slice(0, DASH_ROW_MAX);
}
export type DashBlock = (typeof DASH_BLOCKS)[number];
export const DASH_BLOCK_LABEL: Record<DashBlock, string> = {
  hero: 'Total and the last 7 days', tiles: 'Win rate, average win, win / loss tiles', chart: 'Cumulative chart',
  week: 'This week by day', score: 'Discipline score', recent: 'Recent trades', prop: 'Prop accounts',
};
export const SCORE_AXIS_KEYS = ['rules', 'honesty', 'consistency', 'profitFactor', 'avgR', 'winRate'] as const;
export type ScoreAxis = (typeof SCORE_AXIS_KEYS)[number];
// The plan, plan grade, checklist and focus left the panel (the plan is in the check-in, the focus on the Path); notifications came in.
export const SIDEBAR_SECTIONS = ['rings', 'notifications', 'goals', 'rules', 'prop', 'recent'] as const;
export type SidebarSection = (typeof SIDEBAR_SECTIONS)[number];
export const SIDEBAR_SECTION_LABEL: Record<SidebarSection, string> = {
  rings: 'Process rings and the streak', notifications: 'Notifications (they stay until done)', goals: 'Goals',
  rules: 'Rules kept today', prop: 'Prop accounts: room left', recent: 'Recent trades',
};
export const DEFAULT_CHECKLIST = [
  'HTF bias marked and clear?',
  'A named level swept?',
  'One clean FVG — and it inverted with a close?',
  'Did I think about this entry before entering?',
];

export interface SavedView {
  id: string;
  name: string;
  /** The Filters object, stored opaquely so adding a filter needs no migration. */
  filters: Record<string, unknown>;
}

export const GLASS_STYLES = ['liquid', 'classic', 'solid'] as const;

export const DEFAULT_PREFERENCES: Preferences = {
  textScale: 1,
  fitScreen: true,
  boardDensity: 'normal',
  showReasonEdges: true,
  showLeakEdges: true,
  showGrid: true,
  dimPassed: true,
  reduceMotion: false,
  glassStyle: 'liquid',
  shareBackground: 'aurora',
  sharePicture: null,
  shareFormat: 'wide',
  watermark: true,
  checkInPopup: false,
  dailyWelcome: true,
  welcomeWallpaper: null,
  welcomeDim: 45,
  welcomeWord: true,
  welcomeStyle: 'lens',
  welcomeSlogan: 'Only take trades you’d sign.',
  cockpitAuto: true,
  cockpitButton: true,
  heatmapUrl: 'https://openmarket.xyz/chart/JUSJIzyA',
  savedViews: [],
  startScreen: 'board',
  hidePnl: false,
  dashWorld: 'all',
  dashUnit: 'money',
  dashAccounts: [],
  dashFilters: { period: 'all', sessions: [], dirs: [], pregraded: false },
  openRef: 'pd',
  dashBlocks: { hero: true, tiles: true, chart: true, week: true, score: true, recent: true, prop: true },
  dashRow: DEFAULT_DASH_ROW,
  scoreAxes: { rules: true, honesty: true, consistency: true, profitFactor: true, avgR: true, winRate: true },
  sidebar: 'dashboard',
  sidebarSections: { rings: true, notifications: true, goals: true, rules: true, prop: true, recent: true },
  checklistItems: DEFAULT_CHECKLIST,
  openTradeIn: 'page',
  tradeSections: { metrics: true, chips: true, chart: true, executions: true, shots: true, rules: true, notes: true },
  chartPad: 30,
  decisionSeconds: 40,
  timedDecision: { 'Backtest (FX Replay)': true, Demo: false, Live: false, Eval: false, Funded: false },
  decisionChime: true,
  boardArrangement: 'grid',
  importPlatform: 'auto',
  importZone: 'journal',
  importWindow: 10,
  importOverwrite: false,
  importPnlAfterFees: true,
  importFeePerContract: 0,
  importAutoLink: true,
  propTab: false,
  propTabMoved: true,
  processRowAdded: true,
  planCardAdded: true,
  propDayBoundary: 'cme',
  propWarnPct: 25,
  payoutMoment: true,
  propShowEnded: false,
  analyticsTab: 'time',
  analyticsWorld: 'all',
  analyticsMinN: 5,
  analyticsClock: 'local',
  analyticsLateHour: 13,
  analyticsWords: DEFAULT_WORDS,
  newsWindow: 30,
  askQuotes: 3,
  behaviourSince: 'quarter',
  whatIfRules: ['stop1'],
  tiltWatch: true,
  studyTab: true,
  strategyTab: true,
  nav: 'side',
  railLabels: false,
  pageWidth: 'centred',
  studyGoal: 20,
  studyMin: 120,
  studyMax: 180,
  studyTimerLength: 25,
  studyChime: true,
  studyClock: 'cube',
  cubeMinutes: 25,
  background: null,
  bgDim: 70,
  bgWhere: 'pages',
  accent: null,
  font: 'theme',
  looks: [],
  quoteSource: 'traders',
  quoteOnDashboard: true,
  quoteInStudy: true,
  customQuotes: [],
};

export const TEXT_SIZES = ['Small', 'Normal', 'Large', 'Huge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const TEXT_SCALE: Record<TextSize, number> = {
  Small: 0.9, Normal: 1, Large: 1.15, Huge: 1.3,
};

/** The named size nearest a scale — a hand-edited file may hold anything. */
export function textSizeOf(scale: number): TextSize {
  return TEXT_SIZES.reduce((best, k) => (Math.abs(TEXT_SCALE[k] - scale) < Math.abs(TEXT_SCALE[best] - scale) ? k : best), 'Normal' as TextSize);
}

/** One size up (+1) or down (-1) from a scale, or back to Normal (0). */
export function stepTextScale(scale: number, step: number): number {
  if (step === 0) return TEXT_SCALE.Normal;
  const i = TEXT_SIZES.indexOf(textSizeOf(scale));
  return TEXT_SCALE[TEXT_SIZES[Math.min(TEXT_SIZES.length - 1, Math.max(0, i + Math.sign(step)))]];
}

export const PREFERENCES_KEY = 'signature:preferences';
export { PREFERENCES_COOKIE, START_COOKIE } from './launch';
import { PREFERENCES_COOKIE, START_COOKIE } from './launch';

export function readPreferences(): Preferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(PREFERENCES_KEY); } catch { /* fall back to the cookie */ }
    if (!raw) {
      const m = document.cookie.match(new RegExp(`(?:^|; )${PREFERENCES_COOKIE}=([^;]+)`));
      raw = m ? decodeURIComponent(m[1]) : null;
    }
    if (!raw) return DEFAULT_PREFERENCES;
    // Merge rather than replace, so a preference added in a later version has a
    // sane value instead of undefined.
    const saved = JSON.parse(raw) as Partial<Preferences>;
    return {
      ...DEFAULT_PREFERENCES, ...saved,
      // The side rail is the default; only an explicit choice of top tabs keeps them.
      nav: saved.nav === 'top' ? 'top' : 'side',
      // Every time is the trader's own clock now; New York time is never shown.
      analyticsClock: 'local',
      // The Prop tab moved off the title bar: once, for everyone who had it on by default. Turned back on, it stays.
      ...(saved.propTabMoved ? {} : { propTab: false, propTabMoved: true }),
      // One level deeper for the on/off maps, so a block added later is on, not undefined.
      dashBlocks: { ...DEFAULT_PREFERENCES.dashBlocks, ...(saved.dashBlocks ?? {}) },
      dashRow: ((row: DashSlot[]) => (saved.planCardAdded ? row : withPlanCard(row)))(saved.processRowAdded ? parseDashRow(saved.dashRow, saved.dashBlocks) : withProcess(parseDashRow(saved.dashRow, saved.dashBlocks))),
      planCardAdded: true,
      processRowAdded: true,
      scoreAxes: { ...DEFAULT_PREFERENCES.scoreAxes, ...(saved.scoreAxes ?? {}) },
      timedDecision: { ...DEFAULT_PREFERENCES.timedDecision, ...(saved.timedDecision ?? {}) },
      decisionSeconds: typeof saved.decisionSeconds === 'number' && saved.decisionSeconds >= 10 && saved.decisionSeconds <= 300 ? saved.decisionSeconds : DEFAULT_PREFERENCES.decisionSeconds,
      sidebarSections: { ...DEFAULT_PREFERENCES.sidebarSections, ...(saved.sidebarSections ?? {}) },
      tradeSections: { ...DEFAULT_PREFERENCES.tradeSections, ...(saved.tradeSections ?? {}) },
      // The first version's sources: classic → quotes, both → traders and tips.
      quoteSource: (({ classic: 'quotes', both: 'traders' } as Record<string, QuoteSource>)[saved.quoteSource as string] ?? saved.quoteSource ?? DEFAULT_PREFERENCES.quoteSource) as QuoteSource,
      dashFilters: { ...DEFAULT_PREFERENCES.dashFilters, ...(saved.dashFilters ?? {}) },
      openRef: (['pd', 'overnight', '4h'] as const).includes(saved.openRef as 'pd') ? saved.openRef as Preferences['openRef'] : DEFAULT_PREFERENCES.openRef,
      dashAccounts: Array.isArray(saved.dashAccounts) ? saved.dashAccounts.filter((x) => typeof x === 'string') : [],
      looks: Array.isArray(saved.looks) ? saved.looks.filter((l) => l && typeof l.id === 'string') : [],
      customQuotes: Array.isArray(saved.customQuotes) ? saved.customQuotes.filter((x) => typeof x === 'string') : [],
      analyticsWords: Array.isArray(saved.analyticsWords) ? saved.analyticsWords.filter((x) => typeof x === 'string') : DEFAULT_PREFERENCES.analyticsWords,
      checklistItems: Array.isArray(saved.checklistItems) ? saved.checklistItems.filter((x) => typeof x === 'string') : DEFAULT_PREFERENCES.checklistItems,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function writePreferences(prefs: Preferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(prefs));
  } catch {
    /* private window — the cookie below still holds it */
  }
  // Mirrored in a cookie, which belongs to the host rather than the port, so
  // a restart on a different port keeps the settings too.
  document.cookie = `${PREFERENCES_COOKIE}=${encodeURIComponent(JSON.stringify(prefs))}; path=/; max-age=31536000; samesite=lax`;
  // The start screen on its own, too: the whole set can outgrow a cookie's 4 KB (a wallpaper, a custom
  // theme), and the browser then drops it without a word. The launch redirect (lib/launch) reads this one.
  document.cookie = `${START_COOKIE}=${prefs.startScreen === 'dashboard' ? 'dashboard' : 'board'}; path=/; max-age=31536000; samesite=lax`;
  markStale(); // the server reads this cookie: cached screens are now out of date
  applyPreferences(prefs);
  window.dispatchEvent(new CustomEvent('signature:preferences', { detail: prefs }));
}

/** Pushes the preferences that are pure CSS onto the document. */
export function applyPreferences(prefs: Preferences): void {
  const root = document.documentElement;
  // Only what differs is written: the glass is built again for any of these that changes, and a value written over itself counts as a change.
  const put = (name: string, value: string) => { if (root.dataset[name] !== value) root.dataset[name] = value; };
  const style = (name: string, value: string | null) => {
    if (root.style.getPropertyValue(name) === (value ?? '')) return;
    if (value === null) root.style.removeProperty(name); else root.style.setProperty(name, value);
  };
  // In the desktop app the size is Chromium's page zoom, set by the main
  // process from the window's size (electron/display.js). CSS zoom stays at 1
  // there — the two would multiply. In a browser the CSS zoom is all there is.
  const desktop = window.signature?.display;
  style('--text-scale', desktop ? '1' : String(prefs.textScale));
  if (desktop) void desktop.set({ fit: prefs.fitScreen, scale: prefs.textScale }).catch(() => {});
  put('reduceMotion', prefs.reduceMotion ? 'true' : 'false');
  put('glass', GLASS_STYLES.includes(prefs.glassStyle) ? prefs.glassStyle : 'liquid');
  put('hidePnl', prefs.hidePnl ? 'true' : 'false');
  // The side rail (components/shell/SideRail): the page moves over by its width (globals.css).
  put('rail', prefs.nav === 'side' ? (prefs.railLabels ? 'labels' : 'icons') : 'off');
  // Full width (the default) or the centred column (globals.css, the page widths).
  put('width', prefs.pageWidth === 'full' ? 'full' : 'centred');
  // Your own accent over the theme's (the variable is "r g b").
  const rgb = hexToRgb(prefs.accent);
  if (rgb) style('--accent', rgb); else style('--accent', null);
  if (prefs.font !== 'theme') {
    style('--font-sans', FONT_STACK[prefs.font]);
    style('--font-display', FONT_STACK[prefs.font]);
  } else { style('--font-sans', null); style('--font-display', null); }
}

/** "#8a5205" → "138 82 5"; null for anything else. */
export function hexToRgb(hex: string | null | undefined): string | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  return m ? `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}` : null;
}

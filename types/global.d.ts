export {};

declare global {
  interface UpdateState {
    state: 'unavailable' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'error';
    /** This copy's version. */
    version: string;
    /** The version being downloaded or ready to install. */
    next?: string;
    percent?: number;
    /** Looking for a newer version while `next` waits, ready to install. */
    rechecking?: boolean;
    error?: string | null;
    reason?: string | null;
    checkedAt?: string;
  }

  /**
   * What the main process reports: `fit` here is the zoom fitting alone
   * contributes (1 when Fit to screen is off), `zoom` the page zoom in force.
   */
  interface DisplayWire {
    fit: number;
    scale: number;
    zoom: number;
  }

  interface Window {
    /** Set once the first page has hydrated; see CountUp. */
    __signatureHydrated?: boolean;
    /** Injected by electron/preload.js. Absent when running in a browser. */
    signature?: {
      isDesktop: true;
      platform: NodeJS.Platform;
      windowOnScreen?: () => Promise<boolean>;
      /** The page as it is on screen, in memory (lib/glass/windowPicture). Older builds lack it. */
      pagePicture?: () => Promise<import('../lib/glass/windowPicture').PagePicture | null>;
      onWindowFocus?: (handler: () => void) => () => void;
      /** The window-button strip's colours; a bare 'light' | 'dark' still works. */
      setTitleBarTheme: (theme: 'light' | 'dark' | { color: string; symbolColor: string }) => void;
      openDataFolder: () => Promise<string>;
      /** A folder picker (the backup folder). Null when cancelled. */
      pickFolder?: (title: string) => Promise<string | null>;
      getDataInfo: () => Promise<{ dataDir: string; mode: 'dev' | 'portable' | 'installed'; canMove: boolean; version: string }>;
      moveJournal: () => Promise<{ ok: boolean; cancelled?: boolean; error?: string; dataDir?: string }>;
      updates: {
        state: () => Promise<UpdateState & { auto: boolean }>;
        check: () => Promise<UpdateState>;
        setAuto: (on: boolean) => Promise<boolean>;
        install: () => Promise<boolean>;
        onChange: (handler: (state: UpdateState) => void) => () => void;
      };
      savePdf?: (name: string) => Promise<string | null>;
      cockpit?: {
        open: () => Promise<boolean>;
        close: () => Promise<boolean>;
        pin: (on: boolean) => Promise<boolean>;
        state: () => Promise<{ open: boolean; pinned: boolean }>;
        /** Resize the cockpit window (compact ⇄ full); older builds lack it. */
        fit?: (w: number, h: number) => Promise<boolean>;
        openInMain: (route: string) => Promise<boolean>;
      };
      startup?: {
        state: () => Promise<{ enabled: boolean; on: boolean; reason: string | null }>;
        set: (on: boolean) => Promise<{ enabled: boolean; on: boolean; reason: string | null }>;
      };
      openMaximized?: {
        state: () => Promise<boolean>;
        set: (on: boolean) => Promise<boolean>;
      };
      display?: {
        set: (value: { fit: boolean; scale: number }) => Promise<DisplayWire>;
        state: () => Promise<DisplayWire>;
        onChange: (handler: (state: DisplayWire) => void) => () => void;
        onTextSize: (handler: (step: number) => void) => () => void;
      };
      notify?: (note: { title: string; body: string; route: string; urgent?: boolean; silent?: boolean }) => Promise<boolean>;
      onNavigate: (handler: (route: string) => void) => () => void;
    };
  }
}

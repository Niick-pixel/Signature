/** Each tab's icon, 20 by 20, drawn in the current colour: the side rail's and the top capsule's. Each one is the thing itself. */
export const TAB_ICON: Record<string, React.ReactNode> = {
  // A house.
  '/dashboard': <><path d="M3 9.4 10 3.4l7 6" /><path d="M5 8v7a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 15 15V8" /><path d="M8.2 16.3v-3.6a1.8 1.8 0 0 1 3.6 0v3.6" /></>,
  // Two candles.
  '/': <><path d="M6.5 3v2.8M6.5 13.2V17M13.5 3v3.8M13.5 11.8V17" /><rect x="4.2" y="5.8" width="4.6" height="7.4" rx="1.2" /><rect x="11.2" y="6.8" width="4.6" height="5" rx="1.2" fill="currentColor" /></>,
  // Bars on a base line.
  '/analytics': <><path d="M3 16.5h14" /><path d="M5.5 13.5v-3M10 13.5V7M14.5 13.5v-10" strokeWidth="2.4" /></>,
  // A month page, with a day on it.
  '/calendar': <><rect x="3.5" y="4.5" width="13" height="12" rx="2.2" /><path d="M3.5 8.5h13M7 3v3M13 3v3" /><rect x="11.2" y="11.2" width="2.6" height="2.6" rx=".7" fill="currentColor" stroke="none" /></>,
  // An open book.
  '/journal': <><path d="M10 5.6C8.4 4.4 6 4 3 4.2v10.6c3-.2 5.4.2 7 1.4 1.6-1.2 4-1.6 7-1.4V4.2c-3-.2-5.4.2-7 1.4Z" /><path d="M10 5.6v10.6" /></>,
  // A road from here to a flag.
  '/path': <><circle cx="4.6" cy="15.4" r="1.7" /><path d="M6.3 15.4h5.2a2.7 2.7 0 0 0 0-5.4H8.6a2.5 2.5 0 0 1 0-5h1.6" /><path d="M13.2 7.8V2.8h3.6l-1 1.6 1 1.6h-3.6" /></>,
  // A firm: the building with columns.
  '/prop': <><path d="M3.2 7.6 10 3.6l6.8 4H3.2Z" /><path d="M5.4 10v4M10 10v4M14.6 10v4M3.2 16.5h13.6" /></>,
  // Play it again.
  '/replay': <><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" /><path d="M14.2 3.4v2.9h-2.9" /><path d="m8.6 7.6 3.6 2.4-3.6 2.4V7.6Z" /></>,
  // A chess rook.
  '/strategy': <><path d="M5 3.5v4l1.8 1.6-.6 4.4h7.6l-.6-4.4L15 7.5v-4h-2.3v1.7h-1.5V3.5H8.8v1.7H7.3V3.5H5Z" /><path d="M4.5 16.5h11" /></>,
  // A graduation cap.
  '/study': <><path d="M2.8 7.5 10 4l7.2 3.5L10 11 2.8 7.5Z" /><path d="M5.5 9v3.8c1.2 1.3 2.7 1.9 4.5 1.9s3.3-.6 4.5-1.9V9M17.2 7.5v4" /></>,
};

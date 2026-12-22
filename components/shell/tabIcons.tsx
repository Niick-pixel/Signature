/** Each tab's icon, 20 by 20, drawn in the current colour: the side rail's and the top capsule's. */
export const TAB_ICON: Record<string, React.ReactNode> = {
  '/dashboard': <><rect x="3.5" y="3.5" width="6" height="7" rx="1.6" /><rect x="10.5" y="3.5" width="6" height="4" rx="1.6" /><rect x="3.5" y="12.5" width="6" height="4" rx="1.6" /><rect x="10.5" y="9.5" width="6" height="7" rx="1.6" /></>,
  '/': <><path d="M7 5.5h9.5M7 10h9.5M7 14.5h9.5" /><circle cx="4" cy="5.5" r=".9" fill="currentColor" stroke="none" /><circle cx="4" cy="10" r=".9" fill="currentColor" stroke="none" /><circle cx="4" cy="14.5" r=".9" fill="currentColor" stroke="none" /></>,
  '/analytics': <><path d="M10 3.5a6.5 6.5 0 1 0 6.5 6.5H10V3.5Z" /><path d="M12.2 2.4a6 6 0 0 1 5.4 5.4h-5.4V2.4Z" /></>,
  '/calendar': <><rect x="3.5" y="4.5" width="13" height="12" rx="2.2" /><path d="M3.5 8.5h13M7 3v3M13 3v3" /></>,
  '/journal': <><path d="M5 3.5h8.5a2 2 0 0 1 2 2v11H6.5A1.5 1.5 0 0 1 5 15V3.5Z" /><path d="M5 15a1.5 1.5 0 0 1 1.5-1.5h9M8 7h4.5" /></>,
  '/path': <><path d="M5 16.5V4" /><path d="M5 4.5h8.5l-1.8 2.8 1.8 2.8H5" /></>,
  '/prop': <><path d="M10 3.5 16 6v4.2c0 3.2-2.5 5.6-6 6.3-3.5-.7-6-3.1-6-6.3V6l6-2.5Z" /><path d="m7.4 10 1.8 1.8 3.4-3.6" /></>,
  '/replay': <><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" /><path d="M14.2 3.4v2.9h-2.9" /><path d="m8.6 7.6 3.6 2.4-3.6 2.4V7.6Z" /></>,
  '/strategy': <><rect x="3.5" y="3.5" width="13" height="13" rx="2.6" /><path d="m6.4 8 1.1 1.1L9.4 7M6.4 12.6l1.1 1.1 1.9-2.1M11.6 8.2h2.2M11.6 12.8h2.2" /></>,
  '/study': <><path d="M2.8 7.5 10 4l7.2 3.5L10 11 2.8 7.5Z" /><path d="M5.5 9v3.8c1.2 1.3 2.7 1.9 4.5 1.9s3.3-.6 4.5-1.9V9M17.2 7.5v4" /></>,
};

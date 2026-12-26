/*
  The first start of the day opens straight on the welcome. The welcome is drawn by the page's scripts, a moment after the
  page itself, so Home used to show first. This runs before the first paint: if today has had no welcome yet, the page
  starts under the theme's own ground (globals.css, html[data-welcome-due]) and the welcome takes over from there.
  It can never stay: DailyWelcome takes it away, and if that never runs, the timer does.
*/
export const WELCOME_KEY = 'signature:welcome-day';
export const COVER_MS = 8000;

export const WELCOME_BOOTSTRAP = `(() => {
  try {
    if (location.pathname.indexOf('/cockpit') === 0) return;
    var p = JSON.parse(localStorage.getItem('signature:preferences') || '{}');
    if (p.dailyWelcome === false) return;
    var d = new Date(), two = function (n) { return (n < 10 ? '0' : '') + n; };
    if (localStorage.getItem('${WELCOME_KEY}') === d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate())) return;
    var root = document.documentElement;
    root.dataset.welcomeDue = '';
    setTimeout(function () { delete root.dataset.welcomeDue; }, ${COVER_MS});
  } catch (e) {}
})();`;

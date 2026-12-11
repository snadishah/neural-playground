// Sets the theme before first paint. Kept outside the bundle so the page can forbid inline scripts.
(function () {
  var theme = 'system';
  try {
    theme = JSON.parse(localStorage.getItem('neural-playground:prefs')).theme;
  } catch (e) { /* first visit, or storage is blocked */ }
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();

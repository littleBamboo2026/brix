/* Collects uncaught errors so the UI and the automated checks can see them.
   Loaded as a classic script so index.html needs no inline code (strict CSP). */
window.__errors = [];
window.addEventListener('error', (event) => {
  window.__errors.push(String(event.message || event.error || 'error'));
});
window.addEventListener('unhandledrejection', (event) => {
  window.__errors.push(String(event.reason));
});

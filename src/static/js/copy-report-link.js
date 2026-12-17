(function () {
  const url = document.getElementById('public-report-link').href;
  const button = document.getElementById('copy-report-link');
  const status = document.getElementById('public-link-status');
  const fallback = document.getElementById('public-link-fallback');
  const field = document.getElementById('public-link-value');

  document.getElementById('copy-report-control').hidden = false;
  button.addEventListener('click', async function () {
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'Public link copied.';
    } catch {
      fallback.hidden = false;
      field.value = url;
      field.focus();
      field.select();
      status.textContent = 'Copy the selected link.';
    }
  });
})();

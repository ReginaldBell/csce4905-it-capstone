(function () {
  if (!window.fetch || !window.AbortController || !window.URLSearchParams) return;
  const nearby = document.querySelector('[data-nearby]');
  const form = nearby.querySelector('[data-nearby-form]');
  const locationDetails = form.querySelector('[data-search-location]');
  const results = nearby.querySelector('[data-nearby-results]');
  const status = nearby.querySelector('[data-nearby-status]');
  const retry = nearby.querySelector('[data-nearby-retry]');
  const skeletons = nearby.querySelector('[data-nearby-skeletons]');
  let active;
  let lastSearch;

  function showSelectedFilters() {
    const species = form.elements.species.value;
    const extra = species && species !== 'Dog' && species !== 'Cat' ? ' · ' + species : '';
    form.querySelector('[data-filter-summary]').textContent = 'Filters · ' + form.elements.radius.value + ' mi' + extra;
  }
  document.addEventListener('DOMContentLoaded', showSelectedFilters);

  async function search(url, more = false) {
    if (active) active.abort();
    const controller = new AbortController();
    active = controller;
    lastSearch = url;
    retry.hidden = true;
    results.setAttribute('aria-busy', 'true');
    status.classList.remove('visually-hidden');
    status.textContent = 'Finding nearby reports…';
    const preview = setTimeout(() => {
      if (!results.querySelector('[data-report-card]')) {
        results.classList.add('showing-skeletons');
        skeletons.hidden = false;
      }
    }, 200);
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        headers: { 'X-Pet-Finder-Partial': 'nearby' },
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Search failed');
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const content = page.querySelector('[data-nearby-content]');
      if (active !== controller) return;
      if (!content) throw new Error('Search results are unavailable');
      const previousCount = results.querySelectorAll('[data-report-card]').length;
      results.querySelector('[data-nearby-content]').replaceWith(content);
      if (more) {
        const added = content.querySelectorAll('[data-report-card] h3 a')[previousCount];
        if (added) added.focus();
      }
      if (url.href !== window.location.href) window.history.pushState(null, '', url);
      locationDetails.querySelector('summary').textContent = 'Change search location';
      status.classList.add('visually-hidden');
      status.textContent = content.dataset.announcement;
    } catch {
      if (active !== controller) return;
      retry.hidden = false;
      status.textContent = 'The search could not finish. Try again.';
    } finally {
      clearTimeout(preview);
      clearTimeout(timeout);
      if (active === controller) {
        active = null;
        skeletons.hidden = true;
        results.classList.remove('showing-skeletons');
        results.removeAttribute('aria-busy');
      }
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const values = new FormData(form);
    if (!values.get('latitude') || !values.get('longitude')) {
      status.classList.remove('visually-hidden');
      status.textContent = 'Choose a search location first.';
      locationDetails.open = true;
      locationDetails.querySelector('summary').focus();
      return;
    }
    const url = new URL(form.action);
    url.search = new URLSearchParams(values);
    locationDetails.open = false;
    search(url);
  });
  form.addEventListener('change', event => {
    if (event.target.name === 'species' || event.target.name === 'radius') showSelectedFilters();
    if (event.target.name !== 'species' || !form.elements.latitude.value) return;
    form.requestSubmit();
  });
  results.addEventListener('click', event => {
    const link = event.target.closest('[data-load-more]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const url = new URL(link.href);
    url.hash = '';
    search(url, true);
  });
  retry.querySelector('button').addEventListener('click', () => search(lastSearch));
  window.addEventListener('popstate', () => window.location.reload());
})();

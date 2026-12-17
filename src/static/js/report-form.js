(function () {
  const form = document.querySelector('[data-report-form]');
  const summary = form.querySelector('[data-report-summary]');
  const problem = form.querySelector('[data-report-problem]');
  const links = form.querySelector('[data-report-error-links]');
  const fields = form.querySelectorAll('[data-report-error]');
  const button = form.querySelector('[data-publish-button]');
  const status = form.querySelector('[data-publish-status]');
  const lastSeen = form.elements.last_seen_at;
  let currentErrors = {};
  let pending = false;

  function updateOffset() {
    const date = lastSeen.value ? new Date(lastSeen.value) : new Date();
    form.elements.tz_offset_minutes.value = date.getTimezoneOffset();
  }

  function showErrors(errors, moveFocus = true) {
    currentErrors = errors;
    problem.hidden = !errors.form;
    problem.textContent = errors.form || '';
    links.replaceChildren();
    for (const message of fields) {
      const target = document.getElementById(message.dataset.errorTarget);
      const text = errors[message.dataset.reportError];
      const descriptions = (target.getAttribute('aria-describedby') || '').split(/\s+/)
        .filter(id => id && id !== message.id);
      message.hidden = !text;
      message.textContent = text || '';
      if (text) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = '#' + target.id;
        link.textContent = text;
        item.append(link);
        links.append(item);
        descriptions.push(message.id);
        target.setAttribute('aria-invalid', 'true');
      } else {
        target.removeAttribute('aria-invalid');
      }
      if (descriptions.length) target.setAttribute('aria-describedby', descriptions.join(' '));
      else target.removeAttribute('aria-describedby');
    }
    links.hidden = !links.childElementCount;
    summary.hidden = links.hidden && problem.hidden;
    if (moveFocus && !summary.hidden) summary.focus();
  }

  summary.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    document.getElementById(link.hash.slice(1)).focus();
  });
  if (!summary.hidden) {
    for (const message of fields) {
      if (!message.hidden) currentErrors[message.dataset.reportError] = message.textContent;
    }
    if (!problem.hidden) currentErrors.form = problem.textContent;
    summary.focus();
  }
  form.addEventListener('location-selected', () => {
    if (!currentErrors.location) return;
    delete currentErrors.location;
    showErrors(currentErrors, false);
  });
  lastSeen.addEventListener('input', updateOffset);
  updateOffset();

  form.addEventListener('submit', async event => {
    updateOffset();
    if (!window.fetch || !window.AbortController) return;
    event.preventDefault();
    if (pending) return;
    const errors = {};
    if (!form.querySelector('[name="pet_ids"]:checked')) errors.pet_ids = 'Select at least one pet.';
    if (!form.elements.last_seen_location.value.trim()) errors.last_seen_location = 'Enter a general last-seen area.';
    if (!form.elements.latitude.value || !form.elements.longitude.value) errors.location = 'Choose where your pet was last seen.';
    if (Object.keys(errors).length) {
      showErrors(errors);
      return;
    }
    pending = true;
    showErrors({}, false);
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Publishing…';
    status.textContent = 'Publishing your report.';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new FormData(form),
        signal: controller.signal
      });
      if (response.redirected || response.status === 400) {
        const fresh = await fetch(form.action, { cache: 'no-store', signal: controller.signal });
        const page = new DOMParser().parseFromString(await fresh.text(), 'text/html');
        const token = page.querySelector('[data-report-form] [name="csrf_token"]');
        if (token) {
          form.elements.csrf_token.value = token.value;
          showErrors({ form: 'Your form session was refreshed. Try Publish report again.' });
        } else {
          showErrors({ form: 'Open Pet Finder in another tab to sign in or add a pet, then try again here. Your entries are still on this page.' });
        }
      } else if (response.status === 422) {
        const result = await response.json();
        form.elements.submission.value = result.submission;
        showErrors(result.errors);
      } else if (response.ok) {
        const result = await response.json();
        window.location.assign(result.destination);
        return;
      } else {
        throw new Error('Publication failed');
      }
    } catch {
      showErrors({ form: 'We could not confirm publication. Your entries are still here. Try Publish report again.' });
    } finally {
      clearTimeout(timeout);
    }
    pending = false;
    button.removeAttribute('aria-disabled');
    button.textContent = 'Publish report';
    status.textContent = '';
  });

  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    pending = false;
    button.removeAttribute('aria-disabled');
    button.textContent = 'Publish report';
    status.textContent = '';
  });
})();

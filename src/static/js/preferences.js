// Apply display preferences before the first paint.
(function () {
  const root = document.documentElement;
  const choices = {
    theme: ['system', 'light', 'dark'],
    text: ['normal', 'large', 'extra-large'],
    contrast: ['system', 'high'],
    motion: ['system', 'reduce'],
    radius: ['10', '5', '25', '50']
  };
  const preferences = {};
  for (const key of Object.keys(choices)) {
    try {
      const saved = window.localStorage.getItem('petfinder.' + key);
      if (choices[key].includes(saved)) preferences[key] = saved;
    } catch {
      // Browser storage is optional.
    }
    preferences[key] ||= choices[key][0];
  }

  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const highContrast = window.matchMedia('(prefers-contrast: more)');
  function applyDisplay() {
    root.dataset.theme = preferences.theme === 'system'
      ? (dark.matches ? 'dark' : 'light') : preferences.theme;
    root.dataset.text = preferences.text;
    root.dataset.contrast = preferences.contrast === 'high' || highContrast.matches
      ? 'high' : 'normal';
    root.dataset.motion = preferences.motion;
  }
  applyDisplay();
  for (const media of [dark, highContrast]) {
    if (media.addEventListener) media.addEventListener('change', applyDisplay);
    else media.addListener(applyDisplay);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const controls = document.querySelectorAll('[data-preference]');
    const status = document.querySelector('[data-preference-status]');
    const reset = document.querySelector('[data-preference-reset]');
    if (reset) {
      reset.closest('[data-preference-actions]').hidden = false;
      reset.addEventListener('click', () => {
        let saved = true;
        for (const control of controls) {
          const key = control.dataset.preference;
          preferences[key] = choices[key][0];
          control.value = preferences[key];
          try {
            window.localStorage.removeItem('petfinder.' + key);
          } catch {
            saved = false;
          }
        }
        applyDisplay();
        status.textContent = saved ? 'Preferences reset.' : 'Preferences reset for this page.';
      });
    }
    for (const control of controls) {
      const key = control.dataset.preference;
      control.value = preferences[key];
      control.addEventListener('change', () => {
        preferences[key] = control.value;
        applyDisplay();
        try {
          window.localStorage.setItem('petfinder.' + key, control.value);
          status.textContent = 'Preference saved.';
        } catch {
          status.textContent = 'This browser blocked saving. The preference applies to this page.';
        }
      });
    }

    // A link to an existing search keeps the distance in its URL.
    const feedRadius = document.getElementById('radius');
    if (feedRadius && !window.location.search) feedRadius.value = preferences.radius;
  });
})();

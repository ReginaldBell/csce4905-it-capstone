(function () {
  const picker = document.querySelector('[data-location-picker]');
  if (!picker) return;

  const latitude = picker.querySelector('[name="latitude"]');
  const longitude = picker.querySelector('[name="longitude"]');
  const state = picker.querySelector('[data-location-state]');
  const status = picker.querySelector('[data-location-status]');
  const deviceButton = picker.querySelector('[data-device-location]');
  const centerButton = picker.querySelector('[data-map-center]');
  const mapElement = picker.querySelector('[data-location-map]');
  const mapStatus = picker.querySelector('[data-map-status]');
  const retry = picker.querySelector('[data-map-retry]');
  const details = picker.closest('details');
  let map;
  let marker;
  let tiles;
  let loading = false;
  let observer;

  function selectedPoint() {
    const lat = Number(latitude.value);
    const lng = Number(longitude.value);
    if (latitude.value && longitude.value && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return [lat, lng];
    }
    return null;
  }

  function markPoint(point) {
    if (!marker) marker = window.L.marker(point).addTo(map);
    marker.setLatLng(point);
  }

  function chooseLocation(lat, lng, message) {
    lng = ((lng + 180) % 360 + 360) % 360 - 180;
    latitude.value = lat.toFixed(6);
    longitude.value = lng.toFixed(6);
    status.textContent = message;
    if (state) {
      state.textContent = 'Location selected';
      state.dataset.selected = 'true';
    }
    if (map) markPoint([lat, lng]);
    picker.dispatchEvent(new Event('location-selected', { bubbles: true }));
  }

  function loadAsset(element) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(failure, 12000);
      function failure() {
        clearTimeout(timer);
        element.remove();
        reject(new Error('The map asset did not load'));
      }
      element.addEventListener('load', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      element.addEventListener('error', failure, { once: true });
      document.head.append(element);
    });
  }

  const mapBase = 'https://unpkg.com/leaflet@1.9.4/dist/';

  async function showMap() {
    if (loading || map) return;
    if (observer) observer.disconnect();
    loading = true;
    retry.hidden = true;
    mapStatus.hidden = false;
    mapStatus.textContent = 'Loading map…';
    try {
      const assets = [];
      if (!document.querySelector('link[data-leaflet]')) {
        const stylesheet = document.createElement('link');
        stylesheet.rel = 'stylesheet';
        stylesheet.href = mapBase + 'leaflet.css';
        stylesheet.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
        stylesheet.crossOrigin = 'anonymous';
        stylesheet.dataset.leaflet = '';
        assets.push(loadAsset(stylesheet));
      }
      if (!window.L) {
        const script = document.createElement('script');
        script.src = mapBase + 'leaflet.js';
        script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
        script.crossOrigin = 'anonymous';
        assets.push(loadAsset(script));
      }
      const loaded = await Promise.allSettled(assets);
      if (loaded.some(result => result.status === 'rejected') || !window.L) {
        throw new Error('The map did not load');
      }

      const point = selectedPoint();
      const reduceMotion = document.documentElement.dataset.motion === 'reduce'
        || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      map = window.L.map(mapElement, {
        scrollWheelZoom: false,
        zoomAnimation: !reduceMotion,
        fadeAnimation: !reduceMotion,
        markerZoomAnimation: !reduceMotion
      })
        .setView(point || [20, 0], point ? 13 : 2);
      tiles = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      });
      tiles.on('tileload', () => {
        retry.hidden = true;
        mapStatus.hidden = true;
        centerButton.disabled = false;
      });
      tiles.on('tileerror', () => {
        if (!centerButton.disabled) return;
        retry.hidden = false;
        mapStatus.hidden = false;
        mapStatus.textContent = 'The map could not load. Try again or use your device location.';
      });
      tiles.addTo(map);
      map.on('click', event => {
        if (!centerButton.disabled) {
          chooseLocation(event.latlng.lat, event.latlng.lng, 'Location selected on the map.');
        }
      });
      if (point) markPoint(point);
    } catch {
      mapStatus.textContent = 'The map could not load. Try again or use your device location.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  centerButton.addEventListener('click', () => {
    if (!map) return;
    const center = map.getCenter();
    chooseLocation(center.lat, center.lng, 'Map center selected.');
  });
  retry.querySelector('button').addEventListener('click', () => {
    if (tiles) {
      retry.hidden = true;
      mapStatus.textContent = 'Loading map…';
      tiles.redraw();
    } else {
      showMap();
    }
  });

  deviceButton.disabled = false;
  deviceButton.addEventListener('click', () => {
    if (!window.isSecureContext || !navigator.geolocation) {
      status.textContent = 'Device location needs HTTPS or localhost. You can choose an area on the map.';
      return;
    }
    deviceButton.disabled = true;
    status.textContent = 'Finding your location. Allow access if your browser asks.';
    navigator.geolocation.getCurrentPosition(position => {
      deviceButton.disabled = false;
      const { latitude: lat, longitude: lng } = position.coords;
      if (map) map.setView([lat, lng], 14, { animate: false });
      chooseLocation(lat, lng, 'Device location selected.');
    }, error => {
      deviceButton.disabled = false;
      if (error.code === 1) {
        status.textContent = 'Location permission was denied. Choose a spot on the map or allow device location in your browser.';
      } else if (error.code === 3) {
        status.textContent = 'Finding your location timed out. Try again or choose a spot on the map.';
      } else {
        status.textContent = 'Device location is unavailable. Choose a spot on the map.';
      }
    }, { timeout: 12000, maximumAge: 60000, enableHighAccuracy: false });
  });

  if (details) {
    details.addEventListener('toggle', () => {
      if (!details.open) return;
      if (map) map.invalidateSize({ animate: false });
      else showMap();
    });
    if (details.open) showMap();
  } else if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) showMap();
    }, { rootMargin: '160px' });
    observer.observe(mapElement);
  } else {
    showMap();
  }
})();

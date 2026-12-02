/**
 * Provider directory: map + list against data/providers.json.
 * The map is Google Maps. The key is read from maps-key.js, which is gitignored.
 *
 * Hybrid of the live site's search and the testing build's presentation:
 *   - live: place search (Google Places; ZIP and Nominatim only if the key is missing), provider-name
 *     suggestions, name matches beat guessed places, default list A–Z by provider first name,
 *     the whole network always on the map, lazy map load, keyboard-friendly suggestions.
 *   - testing: miles on every card, Call / Website actions, text filter that also reads
 *     address and specialties, and list scrolling that never moves the page.
 * Analytics are opt-in: set window.LIPODERMA_PROVIDER_ANALYTICS_ENDPOINT to send events,
 * so the testing site never writes into the live site's numbers.
 */

const DATA_URL = new URL('../data/providers.json?v=20261130t', import.meta.url).href;

let keyPromise;
function mapsKey() {
  if (!keyPromise) {
    keyPromise = import('./maps-key.js?v=20261201a')
      .then((mod) => String(mod.GOOGLE_MAPS_KEY || '').trim())
      .catch(() => '');
  }
  return keyPromise;
}

const ANALYTICS_ENDPOINT = window.LIPODERMA_PROVIDER_ANALYTICS_ENDPOINT || '';

let mapsPromise = null;
async function loadGoogleMaps() {
  if (window.google?.maps?.Map) return window.google.maps;
  const key = await mapsKey();
  if (!key) throw new Error('google-maps');
  if (mapsPromise) return mapsPromise;
  mapsPromise = new Promise((resolve, reject) => {
    const cb = `__lipodermaMaps_${Date.now()}`;
    window[cb] = () => {
      delete window[cb];
      if (window.google?.maps?.Map) resolve(window.google.maps);
      else reject(new Error('google-maps'));
    };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&callback=${cb}`;
    s.async = true;
    s.onerror = () => {
      delete window[cb];
      reject(new Error('google-maps'));
    };
    document.head.appendChild(s);
  });
  return mapsPromise;
}

// HTML pin so the teardrop in glass.css stays the marker. Google's default pin does not.
function Pin(maps, position, onClick, label = '', id = '') {
  this.position = new maps.LatLng(position.lat, position.lng);
  this.onClick = onClick;
  this.label = label;
  this.id = id;
  this.visible = true;
  this.active = false;
  this.div = null;
  maps.OverlayView.call(this);
}
function installPin(maps) {
  Pin.prototype = Object.create(maps.OverlayView.prototype);
  Pin.prototype.constructor = Pin;
  Pin.prototype.onAdd = function onAdd() {
    const div = document.createElement('button');
    div.type = 'button';
    div.className = 'ld-marker';
    if (this.id) div.dataset.id = this.id;
    if (this.label) {
      div.title = this.label;
      div.setAttribute('aria-label', this.label);
    }
    div.style.position = 'absolute';
    div.style.cursor = 'pointer';
    div.style.display = this.visible ? '' : 'none';
    if (this.active) {
      div.classList.add('is-active');
      div.style.zIndex = '2';
    }
    div.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onClick();
    });
    this.div = div;
    this.getPanes().overlayMouseTarget.appendChild(div);
  };
  Pin.prototype.draw = function draw() {
    const projection = this.getProjection();
    if (!projection || !this.div) return;
    const point = projection.fromLatLngToDivPixel(this.position);
    if (!point) return;
    const n = this.stack || 1;
    const i = this.stackIndex || 0;
    const radius = n > 1 ? 16 : 0;
    const angle = n > 1 ? (2 * Math.PI * i) / n : 0;
    this.div.style.left = `${point.x + Math.cos(angle) * radius}px`;
    this.div.style.top = `${point.y - 24 + Math.sin(angle) * radius}px`;
  };
  Pin.prototype.onRemove = function onRemove() {
    this.div?.remove();
    this.div = null;
  };
  Pin.prototype.setActive = function setActive(on) {
    this.active = Boolean(on);
    if (!this.div) return;
    this.div.classList.toggle('is-active', this.active);
    this.div.style.zIndex = this.active ? '2' : '1';
  };
  Pin.prototype.setVisible = function setVisible(on) {
    this.visible = Boolean(on);
    if (!this.div) return;
    this.div.style.display = this.visible ? '' : 'none';
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function providerLabel(p) {
  return [p.doctor, p.practice].filter(Boolean).join(' · ');
}

function trackProviderClick(eventName, p) {
  if (!ANALYTICS_ENDPOINT || !p?.id) return;
  fetch(ANALYTICS_ENDPOINT, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    keepalive: true,
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({
      events: [{
        event_name: eventName,
        provider_id: p.id,
        provider_label: providerLabel(p),
        page_path: window.location.pathname || '/',
      }],
    }),
  }).catch(() => {});
}

function distanceMi(a, b) {
  if (!a || !b) return Infinity;
  const R = 3958.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function tokensMatch(fields, normalized) {
  if (!normalized) return true;
  const hay = fields.filter(Boolean).join(' ').toLowerCase();
  return normalized.split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

// Free-text filter: name, practice, place, address, ZIP, specialties.
function matchesQuery(p, normalized) {
  return tokensMatch(
    [p.doctor, p.practice, p.city, p.state, p.address, p.zip, ...(p.specialties || [])],
    normalized,
  );
}

// Name search: doctor or practice only. Places are handled by place search.
function matchesName(p, normalized) {
  return Boolean(normalized) && tokensMatch([p.doctor, p.practice], normalized);
}

function parseDoctorName(doctor) {
  const parts = String(doctor || '').replace(/\b(dr|md|do|facs|np|pa)\b\.?,?/gi, '').trim().split(/\s+/).filter(Boolean);
  const first = parts[0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1] : '';
  return { first, last, full: parts.join(' ') };
}

function practiceKey(p) {
  return String(p?.practice || p?.doctor || '').trim().replace(/^the\s+/i, '');
}

/** Default directory order: first name, then last name, then practice. */
function byFirstName(a, b) {
  const da = parseDoctorName(a.doctor);
  const db = parseDoctorName(b.doctor);
  let diff = da.first.localeCompare(db.first, undefined, { sensitivity: 'base' });
  if (diff !== 0) return diff;
  diff = da.last.localeCompare(db.last, undefined, { sensitivity: 'base' });
  if (diff !== 0) return diff;
  return practiceKey(a).localeCompare(practiceKey(b), undefined, { sensitivity: 'base' });
}

/** Search order: stronger text matches first, then default name order. */
function matchRelevance(p, q) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return 0;
  const tokens = query.split(/\s+/).filter(Boolean);
  const { first, last, full } = parseDoctorName(p.doctor);
  const doctor = full.toLowerCase();
  const practice = practiceKey(p).toLowerCase();
  const firstL = first.toLowerCase();
  const lastL = last.toLowerCase();
  let score = 0;

  if (tokens.length === 1) {
    const t = tokens[0];
    if (firstL === t) score += 1000;
    else if (firstL.startsWith(t)) score += 850;
    else if (lastL === t) score += 750;
    else if (lastL.startsWith(t)) score += 650;
    else if (doctor.startsWith(t)) score += 500;
    else if (practice.startsWith(t)) score += 450;
  }

  tokens.forEach((t) => {
    if (firstL.includes(t)) score += 80;
    if (lastL.includes(t)) score += 60;
    if (doctor.includes(t)) score += 40;
    if (practice.includes(t)) score += 35;
    const city = String(p.city || '').toLowerCase();
    const state = String(p.state || '').toLowerCase();
    const zip = String(p.zip || '').toLowerCase();
    if (city.includes(t)) score += 30;
    if (state === t || state.includes(t)) score += 25;
    if (zip.startsWith(t)) score += 20;
    (p.specialties || []).forEach((s) => {
      if (String(s).toLowerCase().includes(t)) score += 10;
    });
    const doctorIdx = doctor.indexOf(t);
    if (doctorIdx >= 0) score += Math.max(0, 15 - doctorIdx);
    const practiceIdx = practice.indexOf(t);
    if (practiceIdx >= 0) score += Math.max(0, 12 - practiceIdx);
  });

  return score;
}

function byRelevance(q) {
  const query = String(q || '').trim().toLowerCase();
  return (a, b) => {
    const diff = matchRelevance(b, query) - matchRelevance(a, query);
    if (diff !== 0) return diff;
    return byFirstName(a, b);
  };
}

function websiteLabel() {
  return 'Website';
}

export async function initProviders() {
  const mapEl = document.getElementById('provider-map');
  const listEl = document.getElementById('provider-list');
  const searchEl = document.querySelector('[data-provider-search]');
  const locateBtn = document.querySelector('[data-provider-locate]');
  const statusEl = document.querySelector('[data-provider-status]');
  const suggestEl = document.querySelector('[data-provider-suggest]');
  if (!mapEl || !listEl) return;

  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };
  setStatus('Loading providers…');

  let providers = [];
  try {
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error(String(res.status));
    const json = await res.json();
    const all = Array.isArray(json) ? json : (json.providers || []);
    providers = all.filter((p) => p.verified !== false && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  } catch {
    listEl.innerHTML = '<p class="provider-empty">Provider list unavailable right now.</p>';
    setStatus('');
    return;
  }

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = {
    query: searchEl?.value || '',
    active: null,
    userLocation: null,      // from "Use my location"
    selectedOrigin: null,    // a place picked from the suggestions
    places: [],              // place suggestions for the current query
    placeStatus: 'idle',     // idle | loading | ready | empty
    reach: 'near',           // near (100 mi) | state | all — widened only on request
    locationStatus: 'idle',  // idle | loading | ready | blocked
    picked: false,           // a provider was picked from the suggestions
    cursor: -1,              // keyboard position in the suggestion list
  };

  let map = null;
  let mapWanted = false;
  let markers = new Map();
  let geoTimer = 0;
  let geoAbort = null;
  let placesLib = null;
  let placesFailed = false;
  let renderTimer = 0;

  /* ── derived state ───────────────────────────────────────── */
  const normalizedQuery = () => state.query.trim().toLowerCase();

  function queryIsName() {
    const q = normalizedQuery();
    return q.length >= 2 && providers.some((p) => matchesName(p, q));
  }

  function sortOrigin() {
    return state.selectedOrigin || state.userLocation || null;
  }

  function placeFieldMatches(q) {
    if (!q || q.length < 2 || /^\d{5}$/.test(q)) return null;
    const abbr = stateQuery(q, { abbreviations: false });
    if (abbr) return providers.filter((p) => p.state === abbr);
    return providers.filter((p) => tokensMatch([p.city, p.address, p.zip], q));
  }

  function nameMatches(q) {
    if (!q || q.length < 2) return [];
    return providers.filter((p) => matchesName(p, q));
  }

  function placeScore(origin) {
    if (origin.scope === 'state' && origin.state) {
      return 1000 + providers.filter((p) => p.state === origin.state).length;
    }
    let near = 0;
    let inState = 0;
    providers.forEach((p) => {
      if (origin.state && p.state === origin.state) inState += 1;
      if (distanceMi(origin, p) <= RADIUS_MI) near += 1;
    });
    return near * 100 + inState;
  }

  const RADIUS_MI = 100;
  const NEAREST_CAP = 8;

  function rankedFrom(origin) {
    return providers
      .map((p) => ({ p, d: distanceMi(origin, p) }))
      .sort((a, b) => a.d - b.d);
  }

  function showingPlace(origin) {
    const q = normalizedQuery();
    const local = placeFieldMatches(q);
    if (local && local.length) return false;
    return Boolean(origin) && (q.length >= 2 || Boolean(state.userLocation));
  }

  function visibleProviders(origin) {
    const q = normalizedQuery();
    const local = placeFieldMatches(q);
    if (local && local.length) {
      return local.slice().sort(byRelevance(q)).map((p) => ({ p, d: Infinity }));
    }
    if (showingPlace(origin)) {
      const ranked = rankedFrom(origin);
      const inState = origin.state
        ? ranked.filter(({ p }) => p.state === origin.state)
        : [];
      if (origin.scope === 'state' && origin.state) return inState;
      if (state.reach === 'all') return ranked.slice(0, NEAREST_CAP);
      if (state.reach === 'state' && origin.state) return inState;
      return ranked.filter(({ d }) => d <= RADIUS_MI);
    }
    // A name fills the list only when the letters are not a place.
    if (q.length >= 2 && state.placeStatus !== 'loading') {
      const names = nameMatches(q);
      if (names.length) return names.slice().sort(byRelevance(q)).map((p) => ({ p, d: Infinity }));
    }
    if (!q) return providers.slice().sort(byFirstName).map((p) => ({ p, d: Infinity }));
    return [];
  }

  function widenOffer(origin, rows) {
    if (!showingPlace(origin) || origin.scope === 'state' || state.reach === 'all') return null;
    const shown = new Set(rows.map(({ p }) => p.id));
    if (state.reach === 'near' && origin.state) {
      const rest = providers.filter((p) => p.state === origin.state && !shown.has(p.id));
      if (rest.length) {
        return {
          reach: 'state',
          label: `Show the rest of ${STATE_NAMES[origin.state] || origin.state} (${rest.length})`,
        };
      }
    }
    if (!rows.length) {
      const farther = providers.filter((p) => !shown.has(p.id)).length;
      if (farther) return { reach: 'all', label: `Show the nearest providers` };
    }
    return null;
  }

  function statusText(origin) {
    let text = '';
    const q = normalizedQuery();
    const abbr = stateQuery(q, { abbreviations: false });
    const local = placeFieldMatches(q);
    if (local && local.length && abbr) text = `Providers in ${STATE_NAMES[abbr]}.`;
    else if (local && local.length) text = `Showing providers matching “${state.query.trim()}”.`;
    else if (q.length >= 2 && state.placeStatus !== 'loading' && nameMatches(q).length && !showingPlace(origin)) text = `Showing providers matching “${state.query.trim()}”.`;
    else if (showingPlace(origin) && origin.scope === 'state' && origin.state) text = `Providers in ${STATE_NAMES[origin.state] || origin.label}.`;
    else if (showingPlace(origin) && state.reach === 'state' && origin.state) text = `Providers in ${STATE_NAMES[origin.state] || origin.state}, nearest to ${origin.label} first.`;
    else if (showingPlace(origin) && state.reach === 'all') text = `Nearest providers to ${origin.label || 'you'}.`;
    else if (showingPlace(origin)) text = `Providers within ${RADIUS_MI} miles of ${origin.label || 'you'}.`;
    else if (state.placeStatus === 'loading') text = 'Looking for matching locations.';
    else if (state.placeStatus === 'empty' && q.length >= 2) text = 'No matching place found.';
    if (state.locationStatus === 'blocked') {
      text += `${text ? ' ' : ''}Location access is off. Search still works by name, city, state, or ZIP.`;
    }
    return text;
  }

  /* ── map ─────────────────────────────────────────────────── */
  let visibleMarkerIds = null;

  function refreshMarkers(visibleIds = visibleMarkerIds) {
    visibleMarkerIds = visibleIds;
    if (!map) return;
    markers.forEach((pin, id) => {
      pin.setActive(id === state.active);
      pin.setVisible(!visibleIds || visibleIds.has(id));
    });
  }

  function refreshMapSize() {
    if (!map) return;
    map.invalidateSize({ animate: false });
  }

  function scheduleMapRefresh() {
    refreshMapSize();
    [200, 700, 1200].forEach((ms) => window.setTimeout(refreshMapSize, ms));
  }

  async function initMap() {
    if (map) return;
    if (!(await mapsKey())) {
      mapEl.innerHTML = '<p class="provider-map-note">Map unavailable. The list is still current.</p>';
      map = { flyTo() {}, getZoom() { return 4; }, invalidateSize() {}, fitTo() {} };
      return;
    }
    try {
      const maps = await loadGoogleMaps();
      for (let i = 0; i < 40 && !(mapEl.offsetWidth && mapEl.offsetHeight); i++) {
        await new Promise((r) => requestAnimationFrame(r));
      }
      if (map) return;
      installPin(maps);
      const gmap = new maps.Map(mapEl, {
        center: { lat: 39.5, lng: -98.35 },
        zoom: 4,
        gestureHandling: 'cooperative',
        zoomControl: false,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        styles: [
          { featureType: 'poi', stylers: [{ visibility: 'off' }] },
          { featureType: 'transit', stylers: [{ visibility: 'off' }] },
          { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#d5e3f2' }] },
          { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#f3efe8' }] },
          { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
          { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'off' }] },
          { featureType: 'administrative', elementType: 'labels.text.fill', stylers: [{ color: '#002b63' }] },
        ],
      });
      const zoom = document.createElement('div');
      zoom.className = 'map-zoom';
      zoom.innerHTML = '<button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button>';
      zoom.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button) return;
        const current = gmap.getZoom() ?? 4;
        gmap.setZoom(button.dataset.zoom === 'in' ? current + 1 : current - 1);
      });
      gmap.controls[maps.ControlPosition.RIGHT_TOP].push(zoom);
      map = {
        flyTo(pair, zoomLevel) {
          gmap.panTo({ lat: pair[0], lng: pair[1] });
          gmap.setZoom(zoomLevel);
        },
        getZoom() { return gmap.getZoom() ?? 4; },
        invalidateSize() { maps.event.trigger(gmap, 'resize'); },
        fitTo(points) {
          const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
          if (!pts.length) return;
          if (pts.length === 1) {
            gmap.setCenter(pts[0]);
            gmap.setZoom(11);
            return;
          }
          const bounds = new maps.LatLngBounds();
          pts.forEach((p) => bounds.extend(p));
          gmap.fitBounds(bounds, 64);
        },
      };

      const stacks = new Map();
      providers.forEach((p) => {
        const key = `${Number(p.lat).toFixed(3)},${Number(p.lng).toFixed(3)}`;
        if (!stacks.has(key)) stacks.set(key, []);
        stacks.get(key).push(p);
      });
      const bounds = new maps.LatLngBounds();
      providers.forEach((p) => {
        const key = `${Number(p.lat).toFixed(3)},${Number(p.lng).toFixed(3)}`;
        const group = stacks.get(key);
        const label = [p.doctor || p.practice, p.practice && p.doctor ? p.practice : '', [p.city, p.state].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
        const pin = new Pin(maps, { lat: p.lat, lng: p.lng }, () => {
          const person = providers.find((item) => item.id === pin.id);
          if (!person) return;
          trackProviderClick('provider_map_marker_select', person);
          focusProvider(person, { fly: false });
        }, label, p.id);
        pin.stack = group.length;
        pin.stackIndex = group.indexOf(p);
        pin.setMap(gmap);
        markers.set(p.id, pin);
        bounds.extend(pin.position);
      });
      refreshMarkers(visibleMarkerIds);
      const shown = visibleMarkerIds
        ? providers.filter((item) => visibleMarkerIds.has(item.id))
        : providers;
      if (shown.length) {
        const visibleBounds = new maps.LatLngBounds();
        shown.forEach((item) => visibleBounds.extend({ lat: item.lat, lng: item.lng }));
        gmap.fitBounds(visibleBounds, 48);
      } else if (providers.length) {
        gmap.fitBounds(bounds, 48);
      }

      window.addEventListener('resize', refreshMapSize);
      window.addEventListener('orientationchange', refreshMapSize);
      scheduleMapRefresh();
    } catch {
      mapEl.innerHTML = '<p class="provider-map-note">Map unavailable. The list is still current.</p>';
      map = { flyTo() {}, getZoom() { return 4; }, invalidateSize() {}, fitTo() {} };
      setStatus('Map unavailable. The list is still current.');
    }
  }

  function wantMap() {
    if (mapWanted) { scheduleMapRefresh(); return; }
    mapWanted = true;
    initMap();
  }

  // Warm the Maps script when idle; build the map when the section is near the viewport.
  const warm = () => { mapsKey().then((key) => { if (key) loadGoogleMaps().catch(() => {}); }); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 3000 });
  else window.setTimeout(warm, 1500);
  new IntersectionObserver(
    ([entry]) => { if (entry.isIntersecting) wantMap(); },
    { threshold: 0.05, rootMargin: '300px 0px 400px 0px' },
  ).observe(mapEl);
  window.addEventListener('lipoderma:providers-target', wantMap);
  if (window.location.hash === '#providers') wantMap();

  /* ── list ────────────────────────────────────────────────── */
  // Scroll only the list. scrollIntoView would also scroll the page.
  function revealInList(el) {
    if (!el) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    let next = listEl.scrollTop;
    if (top < next) next = top;
    else if (bottom > next + listEl.clientHeight) next = bottom - listEl.clientHeight;
    if (next !== listEl.scrollTop) listEl.scrollTo({ top: next, behavior: REDUCED ? 'auto' : 'smooth' });
  }

  function itemEl(id) {
    return listEl.querySelector(`.provider-item[data-id="${CSS.escape(id)}"]`);
  }

  function setActive(p) {
    state.active = p ? p.id : null;
    listEl.querySelectorAll('.provider-item').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.id === state.active);
    });
    refreshMarkers();
  }

  function focusProvider(p, { fly = true } = {}) {
    if (p && !itemEl(p.id)) {
      state.picked = true;
      state.selectedOrigin = null;
      state.reach = 'all';
      state.query = p.doctor || p.practice || '';
      if (searchEl) searchEl.value = state.query;
      renderList({ resetScroll: false });
    }
    setActive(p);
    if (map && fly) map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 9), { duration: 0.8 });
    revealInList(itemEl(p.id));
  }

  function renderList({ resetScroll = false } = {}) {
    const origin = sortOrigin();
    const rows = visibleProviders(origin);
    const filtering = Boolean(state.query.trim() || state.selectedOrigin || state.picked);
    refreshMarkers(filtering ? new Set(rows.map(({ p }) => p.id)) : null);

    const offer = widenOffer(origin, rows);
    const widen = offer
      ? `<button type="button" class="provider-widen" data-provider-reach="${offer.reach}">${escapeHtml(offer.label)}</button>`
      : '';
    const q = state.query.trim();
    const waiting = q.length >= 2 && !rows.length && state.placeStatus === 'loading';
    const empty = waiting
      ? `<p class="provider-empty">Finding providers near ${escapeHtml(q)}…</p>`
      : origin && state.reach === 'near'
        ? `<p class="provider-empty">No providers within ${RADIUS_MI} miles.</p>`
        : '<p class="provider-empty">No providers match that search. Try a state, city, ZIP, or a provider name.</p>';
    listEl.innerHTML = (rows.length ? rows.map(({ p, d }) => `
      <article class="provider-item${p.id === state.active ? ' is-active' : ''}" data-id="${escapeHtml(p.id)}">
        <button type="button" class="p-main">
          <span class="p-name">${escapeHtml(p.doctor || p.practice)}</span>
          <span class="p-place">${escapeHtml(p.practice || '')}</span>
          <span class="p-where">${escapeHtml([p.city, p.state].filter(Boolean).join(' · '))}${
            Number.isFinite(d) ? ` · ${d.toFixed(0)} mi` : ''
          }</span>
          ${p.phone ? `<span class="p-phone">${escapeHtml(p.phone)}</span>` : ''}
        </button>
        <span class="p-actions">
          ${p.phone ? `<a class="p-btn" data-track="provider_phone_click" href="tel:${escapeHtml(p.phone.replace(/[^\d+]/g, ''))}">Call</a>` : ''}
          ${p.website ? `<a class="p-btn" data-track="provider_website_click" href="${escapeHtml(p.website)}" target="_blank" rel="noopener">${websiteLabel(p.website)}</a>` : ''}
        </span>
      </article>
    `).join('') : empty) + widen;

    if (resetScroll) listEl.scrollTop = 0;
    setStatus(statusText(origin) || `${rows.length} provider${rows.length === 1 ? '' : 's'}`);
    if (filtering && rows.length && map?.fitTo) {
      const points = rows.map(({ p }) => ({ lat: p.lat, lng: p.lng }));
      if (origin && Number.isFinite(origin.lat)) points.push({ lat: origin.lat, lng: origin.lng });
      map.fitTo(points);
    }

    if (locateBtn) {
      locateBtn.textContent = state.locationStatus === 'loading' ? 'Locating…'
        : state.locationStatus === 'ready' ? 'Nearest first'
        : 'Use my location';
    }
  }

  /* ── suggestions ─────────────────────────────────────────── */
  function searchIsCommitted() {
    return state.picked || (state.selectedOrigin && state.selectedOrigin.label === state.query.trim());
  }

  function providerSuggestions() {
    const q = normalizedQuery();
    if (q.length < 2 || searchIsCommitted()) return [];
    return providers.filter((p) => matchesName(p, q))
      .sort(byRelevance(q))
      .slice(0, 5);
  }

  function suggestionItems() {
    if (searchIsCommitted()) return [];
    const provs = providerSuggestions().map((p) => ({ kind: 'provider', p }));
    const places = state.places.map((s) => ({ kind: 'place', s }));
    return [...places, ...provs];
  }

  function renderSuggestions() {
    if (!suggestEl) return;
    const items = suggestionItems();
    if (!items.length) {
      suggestEl.hidden = true;
      suggestEl.innerHTML = '';
      searchEl?.setAttribute('aria-expanded', 'false');
      return;
    }
    state.cursor = Math.min(state.cursor, items.length - 1);
    const provs = items.filter((i) => i.kind === 'provider');
    const places = items.filter((i) => i.kind === 'place');
    let index = 0;
    const row = (item) => {
      const i = index++;
      const preview = state.cursor < 0 && item.kind === 'place' && item.s.id === state.selectedOrigin?.id;
      const on = i === state.cursor || preview ? ' is-cursor' : '';
      if (item.kind === 'provider') {
        const { p } = item;
        return `<button type="button" role="option" class="provider-suggest-item${on}" data-i="${i}" data-pick-provider="${escapeHtml(p.id)}">
          <span>${escapeHtml(p.doctor || p.practice)}</span>
          <small>${escapeHtml([p.practice, [p.city, p.state].filter(Boolean).join(', ')].filter(Boolean).join(' · '))}</small>
        </button>`;
      }
      return `<button type="button" role="option" class="provider-suggest-item${on}" data-i="${i}" data-pick-place="${escapeHtml(item.s.id)}">
        <span>${escapeHtml(item.s.label)}</span>
      </button>`;
    };
    suggestEl.innerHTML = `
      ${places.length ? `<p class="provider-suggest-head">Locations</p>${places.map(row).join('')}` : ''}
      ${provs.length ? `<p class="provider-suggest-head">Providers</p>${provs.map(row).join('')}` : ''}
    `;
    suggestEl.hidden = false;
    searchEl?.setAttribute('aria-expanded', 'true');
  }

  function pickProvider(p) {
    state.picked = true;
    state.selectedOrigin = null;
    state.userLocation = null;
    state.locationStatus = 'idle';
    state.query = p.doctor || p.practice || '';
    if (searchEl) searchEl.value = state.query;
    state.places = [];
    state.placeStatus = 'idle';
    state.cursor = -1;
    window.clearTimeout(geoTimer);
    geoAbort?.abort();
    renderSuggestions();
    renderList({ resetScroll: true });
    trackProviderClick('provider_card_select', p);
    focusProvider(p);
  }

  async function pickPlace(s) {
    if (!Number.isFinite(s.lat) && s.placeId) {
      try {
        const located = await locateGooglePlace(s);
        if (located) Object.assign(s, located);
      } catch { /* leave the suggestion unpicked */ }
    }
    if (!Number.isFinite(s.lat)) return;
    state.picked = false;
    state.reach = 'near';
    state.query = s.label;
    if (searchEl) searchEl.value = s.label;
    state.selectedOrigin = s;
    state.userLocation = null;
    state.locationStatus = 'idle';
    state.places = [];
    state.placeStatus = 'idle';
    state.cursor = -1;
    renderSuggestions();
    renderList({ resetScroll: true });
    if (map) map.flyTo([s.lat, s.lng], s.zoom || 8, { duration: 0.8 });
  }

  function pickAt(i) {
    const item = suggestionItems()[i];
    if (!item) return false;
    if (item.kind === 'provider') pickProvider(item.p); else pickPlace(item.s);
    return true;
  }

  /* ── place search (ZIP + city/state) ─────────────────────── */
  const STATE_ABBR = {
    Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO',
    Connecticut: 'CT', Delaware: 'DE', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID',
    Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA',
    Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
    Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV',
    'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY',
    'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR',
    Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD',
    Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA',
    'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY', 'District of Columbia': 'DC',
  };
  const STATE_NAMES = Object.fromEntries(Object.entries(STATE_ABBR).map(([name, abbr]) => [abbr, name]));

  function stateCode(name) {
    if (!name) return '';
    const trimmed = String(name).trim();
    if (STATE_ABBR[trimmed]) return STATE_ABBR[trimmed];
    const upper = trimmed.toUpperCase();
    return STATE_NAMES[upper] ? upper : '';
  }

  function stateQuery(q, { abbreviations = true } = {}) {
    if (!q) return '';
    if (abbreviations && q.length === 2 && STATE_NAMES[q.toUpperCase()]) return q.toUpperCase();
    if (q.length < 4) return '';
    const hits = Object.entries(STATE_ABBR).filter(([name]) => name.toLowerCase().startsWith(q));
    return hits.length === 1 ? hits[0][1] : '';
  }

  function placeLabel(place) {
    const address = place.address || {};
    const kind = place.addresstype || place.type;
    if (kind === 'state' && address.state) return address.state;
    const city = address.city || address.town || address.village || address.hamlet || address.municipality;
    const state = stateCode(address.state) || address.state;
    if (city && state) return `${city}, ${state}`;
    if (address.county && state) return `${address.county}, ${state}`;
    if (state) return state;
    return place.display_name.split(',').slice(0, 2).join(',').trim();
  }

  function applyPlacePreview(places) {
    const local = placeFieldMatches(normalizedQuery());
    if (local && local.length) {
      state.selectedOrigin = null;
      return;
    }
    const best = places[0];
    if (!best || !Number.isFinite(best.lat)) {
      state.selectedOrigin = null;
      return;
    }
    const changed = state.selectedOrigin?.id !== best.id;
    state.selectedOrigin = best;
    state.userLocation = null;
    state.locationStatus = 'idle';
    state.reach = 'near';
    if (changed && map) map.flyTo([best.lat, best.lng], best.zoom || 8, { duration: 0.8 });
  }

  function placeText(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.text || String(value);
  }

  async function googlePlaces() {
    if (placesLib) return placesLib;
    const maps = await loadGoogleMaps();
    placesLib = await maps.importLibrary('places');
    return placesLib;
  }

  function labelFromPrediction(prediction) {
    const types = prediction.types || [];
    const main = placeText(prediction.mainText);
    const secondary = placeText(prediction.secondaryText);
    const isState = types.includes('administrative_area_level_1') && !types.includes('locality');
    if (isState) return main || placeText(prediction.text).replace(/, USA$/i, '');
    const state = (secondary.match(/\b([A-Z]{2})\b/) || [])[1] || '';
    if (main && state) return `${main}, ${state}`;
    return placeText(prediction.text).replace(/, USA$/i, '');
  }

  async function locateGooglePlace(item) {
    const { Place } = await googlePlaces();
    const place = new Place({ id: item.placeId });
    await place.fetchFields({ fields: ['location', 'addressComponents', 'types'] });
    const loc = place.location;
    if (!loc) return null;
    const comps = place.addressComponents || [];
    const part = (type) => comps.find((c) => (c.types || []).includes(type));
    const state = part('administrative_area_level_1')?.shortText || item.state || '';
    const city = part('locality')?.longText || part('postal_town')?.longText || '';
    const zip = part('postal_code')?.longText || '';
    const types = place.types || [];
    const isState = types.includes('administrative_area_level_1') && !city;
    return {
      lat: typeof loc.lat === 'function' ? loc.lat() : loc.lat,
      lng: typeof loc.lng === 'function' ? loc.lng() : loc.lng,
      state,
      scope: isState ? 'state' : 'place',
      zoom: isState ? 6 : (zip && !city ? 10 : 8),
      label: isState
        ? (STATE_NAMES[state] || item.label)
        : (city && state ? `${city}, ${state}${zip ? ` ${zip}` : ''}` : item.label),
    };
  }

  async function googlePlaceSuggestions(raw) {
    const { AutocompleteSuggestion } = await googlePlaces();
    const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: raw,
      includedRegionCodes: ['us'],
      includedPrimaryTypes: ['locality', 'administrative_area_level_1', 'postal_code'],
      language: 'en-US',
      region: 'us',
    });
    const found = suggestions.map((s) => s.placePrediction).filter(Boolean).slice(0, 5).map((prediction) => {
      const types = prediction.types || [];
      const isState = types.includes('administrative_area_level_1') && !types.includes('locality');
      const secondary = placeText(prediction.secondaryText);
      return {
        id: `google-${prediction.placeId}`,
        placeId: prediction.placeId,
        label: labelFromPrediction(prediction),
        lat: NaN,
        lng: NaN,
        zoom: isState ? 6 : (types.includes('postal_code') ? 10 : 8),
        scope: isState ? 'state' : 'place',
        state: isState ? stateCode(placeText(prediction.mainText)) : ((secondary.match(/\b([A-Z]{2})\b/) || [])[1] || ''),
      };
    }).filter((place) => place.label);
    if (found[0]) {
      const located = await locateGooglePlace(found[0]);
      if (located) Object.assign(found[0], located);
    }
    return found;
  }

  // Cities already in the directory, so a prefix like "new" can offer New York
  // before an outside gazetteer returns a hamlet with that exact name.
  function directoryPlaces(raw) {
    const q = raw.trim().toLowerCase();
    const out = [];
    const abbr = stateQuery(q);
    if (abbr) {
      const same = providers.filter((p) => p.state === abbr);
      if (same.length) {
        out.push({
          id: `dir-state-${abbr}`,
          lat: same.reduce((sum, p) => sum + p.lat, 0) / same.length,
          lng: same.reduce((sum, p) => sum + p.lng, 0) / same.length,
          zoom: 6,
          scope: 'state',
          state: abbr,
          label: STATE_NAMES[abbr] || abbr,
        });
      }
    }
    const seen = new Set();
    providers.forEach((p) => {
      const city = String(p.city || '').trim();
      const label = `${city}, ${p.state}`;
      if (city.length < 3 || !city.toLowerCase().startsWith(q) || seen.has(label)) return;
      seen.add(label);
      const same = providers.filter((x) => x.city === p.city && x.state === p.state);
      out.push({
        id: `dir-${label}`,
        lat: same.reduce((sum, x) => sum + x.lat, 0) / same.length,
        lng: same.reduce((sum, x) => sum + x.lng, 0) / same.length,
        zoom: 8,
        scope: 'place',
        state: p.state,
        label,
      });
    });
    return out;
  }

  async function nominatimPlaces(raw, signal) {
    const found = directoryPlaces(raw);
    const zip = raw.match(/\b\d{5}\b/)?.[0];
    if (zip) {
      const zr = await fetch(`https://api.zippopotam.us/us/${zip}`, { signal });
      if (zr.ok) {
        const place = (await zr.json()).places?.[0];
        if (place) {
          found.unshift({
            id: `zip-${zip}`,
            lat: Number(place.latitude),
            lng: Number(place.longitude),
            zoom: 10,
            scope: 'place',
            state: place['state abbreviation'],
            label: `${place['place name']}, ${place['state abbreviation']} ${zip}`,
          });
        }
      }
    }
    const nr = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=us&limit=8&q=${encodeURIComponent(raw)}`,
      { signal, headers: { 'Accept-Language': 'en' } },
    );
    if (nr.ok) {
      const places = (await nr.json()).slice().sort((a, b) => (b.importance || 0) - (a.importance || 0));
      const kindOf = (place) => place.addresstype || place.type || '';
      const states = places.filter((place) => kindOf(place) === 'state');
      const cities = places.filter((place) => (
        ['city', 'town', 'village', 'municipality', 'postcode'].includes(kindOf(place))
      ));
      const pool = stateQuery(raw.toLowerCase()) && states.length ? states : cities;
      pool.forEach((place) => {
        const label = placeLabel(place);
        if (!label || found.some((item) => item.label === label)) return;
        const scope = kindOf(place) === 'state' ? 'state' : 'place';
        found.push({
          id: `place-${place.place_id}`,
          lat: Number(place.lat),
          lng: Number(place.lon),
          zoom: scope === 'state' ? 6 : (kindOf(place) === 'postcode' ? 10 : 8),
          scope,
          state: stateCode(place.address?.state),
          label,
        });
      });
    }
    return found.filter((place) => placeScore(place) > 0).slice(0, 5);
  }

  function scheduleGeocode(raw, commitPlace = false) {
    window.clearTimeout(geoTimer);
    geoAbort?.abort();
    if (state.selectedOrigin?.label === raw) return;
    if (raw.length < 2) {
      state.places = [];
      state.placeStatus = 'idle';
      renderSuggestions();
      return;
    }
    geoAbort = new AbortController();
    const { signal } = geoAbort;
    geoTimer = window.setTimeout(async () => {
      state.placeStatus = 'loading';
      try {
        let found = null;
        if (!placesFailed && await mapsKey()) {
          try {
            found = await googlePlaceSuggestions(raw);
          } catch (err) {
            if (signal.aborted) return;
            placesFailed = true;
            found = null;
          }
        }
        if (signal.aborted) return;
        if (!found) found = await nominatimPlaces(raw, signal);
        if (signal.aborted) return;
        state.places = found.slice(0, 5);
        state.placeStatus = state.places.length ? 'ready' : 'empty';
        if (commitPlace && state.places[0]) {
          pickPlace(state.places[0]);
          return;
        }
        applyPlacePreview(state.places);
      } catch {
        if (signal.aborted) return;
        state.places = [];
        state.placeStatus = 'empty';
        applyPlacePreview([]);
      }
      renderSuggestions();
      renderList({ resetScroll: true });
    }, 250);
  }

  /* ── events ──────────────────────────────────────────────── */
  listEl.addEventListener('click', (e) => {
    const widen = e.target.closest('[data-provider-reach]');
    if (widen) {
      state.reach = widen.dataset.providerReach;
      renderList();
      return;
    }
    const link = e.target.closest('a[data-track]');
    const item = e.target.closest('.provider-item');
    const p = item && providers.find((x) => x.id === item.dataset.id);
    if (link) { if (p) trackProviderClick(link.dataset.track, p); return; }
    if (e.target.closest('a')) return;
    if (p) { trackProviderClick('provider_card_select', p); focusProvider(p); }
  });

  searchEl?.addEventListener('input', () => {
    state.query = searchEl.value;
    state.picked = false;
    state.cursor = -1;
    const q = normalizedQuery();
    const local = placeFieldMatches(q);
    const rewrite = !q || (local && local.length) || q.length >= 2;
    if (!q || state.selectedOrigin?.label !== state.query.trim()) {
      state.selectedOrigin = null;
      state.userLocation = null;
      state.locationStatus = 'idle';
      state.reach = 'near';
    }
    if (q.length >= 2 && !(local && local.length)) state.placeStatus = 'loading';
    const commitPlace = searchEl.dataset.commit === 'place';
    searchEl.dataset.commit = '';
    scheduleGeocode(q, commitPlace);
    renderSuggestions();
    window.clearTimeout(renderTimer);
    if (rewrite) renderList({ resetScroll: true });
    wantMap();
  });

  searchEl?.addEventListener('keydown', (e) => {
    const n = suggestionItems().length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); state.cursor = (state.cursor + 1) % n; renderSuggestions(); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); state.cursor = (state.cursor - 1 + n) % n; renderSuggestions(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (state.cursor >= 0) pickAt(state.cursor);
      else if (n) pickAt(0);
      else scheduleGeocode(state.query.trim(), true);
    } else if (e.key === 'Escape' && n) {
      state.places = [];
      state.cursor = -1;
      renderSuggestions();
    }
  });

  suggestEl?.addEventListener('mousedown', (e) => e.preventDefault());   // keep focus in the input
  suggestEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('.provider-suggest-item');
    if (btn) pickAt(Number(btn.dataset.i));
  });

  document.addEventListener('click', (e) => {
    if (suggestEl && !suggestEl.hidden && !e.target.closest('.provider-lead')) {
      state.cursor = -1;
      suggestEl.hidden = true;
    }
  });
  searchEl?.addEventListener('focus', () => { if (suggestionItems().length) renderSuggestions(); });

  locateBtn?.addEventListener('click', () => {
    if (!navigator.geolocation) { state.locationStatus = 'blocked'; renderList(); return; }
    state.selectedOrigin = null;
    state.places = [];
    state.placeStatus = 'idle';
    state.reach = 'near';
    state.locationStatus = 'loading';
    renderSuggestions();
    renderList();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        state.locationStatus = 'ready';
        if (map) map.flyTo([state.userLocation.lat, state.userLocation.lng], 6, { duration: 0.8 });
        renderList({ resetScroll: true });
      },
      () => { state.locationStatus = 'blocked'; renderList(); },
      { timeout: 10000, maximumAge: 60000 },
    );
  });

  // The shell reveals on scroll; make sure the map is sized once it is visible.
  const shell = document.querySelector('#providers .provider-shell');
  if (shell) {
    new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) scheduleMapRefresh(); },
      { threshold: 0.15 },
    ).observe(shell);
  }

  renderList();
}

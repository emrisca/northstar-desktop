/* Address suggestions while typing, and more exact matches for the Go button.
   Uses Esri's World Geocoder, which currently answers without an account, and
   falls back to Photon (OpenStreetMap). */
(() => {
  const input = document.querySelector('#placeQuery');
  const box = document.querySelector('#placeResults');
  const form = document.querySelector('#placeSearch');
  const cache = new Map();
  let timer = 0, request = null, results = [], source = '', active = -1;

  // Coordinates are read on this computer, so they are never sent anywhere.
  const looksCoordinate = q => /[°"]/.test(q) || /^\s*(?:utm|mgrs)\b/i.test(q) ||
    /^[\d\s.,;+\-NSEWnsew]+$/.test(q) || /^\s*\d{1,2}\s*[C-X]\s*[A-Z]{2}\s*\d/i.test(q) ||
    window.northstarCoords?.parse(q)?.error === undefined && !!window.northstarCoords?.parse(q);

  function cancel() {
    clearTimeout(timer);
    request?.abort();
    request = null;
    results = [];
    active = -1;
  }
  function hide() { cancel(); box.hidden = true; }

  const ESRI = 'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/';
  const near = () => S.center.lon.toFixed(2) + ',' + S.center.lat.toFixed(2);
  async function json(url, signal) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error('service returned ' + res.status);
    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    return data;
  }

  async function candidates(text, extra = '', signal = AbortSignal.timeout(8000)) {
    const data = await json(ESRI + 'findAddressCandidates?f=json&maxLocations=5&outFields=StAddr,City,Postal&location=' +
      near() + '&SingleLine=' + encodeURIComponent(text) + extra, signal);
    return (data.candidates || []).filter(c => c.score >= 85).map(c => ({
      lat: c.location.y, lon: c.location.x, name: c.address,
      road: c.attributes?.StAddr || '', city: c.attributes?.City || '', postcode: c.attributes?.Postal || ''
    }));
  }

  function photonPlace(feature) {
    const p = feature.properties || {};
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = [p.name, street, p.city || p.county, p.state, p.postcode, p.country]
      .filter((part, i, all) => part && all.indexOf(part) === i).join(', ');
    const [lon, lat] = feature.geometry.coordinates;
    return { lat, lon, name };
  }

  async function lookup(q, signal) {
    try {
      const data = await json(ESRI + 'suggest?f=json&maxSuggestions=6&location=' + near() + '&text=' + encodeURIComponent(q), signal);
      const list = (data.suggestions || []).filter(x => !x.isCollection).map(x => ({ name: x.text, key: x.magicKey }));
      if (list.length) return { list, source: 'Search © Esri' };
    } catch (error) { if (error.name === 'AbortError') throw error; }
    const lang = ['de', 'fr'].includes(document.documentElement.lang) ? document.documentElement.lang : 'en';
    const data = await json('https://photon.komoot.io/api/?limit=6&lang=' + lang + '&lat=' + S.center.lat.toFixed(2) +
      '&lon=' + S.center.lon.toFixed(2) + '&q=' + encodeURIComponent(q), signal);
    return { list: data.features.map(photonPlace).filter(r => r.name), source: 'Search © OpenStreetMap contributors' };
  }

  // Esri suggestions are names only; the position is fetched when one is chosen.
  async function choose(item) {
    cancel();
    box.hidden = true;
    input.value = item.name;
    let place = item;
    if (item.key) {
      try { [place] = await candidates(item.name, '&magicKey=' + encodeURIComponent(item.key)); }
      catch { place = null; }
      if (!place) return message('Address search failed: ' + item.name);
    }
    clearSearchPin();
    pickPlace(place);
  }
  window.northstarAddress = { candidates };

  function show() {
    if (!results.length) { box.hidden = true; return; }
    box.innerHTML = results.map((r, i) => '<button type="button" class="place-result' + (i === active ? ' active' : '') +
      '" data-i="' + i + '" translate="no">' + escapeText(r.name) + '</button>').join('') +
      '<div class="place-attrib">' + source + '</div>';
    box.hidden = false;
    box.onclick = e => {
      const button = e.target.closest('[data-i]');
      if (button) choose(results[+button.dataset.i]);
    };
  }

  async function suggest(q) {
    const key = q.toLowerCase() + '|' + near();
    let found = cache.get(key);
    if (!found) {
      request = new AbortController();
      try { found = await lookup(q, request.signal); }
      catch { return; } // Offline or superseded: the Go button still works.
      cache.set(key, found);
    }
    // An empty answer keeps the last list up rather than blinking it away.
    if (input.value.trim() !== q || !found.list.length) return;
    results = found.list;
    source = found.source;
    active = -1;
    show();
  }

  input.addEventListener('input', () => {
    const q = input.value.trim();
    if (q.length < 3 || looksCoordinate(q)) return hide();
    // The list stays up while typing and is replaced when the new one arrives.
    clearTimeout(timer);
    request?.abort();
    active = -1;
    timer = setTimeout(() => suggest(q), 300);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') return hide();
    if (box.hidden || !results.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + results.length) % results.length;
      show();
      box.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      box.querySelector('[data-i="' + active + '"]').click();
    }
  });
  // Go searches in full, so a late suggestion must not replace its results.
  form.addEventListener('submit', cancel, true);
})();

/* Survey tools and conveniences: deed entry, stakeout, line table, profile
   export, shortcuts, field photos and saving a map area for offline use.
   Loaded after app.js and shares its global scope. */
(() => {
  const esc = v => escapeText(v);
  const geod = () => window.geodesic.Geodesic.WGS84;
  const pointById = id => S.points.find(p => p.id === id);
  const lengthUnit = () => measureUnit('length');
  const distance = metres => formatUnitValue(metres, lengthUnit());

  /* Quadrant bearing from an azimuth in degrees. */
  function bearingText(azimuth) {
    const a = (azimuth % 360 + 360) % 360;
    const ns = a <= 90 || a >= 270 ? 'N' : 'S';
    const ew = a <= 180 ? 'E' : 'W';
    let angle = a <= 90 ? a : a <= 180 ? 180 - a : a <= 270 ? a - 180 : 360 - a;
    let total = Math.round(angle * 3600);
    const d = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
    return ns + ' ' + d + '°' + String(m).padStart(2, '0') + "'" + String(s).padStart(2, '0') + '" ' + ew;
  }
  const inverse = (a, b) => geod().Inverse(a.lat, a.lon, b.lat, b.lon);

  /* "N 45°30'15" E 125.5", "N45.5E, 125.5" or an azimuth "135-20-00 40". */
  function parseCall(line) {
    const text = line.trim().replace(/[º˚]/g, '°').replace(/[′’]/g, "'").replace(/[″”]/g, '"');
    const match = text.match(/^([NS])?\s*(\d+(?:\.\d+)?)(?:\s*[°d\- ]\s*(\d+)(?:\s*['m\- ]\s*(\d+(?:\.\d+)?)\s*(?:"|s)?)?\s*'?)?\s*°?\s*([EWO])?[\s,;]+(\d+(?:\.\d+)?)\s*[a-z'.]*$/i);
    if (!match) return null;
    const [, ns, d, m = 0, s = 0, ew, length] = match;
    if (+m >= 60 || +s >= 60 || Boolean(ns) !== Boolean(ew)) return null;
    const angle = +d + +m / 60 + +s / 3600;
    let azimuth = angle;
    if (ns) {
      if (angle > 90) return null;
      const west = ew.toUpperCase() !== 'E';
      azimuth = ns.toUpperCase() === 'N' ? (west ? 360 - angle : angle) : (west ? 180 + angle : 180 - angle);
    } else if (angle >= 360) return null;
    return { azimuth, length: +length };
  }

  function traverse(start, calls, metresPerUnit, rotation) {
    const stations = [start];
    let perimeter = 0;
    for (const call of calls) {
      const from = stations[stations.length - 1];
      const next = geod().Direct(from.lat, from.lon, call.azimuth + rotation, call.length * metresPerUnit);
      stations.push({ lat: next.lat2, lon: next.lon2 });
      perimeter += call.length * metresPerUnit;
    }
    const misclosure = inverse(stations[stations.length - 1], start).s12;
    return { stations, perimeter, misclosure };
  }
  window.northstarTraverse = { parseCall, traverse, bearingText };

  /* One shared dialog. It is not modal, so the map stays usable beside it. */
  const dialog = document.createElement('dialog');
  dialog.id = 'featureDialog';
  dialog.innerHTML = '<div class="feature-head"><h2></h2><button type="button" class="feature-close" aria-label="Close">×</button></div><div class="feature-body"></div>';
  document.body.appendChild(dialog);
  const body = dialog.querySelector('.feature-body');
  let cleanup = null;
  function closeDialog() { if (dialog.open) dialog.close(); }
  dialog.addEventListener('close', () => { cleanup?.(); cleanup = null; });
  dialog.querySelector('.feature-close').onclick = closeDialog;
  dialog.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeDialog(); });
  function openDialog(title, html) {
    closeDialog();
    cleanup?.(); cleanup = null;
    dialog.querySelector('h2').textContent = title;
    body.innerHTML = html;
    dialog.show();
  }
  const options = (items, selected) => items.map(([v, l, user]) => '<option value="' + esc(v) + '"' + (v === selected ? ' selected' : '') + (user ? ' translate="no"' : '') + '>' + esc(l) + '</option>').join('');
  const pointOptions = selected => S.points.map(p => [p.id, p.name, true]);

  /* 1. Deed entry */
  function deed() {
    const units = [['ft', 'ft'], ['usft', 'US ft'], ['m', 'm'], ['vara', 'vara (Texas)'], ['ch', 'chain'], ['rd', 'rod']];
    const metres = { ft: 0.3048, usft: 1200 / 3937, m: 1, vara: 0.846667, ch: 20.1168, rd: 5.0292 };
    openDialog('Deed entry', '<label>Start at<select id="deedStart">' + options([['', 'Map center']].concat(pointOptions()), pointById(S.selected) ? S.selected : '') + '</select></label>' +
      '<label>Distance unit<select id="deedUnit">' + options(units, ['ft', 'usft', 'm'].includes(lengthUnit()) ? lengthUnit() : 'ft') + '</select></label>' +
      '<label>Bearing rotation (degrees, east positive)<input id="deedRotation" type="number" step="0.01" value="0"></label>' +
      '<label>One call per line<textarea id="deedCalls" rows="7" spellcheck="false" placeholder="N 45°30\'00&quot; E 120.00&#10;S 44°30\'00&quot; E 80.00"></textarea></label>' +
      '<div class="feature-result" id="deedResult"></div><button type="button" class="primary-button" id="deedCreate" disabled>Draw on map</button>' +
      '<p class="feature-note">Bearings are treated as true bearings. Use the rotation for magnetic declination or an old basis of bearings.</p>');
    let plan = null;
    const update = () => {
      const lines = body.querySelector('#deedCalls').value.split('\n').map(l => l.trim()).filter(Boolean);
      const calls = lines.map(parseCall);
      const bad = calls.findIndex(c => !c || !c.length);
      const out = body.querySelector('#deedResult');
      const picked = pointById(body.querySelector('#deedStart').value);
      plan = null;
      if (!lines.length) out.textContent = '';
      else if (bad >= 0) out.textContent = 'Could not read call ' + (bad + 1);
      else {
        const start = picked ? { lat: picked.lat, lon: picked.lon } : { lat: S.center.lat, lon: S.center.lon };
        plan = { picked, ...traverse(start, calls, metres[body.querySelector('#deedUnit').value], +body.querySelector('#deedRotation').value || 0) };
        const ratio = plan.misclosure > 0.001 ? '1:' + Math.round(plan.perimeter / plan.misclosure).toLocaleString('en-US') : 'exact';
        plan.closes = calls.length >= 3 && plan.misclosure <= Math.max(0.3, plan.perimeter / 500);
        const rows = [['Calls', String(calls.length)], ['Total length', distance(plan.perimeter)], ['Misses closing by', distance(plan.misclosure)], ['Precision', ratio]];
        if (plan.closes) rows.push(['Area', formatUnitValue(northstarGeodesy.areaSquareMeters('geographiclib', plan.stations.slice(0, -1).map(p => [p.lon, p.lat])), measureUnit('area'))]);
        out.innerHTML = rows.map(([k, v]) => '<div class="coord-pair"><span>' + k + '</span><b>' + esc(v) + '</b></div>').join('') + (plan.closes ? '' : '<p>The calls do not close, so an open line will be drawn.</p>');
      }
      body.querySelector('#deedCreate').disabled = !plan;
    };
    body.oninput = update;
    body.querySelector('#deedCreate').onclick = () => {
      if (!plan) return;
      const stations = plan.closes ? plan.stations.slice(0, -1) : plan.stations;
      const stamp = Date.now();
      const base = S.points.length;
      const ids = stations.map((station, i) => {
        if (!i && plan.picked) return plan.picked.id;
        const point = { id: 'deed-' + stamp + '-' + i, name: 'Point ' + String(base + i + 1).padStart(3, '0'), lat: station.lat, lon: station.lon, symbol: pointSymbolValue(), showLabel: false };
        S.points.push(point);
        return point.id;
      });
      const line = { id: nextLineId(), name: 'Deed ' + (S.lines.length + 1), ids, closed: plan.closes };
      S.lines.push(line);
      S.selected = line.id;
      pushHistory('deed entry'); save(); refreshTree(); list(); inspect(); draw();
      goToPlace(stations[0].lat, stations[0].lon, Math.max(S.zoom, 17));
      closeDialog();
      message('Deed drawn on the map');
    };
  }

  /* 2. Stakeout */
  function stakeout() {
    if (!S.points.length) return message('Add a waypoint first');
    const target = pointById(S.selected) ? S.selected : S.points[0].id;
    openDialog('Stakeout', '<label>Go to<select id="stakeTarget">' + options(pointOptions(), target) + '</select></label>' +
      '<label>Measure from<select id="stakeFrom">' + options([['center', 'Map center'], ['gps', 'This device location']].concat(pointOptions()), 'center') + '</select></label>' +
      '<div class="stake-readout"><b id="stakeDistance">—</b><span id="stakeBearing"></span><small id="stakeOffsets"></small></div><p class="feature-note" id="stakeNote">Phone and laptop location is approximate, not survey grade.</p>');
    let gps = null, watch = null, last = '';
    const update = () => {
      const goal = pointById(body.querySelector('#stakeTarget').value);
      const mode = body.querySelector('#stakeFrom').value;
      const from = mode === 'center' ? S.center : mode === 'gps' ? gps : pointById(mode);
      if (mode === 'gps' && watch === null) {
        if (!navigator.geolocation) body.querySelector('#stakeNote').textContent = 'Location is not available on this computer.';
        else watch = navigator.geolocation.watchPosition(p => { gps = { lat: p.coords.latitude, lon: p.coords.longitude }; update(); }, () => { body.querySelector('#stakeNote').textContent = 'Location is not available on this computer.'; }, { enableHighAccuracy: true });
      }
      const key = goal && from ? [goal.lat, goal.lon, from.lat, from.lon].join() : '';
      if (key === last) return;
      last = key;
      if (!key) { body.querySelector('#stakeDistance').textContent = '—'; body.querySelector('#stakeBearing').textContent = ''; body.querySelector('#stakeOffsets').textContent = ''; return; }
      const result = inverse(from, goal);
      const rad = result.azi1 * Math.PI / 180;
      const north = result.s12 * Math.cos(rad), east = result.s12 * Math.sin(rad);
      body.querySelector('#stakeDistance').textContent = distance(result.s12);
      body.querySelector('#stakeBearing').textContent = bearingText(result.azi1);
      body.querySelector('#stakeOffsets').textContent = (north >= 0 ? 'N ' : 'S ') + distance(Math.abs(north)) + ' · ' + (east >= 0 ? 'E ' : 'W ') + distance(Math.abs(east));
    };
    body.onchange = update;
    const timer = setInterval(update, 250);
    cleanup = () => { clearInterval(timer); if (watch !== null) navigator.geolocation.clearWatch(watch); };
    update();
  }

  /* 3. Line table */
  function lineRows(line) {
    const points = line.ids.map(pointById).filter(Boolean);
    const count = line.closed ? points.length : points.length - 1;
    return Array.from({ length: Math.max(0, count) }, (_, i) => {
      const a = points[i], b = points[(i + 1) % points.length], r = inverse(a, b);
      return [line.name, a.name, b.name, bearingText(r.azi1), distance(r.s12)];
    });
  }
  const csvCell = v => { const t = String(v); return /[",\n]|^[=+\-@]/.test(t) ? '"' + (/^[=+\-@]/.test(t) ? "'" : '') + t.replace(/"/g, '""') + '"' : t; };
  function lineTable() {
    if (!S.lines.length) return message('Draw a line first');
    const selected = S.lines.some(l => l.id === S.selected) ? S.selected : '';
    openDialog('Line table', '<label>Line<select id="tableLine">' + options([['', 'All lines']].concat(S.lines.map(l => [l.id, l.name, true])), selected) + '</select></label><div class="feature-table"></div><div class="feature-actions"><button type="button" class="secondary-button" id="tableCopy">Copy</button><button type="button" class="secondary-button" id="tableExport">Export CSV</button></div>');
    const heads = ['Line', 'From', 'To', 'Bearing', 'Distance'];
    let rows = [];
    const update = () => {
      const id = body.querySelector('#tableLine').value;
      rows = S.lines.filter(l => !id || l.id === id).flatMap(lineRows);
      body.querySelector('.feature-table').innerHTML = '<table><thead><tr>' + heads.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td translate="no">' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    };
    body.onchange = update;
    body.querySelector('#tableCopy').onclick = () => navigator.clipboard.writeText([heads].concat(rows).map(r => r.join('\t')).join('\n')).then(() => message('Table copied'), () => message('Could not copy'));
    body.querySelector('#tableExport').onclick = () => exportFile('line-table.csv', '\ufeff' + [heads].concat(rows).map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
    update();
  }

  /* 4. Terrain profile: a readout under the pointer and a CSV export. */
  function decorateProfile(box, profile, pick) {
    const chart = box.querySelector('.terrain-profile-chart');
    if (!chart || !profile.samples.length) return;
    const out = document.createElement('div');
    out.className = 'profile-readout';
    out.textContent = 'Point at the chart to read a height';
    const marker = document.createElement('i');
    marker.className = 'profile-marker';
    marker.hidden = true;
    chart.appendChild(marker);
    chart.after(out);
    chart.onpointermove = e => {
      const rect = chart.querySelector('svg').getBoundingClientRect();
      const along = Math.min(1, Math.max(0, ((e.clientX - rect.left) / rect.width * 320 - 10) / 300)) * profile.length;
      const s = profile.samples.reduce((best, c) => Math.abs(c.distance - along) < Math.abs(best.distance - along) ? c : best);
      marker.hidden = false;
      marker.style.left = (10 + s.distance / Math.max(profile.length, 1e-6) * 300) / 320 * 100 + '%';
      out.textContent = distance(s.distance) + ' · ' + terrainElevationText(s.elevation);
    };
    chart.onpointerleave = () => { marker.hidden = true; };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary-button';
    button.textContent = 'Export profile CSV';
    button.onclick = () => exportFile('terrain-profile.csv', 'distance_m,elevation_m\r\n' + profile.samples.map(s => s.distance.toFixed(2) + ',' + s.elevation.toFixed(3)).join('\r\n'), 'text/csv');
    box.appendChild(button);
  }

  /* 7. Field photos. Kept in IndexedDB: they are too big for the project file. */
  let database = null;
  function photos(mode, run) {
    database ||= new Promise((resolve, reject) => {
      const open = indexedDB.open('northstar-photos', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true }).createIndex('point', 'point');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    return database.then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('photos', mode);
      const request = run(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
    }));
  }
  async function shrink(file) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  }
  function photoSection(host, point) {
    const box = document.createElement('div');
    box.className = 'photo-section';
    box.innerHTML = '<b>Field photos</b><div class="photo-strip"></div><label class="secondary-button">Add photo<input type="file" accept="image/*" multiple hidden></label><small>Photos stay on this computer and are not part of the project file.</small>';
    host.appendChild(box);
    const strip = box.querySelector('.photo-strip');
    const render = () => photos('readonly', store => store.index('point').getAll(point.id)).then(items => {
      strip.innerHTML = '';
      for (const item of items) {
        const figure = document.createElement('figure');
        figure.innerHTML = '<img alt="Field photo"><button type="button" aria-label="Delete photo" title="Delete photo">×</button>';
        figure.querySelector('img').src = item.data;
        figure.querySelector('img').onclick = () => { openDialog('Field photo', '<img class="photo-large" alt="Field photo">'); body.querySelector('img').src = item.data; };
        // Two clicks, since the desktop webview has no dependable confirm().
        figure.querySelector('button').onclick = e => {
          if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = 'Delete?'; return; }
          photos('readwrite', store => store.delete(item.id)).then(render);
        };
        strip.appendChild(figure);
      }
    });
    box.querySelector('input').onchange = async e => {
      try {
        for (const file of e.target.files) { const data = await shrink(file); await photos('readwrite', store => store.add({ point: point.id, data, added: Date.now() })); }
      } catch { message('Could not add that photo'); }
      e.target.value = '';
      render();
    };
    render().catch(() => { strip.textContent = 'Photos are not available here'; });
  }
  const inspector = document.querySelector('#inspectorContent');
  new MutationObserver(() => {
    const point = pointById(S.selected);
    const host = inspector.querySelector('.inspector-details') || inspector;
    if (point && !inspector.querySelector('.photo-section') && !inspector.querySelector('.inspector-empty')) photoSection(host, point);
  }).observe(inspector, { childList: true, subtree: true });

  /* 8. Save the visible area for offline use. Only USGS public-domain maps:
     the other sources do not permit bulk downloading. */
  const OFFLINE = {
    topo: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
    aerial: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'
  };
  function areaTiles(bounds, from, to) {
    const list = [];
    for (let z = from; z <= to; z++) {
      const n = 2 ** z;
      const x = lon => Math.min(n - 1, Math.max(0, Math.floor((lon + 180) / 360 * n)));
      const y = lat => Math.min(n - 1, Math.max(0, Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)));
      for (let i = x(bounds.getWest()); i <= x(bounds.getEast()); i++) for (let j = y(bounds.getNorth()); j <= y(bounds.getSouth()); j++) list.push([z, i, j]);
    }
    return list;
  }
  function offline() {
    const url = OFFLINE[S.layer];
    let problem = '';
    if (!tileCacheOn()) problem = 'Saving areas works in the installed desktop app.';
    else if (!url) problem = 'Switch to the USGS Topographic map or High-res aerial to save an area. Other map providers do not allow bulk downloads.';
    else if (!map) problem = 'Switch to the 2D map to save an area.';
    if (problem) return openDialog('Save map area', '<p>' + problem + '</p>');
    const zoom = Math.min(16, Math.max(8, Math.round(map.getZoom())));
    const tiles = areaTiles(map.getBounds(), zoom, Math.min(16, zoom + 3));
    if (tiles.length > 3000) return openDialog('Save map area', '<p>This area is too large. Zoom in and try again.</p>');
    openDialog('Save map area', '<p>Saves the area on screen, with closer zoom levels, for use without a connection.</p><p><b translate="no">' + tiles.length + '</b> <span>map tiles</span></p><progress max="' + tiles.length + '" value="0"></progress><div class="feature-result"></div><button type="button" class="primary-button">Save area</button>');
    let stopped = false;
    cleanup = () => { stopped = true; };
    body.querySelector('button').onclick = async e => {
      e.target.disabled = true;
      const template = tileTemplate(url);
      const bar = body.querySelector('progress'), out = body.querySelector('.feature-result');
      let next = 0, done = 0, failed = 0;
      const worker = async () => {
        while (!stopped && next < tiles.length) {
          const [z, x, y] = tiles[next++];
          try { const r = await fetch(template.replace('{z}', z).replace('{x}', x).replace('{y}', y)); if (!r.ok) failed++; else await r.arrayBuffer(); }
          catch { failed++; }
          bar.value = ++done;
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (!stopped) out.textContent = failed ? 'Saved, but some tiles could not be downloaded: ' + failed : 'Area saved';
    };
  }

  /* 5. Shortcuts */
  const SHORTCUTS = [['V', 'Select and pan'], ['L', 'Line'], ['B', 'Poly line'], ['P', 'Add point'], ['M', 'Measure'], ['C', 'Close the poly line'], ['D', 'Partition the selected parcel'], ['F', 'Fit project'], ['N', 'Reset to north'], ['Enter', 'Finish drawing'], ['Esc', 'Back out one step'], ['Delete', 'Remove the selection'], ['Ctrl / ⌘ + Z', 'Undo'], ['Ctrl / ⌘ + Y', 'Redo'], ['?', 'Keyboard shortcuts']];
  const shortcuts = () => openDialog('Keyboard shortcuts', SHORTCUTS.map(([k, v]) => '<div class="shortcut-row"><kbd translate="no">' + k + '</kbd><span>' + v + '</span></div>').join(''));
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]:not(#featureDialog)')) return;
    if (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    if (e.key === '?') { e.preventDefault(); shortcuts(); }
    else if (e.key.toLowerCase() === 'f') document.querySelector('#fitBtn')?.click();
    else if (e.key.toLowerCase() === 'n') document.querySelector('#northBtn')?.click();
  });

  /* Tools menu entries */
  const menu = document.querySelector('#toolsMenuPanel');
  const entries = [['deed', 'edit_note', 'Deed entry', 'Draw a parcel from bearings and distances', deed],
    ['stakeout', 'my_location', 'Stakeout', 'Distance and direction to a waypoint', stakeout],
    ['table', 'table_rows', 'Line table', 'Every side with its bearing and length', lineTable],
    ['offline', 'download_for_offline', 'Save map area', 'Keep this map for use without a connection', offline],
    ['keys', 'keyboard', 'Keyboard shortcuts', 'The keys for drawing and moving around', shortcuts]];
  menu.insertAdjacentHTML('beforeend', '<div class="app-menu-sep"></div>' + entries.map(([id, icon, name, hint]) => '<button class="app-menu-item" role="menuitem" data-feature="' + id + '"><span class="material-symbols">' + icon + '</span><span><b>' + name + '</b><small>' + hint + '</small></span></button>').join(''));
  menu.addEventListener('click', e => {
    const item = e.target.closest('[data-feature]');
    if (!item) return;
    menu.hidden = true;
    document.querySelector('#toolsMenuBtn').setAttribute('aria-expanded', 'false');
    entries.find(entry => entry[0] === item.dataset.feature)[4]();
  });
  window.northstarFeatures = { decorateProfile };
})();

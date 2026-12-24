/* Office tools: curves, finding points, legal descriptions, contours and
   volumes, plan overlay, and GIS file import. Loaded after tools.js. */
(() => {
  const F = window.northstarFeatures;
  const cogo = window.northstarCogo;
  const esc = v => escapeText(v);
  const geod = () => window.geodesic.Geodesic.WGS84;
  const inverse = (a, b) => geod().Inverse(a.lat, a.lon, b.lat, b.lon);
  const $ = s => F.body.querySelector(s);
  const byId = id => S.points.find(p => p.id === id);
  const unit = () => measureUnit('length');
  const toMetres = value => value * unitFactor(unit());
  const fromMetres = metres => metres / unitFactor(unit());
  const corners = () => S.points.filter(p => !p.arc);
  const newId = () => String(Date.now() + Math.random());
  const pointPicker = (id, label, selected) => '<label>' + label + '<select id="' + id + '">' + corners().map(p => '<option translate="no" value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select></label>';
  const linePicker = (lines, selected) => '<label>Line<select id="officeLine">' + lines.map(l => '<option translate="no" value="' + esc(l.id) + '"' + (l.id === selected ? ' selected' : '') + '>' + esc(l.name) + '</option>').join('') + '</select></label>';
  const resultRows = rows => rows.map(([k, v]) => '<div class="coord-pair"><span>' + k + '</span><b translate="no">' + esc(v) + '</b></div>').join('');
  function commit(label) { pushHistory(label); save(); refreshTree(); list(); inspect(); draw(); }
  function addPoint(place, extra) {
    const point = { id: newId(), name: 'Point ' + String(corners().length + 1).padStart(3, '0'), lat: place.lat, lon: place.lon, symbol: pointSymbolValue(), showLabel: false, ...extra };
    S.points.push(point);
    return point;
  }

  /* The sides of a line as courses, folding each recorded curve back into one. */
  function lineCourses(line) {
    const ids = line.ids.filter(byId);
    const stops = ids.filter(id => !byId(id).arc);
    const count = line.closed ? stops.length : stops.length - 1;
    const courses = [];
    for (let i = 0; i < count; i++) {
      const from = byId(stops[i]), to = byId(stops[(i + 1) % stops.length]);
      const forward = (line.curves || []).find(c => c.from === from.id && c.to === to.id);
      const backward = !forward && (line.curves || []).find(c => c.from === to.id && c.to === from.id);
      const record = forward || backward;
      const side = inverse(from, to);
      let curve = null;
      if (record && record.mids.every(id => ids.includes(id))) {
        const chord = 2 * record.radius * Math.sin(record.delta * Math.PI / 360);
        // An edited corner no longer fits the recorded curve.
        if (Math.abs(chord - side.s12) < 0.1) curve = { turn: forward ? record.turn : record.turn === 'L' ? 'R' : 'L', radius: record.radius, delta: record.delta, length: record.radius * record.delta * Math.PI / 180, chord: side.s12, chordAzimuth: (side.azi1 + 360) % 360 };
      }
      if (curve || !record) courses.push({ from, to, azimuth: (side.azi1 + 360) % 360, length: side.s12, curve });
      else {
        // A stale curve: report the drawn chords as they are.
        const all = ids.slice(ids.indexOf(from.id), ids.indexOf(to.id) > ids.indexOf(from.id) ? ids.indexOf(to.id) + 1 : ids.length).concat(ids.indexOf(to.id) > ids.indexOf(from.id) ? [] : [to.id]);
        all.slice(1).forEach((id, k) => { const a = byId(all[k]), b = byId(id), r = inverse(a, b); courses.push({ from: a, to: b, azimuth: (r.azi1 + 360) % 360, length: r.s12 }); });
      }
    }
    return courses;
  }

  /* ---- Curve a side ---- */
  function curveSide() {
    const lines = S.lines.filter(l => l.ids.length > 1);
    if (!lines.length) return message('Draw a line first');
    F.openDialog('Curve a side', linePicker(lines, S.selected) + '<label>Side<select id="curveFrom"></select></label><label><span>Radius</span> <span translate="no">(' + unitText(unit()) + ')</span><input id="curveRadius" type="number" min="0" step="any"></label><label>Curve bulges<select id="curveTurn"><option value="R">Left of travel (curves right)</option><option value="L">Right of travel (curves left)</option></select></label><div class="feature-result" id="curveResult"></div><button type="button" class="primary-button" id="curveApply" disabled>Apply curve</button>');
    let plan = null;
    const sides = () => {
      const line = S.lines.find(l => l.id === $('#officeLine').value);
      $('#curveFrom').innerHTML = lineCourses(line).map((c, i) => '<option translate="no" value="' + i + '">' + esc(c.from.name + ' → ' + c.to.name) + '</option>').join('');
    };
    const update = () => {
      const line = S.lines.find(l => l.id === $('#officeLine').value);
      const side = lineCourses(line)[+$('#curveFrom').value];
      const radius = toMetres(+$('#curveRadius').value);
      const curve = side && radius > 0 ? cogo.curveElements({ radius, chord: inverse(side.from, side.to).s12 }) : null;
      plan = curve && { line, side, curve, turn: $('#curveTurn').value };
      $('#curveResult').innerHTML = curve ? resultRows([['Arc length', formatUnitValue(curve.length, unit())], ['Central angle', cogo.dms(curve.delta)], ['Chord', formatUnitValue(curve.chord, unit())]]) : radius > 0 ? '<p>The radius is too small for this side.</p>' : '';
      $('#curveApply').disabled = !plan;
    };
    sides();
    F.body.oninput = e => { if (e.target.id === 'officeLine') sides(); update(); };
    $('#curveApply').onclick = () => {
      const { line, side, curve, turn } = plan;
      const azimuth = inverse(side.from, side.to).azi1;
      const arc = cogo.arcFromChord(side.from, azimuth, curve, turn);
      const mids = arc.points.slice(0, -1).map(p => addPoint(p, { arc: true, name: 'Curve point' }).id);
      // Replace whatever lay between the two corners, in the direction the line runs.
      const ids = line.ids.slice();
      const a = ids.indexOf(side.from.id), b = ids.indexOf(side.to.id);
      if (b > a) ids.splice(a + 1, b - a - 1, ...mids); else ids.splice(a + 1, ids.length - a - 1, ...mids);
      line.ids = ids;
      line.curves = (line.curves || []).filter(c => !(c.from === side.from.id && c.to === side.to.id) && !(c.to === side.from.id && c.from === side.to.id));
      line.curves.push({ from: side.from.id, to: side.to.id, mids, radius: curve.radius, delta: curve.delta, turn });
      S.selected = line.id;
      commit('curve side');
      F.closeDialog();
    };
  }

  /* ---- Find a point ---- */
  function findPoint() {
    if (corners().length < 2) return message('Add at least two waypoints first');
    const first = corners()[0].id, second = corners()[1].id, third = corners()[2]?.id;
    F.openDialog('Find a point', '<label>Method<select id="findMode"><option value="bb">Two bearings</option><option value="dd">Two distances</option><option value="bd">Bearing and distance</option><option value="bd1">Bearing and distance from one point</option><option value="res">Resection from three points</option></select></label><div id="findFields"></div><button type="button" class="secondary-button" id="findRun">Calculate</button><div class="feature-result" id="findResult"></div>');
    const bearing = (id, label) => '<label>' + label + '<input id="' + id + '" type="text" spellcheck="false" placeholder="N 45°30\'00&quot; E" translate="no"></label>';
    const length = (id, label) => '<label><span>' + label + '</span> <span translate="no">(' + unitText(unit()) + ')</span><input id="' + id + '" type="number" min="0" step="any"></label>';
    const angle = (id, label) => '<label>' + label + '<input id="' + id + '" type="text" placeholder="45-30-00" translate="no"></label>';
    const fields = {
      bb: () => pointPicker('findA', 'From point A', first) + bearing('brgA', 'Bearing from A') + pointPicker('findB', 'From point B', second) + bearing('brgB', 'Bearing from B'),
      dd: () => pointPicker('findA', 'From point A', first) + length('disA', 'Distance from A') + pointPicker('findB', 'From point B', second) + length('disB', 'Distance from B'),
      bd: () => pointPicker('findA', 'From point A', first) + bearing('brgA', 'Bearing from A') + pointPicker('findB', 'From point B', second) + length('disB', 'Distance from B'),
      bd1: () => pointPicker('findA', 'From point A', first) + bearing('brgA', 'Bearing from A') + length('disA', 'Distance from A'),
      res: () => third ? '<p class="feature-note">Stand at the unknown point and measure the clockwise angles.</p>' + pointPicker('findA', 'Point A', first) + pointPicker('findB', 'Point B', second) + pointPicker('findC', 'Point C', third) + angle('angAB', 'Angle from A to B') + angle('angBC', 'Angle from B to C') : '<p>Resection needs three waypoints.</p>'
    };
    const show = () => { $('#findFields').innerHTML = fields[$('#findMode').value](); $('#findResult').innerHTML = ''; };
    show();
    F.body.onchange = e => { if (e.target.id === 'findMode') show(); };
    $('#findRun').onclick = () => {
      const out = $('#findResult');
      const azimuthOf = id => window.northstarTraverse.parseCall($(id).value + ' 1')?.azimuth;
      const degreesOf = id => window.northstarTraverse.parseCall($(id).value.trim() + ' 1')?.azimuth;
      const metresOf = id => +$(id).value > 0 ? toMetres(+$(id).value) : undefined;
      const pick = id => byId($(id).value);
      const mode = $('#findMode').value;
      if (mode === 'res' && !third) return;
      const observations = {
        bb: () => [{ type: 'azimuth', from: pick('#findA'), value: azimuthOf('#brgA') }, { type: 'azimuth', from: pick('#findB'), value: azimuthOf('#brgB') }],
        dd: () => [{ type: 'distance', from: pick('#findA'), value: metresOf('#disA') }, { type: 'distance', from: pick('#findB'), value: metresOf('#disB') }],
        bd: () => [{ type: 'azimuth', from: pick('#findA'), value: azimuthOf('#brgA') }, { type: 'distance', from: pick('#findB'), value: metresOf('#disB') }],
        bd1: () => [{ type: 'azimuth', from: pick('#findA'), value: azimuthOf('#brgA') }, { type: 'distance', from: pick('#findA'), value: metresOf('#disA') }],
        res: () => [{ type: 'angle', from: pick('#findA'), to: pick('#findB'), value: degreesOf('#angAB') }, { type: 'angle', from: pick('#findB'), to: pick('#findC'), value: degreesOf('#angBC') }]
      }[mode]();
      if (observations.some(o => o.value === undefined)) return out.textContent = 'Fill in every value. Bearings look like N 45-30-00 E.';
      const found = cogo.solvePoint(observations);
      if (!found.length) return out.textContent = 'No point fits those values.';
      out.innerHTML = found.map((p, i) => '<div class="coord-pair"><span translate="no">' + p.lat.toFixed(7) + ', ' + p.lon.toFixed(7) + '</span><button type="button" class="secondary-button" data-add="' + i + '">Add point</button></div>').join('') + (found.length > 1 ? '<p>There are two answers. Add the one on the correct side.</p>' : '');
      out.onclick = e => {
        const button = e.target.closest('[data-add]');
        if (!button) return;
        const place = found[+button.dataset.add];
        S.selected = addPoint(place).id;
        commit('found point');
        button.disabled = true;
        goToPlace(place.lat, place.lon, Math.max(S.zoom, 17));
      };
    };
  }

  /* ---- Legal description ---- */
  const WORDS = { ft: 'feet', usft: 'US survey feet', m: 'meters', km: 'kilometers', yd: 'yards', mi: 'miles' };
  function legal() {
    const lines = S.lines.filter(l => l.closed && l.ids.filter(byId).length > 2);
    if (!lines.length) return message('Close a parcel first');
    F.openDialog('Legal description', linePicker(lines, S.selected) + '<label>Point of beginning<select id="legalStart"></select></label><label>Describe the beginning point<input id="legalBeginning" type="text" placeholder="a found iron pipe at the northwest corner"></label><label>Basis of bearings<input id="legalBasis" type="text" value="True north, WGS 84."></label><label>Text<textarea id="legalText" rows="14"></textarea></label><div class="feature-actions"><button type="button" class="secondary-button" id="legalCopy">Copy</button><button type="button" class="secondary-button" id="legalExport">Export text</button></div><p class="feature-note">A draft written from the drawing, in English. A licensed surveyor must check it before it is used.</p>');
    const line = () => S.lines.find(l => l.id === $('#officeLine').value);
    const starts = () => { $('#legalStart').innerHTML = lineCourses(line()).map((c, i) => '<option translate="no" value="' + i + '">' + esc(c.from.name) + '</option>').join(''); };
    const write = () => {
      const all = lineCourses(line()), at = +$('#legalStart').value;
      const courses = all.slice(at).concat(all.slice(0, at));
      const length = unit();
      const points = line().ids.map(byId).filter(Boolean);
      const square = northstarGeodesy.areaSquareMeters('geographiclib', points.map(p => [p.lon, p.lat]));
      const area = (square / 4046.8564224).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' acres (' + Math.round(square / (length === 'm' || length === 'km' ? 1 : 0.09290304)).toLocaleString('en-US') + (length === 'm' || length === 'km' ? ' square meters)' : ' square feet)');
      const describe = v => fromMetres(v);
      $('#legalText').value = cogo.legalDescription({
        beginning: $('#legalBeginning').value.trim() || courses[0].from.name,
        unit: WORDS[length] || unitText(length),
        area,
        basis: $('#legalBasis').value.trim(),
        courses: courses.map(c => ({ azimuth: c.azimuth, length: describe(c.length), to: c.to.name, curve: c.curve && { ...c.curve, radius: describe(c.curve.radius), length: describe(c.curve.length), chord: describe(c.curve.chord) } }))
      });
    };
    starts(); write();
    F.body.oninput = e => { if (e.target.id === 'legalText') return; if (e.target.id === 'officeLine') starts(); write(); };
    $('#legalCopy').onclick = () => navigator.clipboard.writeText($('#legalText').value).then(() => message('Description copied'), () => message('Could not copy'));
    $('#legalExport').onclick = () => exportFile('legal-description.txt', $('#legalText').value, 'text/plain');
  }

  /* ---- Contours and volumes ---- */
  const elevationOf = p => Number.isFinite(p.elev) ? p.elev : undefined;

  function localSurface(points) {
    const origin = points[0];
    return points.map(p => {
      const r = inverse(origin, p), a = r.azi1 * Math.PI / 180;
      return { x: r.s12 * Math.sin(a), y: r.s12 * Math.cos(a), z: elevationOf(p), origin };
    });
  }
  const placeOf = (origin, q) => { const r = geod().Direct(origin.lat, origin.lon, Math.atan2(q.x, q.y) * 180 / Math.PI, Math.hypot(q.x, q.y)); return [+r.lat2.toFixed(8), +r.lon2.toFixed(8)]; };
  function insideRing(lat, lon, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.lat > lat) !== (b.lat > lat) && lon < (b.lon - a.lon) * (lat - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
    }
    return inside;
  }

  function surface() {
    const height = unit() === 'm' || unit() === 'km' ? 'm' : unit() === 'usft' ? 'usft' : 'ft';
    const show = metres => (metres / unitFactor(height)).toFixed(2);
    const points = corners();
    if (points.length < 3) return message('Add at least three waypoints first');
    const rings = S.lines.filter(l => l.closed);
    F.openDialog('Contours and volumes', '<div class="feature-table surface-table"><table><thead><tr><th>Point</th><th><span>Elevation</span> <span translate="no">(' + unitText(height) + ')</span></th></tr></thead><tbody>' + points.map(p => '<tr><td translate="no">' + esc(p.name) + '</td><td><input type="number" step="any" data-elev="' + esc(p.id) + '" value="' + (elevationOf(p) === undefined ? '' : show(p.elev)) + '"></td></tr>').join('') + '</tbody></table></div><button type="button" class="secondary-button" id="surfaceFetch">Fill blanks from USGS ground height</button>' +
      '<label>Limit to parcel<select id="surfaceRing"><option value="">All points</option>' + rings.map(l => '<option translate="no" value="' + esc(l.id) + '">' + esc(l.name) + '</option>').join('') + '</select></label>' +
      '<label><span>Contour interval</span> <span translate="no">(' + unitText(height) + ')</span><input id="surfaceInterval" type="number" min="0" step="any" value="' + (height === 'm' ? 1 : 2) + '"></label><label><span>Volume base elevation</span> <span translate="no">(' + unitText(height) + ')</span><input id="surfaceBase" type="number" step="any"></label>' +
      '<div class="feature-actions"><button type="button" class="primary-button" id="surfaceDraw">Calculate and draw</button><button type="button" class="secondary-button" id="surfaceExport">Export contours</button><button type="button" class="secondary-button" id="surfaceClear">Remove contours</button></div><div class="feature-result" id="surfaceResult"></div><p class="feature-note">USGS heights are bare ground for the United States, in NAVD 88. They are not survey measurements.</p>');
    const store = () => {
      F.body.querySelectorAll('[data-elev]').forEach(input => {
        const point = byId(input.dataset.elev);
        if (!point) return;
        if (input.value === '') delete point.elev;
        // Keep the stored metres when the shown value has not changed.
        else if (elevationOf(point) === undefined || input.value !== show(point.elev)) point.elev = +input.value * unitFactor(height);
      });
      save();
    };
    F.body.onchange = e => { if (e.target.matches('[data-elev]')) store(); };
    $('#surfaceFetch').onclick = async e => {
      const button = e.target;
      const draw_ = $('#surfaceDraw'), result = $('#surfaceResult');
      button.disabled = draw_.disabled = true;
      // The service takes a few seconds a point, so ask for several at once.
      const waiting = [...F.body.querySelectorAll('[data-elev]')].filter(input => input.value === '');
      const total = waiting.length;
      let done = 0, failed = 0;
      const worker = async () => {
        for (let input; (input = waiting.shift());) {
          const point = byId(input.dataset.elev);
          try {
            const response = await fetch('https://epqs.nationalmap.gov/v1/json?' + new URLSearchParams({ x: point.lon, y: point.lat, units: 'Meters', wkid: 4326 }), { signal: AbortSignal.timeout(30000) });
            const value = Number((await response.json()).value);
            if (!Number.isFinite(value) || value < -1000) throw new Error('none');
            point.elev = value;
            input.value = show(value);
          } catch { failed++; }
          result.textContent = ++done + ' / ' + total;
        }
      };
      await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
      button.disabled = draw_.disabled = false;
      result.textContent = '';
      save();
      if (failed) message('No USGS height for some points');
    };
    $('#surfaceDraw').onclick = () => {
      store();
      const out = $('#surfaceResult');
      const known = corners().filter(p => elevationOf(p) !== undefined);
      if (known.length < 3) return out.textContent = 'Give at least three points an elevation.';
      const local = localSurface(known);
      let triangles = cogo.triangulate(local);
      const ring = S.lines.find(l => l.id === $('#surfaceRing').value);
      if (ring) {
        const outline = ring.ids.map(byId).filter(Boolean);
        triangles = triangles.filter(t => insideRing(t.reduce((s, i) => s + known[i].lat, 0) / 3, t.reduce((s, i) => s + known[i].lon, 0) / 3, outline));
      }
      if (!triangles.length) return out.textContent = 'Those points do not enclose an area.';
      const interval = +$('#surfaceInterval').value * unitFactor(height);
      const lines = cogo.contours(local, triangles, interval);
      if (!lines) return out.textContent = 'Choose a larger contour interval.';
      S.surface = { unit: height, contours: lines.map(l => ({ z: l.z, major: l.level % 5 === 0, path: l.path.map(q => placeOf(local[0].origin, q)) })) };
      const rows = [['Triangles', String(triangles.length)], ['Contour lines', String(lines.length)]];
      const zs = known.map(p => p.elev);
      rows.push(['Elevation range', show(Math.min(...zs)) + ' – ' + show(Math.max(...zs)) + ' ' + unitText(height)]);
      const base = $('#surfaceBase').value === '' ? Math.min(...zs) : +$('#surfaceBase').value * unitFactor(height);
      const v = cogo.volumes(local, triangles, base);
      const cubic = m3 => height === 'm' ? m3.toFixed(1) + ' m³' : (m3 / 0.764554857984).toFixed(1) + ' yd³';
      rows.push(['Surface area', formatUnitValue(v.area, measureUnit('area'))], ['Base elevation', show(base) + ' ' + unitText(height)], ['Cut above base', cubic(v.cut)], ['Fill below base', cubic(v.fill)], ['Net (cut minus fill)', cubic(v.cut - v.fill)]);
      out.innerHTML = resultRows(rows);
      save(); draw();
    };
    $('#surfaceExport').onclick = () => {
      if (!S.surface) return message('Draw the contours first');
      const k = unitFactor(S.surface.unit);
      exportFile('contours.geojson', JSON.stringify({ type: 'FeatureCollection', features: S.surface.contours.map(c => ({ type: 'Feature', properties: { elevation: +(c.z / k).toFixed(3), unit: S.surface.unit, index: c.major }, geometry: { type: 'LineString', coordinates: c.path.map(([lat, lon]) => [lon, lat]) } })) }), 'application/geo+json');
    };
    $('#surfaceClear').onclick = () => { delete S.surface; $('#surfaceResult').textContent = ''; save(); draw(); };
  }

  /* Drawn on the overlay canvas, so the same code serves the 2D map and the globe. */
  function drawContours(ctx, pos) {
    if (!S.surface) return;
    const k = unitFactor(S.surface.unit);
    ctx.save();
    ctx.lineJoin = 'round';
    for (const contour of S.surface.contours) {
      const screen = contour.path.map(([lat, lon]) => pos({ lat, lon }));
      ctx.strokeStyle = '#b9722d';
      ctx.lineWidth = contour.major ? 1.6 : 0.8;
      ctx.beginPath();
      screen.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
      ctx.stroke();
      if (contour.major && screen.length > 3) {
        const q = screen[Math.floor(screen.length / 2)];
        const label = String(+(contour.z / k).toFixed(2));
        ctx.font = '600 10px Roboto,Arial,sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffffcc';
        ctx.strokeText(label, q.x, q.y);
        ctx.fillStyle = '#7a4a1c';
        ctx.fillText(label, q.x, q.y);
      }
    }
    ctx.restore();
  }

  /* ---- Plan overlay: a scanned plat placed by two matched points ---- */
  let database = null;
  function plans(mode, run) {
    database ||= new Promise((resolve, reject) => {
      const open = indexedDB.open('northstar-plans', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('plans', { keyPath: 'id' });
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    return database.then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('plans', mode);
      const request = run(tx.objectStore('plans'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
    }));
  }
  let planImage = null, planLoading = '';
  function loadPlan(id) {
    if (planLoading === id) return;
    planLoading = id;
    plans('readonly', store => store.get(id)).then(item => {
      if (!item) return;
      const image = new Image();
      image.onload = () => { planImage = { id, image }; draw(); };
      image.src = item.data;
    }).catch(() => {});
  }

  /* Image pixel to coordinate: the rotation and scale that carry one pair of
     matched points onto the other. */
  function placer([a, b]) {
    const side = inverse(a, b), azimuth = side.azi1 * Math.PI / 180;
    const ground = [side.s12 * Math.sin(azimuth), side.s12 * Math.cos(azimuth)];
    // Image y runs downwards, so flip it to point north.
    const image = [b.u - a.u, a.v - b.v];
    const size = image[0] ** 2 + image[1] ** 2;
    const re = (ground[0] * image[0] + ground[1] * image[1]) / size, im = (ground[1] * image[0] - ground[0] * image[1]) / size;
    return (u, v) => {
      const x = u - a.u, y = a.v - v;
      const [lat, lon] = placeOf(a, { x: re * x - im * y, y: im * x + re * y });
      return { lat, lon };
    };
  }

  function drawPlan(ctx, pos) {
    const plan = S.planOverlay;
    if (!plan?.anchors) return;
    if (planImage?.id !== plan.id) return loadPlan(plan.id);
    const { image } = planImage;
    const place = placer(plan.anchors);
    // A tilted globe bends a flat picture, so draw it there as a mesh of triangles.
    const cells = window.northstarCesium?.isActive() ? 8 : 1;
    const node = (i, j) => { const u = image.width * i / cells, v = image.height * j / cells; return { u, v, ...pos(place(u, v)) }; };
    ctx.save();
    ctx.globalAlpha = plan.opacity;
    const triangle = (a, b, c) => {
      if ([a, b, c].some(q => q.x < -1e6)) return;
      const det = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
      const m11 = ((b.x - a.x) * (c.v - a.v) - (c.x - a.x) * (b.v - a.v)) / det;
      const m12 = ((b.y - a.y) * (c.v - a.v) - (c.y - a.y) * (b.v - a.v)) / det;
      const m21 = ((c.x - a.x) * (b.u - a.u) - (b.x - a.x) * (c.u - a.u)) / det;
      const m22 = ((c.y - a.y) * (b.u - a.u) - (b.y - a.y) * (c.u - a.u)) / det;
      ctx.save();
      if (cells > 1) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.closePath(); ctx.clip(); }
      ctx.transform(m11, m12, m21, m22, a.x - m11 * a.u - m21 * a.v, a.y - m12 * a.u - m22 * a.v);
      ctx.drawImage(image, 0, 0);
      ctx.restore();
    };
    for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
      const p = node(i, j), q = node(i + 1, j), r = node(i, j + 1), s = node(i + 1, j + 1);
      if (cells === 1) triangle(p, q, r); else { triangle(p, q, r); triangle(q, s, r); }
    }
    ctx.restore();
  }

  function planDialog() {
    const current = S.planOverlay;
    F.openDialog('Plan overlay', '<label class="secondary-button">Choose plan image<input id="planFile" type="file" accept="image/*" hidden></label><div id="planAlign"></div>' +
      (current ? '<label>Opacity<input id="planOpacity" type="range" min="0.1" max="1" step="0.05" value="' + current.opacity + '"></label><div class="feature-actions"><button type="button" class="secondary-button" id="planRealign">Align again</button><button type="button" class="secondary-button" id="planRemove">Remove overlay</button></div>' : '') +
      '<p class="feature-note">Use a PNG or JPG scan. Save a PDF page as an image first. The picture stays on this computer.</p>');
    $('#planFile').onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const id = newId();
        await plans('readwrite', store => store.put({ id, data: canvas.toDataURL('image/jpeg', 0.9) }));
        align(id);
      } catch { message('Could not read that image'); }
    };
    if (current) {
      $('#planOpacity').oninput = e => { current.opacity = +e.target.value; save(); draw(); };
      $('#planRealign').onclick = () => align(current.id);
      $('#planRemove').onclick = () => { plans('readwrite', store => store.delete(current.id)).catch(() => {}); delete S.planOverlay; planImage = null; planLoading = ''; save(); draw(); F.closeDialog(); };
    }
  }

  async function align(id) {
    const item = await plans('readonly', store => store.get(id));
    if (!item) return message('Could not read that image');
    const box = $('#planAlign');
    box.innerHTML = '<p id="planStep"></p><div class="plan-picker"><img id="planPreview" alt="Plan image"><i hidden></i></div>';
    const image = $('#planPreview');
    image.src = item.data;
    const anchors = [];
    let pixel = null;
    const step = () => {
      $('#planStep').textContent = !pixel ? (anchors.length ? 'Click a second point on the picture, far from the first.' : 'Click a point on the picture that you can find on the map.') : 'Now click the same place on the map.';
    };
    step();
    image.onclick = e => {
      const r = image.getBoundingClientRect();
      pixel = { u: (e.clientX - r.left) / r.width * image.naturalWidth, v: (e.clientY - r.top) / r.height * image.naturalHeight };
      const mark = box.querySelector('i');
      mark.hidden = false;
      mark.style.left = (e.clientX - r.left) / r.width * 100 + '%';
      mark.style.top = (e.clientY - r.top) / r.height * 100 + '%';
      step();
      window.northstarPick = (lat, lon) => {
        if (anchors.length && Math.hypot(pixel.u - anchors[0].u, pixel.v - anchors[0].v) < 10) return;
        anchors.push({ ...pixel, lat, lon });
        pixel = null;
        mark.hidden = true;
        if (anchors.length < 2) return step();
        window.northstarPick = null;
        const previous = S.planOverlay;
        if (previous && previous.id !== id) plans('readwrite', store => store.delete(previous.id)).catch(() => {});
        S.planOverlay = { id, anchors, opacity: previous?.opacity ?? 0.6 };
        planLoading = '';
        planImage = null;
        save(); draw();
        F.closeDialog();
        message('Plan placed on the map');
      };
      F.onClose(() => { window.northstarPick = null; });
    };
  }

  /* ---- Shapefile and GeoPackage import ---- */
  const MAX_VERTICES = 5000;
  const converter = definition => {
    try {
      if (/^\s*GEOGCS\[\s*"(GCS_)?WGS[ _]?(19)?84/i.test(definition)) return null;
      const projection = window.proj4(definition, 'EPSG:4326');
      return c => projection.forward(c);
    } catch { throw new Error('The coordinate system of this file is not supported.'); }
  };

  function addFeatures(features) {
    let vertices = 0;
    for (const f of features) {
      const g = f.geometry;
      vertices += JSON.stringify(g.coordinates).split('],[').length;
    }
    if (vertices > MAX_VERTICES) throw new Error('This file is too large. Clip it to your project area first (5,000 points at most).');
    const first = S.points.length;
    const valid = ([lon, lat]) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    let shapes = 0;
    features.forEach((f, index) => {
      const values = f.properties || {};
      const key = Object.keys(values).find(k => /^(name|label|title|id|parcel_?id|apn|parno)$/i.test(k));
      const name = String((key && values[key]) || 'Imported ' + (index + 1)).slice(0, 80);
      const g = f.geometry;
      const points = g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' ? g.coordinates : [];
      for (const c of points) if (valid(c)) { addPoint({ lat: c[1], lon: c[0] }, { name }); shapes++; }
      const paths = g.type === 'LineString' ? [[g.coordinates, false]] : g.type === 'MultiLineString' ? g.coordinates.map(c => [c, false])
        : g.type === 'Polygon' ? g.coordinates.map(c => [c, true]) : g.type === 'MultiPolygon' ? g.coordinates.flat().map(c => [c, true]) : [];
      for (const [path, ring] of paths) {
        const list_ = path.filter(valid);
        const same = list_.length > 1 && list_[0][0] === list_[list_.length - 1][0] && list_[0][1] === list_[list_.length - 1][1];
        if (ring && same) list_.pop();
        if (list_.length < 2) continue;
        const ids = list_.map(c => addPoint({ lat: c[1], lon: c[0] }).id);
        S.lines.push({ id: nextLineId(), name, ids, closed: ring && ids.length > 2 });
        shapes++;
      }
    });
    if (!shapes) throw new Error('No usable coordinates. A shapefile also needs its .prj file.');
    commit('import GIS file');
    const start = S.points[first];
    goToPlace(start.lat, start.lon, 16);
    return shapes;
  }

  const input = document.querySelector('#fileInput');
  input.accept += ',.shp,.dbf,.prj,.shx,.zip,.gpkg';
  input.multiple = true;
  // Ahead of the text importer, which cannot read binary files.
  document.addEventListener('change', async e => {
    if (e.target !== input) return;
    const files = [...input.files];
    if (!files.some(f => /\.(shp|zip|gpkg|dbf|prj)$/i.test(f.name))) return;
    e.stopPropagation();
    try {
      const data = {};
      for (const file of files) data[file.name] = new Uint8Array(await file.arrayBuffer());
      message('Imported shapes: ' + addFeatures(await window.northstarGIS.read(data, converter)));
    } catch (error) { message(error.message); }
    input.value = '';
  }, true);

  F.addTools([
    ['curve', 'line_curve', 'Curve a side', 'Turn a straight side into an arc', curveSide],
    ['find', 'my_location', 'Find a point', 'Intersections, resection and bearing-distance', findPoint],
    ['legal', 'gavel', 'Legal description', 'Metes and bounds from a closed parcel', legal],
    ['surface', 'landscape', 'Contours and volumes', 'Build a surface from point elevations', surface],
    ['plan', 'image', 'Plan overlay', 'Place a scanned plat over the map', planDialog]
  ]);
  window.northstarOffice = { lineCourses, drawContours, drawPlan, addFeatures };
})();

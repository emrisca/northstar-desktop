/* Boundaries overlay: continents, countries, states and counties, each in its own colour.
   The lines ship with the app (see scripts/build-boundaries.py), so they work offline.
   A level's file is read the first time it is switched on. */
(() => {
  // Below minZoom a level is left out: fine grids in a wide view are only a solid smear.
  const LEVELS = [
    { key: 'continents', color: '#e5232e', width: 2.4, minZoom: 0 },
    { key: 'countries', color: '#8b2fc9', width: 1.8, minZoom: 0 },
    { key: 'states', color: '#0b6fe0', width: 1.4, minZoom: 3 },
    { key: 'counties', color: '#e8730c', width: 1, minZoom: 6 }
  ];
  const files = {};
  const layers = {};
  let renderer = null;

  const read = key => files[key] || (files[key] = fetch('data/boundaries-' + key + '.json')
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .catch(error => { delete files[key]; throw error; }));

  function flat(lines) {
    return lines.map(line => {
      const out = [];
      for (let i = 0; i < line.length; i += 2) out.push([line[i + 1], line[i]]);
      return out;
    });
  }

  function place(level, lines) {
    if (!map.getPane('northstarBoundaries')) {
      const pane = map.createPane('northstarBoundaries');
      pane.style.zIndex = 420;
      pane.style.pointerEvents = 'none';
    }
    renderer = renderer || L.canvas({ pane: 'northstarBoundaries', padding: 0.5 });
    const layer = layers[level.key] || (layers[level.key] = L.polyline(flat(lines), {
      renderer, pane: 'northstarBoundaries', color: level.color, weight: level.width,
      opacity: 0.95, interactive: false, smoothFactor: 1
    }));
    const wanted = !!S.overlays[level.key] && !S.hidden.base && map.getZoom() >= level.minZoom;
    if (wanted && !map.hasLayer(layer)) {
      layer.addTo(map);
      // Keep the broader level on top where two run side by side.
      [...LEVELS].reverse().forEach(l => { if (layers[l.key] && map.hasLayer(layers[l.key])) layers[l.key].bringToFront(); });
    } else if (!wanted && map.hasLayer(layer)) map.removeLayer(layer);
  }

  async function syncLevel(level) {
    const on = !!S.overlays[level.key] && !S.hidden.base;
    if (!on) {
      if (layers[level.key] && map) map.removeLayer(layers[level.key]);
      window.northstarCesium?.showBoundaries?.(level, null);
      return;
    }
    let lines;
    try { lines = await read(level.key); }
    catch (_) { message('Could not load the boundary lines.'); return; }
    // The box may have been cleared while the file loaded.
    if (!S.overlays[level.key] || S.hidden.base) return;
    if (map) place(level, lines);
    window.northstarCesium?.showBoundaries?.(level, lines);
  }

  const sync = () => LEVELS.forEach(syncLevel);
  window.northstarBoundaries = { sync, levels: LEVELS };
  map?.on('zoomend', sync);
  sync();
})();

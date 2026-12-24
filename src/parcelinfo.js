/* Click a parcel while parcel lines are on: highlight it and list what the
   county or state publishes about it. */
(() => {
  // [label, field names used by the different services, kind]
  const ROWS = [
    ['Owner', ['ownname', 'PRIMARY_OWNER', 'OWNERNME1', 'OwnerName', 'OWNER', 'owner', 'OWNNAME', 'OwnerName1']],
    ['Second owner', ['ownname2', 'ADD_OWNER', 'OWNERNME2']],
    ['Situs address', ['SITE_ADDR', 'siteadd', 'PARCEL_ADDR', 'SITEADRESS', 'SitusAddressAll', 'AddressLine1', 'SITEADDRESS', 'situsAdd', 'PROP_ADDR', 'ADDRESS']],
    ['City', ['SITE_CITY', 'scity', 'CITYTOWN_NAME', 'PLACENAME', 'CityStateZip', 'situsCity', 'CITY']],
    ['Mailing address', ['mailadd', 'MAIL_ADDR', 'PSTLADRESS', 'MailAddressAll', 'OwnerAddress1']],
    ['Parcel number', ['PARCEL_APN', 'parno', 'PRINT_KEY', 'PARCELID', 'LocalParcelID', 'parcel_id', 'PARCEL_ID', 'PIN', 'APN', 'tmk', 'ACCTID', 'SPAN', 'parcelnum', 'state_parcel_id']],
    ['County', ['COUNTYNAME', 'cntyname', 'COUNTY_NAME', 'CONAME', 'County', 'county_name', 'COUNTY']],
    ['Recorded acres', ['gisacres', 'ACRES', 'DEEDACRES', 'ASSDACRES', 'GISACRES', 'GISAcres', 'TotalAcres', 'ACREAGE'], 'acres'],
    ['Land use', ['parusedesc', 'PROP_CLASS', 'PROPCLASS', 'PropType', 'StateLUC', 'USE_DESC']],
    ['Year built', ['structyear', 'YR_BLT']],
    ['Land value', ['landval', 'LAND_AV', 'LNDVALUE', 'TotalLandValue'], 'money'],
    ['Total value', ['parval', 'TOTAL_AV', 'CNTASSDVALUE', 'TotalValue'], 'money'],
    ['Last sale', ['saledatetx']],
    ['Legal description', ['legdecfull', 'LegalDescriptionShort']]
  ];

  let card = null, request = null, paneReady = false, outline = null;

  const enabled = () => !!window.northstarParcels && S.hidden.parcels === false && !S.hidden.base && S.layer !== 'blank';

  function highlight(geometry) {
    window.northstarCesium?.highlightParcel?.(geometry);
    if (!map || !window.L) return;
    if (outline) { map.removeLayer(outline); outline = null; }
    if (!geometry) return;
    if (!paneReady) {
      const pane = map.getPane('northstarParcelPick') || map.createPane('northstarParcelPick');
      pane.style.zIndex = '431';
      pane.style.pointerEvents = 'none';
      paneReady = true;
    }
    outline = L.geoJSON(geometry, { pane: 'northstarParcelPick', interactive: false, style: { color: '#ffd60a', weight: 3, opacity: 1, fillColor: '#ffd60a', fillOpacity: 0.25 } }).addTo(map);
  }

  function hide() {
    request?.abort();
    request = null;
    highlight(null);
    card?.remove();
    card = null;
  }

  function open(body) {
    if (!card) {
      card = document.createElement('section');
      card.className = 'parcel-card';
      card.setAttribute('aria-label', 'Parcel information');
      card.addEventListener('pointerdown', e => e.stopPropagation());
      card.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('.parcel-card-close')) hide(); });
      document.querySelector('#mapWrap').appendChild(card);
    }
    card.innerHTML = '<div class="parcel-card-head"><b>Parcel information</b><button type="button" class="parcel-card-close" aria-label="Close">×</button></div>' + body;
  }

  const note = text => '<p class="parcel-card-note">' + escapeText(text) + '</p>';
  const row = (label, value) => '<div class="coord-pair"><span>' + label + '</span><b translate="no">' + escapeText(value) + '</b></div>';

  function measuredArea(geometry) {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const size = ring => northstarGeodesy.areaSquareMeters('geographiclib', ring.slice(0, -1));
    return polygons.reduce((sum, [outer, ...holes]) => sum + size(outer) - holes.reduce((s, h) => s + size(h), 0), 0);
  }

  function describe({ source, feature }) {
    const values = feature.properties || {};
    let html = '';
    for (const [label, names, kind] of ROWS) {
      const name = names.find(n => values[n] !== undefined && values[n] !== null && String(values[n]).trim() !== '' && values[n] !== 0);
      if (!name) continue;
      const value = String(values[name]).trim();
      const number = Number(value);
      html += row(label, kind === 'money' && number ? '$' + number.toLocaleString('en-US') : kind === 'acres' && number ? number.toFixed(2) : value);
    }
    if (feature.geometry) html += row('Measured area', formatUnitValue(measuredArea(feature.geometry), measureUnit('area')));
    const owned = ROWS[0][1].some(n => String(values[n] || '').trim());
    return html + (owned ? '' : note('This service does not publish owner names.')) +
      note(source.state + ' · © ' + source.attribution) + note('Assessor map, not a survey.');
  }

  async function show(lat, lon) {
    hide();
    const controller = request = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    open(note('Loading parcel…'));
    try {
      const found = await window.northstarParcels.at(lat, lon, controller.signal);
      if (request !== controller) return;
      if (!found) return open(note('No parcel found here.'));
      highlight(found.feature.geometry);
      open(describe(found));
    } catch {
      if (request === controller) open(note('The parcel service is not responding. Try again.'));
    } finally {
      clearTimeout(timer);
    }
  }

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && card) hide(); });
  // Turning parcel lines off, or picking up a drawing tool, puts the card away.
  document.addEventListener('click', e => { if (card && e.target instanceof Element && e.target.closest('#parcelToggle, [data-tool], #pointTool')) setTimeout(() => { if (!enabled() || S.tool !== 'select') hide(); }); });
  window.northstarParcelInfo = { enabled, show, hide };
})();

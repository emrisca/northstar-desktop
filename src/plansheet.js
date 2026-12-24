/*
 * Printable plan sheet, laid out like a survey plat.
 * build() turns plain project data into pages of drawing primitives (points, y down).
 * toPDF() and toCanvas() draw those same primitives, so print and image match.
 */
(() => {
  const PAPER = { letter: [792, 612], tabloid: [1224, 792] };
  // Helvetica advance widths for ASCII 32-126, per 1000 units.
  const WIDTHS = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
  // Characters WinAnsi keeps above ASCII that Latin-1 does not have.
  const WIN_ANSI = { '€': 128, '…': 133, 'Œ': 140, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, 'œ': 156 };
  const inHelvetica = ch => {
    const code = ch.charCodeAt(0);
    return (code >= 32 && code < 127) || (code >= 160 && code < 256) || ch in WIN_ANSI || /^[ -~]$/.test(ch.normalize('NFD').charAt(0));
  };
  const fontOf = (size, bold) => `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`;
  let ruler;
  const textWidth = (value, size, bold) => {
    const chars = Array.from(String(value));
    // Other scripts have to be measured by the browser that will draw them.
    if (typeof document !== 'undefined' && !chars.every(inHelvetica)) {
      ruler = ruler || document.createElement('canvas').getContext('2d');
      ruler.font = fontOf(size, bold);
      return ruler.measureText(String(value)).width;
    }
    return chars.reduce((sum, ch) => sum + (WIDTHS[ch.normalize('NFD').charCodeAt(0) - 32] || 500), 0) * size / 1000 * (bold ? 1.06 : 1);
  };
  const t = (key, ...args) => {
    if (window.northstarI18n) return window.northstarI18n.t(key, ...args);
    let next = 0;
    return key.replace(/\{\}/g, () => String(args[next++]));
  };
  // Chinese and Japanese break between any two characters; other text at spaces.
  const WORDS = /(\s*)([\u3000-\u9fff\uff00-\uffef]|[^\s\u3000-\u9fff\uff00-\uffef]+)/g;

  const FEET_PER_INCH = [10, 20, 30, 40, 50, 60, 80, 100, 200, 300, 400, 500, 600, 1000, 2000, 4000, 5000, 10000, 20000, 50000, 100000, 500000];
  const METRIC_RATIO = [100, 200, 250, 500, 1000, 1250, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 250000, 500000, 1000000, 5000000];
  const AREA = { m2: [1, 'sq m'], ft2: [0.09290304, 'sq ft'], yd2: [0.83612736, 'sq yd'], ac: [4046.8564224, 'ac'], ha: [10000, 'ha'], km2: [1e6, 'sq km'], mi2: [2589988.110336, 'sq mi'] };

  const mod = angle => ((angle % 360) + 360) % 360;
  const dms = (degrees, places = 0) => {
    const scale = 10 ** places;
    const total = Math.round(Math.abs(degrees) * 3600 * scale);
    const d = Math.floor(total / (3600 * scale));
    const m = Math.floor(total / (60 * scale)) % 60;
    const s = (total % (60 * scale)) / scale;
    return d + '°' + String(m).padStart(2, '0') + "'" + s.toFixed(places).padStart(places ? places + 3 : 2, '0') + '"';
  };
  const bearing = (azimuth, places) => {
    const a = mod(azimuth);
    const north = a <= 90 || a >= 270;
    const east = a <= 180;
    const quad = north ? (east ? a : 360 - a) : (east ? 180 - a : a - 180);
    return (north ? 'N ' : 'S ') + dms(quad, places) + (east ? ' E' : ' W');
  };
  const number = (value, places) => value.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });

  // Label collision tests. Every shape is a convex polygon: a text box, or a two-point line.
  const touches = (a, b) => [a, b].every(shape => shape.every((p, i) => {
    const q = shape[(i + 1) % shape.length];
    const nx = q.y - p.y, ny = p.x - q.x;
    const span = pts => pts.map(r => r.x * nx + r.y * ny);
    const u = span(a), v = span(b);
    return Math.max(...u) > Math.min(...v) && Math.max(...v) > Math.min(...u);
  }));
  // The box a text op covers: (x, y) is its baseline, turned by angle degrees.
  const textBox = (x, y, value, size, { align, angle = 0, bold } = {}) => {
    const w = textWidth(value, size, bold) + 1.5;
    const from = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
    const c = Math.cos(angle * Math.PI / 180), k = Math.sin(angle * Math.PI / 180);
    return [[from, -size * 0.8], [from + w, -size * 0.8], [from + w, size * 0.15], [from, size * 0.15]]
      .map(([u, v]) => ({ x: x + u * c - v * k, y: y + u * k + v * c }));
  };
  const within = (p, ring) => ring.reduce((inside, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return (a.y > p.y) !== (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y) ? !inside : inside;
  }, false);

  /**
   * data: { points, lines, measures:[{a,b,name}], measurements:[{label,value}], features, info, paper,
   *   lengthUnit:{factor,label}, areaUnit, places:{distance,area,bearing}, ground, showAngles, grid:{label,unit,point} }
   */
  function build(data) {
    const G = window.northstarGeodesy;
    const [W, H] = PAPER[data.paper] || PAPER.letter;
    const big = W > 1000;
    const info = data.info || {};
    const places = data.places || { distance: 2, area: 2, bearing: 0 };
    const factor = data.ground ? data.ground.factor : 1;
    const feet = ['ft', 'US ft', 'yd', 'mi'].includes(data.lengthUnit.label);
    const distance = metres => number(metres * factor / data.lengthUnit.factor, places.distance) + ' ' + data.lengthUnit.label;
    const areaText = squareMetres => {
      const value = squareMetres * factor * factor;
      const main = AREA[data.areaUnit] || AREA.m2;
      const other = feet ? (data.areaUnit === 'ft2' ? AREA.ac : AREA.ft2) : (data.areaUnit === 'm2' ? AREA.ha : AREA.m2);
      return [main, other].map(([size, label]) => number(value / size, places.area) + ' ' + t(label));
    };

    // Curve vertices shape the drawing but are not numbered or listed.
    let number_ = 0;
    const byId = new Map(data.points.map(p => [p.id, { ...p, no: p.arc ? '' : ++number_ }]));
    const marked = () => [...byId.values()].filter(p => !p.arc);
    const lines = data.lines.map(line => ({ ...line, pts: line.ids.map(id => byId.get(id)).filter(Boolean) }))
      .filter(line => line.pts.length > 1);

    const margin = 24;
    const side = big ? 250 : 192;
    const area = { x: margin + 6, y: margin + 6, w: W - 2 * margin - side - 12, h: H - 2 * margin - 12 };

    // A local plane, north up, in metres.
    const every = [...byId.values(), ...(data.measures || []).flatMap(m => [m.a, m.b])];
    (data.features || []).forEach(ring => ring.forEach(([lon, lat]) => every.push({ lat, lon })));
    if (!every.length) return null;
    const lat0 = every.reduce((s, p) => s + p.lat, 0) / every.length;
    const lon0 = every[0].lon;
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180);
    const metres = p => ({ x: ((p.lon - lon0 + 540) % 360 - 180) * kx, y: (p.lat - lat0) * 110950 });
    const all = every.map(metres);
    const min = { x: Math.min(...all.map(q => q.x)), y: Math.min(...all.map(q => q.y)) };
    const max = { x: Math.max(...all.map(q => q.x)), y: Math.max(...all.map(q => q.y)) };
    const pad = big ? 70 : 55;
    const needed = Math.max((max.x - min.x) / (area.w - 2 * pad), (max.y - min.y) / (area.h - 2 * pad));
    const inFeet = data.lengthUnit.label === 'US ft' || data.lengthUnit.label === 'ft' || data.lengthUnit.label === 'yd' || data.lengthUnit.label === 'mi';
    const choices = inFeet ? FEET_PER_INCH.map(n => ({ n, mpp: n * 0.3048 / 72 })) : METRIC_RATIO.map(n => ({ n, mpp: n * 0.0254 / 72 }));
    const scale = choices.find(c => c.mpp >= needed) || choices[choices.length - 1];
    const mpp = Math.max(scale.mpp, needed);
    const place = p => {
      const q = metres(p);
      return { x: area.x + area.w / 2 + (q.x - (min.x + max.x) / 2) / mpp, y: area.y + area.h / 2 - (q.y - (min.y + max.y) / 2) / mpp };
    };

    const pages = [];
    let ops;
    const line = (pts, width = 0.7, options = {}) => ops.push({ t: 'path', pts, width, ...options });
    const rect = (x, y, w, h, width) => line([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], width, { close: true });
    const text = (x, y, value, size = 8, options = {}) => ops.push({ t: 'text', x, y, value: String(value), size, ...options });
    const dot = (x, y, r, fill) => ops.push({ t: 'circle', x, y, r, fill });
    const wrap = (value, width, size) => {
      const out = [];
      for (const paragraph of String(value).split('\n')) {
        let row = '';
        for (const [, space, word] of paragraph.matchAll(WORDS)) {
          const next = row ? row + (space ? ' ' : '') + word : word;
          if (row && textWidth(next, size) > width) { out.push(row); row = word; } else row = next;
        }
        out.push(row);
      }
      return out;
    };
    const fit = (value, width, size, bold) => {
      let s = String(value);
      if (textWidth(s, size, bold) <= width) return s;
      while (s.length > 1 && textWidth(s + '...', size, bold) > width) s = s.slice(0, -1);
      return s + '...';
    };
    const newPage = () => {
      ops = [];
      pages.push(ops);
      rect(margin - 6, margin - 6, W - 2 * margin + 12, H - 2 * margin + 12, 2.2);
      rect(margin, margin, W - 2 * margin, H - 2 * margin, 0.6);
    };

    // ----- drawing -----
    newPage();
    const drawn = new Set();
    const courses = [];
    const parcels = [];
    const solid = [];   // boxes of labels already placed, and point symbols
    const strokes = []; // linework labels should not sit on
    const corners = []; // interior angles waiting for a free spot
    const sides = [];   // courses waiting for labels
    const angleRows = [];
    const stroke = (pts, close) => pts.forEach((p, i) => { if (i || close) strokes.push([pts[(i - 1 + pts.length) % pts.length], p]); });
    const inArea = box => box.every(p => p.x > area.x && p.x < area.x + area.w && p.y > area.y && p.y < area.y + area.h);
    const free = (boxes, ring) => boxes.every(box => inArea(box)
      && (!ring || box.every(p => within(p, ring)))
      && !solid.some(other => touches(box, other))
      && !strokes.some(other => touches(box, other)));
    // labels: [x, y, value, size, options]. Draws them if every box is clear.
    const put = (labels, ring) => {
      const boxes = labels.map(l => textBox(...l));
      if (!free(boxes, ring)) return false;
      solid.push(...boxes);
      labels.forEach(l => text(...l));
      return true;
    };
    (data.features || []).forEach(ring => line(ring.map(([lon, lat]) => place({ lat, lon })), 0.5, { dash: [2, 3], close: true }));
    for (const p of marked()) {
      const q = place(p);
      solid.push([{ x: q.x - 3, y: q.y - 3 }, { x: q.x + 3, y: q.y - 3 }, { x: q.x + 3, y: q.y + 3 }, { x: q.x - 3, y: q.y + 3 }]);
    }
    for (const item of lines) {
      const closed = !!item.closed && item.pts.length > 2;
      const screen = item.pts.map(place);
      line(screen, closed ? 2 : 1, { close: closed });
      stroke(screen, closed);
      const azimuth = (a, b) => G.forwardAzimuth('geographiclib', [a.lon, a.lat], [b.lon, b.lat]);
      const length = (a, b) => G.lengthMeters('geographiclib', [a.lon, a.lat], [b.lon, b.lat]);
      const signed = screen.reduce((s, p, i) => { const q = screen[(i + 1) % screen.length]; return s + p.x * q.y - q.x * p.y; }, 0);
      const count = closed ? item.pts.length : item.pts.length - 1;
      let perimeter = 0;
      for (let i = 0; i < count; i++) {
        let j = (i + 1) % item.pts.length;
        if (item.pts[i].arc) continue;
        const a = item.pts[i];
        // A curve is one course: its chord bearing and the length along the arc.
        let metresLong = length(a, item.pts[j]), curved = false;
        for (let k = i + 1; item.pts[j].arc && k < i + item.pts.length; k++) {
          const next = (j + 1) % item.pts.length;
          metresLong += length(item.pts[j], item.pts[next]);
          j = next;
          curved = true;
        }
        const b = item.pts[j];
        perimeter += metresLong;
        const key = [a.id, b.id].sort().join('|');
        if (drawn.has(key)) continue;
        drawn.add(key);
        const course = { tag: (curved ? 'C' : 'L') + (courses.length + 1), from: a.no, to: b.no, bearing: bearing(azimuth(a, b), places.bearing), distance: distance(metresLong) };
        courses.push(course);
        sides.push({ course, p: screen[i], q: screen[j] });
      }
      if (!closed) continue;
      // Interior angles, from the same geodesic bearings the courses print.
      item.pts.forEach((v, i) => {
        if (v.arc) return;
        const prev = item.pts[(i - 1 + item.pts.length) % item.pts.length];
        const next = item.pts[(i + 1) % item.pts.length];
        // On screen y points down, so a positive shoelace sum is clockwise on the ground.
        const inside = signed > 0 ? mod(azimuth(v, prev) - azimuth(v, next)) : mod(azimuth(v, next) - azimuth(v, prev));
        if (data.showAngles === false) return;
        const p = screen[i];
        const unit = o => { const q = screen[o], d = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: (q.x - p.x) / d, y: (q.y - p.y) / d }; };
        const u = unit((i - 1 + screen.length) % screen.length), w = unit((i + 1) % screen.length);
        let x = u.x + w.x, y = u.y + w.y, d = Math.hypot(x, y);
        if (d < 0.05) { x = -u.y; y = u.x; d = 1; }
        const turn = inside > 180 ? -1 : 1;
        corners.push({ p, ring: screen, value: dms(inside), towards: Math.atan2(turn * y / d, turn * x / d), inside, no: v.no, parcel: item.name });
      });
      const size = G.areaSquareMeters('geographiclib', item.pts.map(p => [p.lon, p.lat]));
      parcels.push({ name: item.name, area: areaText(size), perimeter: distance(perimeter), screen });
    }
    // Parcel names: the middle of the widest span, moved up or down if that is taken.
    for (const parcel of parcels) {
      const ys = parcel.screen.map(p => p.y);
      const top = Math.min(...ys), tall = Math.max(...ys) - top;
      const nameSize = big ? 11 : 9, areaSize = big ? 9 : 7.5, step = big ? 11 : 9;
      const block = at => {
        const y = top + tall * at;
        const cuts = [];
        parcel.screen.forEach((p, i) => {
          const q = parcel.screen[(i + 1) % parcel.screen.length];
          if ((p.y > y) !== (q.y > y)) cuts.push(p.x + (q.x - p.x) * (y - p.y) / (q.y - p.y));
        });
        cuts.sort((a, b) => a - b);
        let x = 0, widest = -1;
        for (let i = 0; i + 1 < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > widest) { widest = cuts[i + 1] - cuts[i]; x = (cuts[i] + cuts[i + 1]) / 2; }
        return [[x, y - 8, parcel.name, nameSize, { align: 'center', bold: true }],
          ...parcel.area.map((value, i) => [x, y + 4 + i * step, value, areaSize, { align: 'center' }])];
      };
      if ([0.5, 0.4, 0.6, 0.3, 0.7, 0.8, 0.2].some(at => put(block(at), parcel.screen))) continue;
      const fallback = block(0.5);
      solid.push(...fallback.map(l => textBox(...l)));
      fallback.forEach(l => text(...l));
    }

    // Point numbers: around the symbol, stepping further out when crowded.
    for (const p of marked()) {
      const q = place(p), size = big ? 7.5 : 6.5;
      const at = (deg, reach) => {
        const c = Math.cos(deg * Math.PI / 180), k = Math.sin(deg * Math.PI / 180);
        return [[q.x + c * reach, q.y + k * reach + size * 0.35, p.no, size, { align: c > 0.3 ? 'left' : c < -0.3 ? 'right' : 'center', bold: true }]];
      };
      const around = [-45, -135, 45, 135, 0, 180, -90, 90, -20, -160, 20, 160];
      if (![6, 10, 15].some(reach => around.some(deg => put(at(deg, reach))))) text(q.x + 4, q.y - 4, p.no, size, { bold: true });
      dot(q.x, q.y, 2.6, false);
      dot(q.x, q.y, 0.7, true);
    }

    // Bearings and distances: along the course, either side; otherwise just the line tag.
    for (const { course, p, q } of sides) {
      const long = Math.hypot(q.x - p.x, q.y - p.y);
      let angle = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      const rad = angle * Math.PI / 180;
      const size = big ? 8 : 7;
      const at = (t, offset) => [p.x + (q.x - p.x) * t - Math.sin(rad) * offset, p.y + (q.y - p.y) * t + Math.cos(rad) * offset];
      const along = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78];
      const one = (t, offset, value) => [...at(t, offset), value, size, { align: 'center', angle }];
      const fits = Math.max(textWidth(course.bearing, size), textWidth(course.distance, size)) < long - 12;
      // Offsets for [bearing, distance]: split across the line, then both on one side.
      const layouts = [[-4, size + 3], [-size - 7, -4], [size + 3, 2 * size + 5]];
      if (fits && layouts.some(([a, b]) => along.some(t => put([one(t, a, course.bearing), one(t, b, course.distance)])))) continue;
      if ([-4, size + 3].some(offset => along.some(t => put([one(t, offset, course.tag)])))) continue;
      // Too crowded even for the tag: set it off to one side with a leader.
      const middle = at(0.5, 0);
      const led = [18, 28, 40].some(reach => [-1, 1].some(sign => {
        const end = at(0.5, sign * reach);
        if (!put([[end[0], end[1] + 2.5, course.tag, size, { align: 'center' }]])) return false;
        line([{ x: middle[0], y: middle[1] }, { x: middle[0] + (end[0] - middle[0]) * 0.75, y: middle[1] + (end[1] - middle[1]) * 0.75 }], 0.25);
        return true;
      }));
      if (!led) text(...at(0.5, -4), course.tag, size, { align: 'center', angle });
    }

    for (const m of data.measures || []) {
      const p = place(m.a), q = place(m.b);
      line([p, q], 0.6, { dash: [4, 3] });
      const label = distance(G.lengthMeters('geographiclib', [m.a.lon, m.a.lat], [m.b.lon, m.b.lat]));
      const spot = (t, dy) => [[p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t + dy, label, 7, { align: 'center', gray: 0.3 }]];
      if (![0.5, 0.35, 0.65, 0.2, 0.8].some(t => [-4, 10, -14, 20].some(dy => put(spot(t, dy))))) text(...spot(0.5, -3)[0]);
    }

    // Interior angles: inside their own corner. Without room, a tag that the angle table explains.
    for (const corner of corners) {
      const size = big ? 7 : 6;
      const half = Math.min(corner.inside, 360 - corner.inside) * Math.PI / 360;
      const spot = (value, reach, lean) => {
        const a = corner.towards + lean * half;
        return [[corner.p.x + Math.cos(a) * reach, corner.p.y + Math.sin(a) * reach + size * 0.35, value, size, { align: 'center', gray: 0.3 }]];
      };
      const search = (value, reaches) => reaches.some(reach => [0, -0.35, 0.35, -0.65, 0.65].some(lean => put(spot(value, reach, lean), corner.ring)));
      if (search(corner.value, big ? [22, 30, 38, 46] : [18, 24, 31, 38])) continue;
      const tag = 'A' + (angleRows.length + 1);
      angleRows.push([tag, corner.no, corner.parcel, corner.value]);
      if (!search(tag, [11, 16, 22, 30, 40, 52])) text(...spot(tag, 20, 0)[0]);
    }

    // ----- title column -----
    const rtl = !!(window.northstarI18n && window.northstarI18n.rtl);
    const left = W - margin - side;
    const inner = side - 16;
    const x = left + 8, mid = left + side / 2;
    line([{ x: left, y: margin }, { x: left, y: H - margin }], 1.2);
    let y = margin + 8;
    const rule = () => { line([{ x: left, y }, { x: W - margin, y }], 0.6); y += 4; };
    // Arabic reads from the right, so the column and the tables mirror.
    const across = value => rtl ? 2 * mid - value : value;
    const write = (at, ty, value, size, options = {}) => text(across(at), ty, value, size, rtl && options.align !== 'center' ? { ...options, align: 'right' } : options);
    const say = (value, size = 7, options = {}) => wrap(value, inner, size).forEach(row => { y += size + 2.5; write(options.align === 'center' ? mid : x, y, fit(row, inner, size, options.bold), size, options); });
    const small = big ? 8 : 6.5;
    say(info.title || t('PLAN OF SURVEY'), big ? 15 : 12, { bold: true, align: 'center' });
    if (info.location) say(info.location, small + 1, { align: 'center' });
    y += 5; rule();
    // North arrow and bar scale.
    const top = y + 2, arrow = big ? 44 : 34;
    ops.push({ t: 'path', pts: [{ x: mid, y: top + 9 }, { x: mid + 7, y: top + 9 + arrow }, { x: mid, y: top + arrow }], width: 0.6, close: true, fill: true });
    line([{ x: mid, y: top + 9 }, { x: mid - 7, y: top + 9 + arrow }, { x: mid, y: top + arrow }], 0.6, { close: true });
    text(mid, top + 7, 'N', 9, { bold: true, align: 'center' });
    y = top + arrow + 12;
    const exact = scale.mpp >= needed;
    const unitName = data.lengthUnit.label === 'US ft' ? 'US ft' : 'ft';
    say(!exact ? t('SCALE: AS SHOWN BY BAR') : inFeet ? t('SCALE: 1 inch = {} {}', number(scale.n, 0), unitName) : t('SCALE: 1 : {}', number(scale.n, 0)), small + 0.5, { bold: true, align: 'center' });
    // The bar is measured on the ground in the sheet's own unit.
    const unit = inFeet ? (data.lengthUnit.label === 'US ft' ? 1200 / 3937 : 0.3048) : 1;
    const barRoom = (inner - 30) * mpp / unit * factor;
    const magnitude = 10 ** Math.floor(Math.log10(barRoom));
    const bar = [5, 2, 1].map(n => n * magnitude).find(n => n <= barRoom) || magnitude;
    const barWidth = bar * unit / factor / mpp;
    const bx = mid - barWidth / 2;
    y += 5;
    for (let i = 0; i < 4; i++) {
      const sx = bx + i * barWidth / 4;
      ops.push({ t: 'path', pts: [{ x: sx, y }, { x: sx + barWidth / 4, y }, { x: sx + barWidth / 4, y: y + 5 }, { x: sx, y: y + 5 }], width: 0.6, close: true, fill: i % 2 === 0 });
    }
    y += 13;
    text(bx, y, '0', small, { align: 'center' });
    text(bx + barWidth, y, number(bar, 0) + ' ' + (inFeet ? unitName : 'm'), small, { align: 'center' });
    y += 4; rule();

    say(t('LEGEND'), small + 0.5, { bold: true });
    const sample = (width, options) => line([{ x: across(x), y: y - 2 }, { x: across(x + 22), y: y - 2 }], width, options);
    const legend = [[t('Parcel boundary'), () => sample(2)],
      [t('Line'), () => sample(1)],
      [t('Measurement'), () => sample(0.6, { dash: [4, 3] })],
      [t('Computed point (not a found monument)'), () => { dot(across(x + 11), y - 2.5, 2.6, false); dot(across(x + 11), y - 2.5, 0.7, true); }]];
    for (const [label, mark] of legend) {
      wrap(label, inner - 28, small).forEach((row, i) => { y += i ? small + 2 : small + 4; if (!i) mark(); write(x + 28, y, row, small); });
    }
    y += 6; rule();

    say(t('NOTES'), small + 0.5, { bold: true });
    const notes = [
      t('Bearings are geodetic (true north), computed from WGS 84 coordinates; not field observed.'),
      data.ground
        ? t('Distances and areas are GROUND values. Height {}, combined factor {}.', data.ground.height, data.ground.factor.toFixed(6))
        : t('Distances and areas are geodetic, on the WGS 84 ellipsoid.'),
      t('Print at 100% (actual size) to keep the written scale.'),
      info.notes
    ].filter(Boolean);
    const signatureTop = H - margin - (big ? 148 : 122);
    let n = 1;
    for (const note of notes) {
      for (const row of wrap(n + '. ' + note, inner, small)) {
        if (y + small + 2.5 > signatureTop - 2) break;
        y += small + 2.5; write(x, y, row, small);
      }
      n++; y += 2;
    }

    y = signatureTop; rule();
    say(t('SURVEYOR'), small + 0.5, { bold: true });
    const field = (label, value) => {
      y += small + (big ? 9 : 6);
      write(x, y, label, small);
      const start = x + textWidth(label, small) + 4;
      line([{ x: across(start), y: y + 2 }, { x: across(left + side - 8), y: y + 2 }], 0.4);
      if (value) write(start + 2, y, fit(value, left + side - 10 - start, small), small);
    };
    field(t('Name / firm'), info.surveyor);
    field(t('License no.'), info.license);
    field(t('Signature'), '');
    field(t('Date signed'), '');
    y += 5;
    say(t('Not a legal survey unless signed and sealed by a licensed surveyor.'), small - 0.5, { gray: 0.25 });

    // ----- schedules -----
    let sy = 0;
    const flip = value => rtl ? W - value : value;
    const side_ = rtl ? { align: 'right' } : {};
    const startSchedule = () => { newPage(); sy = margin + 22; text(flip(margin + 10), sy, (info.title || t('PLAN OF SURVEY')) + ' - ' + t('SCHEDULES'), 12, { bold: true, ...side_ }); sy += 12; };
    const table = (title, heads, widths, rows) => {
      if (!rows.length) return;
      const usable = W - 2 * margin - 20;
      const total = widths.reduce((a, b) => a + b, 0);
      const cols = widths.map(w => w / total * usable);
      const row = (cells, bold) => {
        let cx = margin + 10;
        cells.forEach((cell, i) => { text(flip(cx), sy, fit(cell, cols[i] - 6, 8, bold), 8, { bold, ...side_ }); cx += cols[i]; });
        line([{ x: margin + 10, y: sy + 4 }, { x: margin + 10 + usable, y: sy + 4 }], bold ? 0.9 : 0.25);
        sy += 13;
      };
      const header = suffix => { sy += 16; text(flip(margin + 10), sy, title + suffix, 9.5, { bold: true, ...side_ }); sy += 14; row(heads, true); };
      if (!ops || pages.length === 1 || sy + 60 > H - margin) startSchedule();
      header('');
      for (const cells of rows) {
        if (sy > H - margin - 14) { startSchedule(); header(' ' + t('(continued)')); }
        row(cells, false);
      }
    };
    const heads = (...keys) => keys.map(key => t(key));
    table(t('PARCEL AREAS'), heads('Parcel', 'Area', 'Area', 'Perimeter'), [3, 2, 2, 2], parcels.map(p => [p.name, p.area[0], p.area[1], p.perimeter]));
    table(t('ANGLE TABLE'), heads('Tag', 'At point', 'Parcel', 'Interior angle'), [1, 1, 3, 2], angleRows);
    table(t('LINE TABLE'), heads('Line', 'From', 'To', 'Bearing', 'Distance'), [1, 1, 1, 3, 2], courses.map(c => [c.tag, c.from, c.to, c.bearing, c.distance]));
    const grid = data.grid;
    table(t('POINT TABLE') + (grid ? ' ' + t('- grid: {} ({}); grid values are not ground-scaled', grid.label, grid.unit) : ''),
      heads('No.', 'Name', 'Latitude', 'Longitude', 'Northing', 'Easting'), [1, 3, 2, 2, 2, 2],
      marked().map(p => {
        const q = grid && grid.point(p);
        return [p.no, p.name, p.lat.toFixed(7), p.lon.toFixed(7), q ? q.northing.toFixed(3) : '-', q ? q.easting.toFixed(3) : '-'];
      }));
    table(t('SAVED MEASUREMENTS'), heads('Measurement', 'Value'), [3, 4], (data.measurements || []).map(m => [m.label, m.value]));

    // Footer identification on every sheet.
    const stamp = [info.client && t('Client: {}', info.client), info.job && t('Job no. {}', info.job), data.date].filter(Boolean).join('   ');
    pages.forEach((page, i) => {
      ops = page;
      text(flip(margin), H - 8, stamp, 7, side_);
      text(flip(W - margin), H - 8, t('Sheet {} of {}', i + 1, pages.length), 7, { align: rtl ? 'left' : 'right', bold: true });
    });
    return { width: W, height: H, pages, courses, parcels, angles: angleRows, scale: scale.n };
  }

  const startX = op => op.align === 'center' ? -textWidth(op.value, op.size, op.bold) / 2 : op.align === 'right' ? -textWidth(op.value, op.size, op.bold) : 0;

  function toPDF(plan) {
    const { width, height, pages } = plan;
    // Helvetica cannot write Chinese, Hindi or Arabic. Those sheets go in as
    // pictures drawn by the browser, which shapes and orders the text itself.
    const picture = typeof document !== 'undefined'
      && pages.some(ops => ops.some(op => op.t === 'text' && !Array.from(op.value).every(inHelvetica)));
    const n = value => +value.toFixed(2);
    // WinAnsi shares Latin-1 above 160; escape so the file stays ASCII.
    const escape = value => Array.from(value).map(ch => {
      const code = ch.charCodeAt(0);
      if (ch === '\\' || ch === '(' || ch === ')') return '\\' + ch;
      if (code >= 32 && code < 127) return ch;
      if (code >= 160 && code < 256) return '\\' + code.toString(8);
      if (ch in WIN_ANSI) return '\\' + WIN_ANSI[ch].toString(8);
      const plain = ch.normalize('NFD').charAt(0);
      return /^[ -~]$/.test(plain) ? plain : '?';
    }).join('');
    const content = ops => ops.map(op => {
      if (op.t === 'text') {
        const a = -(op.angle || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
        const dx = startX(op);
        return `BT ${op.gray || 0} g /${op.bold ? 'F2' : 'F1'} ${op.size} Tf ${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${n(op.x + dx * c)} ${n(height - op.y + dx * s)} Tm (${escape(op.value)}) Tj ET`;
      }
      if (op.t === 'circle') {
        const x = op.x, y = height - op.y, r = op.r, k = r * 0.5523;
        return `0.7 w [] 0 d 0 G ${op.fill ? '0' : '1'} g ${n(x + r)} ${n(y)} m ${n(x + r)} ${n(y + k)} ${n(x + k)} ${n(y + r)} ${n(x)} ${n(y + r)} c ${n(x - k)} ${n(y + r)} ${n(x - r)} ${n(y + k)} ${n(x - r)} ${n(y)} c ${n(x - r)} ${n(y - k)} ${n(x - k)} ${n(y - r)} ${n(x)} ${n(y - r)} c ${n(x + k)} ${n(y - r)} ${n(x + r)} ${n(y - k)} ${n(x + r)} ${n(y)} c b`;
      }
      const path = op.pts.map((p, i) => `${n(p.x)} ${n(height - p.y)} ${i ? 'l' : 'm'}`).join(' ');
      return `${op.width} w [${(op.dash || []).join(' ')}] 0 d 0 G 0 g 1 j ${path} ${op.fill ? 'b' : op.close ? 's' : 'S'}`;
    }).join('\n');
    const objects = [];
    const each = picture ? 3 : 2;
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => 5 + i * each + ' 0 R').join(' ')}] /Count ${pages.length} >>`;
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    pages.forEach((ops, i) => {
      const id = 5 + i * each;
      let stream, resources = '/Font << /F1 3 0 R /F2 4 0 R >>';
      if (picture) {
        const canvas = drawSheets(plan, [ops], 200);
        const url = canvas.toDataURL('image/jpeg', 0.92);
        const hex = Array.from(atob(url.slice(url.indexOf(',') + 1)), ch => ch.charCodeAt(0).toString(16).padStart(2, '0')).join('') + '>';
        objects[id + 2] = `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${hex.length} >>\nstream\n${hex}\nendstream`;
        stream = `q ${width} 0 0 ${height} 0 0 cm /Sheet Do Q`;
        resources = `/XObject << /Sheet ${id + 2} 0 R >>`;
      } else stream = content(ops);
      objects[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << ${resources} >> /Contents ${id + 1} 0 R >>`;
      objects[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    });
    let out = '%PDF-1.4\n';
    const offsets = [];
    for (let i = 1; i < objects.length; i++) { offsets[i] = out.length; out += `${i} 0 obj\n${objects[i]}\nendobj\n`; }
    const xref = out.length;
    out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < objects.length; i++) out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    return out + `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  }

  // All sheets stacked into one image at the requested resolution.
  const toCanvas = (plan, dpi = 200) => drawSheets(plan, plan.pages, dpi);
  function drawSheets(plan, pages, dpi) {
    const k = dpi / 72;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(plan.width * k);
    canvas.height = Math.round(plan.height * k * pages.length);
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    const ink = gray => { const v = Math.round((gray || 0) * 255); return `rgb(${v},${v},${v})`; };
    pages.forEach((ops, page) => {
      c.setTransform(k, 0, 0, k, 0, page * plan.height * k);
      for (const op of ops) {
        c.save();
        c.strokeStyle = '#000';
        if (op.t === 'text') {
          c.translate(op.x, op.y);
          c.rotate((op.angle || 0) * Math.PI / 180);
          c.font = fontOf(op.size, op.bold);
          c.direction = /[\u0590-\u08ff]/.test(op.value) ? 'rtl' : 'ltr';
          c.fillStyle = ink(op.gray);
          c.textAlign = op.align || 'left';
          c.fillText(op.value, 0, 0);
        } else if (op.t === 'circle') {
          c.beginPath();
          c.arc(op.x, op.y, op.r, 0, Math.PI * 2);
          c.fillStyle = op.fill ? '#000' : '#fff';
          c.lineWidth = 0.7;
          c.fill();
          c.stroke();
        } else {
          c.beginPath();
          op.pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
          if (op.close) c.closePath();
          c.lineWidth = op.width;
          c.lineJoin = 'round';
          c.setLineDash(op.dash || []);
          if (op.fill) { c.fillStyle = '#000'; c.fill(); }
          c.stroke();
        }
        c.restore();
      }
    });
    return canvas;
  }

  window.northstarPlan = { build, toPDF, toCanvas, bearing, dms };
})();

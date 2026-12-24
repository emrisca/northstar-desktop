/* Survey math: curves, intersections, resection, traverse adjustment,
   legal descriptions, triangulated surfaces, contours and volumes.
   No DOM here, so it runs under Node for the tests. */
(() => {
  const geod = () => window.geodesic.Geodesic.WGS84;
  const RAD = Math.PI / 180;
  const norm = a => (a % 360 + 360) % 360;
  const turnTo = a => { const t = norm(a); return t > 180 ? t - 360 : t; };
  const inverse = (a, b) => geod().Inverse(a.lat, a.lon, b.lat, b.lon);
  const direct = (a, azimuth, metres) => { const r = geod().Direct(a.lat, a.lon, azimuth, metres); return { lat: r.lat2, lon: r.lon2 }; };

  /* ---- Curves ---- */

  // Central angle and radius from any two of radius, arc length, chord and delta.
  function curveElements({ radius, length, chord, delta }) {
    let r = radius, d = delta === undefined ? undefined : delta * RAD;
    if (r && d === undefined) {
      if (length) d = length / r;
      else if (chord) { if (chord > 2 * r) return null; d = 2 * Math.asin(chord / (2 * r)); }
    } else if (!r && d !== undefined) {
      if (length) r = length / d;
      else if (chord) r = chord / (2 * Math.sin(d / 2));
    }
    if (!(r > 0) || !(d > 0) || d >= 2 * Math.PI) return null;
    return { radius: r, delta: d / RAD, length: r * d, chord: 2 * r * Math.sin(d / 2) };
  }

  /* The arc that leaves `start` on the chord bearing. Vertices are close enough
     that the drawn chords never sit more than a centimetre inside the true arc. */
  function arcFromChord(start, chordAzimuth, curve, turn) {
    const { radius, delta, chord } = curve;
    const sign = turn === 'L' ? -1 : 1;
    const bySag = 2 * Math.acos(Math.max(-1, 1 - 0.01 / radius)) / RAD;
    const steps = Math.min(90, Math.max(2, Math.ceil(delta / Math.max(0.5, Math.min(10, bySag)))));
    const end = direct(start, chordAzimuth, chord);
    const centre = direct(start, chordAzimuth - sign * delta / 2 + sign * 90, radius);
    const toStart = inverse(centre, start).azi1;
    const points = [];
    for (let i = 1; i < steps; i++) points.push(direct(centre, toStart + sign * delta * i / steps, radius));
    points.push(end);
    return { points, end, centre, tangentOut: norm(chordAzimuth + sign * delta / 2) };
  }

  /* "curve R radius 250 length 80", "curve L r 100 delta 30-15-00 chord N 45 E".
     Without a chord bearing the curve leaves tangent to the previous course. */
  function parseCurve(line, parseBearing) {
    const match = line.trim().match(/^(?:curve|c)\s+(left|right|l|r)\b(.*)$/i);
    if (!match) return null;
    let rest = match[2];
    let chordAzimuth;
    const bearing = rest.match(/\b(?:chord\s+bearing|cb|bearing)\s+(.+)$/i) || rest.match(/\bchord\s+([NS].+?[EW])\s*$/i);
    if (bearing) {
      const call = parseBearing(bearing[1].trim() + ' 1');
      if (!call) return null;
      chordAzimuth = call.azimuth;
      rest = rest.slice(0, bearing.index);
    }
    const parts = {};
    const pattern = /\b(radius|rad|r|length|arc|len|l|chord|ch|delta|central|d)\b\s*[=:]?\s*(\d+(?:\.\d+)?)(?:\s*[°\-]\s*(\d+)(?:\s*['\-]\s*(\d+(?:\.\d+)?)\s*"?)?\s*'?)?\s*°?/gi;
    const names = { radius: 'radius', rad: 'radius', r: 'radius', length: 'length', arc: 'length', len: 'length', l: 'length', chord: 'chord', ch: 'chord', delta: 'delta', central: 'delta', d: 'delta' };
    let found;
    while ((found = pattern.exec(rest))) {
      const [, key, whole, minutes = 0, seconds = 0] = found;
      parts[names[key.toLowerCase()]] = +whole + +minutes / 60 + +seconds / 3600;
    }
    return { turn: match[1][0].toUpperCase(), parts, chordAzimuth };
  }

  /* ---- Intersections and resection ---- */

  /* Observations of an unknown point:
       { type: 'azimuth', from, value }   bearing from a known point to it
       { type: 'distance', from, value }  metres from a known point
       { type: 'angle', from, to, value } clockwise angle seen at the unknown
     Solved by least squares on the ellipsoid from several starting places,
     which finds both answers when two circles or a line and a circle cross. */
  function solvePoint(observations) {
    const known = observations.flatMap(o => [o.from, o.to].filter(Boolean));
    const base = known[0];
    let span = 1;
    for (const p of known) span = Math.max(span, inverse(base, p).s12);
    for (const o of observations) if (o.type === 'distance') span = Math.max(span, o.value);
    const place = ([x, y]) => direct(base, Math.atan2(x, y) / RAD, Math.hypot(x, y));
    const residuals = v => {
      const p = place(v);
      return observations.map(o => {
        if (o.type === 'distance') return inverse(o.from, p).s12 - o.value;
        if (o.type === 'azimuth') {
          const r = inverse(o.from, p);
          return turnTo(r.azi1 - o.value) * RAD * Math.max(r.s12, 1);
        }
        const a = inverse(p, o.from), b = inverse(p, o.to);
        return turnTo(b.azi1 - a.azi1 - o.value) * RAD * Math.max(Math.min(a.s12, b.s12), 1);
      });
    };
    const cost = r => r.reduce((s, v) => s + v * v, 0);
    const solutions = [];
    const starts = [];
    for (const reach of [0.3, 1, 3]) for (let a = 0; a < 360; a += 45) starts.push([Math.sin(a * RAD) * span * reach, Math.cos(a * RAD) * span * reach]);
    for (const start of starts) {
      let v = start, r = residuals(v), damping = 1e-3;
      for (let i = 0; i < 40 && cost(r) > 1e-10; i++) {
        const h = 0.01;
        const dx = residuals([v[0] + h, v[1]]).map((q, k) => (q - r[k]) / h);
        const dy = residuals([v[0], v[1] + h]).map((q, k) => (q - r[k]) / h);
        let a = 0, b = 0, c = 0, g = 0, f = 0;
        r.forEach((q, k) => { a += dx[k] * dx[k]; b += dx[k] * dy[k]; c += dy[k] * dy[k]; g += dx[k] * q; f += dy[k] * q; });
        const aa = a * (1 + damping), cc = c * (1 + damping), det = aa * cc - b * b;
        if (!(Math.abs(det) > 1e-12)) break;
        const next = [v[0] - (cc * g - b * f) / det, v[1] - (aa * f - b * g) / det];
        const nr = residuals(next);
        if (cost(nr) < cost(r)) { v = next; r = nr; damping /= 4; } else damping *= 8;
      }
      // A resection has a spurious answer at a known point itself; leave those out.
      const p = place(v);
      if (Math.sqrt(cost(r)) < 0.02 && known.every(k => inverse(k, p).s12 > 0.05) && !solutions.some(s => inverse(s, p).s12 < 0.5)) solutions.push(p);
    }
    return solutions;
  }

  /* ---- Traverse adjustment ---- */

  /* courses: [{ azimuth, length }] in metres. The end should be `closing`
     metres east and north of the start (0,0 for a loop). Returns the courses
     with the error shared out by the compass (Bowditch) or transit rule. */
  function adjustTraverse(courses, method, closing = { x: 0, y: 0 }) {
    const legs = courses.map(c => ({ x: c.length * Math.sin(c.azimuth * RAD), y: c.length * Math.cos(c.azimuth * RAD), length: c.length }));
    const sum = key => legs.reduce((s, l) => s + key(l), 0);
    const ex = sum(l => l.x) - closing.x, ey = sum(l => l.y) - closing.y;
    const total = sum(l => l.length), tx = sum(l => Math.abs(l.x)), ty = sum(l => Math.abs(l.y));
    return legs.map(l => {
      const wx = method === 'transit' && tx ? Math.abs(l.x) / tx : l.length / total;
      const wy = method === 'transit' && ty ? Math.abs(l.y) / ty : l.length / total;
      const x = l.x - ex * wx, y = l.y - ey * wy;
      return { azimuth: norm(Math.atan2(x, y) / RAD), length: Math.hypot(x, y) };
    });
  }

  /* ---- Legal description ---- */

  function dms(degrees) {
    const total = Math.round(Math.abs(degrees) * 3600);
    return Math.floor(total / 3600) + '°' + String(Math.floor(total % 3600 / 60)).padStart(2, '0') + "'" + String(total % 60).padStart(2, '0') + '"';
  }
  const DIRECTIONS = { N: 'North', S: 'South', E: 'East', W: 'West' };
  function legalBearing(azimuth) {
    const a = norm(azimuth);
    const ns = a <= 90 || a >= 270 ? 'N' : 'S';
    const ew = a <= 180 ? 'E' : 'W';
    const angle = a <= 90 ? a : a <= 180 ? 180 - a : a <= 270 ? a - 180 : 360 - a;
    return DIRECTIONS[ns] + ' ' + dms(angle) + ' ' + DIRECTIONS[ew];
  }

  /* courses: { azimuth, length, to } or { curve: {turn, radius, delta, length,
     chord, chordAzimuth}, to }; lengths already in the chosen unit. */
  function legalDescription({ beginning, courses, unit, area, basis, places = 2 }) {
    const n = v => v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
    const lines = ['Beginning at ' + beginning + ';'];
    courses.forEach((course, i) => {
      const to = i === courses.length - 1 ? 'the Point of Beginning' : course.to;
      const c = course.curve;
      lines.push(c
        ? 'thence along a curve to the ' + (c.turn === 'L' ? 'left' : 'right') + ' having a radius of ' + n(c.radius) + ' ' + unit + ', a central angle of ' + dms(c.delta) + ', an arc length of ' + n(c.length) + ' ' + unit + ', and a chord which bears ' + legalBearing(c.chordAzimuth) + ', ' + n(c.chord) + ' ' + unit + ', to ' + to
        : 'thence ' + legalBearing(course.azimuth) + ', a distance of ' + n(course.length) + ' ' + unit + ' to ' + to);
      lines[lines.length - 1] += i === courses.length - 1 ? '.' : ';';
    });
    if (area) lines.push('Containing ' + area + ', more or less.');
    if (basis) lines.push('Basis of bearings: ' + basis);
    return lines.join('\n\n');
  }

  /* ---- Surface ---- */

  // Bowyer-Watson Delaunay triangulation of [{x, y}]; returns index triples.
  function triangulate(input) {
    const n = input.length;
    if (n < 3) return [];
    const xs = input.map(p => p.x), ys = input.map(p => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1) * 1000;
    const pts = input.concat([{ x: cx - size, y: cy - size }, { x: cx + size, y: cy - size }, { x: cx, y: cy + size }]);
    const circle = (a, b, c) => {
      const A = pts[a], bx = pts[b].x - A.x, by = pts[b].y - A.y, qx = pts[c].x - A.x, qy = pts[c].y - A.y;
      const d = 2 * (bx * qy - by * qx);
      if (!d) return null;
      const ux = (qy * (bx * bx + by * by) - by * (qx * qx + qy * qy)) / d;
      const uy = (bx * (qx * qx + qy * qy) - qx * (bx * bx + by * by)) / d;
      return { v: [a, b, c], x: A.x + ux, y: A.y + uy, r: ux * ux + uy * uy };
    };
    let triangles = [circle(n, n + 1, n + 2)];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const edges = new Map();
      triangles = triangles.filter(t => {
        if ((p.x - t.x) ** 2 + (p.y - t.y) ** 2 > t.r * (1 + 1e-12)) return true;
        for (let k = 0; k < 3; k++) {
          const a = t.v[k], b = t.v[(k + 1) % 3], key = Math.min(a, b) + ',' + Math.max(a, b);
          if (edges.has(key)) edges.delete(key); else edges.set(key, [a, b]);
        }
        return false;
      });
      for (const [a, b] of edges.values()) { const t = circle(a, b, i); if (t) triangles.push(t); }
    }
    return triangles.filter(t => t.v.every(i => i < n)).map(t => t.v);
  }

  // Contour segments at every multiple of the interval, joined into paths.
  function contours(points, triangles, interval) {
    const zs = points.map(p => p.z);
    const low = Math.min(...zs), high = Math.max(...zs);
    if (!(interval > 0) || (high - low) / interval > 500) return null;
    const out = [];
    for (let k = Math.ceil(low / interval); k * interval <= high; k++) {
      const z = k * interval;
      // A vertex exactly on the level counts as just above it.
      const above = i => points[i].z >= z;
      const nodes = new Map();
      const segments = [];
      const cross = (a, b) => {
        const key = a < b ? a + ',' + b : b + ',' + a;
        if (!nodes.has(key)) {
          const p = points[Math.min(a, b)], q = points[Math.max(a, b)];
          const t = (z - p.z) / (q.z - p.z);
          nodes.set(key, { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        }
        return key;
      };
      for (const tri of triangles) {
        const ends = [];
        for (let e = 0; e < 3; e++) { const a = tri[e], b = tri[(e + 1) % 3]; if (above(a) !== above(b)) ends.push(cross(a, b)); }
        if (ends.length === 2) segments.push(ends);
      }
      const links = new Map();
      segments.forEach((s, i) => s.forEach(key => { (links.get(key) || links.set(key, []).get(key)).push(i); }));
      const used = new Set();
      const walk = (key, path) => {
        for (;;) {
          const next = (links.get(key) || []).find(i => !used.has(i));
          if (next === undefined) return path;
          used.add(next);
          key = segments[next][0] === key ? segments[next][1] : segments[next][0];
          path.push(nodes.get(key));
        }
      };
      segments.forEach((s, i) => {
        if (used.has(i)) return;
        used.add(i);
        const forward = walk(s[1], [nodes.get(s[1])]);
        const back = walk(s[0], [nodes.get(s[0])]);
        out.push({ z, level: k, path: back.reverse().concat(forward) });
      });
    }
    return out;
  }

  // Volume between the triangulated surface and a level plane. x, y, z in metres.
  function volumes(points, triangles, base) {
    let cut = 0, fill = 0, area = 0;
    const size = (a, b, c) => Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    const add = (a, b, c) => {
      const v = size(a, b, c) * (a.h + b.h + c.h) / 3;
      if (v > 0) cut += v; else fill -= v;
    };
    for (const tri of triangles) {
      const corners = tri.map(i => ({ x: points[i].x, y: points[i].y, h: points[i].z - base }));
      area += size(...corners);
      const odd = [0, 1, 2].find(i => (corners[i].h > 0) !== (corners[(i + 1) % 3].h > 0) && (corners[i].h > 0) !== (corners[(i + 2) % 3].h > 0));
      if (odd === undefined) { add(...corners); continue; }
      // Split where the surface crosses the plane: one triangle and one quad.
      const a = corners[odd], b = corners[(odd + 1) % 3], c = corners[(odd + 2) % 3];
      const mid = (p, q) => { const t = p.h / (p.h - q.h); return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, h: 0 }; };
      const ab = mid(a, b), ac = mid(a, c);
      add(a, ab, ac); add(ab, b, c); add(ab, c, ac);
    }
    return { cut, fill, area };
  }

  window.northstarCogo = { curveElements, arcFromChord, parseCurve, solvePoint, adjustTraverse, legalDescription, legalBearing, dms, triangulate, contours, volumes };
})();

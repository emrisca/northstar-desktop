/* Shapefile and GeoPackage reading, without libraries. Both end up as GeoJSON
   features in WGS 84. `toWgs84(definition)` returns a converter for a WKT
   coordinate system, or null when the data is already longitude/latitude. */
(() => {
  const text = (bytes, encoding = 'utf-8') => new TextDecoder(encoding).decode(bytes);
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  /* ---- ZIP ---- */
  async function unzip(bytes) {
    const v = view(bytes);
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('This ZIP file is damaged.');
    const files = {};
    let at = v.getUint32(end + 16, true);
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLength = v.getUint16(at + 28, true);
      const local = v.getUint32(at + 42, true);
      const name = text(bytes.subarray(at + 46, at + 46 + nameLength));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const packed = bytes.subarray(start, start + size);
      if (!name.endsWith('/') && !name.startsWith('__MACOSX')) {
        if (method === 0) files[name] = packed;
        else if (method === 8) files[name] = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        else throw new Error('This ZIP file uses an unsupported compression.');
      }
      at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return files;
  }

  /* ---- Shapefile ---- */
  function dbfRows(bytes) {
    if (!bytes) return [];
    const v = view(bytes);
    const count = v.getUint32(4, true), head = v.getUint16(8, true), size = v.getUint16(10, true);
    const fields = [];
    for (let at = 32; at < head - 1 && bytes[at] !== 0x0d; at += 32) fields.push({ name: text(bytes.subarray(at, at + 11)).replace(/\0.*$/, ''), length: bytes[at + 16] });
    return Array.from({ length: count }, (_, i) => {
      let at = head + i * size + 1;
      const row = {};
      for (const f of fields) { row[f.name] = text(bytes.subarray(at, at + f.length)).replace(/\0/g, '').trim(); at += f.length; }
      return row;
    });
  }

  function shapefile(shp, dbf, prj, toWgs84) {
    const v = view(shp);
    if (v.getUint32(0) !== 9994) throw new Error('This is not a shapefile.');
    const convert = (prj && toWgs84(text(prj))) || (c => c);
    const rows = dbfRows(dbf);
    const features = [];
    const xy = at => convert([v.getFloat64(at, true), v.getFloat64(at + 8, true)]);
    for (let at = 100, record = 0; at + 12 <= shp.length; record++) {
      const length = v.getUint32(at + 4) * 2;
      const body = at + 8;
      const type = v.getUint32(body, true) % 10;
      let geometry = null;
      if (type === 1) geometry = { type: 'Point', coordinates: xy(body + 4) };
      else if (type === 8) geometry = { type: 'MultiPoint', coordinates: Array.from({ length: v.getUint32(body + 36, true) }, (_, i) => xy(body + 40 + i * 16)) };
      else if (type === 3 || type === 5) {
        const parts = v.getUint32(body + 36, true), count = v.getUint32(body + 40, true);
        const first = i => v.getUint32(body + 44 + i * 4, true);
        const points = body + 44 + parts * 4;
        const rings = Array.from({ length: parts }, (_, p) => {
          const to = p + 1 < parts ? first(p + 1) : count;
          return Array.from({ length: to - first(p) }, (_, i) => xy(points + (first(p) + i) * 16));
        });
        geometry = { type: type === 5 ? 'Polygon' : 'MultiLineString', coordinates: rings };
      }
      if (geometry) features.push({ type: 'Feature', properties: rows[record] || {}, geometry });
      at = body + length;
    }
    return features;
  }

  /* ---- SQLite, read only: enough to walk ordinary tables ---- */
  function sqlite(bytes) {
    if (text(bytes.subarray(0, 15)) !== 'SQLite format 3') throw new Error('This is not a GeoPackage.');
    const v = view(bytes);
    const pageSize = v.getUint16(16) === 1 ? 65536 : v.getUint16(16);
    const usable = pageSize - bytes[20];
    const encoding = ['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][v.getUint32(56)];
    function varint(at) {
      let value = 0;
      for (let i = 0; i < 8; i++) {
        value = value * 128 + (bytes[at + i] & 127);
        if (!(bytes[at + i] & 128)) return [value, at + i + 1];
      }
      return [value * 256 + bytes[at + 8], at + 9];
    }
    function record(payload) {
      const p = view(payload);
      let [headerEnd, at] = varintIn(payload, 0);
      let data = headerEnd;
      const values = [];
      while (at < headerEnd) {
        let type;
        [type, at] = varintIn(payload, at);
        if (type === 0) values.push(null);
        else if (type <= 6) {
          const width = [0, 1, 2, 3, 4, 6, 8][type];
          let n = 0n;
          for (let i = 0; i < width; i++) n = (n << 8n) | BigInt(payload[data + i]);
          values.push(Number(BigInt.asIntN(width * 8, n)));
          data += width;
        } else if (type === 7) { values.push(p.getFloat64(data)); data += 8; }
        else if (type === 8 || type === 9) values.push(type - 8);
        else {
          const width = Math.floor((type - 12) / 2);
          const slice = payload.subarray(data, data + width);
          values.push(type % 2 ? text(slice, encoding) : slice);
          data += width;
        }
      }
      return values;
    }
    function varintIn(buffer, at) {
      let value = 0;
      for (;;) { value = value * 128 + (buffer[at] & 127); if (!(buffer[at++] & 128)) return [value, at]; }
    }
    function rows(page, out = []) {
      const start = (page - 1) * pageSize;
      const head = start + (page === 1 ? 100 : 0);
      const kind = bytes[head];
      const cells = v.getUint16(head + 3);
      for (let i = 0; i < cells; i++) {
        const cell = start + v.getUint16(head + (kind === 5 ? 12 : 8) + i * 2);
        if (kind === 5) { rows(v.getUint32(cell), out); continue; }
        if (kind !== 13) throw new Error('This GeoPackage uses a table layout that cannot be read.');
        let [size, at] = varint(cell);
        let rowid;
        [rowid, at] = varint(at);
        const most = usable - 35;
        let local = size;
        if (size > most) {
          const least = Math.floor((usable - 12) * 32 / 255) - 23;
          const spill = least + (size - least) % (usable - 4);
          local = spill <= most ? spill : least;
        }
        const payload = new Uint8Array(size);
        payload.set(bytes.subarray(at, at + local));
        let next = size > local ? v.getUint32(at + local) : 0;
        for (let filled = local; next && filled < size;) {
          const from = (next - 1) * pageSize;
          const take = Math.min(usable - 4, size - filled);
          payload.set(bytes.subarray(from + 4, from + 4 + take), filled);
          filled += take;
          next = v.getUint32(from);
        }
        out.push({ rowid, values: record(payload) });
      }
      if (kind === 5) rows(v.getUint32(head + 8), out);
      return out;
    }
    const tables = {};
    for (const { values: [type, name, , root, sql] } of rows(1)) {
      if (type !== 'table' || !root) continue;
      const inside = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'));
      const columns = [];
      let depth = 0, from = 0;
      for (let i = 0; i <= inside.length; i++) {
        if (inside[i] === '(') depth++;
        else if (inside[i] === ')') depth--;
        else if (i === inside.length || (inside[i] === ',' && !depth)) {
          const part = inside.slice(from, i).trim();
          from = i + 1;
          if (!/^(constraint|primary|unique|check|foreign)\b/i.test(part)) columns.push(part.match(/^["`\[]?([^"`\]\s]+)/)[1].toLowerCase());
        }
      }
      tables[name.toLowerCase()] = () => rows(root).map(r => Object.fromEntries(columns.map((c, i) => [c, r.values[i] ?? null])));
    }
    return tables;
  }

  /* ---- Well-known binary ---- */
  function wkb(bytes, convert) {
    const v = view(bytes);
    let at = 0;
    function read() {
      const little = bytes[at++] === 1;
      let type = v.getUint32(at, little);
      at += 4;
      // ISO (1000s) and extended (high bit) forms of Z and M.
      let dims = 2 + (type & 0x80000000 ? 1 : 0) + (type & 0x40000000 ? 1 : 0);
      type &= 0x0fffffff;
      if (type >= 1000) { dims = 2 + (type >= 3000 ? 2 : 1); type %= 1000; }
      const count = () => { const n = v.getUint32(at, little); at += 4; return n; };
      const point = () => { const c = [v.getFloat64(at, little), v.getFloat64(at + 8, little)]; at += 8 * dims; return convert(c); };
      const list = f => Array.from({ length: count() }, f);
      if (type === 1) return { type: 'Point', coordinates: point() };
      if (type === 2) return { type: 'LineString', coordinates: list(point) };
      if (type === 3) return { type: 'Polygon', coordinates: list(() => list(point)) };
      if (type === 4) return { type: 'MultiPoint', coordinates: list(() => read().coordinates) };
      if (type === 5) return { type: 'MultiLineString', coordinates: list(() => read().coordinates) };
      if (type === 6) return { type: 'MultiPolygon', coordinates: list(() => read().coordinates) };
      throw new Error('This GeoPackage has a curved or unsupported shape.');
    }
    return read();
  }

  function geopackage(bytes, toWgs84) {
    const tables = sqlite(bytes);
    if (!tables.gpkg_geometry_columns) throw new Error('This GeoPackage has no map layers.');
    const systems = tables.gpkg_spatial_ref_sys();
    const features = [];
    for (const layer of tables.gpkg_geometry_columns()) {
      const system = systems.find(s => s.srs_id === layer.srs_id);
      const convert = (system && layer.srs_id !== 4326 && layer.srs_id > 0 && toWgs84(system.definition)) || (c => c);
      const read = tables[String(layer.table_name).toLowerCase()];
      if (!read) continue;
      const column = String(layer.column_name).toLowerCase();
      for (const row of read()) {
        const blob = row[column];
        if (!blob || blob[0] !== 0x47 || blob[1] !== 0x50 || blob[3] & 0x10) continue;
        const envelope = [0, 32, 48, 48, 64][(blob[3] >> 1) & 7];
        const properties = { ...row };
        delete properties[column];
        features.push({ type: 'Feature', properties, geometry: wkb(blob.subarray(8 + envelope), convert) });
      }
    }
    return features;
  }

  /* files: { name: Uint8Array } */
  async function read(files, toWgs84) {
    let all = { ...files };
    for (const [name, bytes] of Object.entries(files)) if (/\.zip$/i.test(name)) Object.assign(all, await unzip(bytes));
    const names = Object.keys(all);
    const features = [];
    for (const name of names) {
      if (/\.gpkg$/i.test(name)) features.push(...geopackage(all[name], toWgs84));
      if (/\.shp$/i.test(name)) {
        const stem = name.slice(0, -4).toLowerCase();
        const part = ext => all[names.find(n => n.toLowerCase() === stem + ext)];
        features.push(...shapefile(all[name], part('.dbf'), part('.prj'), toWgs84));
      }
    }
    if (!features.length) throw new Error('No map shapes were found. For a shapefile, choose the .shp with its .dbf and .prj, or a ZIP of them.');
    return features;
  }

  window.northstarGIS = { read, unzip };
})();

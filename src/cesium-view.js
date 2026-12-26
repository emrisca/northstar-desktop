/*
 * Optional 3D globe renderer for Northstar.
 *
 * CesiumJS is loaded on demand so 2D users never download it. The globe uses
 * free raster imagery and an ellipsoid terrain model, so it works without a
 * Cesium ion token or account. Project points, lines and fills are mirrored
 * from northstarApp.S into a private data source. Waypoints can be dragged in
 * 3D and line vertices picked from the globe; each drop is one undoable edit,
 * the same as a drag on the 2D map.
 */
(() => {
  const CESIUM_VERSION = '1.146.0';
  // Loaded from this folder, not a CDN, so the globe works with no connection.
  // The version stays here because the app reports it and Cesium warns when a
  // build's assets do not match the library it loaded.
  const CESIUM_BASE = 'vendor/cesium/Build/Cesium/';
  const CESIUM_SCRIPT = `${CESIUM_BASE}Cesium.js`;
  const CESIUM_STYLES = `${CESIUM_BASE}Widgets/widgets.css`;

  const RASTERS = {
    street: {
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      maximumLevel: 19,
      credit: '© OpenStreetMap contributors'
    },
    aerial: {
      url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 19,
      credit: 'USGS The National Map'
    },
    imagery: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false',
      maximumLevel: 19,
      credit: 'Esri, Maxar, Earthstar Geographics'
    },
    imageryClarity: {
      url: 'https://clarity.maptiles.arcgis.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 19,
      credit: 'Esri, Maxar, Earthstar Geographics'
    },
    topo: {
      url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 16,
      credit: 'USGS The National Map'
    },
    topoOpen: {
      url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
      maximumLevel: 17,
      credit: '© OpenTopoMap contributors, CC-BY-SA'
    },
    hot: {
      url: 'https://tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
      maximumLevel: 20,
      credit: '© OpenStreetMap contributors, HOT'
    },
    esriGray: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}?blankTile=false',
      maximumLevel: 16,
      credit: 'Esri'
    },
    esriDarkGray: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}?blankTile=false',
      maximumLevel: 16,
      credit: 'Esri'
    },
    esriNatgeo: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}?blankTile=false',
      maximumLevel: 16,
      credit: 'National Geographic, Esri'
    },
    eoxS2: {
      url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
      maximumLevel: 14,
      credit: 'EOxCloudless by EOX IT Services, Copernicus data, CC BY-NC-SA 4.0'
    }
  };

  // MapLibre-only styles are shown on the globe as the closest free raster look
  // instead of silently failing. Blank stays blank so offline use remains honest.
  const GLOBE_ALIASES = {
    openmaptiles: 'street',
    openTopoVector: 'topoOpen',
    positron: 'esriGray',
    darkMatter: 'esriDarkGray',
    naip: 'aerial',
    openHistoricalMap: 'street',
    ohmWoodblock: 'street',
    ohmJapaneseScroll: 'street',
    ohmRailway: 'street'
  };

  let loadPromise = null;
  let viewer = null;
  let dataSource = null;
  let active = false;
  let activationToken = 0;
  let clickHandler = null;
  const overlayLayers = new Map();
  let parcelSource = null;

  // The same reference overlays the 2D map offers, stacked above the basemap.
  function syncOverlays() {
    if (!viewer) return;
    const wanted = typeof globeOverlays === 'function' ? globeOverlays() : [];
    for (const [url, layer] of overlayLayers) {
      if (!wanted.some(o => o.url === url)) { viewer.imageryLayers.remove(layer); overlayLayers.delete(url); }
    }
    for (const spec of wanted) {
      let layer = overlayLayers.get(spec.url);
      if (!layer) {
        layer = viewer.imageryLayers.addImageryProvider(new window.Cesium.UrlTemplateImageryProvider({
          url: spec.url,
          maximumLevel: spec.maximumLevel,
          tilingScheme: new window.Cesium.WebMercatorTilingScheme()
        }));
        overlayLayers.set(spec.url, layer);
      }
      layer.alpha = spec.alpha;
      viewer.imageryLayers.raiseToTop(layer);
    }
    viewer.scene.requestRender();
    window.northstarBoundaries?.sync();
  }

  // Boundary outlines, one imagery layer per level. They are drawn into map tiles
  // rather than as ground lines, which break into dashes over 3D terrain.
  const boundaryShown = new Map();
  function showBoundaries(level, lines) {
    if (!viewer) return;
    const layers = viewer.imageryLayers;
    let entry = boundaryShown.get(level.key);
    if (!lines) {
      if (entry) { layers.remove(entry.layer); boundaryShown.delete(level.key); viewer.scene.requestRender(); }
      return;
    }
    if (!entry) {
      entry = { order: window.northstarBoundaries.levels.indexOf(level), layer: layers.addImageryProvider(boundaryTiles(level, lines)) };
      boundaryShown.set(level.key, entry);
    }
    // Broader levels go on top, so they win where two run side by side.
    [...boundaryShown.values()].sort((a, b) => b.order - a.order).forEach(e => layers.raiseToTop(e.layer));
    viewer.scene.requestRender();
  }
  function boundaryTiles(level, lines) {
    const Cesium = window.Cesium;
    const size = 512;
    // Lines as fractions of the Web Mercator world, each with its bounding box.
    const paths = lines.map(line => {
      const xy = new Float64Array(line.length);
      let west = 1, east = 0, north = 1, south = 0;
      for (let i = 0; i < line.length; i += 2) {
        const sin = Math.sin(Math.max(-85.05, Math.min(85.05, line[i + 1])) * Math.PI / 180);
        const x = (line[i] + 180) / 360, y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
        xy[i] = x; xy[i + 1] = y;
        west = Math.min(west, x); east = Math.max(east, x); north = Math.min(north, y); south = Math.max(south, y);
      }
      return { xy, west, east, north, south };
    });
    const provider = new Cesium.UrlTemplateImageryProvider({
      url: 'boundaries', tileWidth: size, tileHeight: size, maximumLevel: 18, tilingScheme: new Cesium.WebMercatorTilingScheme()
    });
    provider.requestImage = (column, row, zoom) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      if (zoom < level.minZoom) return Promise.resolve(canvas);
      const world = 2 ** zoom, pad = 4 / size / world;
      const left = column / world, top = row / world, right = left + 1 / world, bottom = top + 1 / world;
      const context = canvas.getContext('2d');
      context.strokeStyle = level.color;
      context.lineWidth = level.width * 1.6;
      context.lineJoin = 'round';
      context.beginPath();
      for (const path of paths) {
        if (path.east < left - pad || path.west > right + pad || path.south < top - pad || path.north > bottom + pad) continue;
        const xy = path.xy;
        context.moveTo((xy[0] - left) * world * size, (xy[1] - top) * world * size);
        for (let i = 2; i < xy.length; i += 2) context.lineTo((xy[i] - left) * world * size, (xy[i + 1] - top) * world * size);
      }
      context.stroke();
      return Promise.resolve(canvas);
    };
    return provider;
  }

  // Parcel lines, draped on the ground. parcels.js hands over GeoJSON, or null to clear.
  // They are one batched primitive, and the old one stays up until the new one is
  // built, so the lines do not blink as the view moves.
  let parcelShown = null;
  let parcelRequest = 0;
  async function showParcels(data) {
    if (!viewer) return;
    const Cesium = window.Cesium;
    const request = ++parcelRequest;
    const ground = viewer.scene.groundPrimitives;
    const color = Cesium.ColorGeometryInstanceAttribute.fromColor(Cesium.Color.fromCssColorString('#ff9100'));
    const instances = [];
    for (const feature of data?.features || []) {
      const g = feature.geometry;
      const polygons = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const ring of polygons.flat()) {
        const positions = Cesium.Cartesian3.fromDegreesArray(ring.flatMap(p => [p[0], p[1]]));
        if (positions.length > 1) instances.push(new Cesium.GeometryInstance({ geometry: new Cesium.GroundPolylineGeometry({ positions, width: 2.5 }), attributes: { color } }));
      }
    }
    if (!instances.length) {
      if (parcelShown) ground.remove(parcelShown);
      parcelShown = null;
      viewer.scene.requestRender();
      return;
    }
    await Cesium.GroundPolylinePrimitive.initializeTerrainHeights();
    if (request !== parcelRequest || !viewer) return;
    const next = ground.add(new Cesium.GroundPolylinePrimitive({ geometryInstances: instances, appearance: new Cesium.PolylineColorAppearance(), allowPicking: false }));
    const previous = parcelShown;
    parcelShown = next;
    const stop = viewer.scene.postRender.addEventListener(() => {
      if (next.isDestroyed() || next.ready) {
        stop();
        if (previous && !previous.isDestroyed()) ground.remove(previous);
      }
      viewer.scene.requestRender();
    });
    viewer.scene.requestRender();
  }

  // The parcel picked for information: a light wash and a slightly heavier edge.
  let highlightSource = null;
  function highlightParcel(geometry) {
    if (!viewer) return;
    const Cesium = window.Cesium;
    if (!highlightSource) {
      highlightSource = new Cesium.CustomDataSource('parcel-highlight');
      viewer.dataSources.add(highlightSource);
    }
    highlightSource.entities.removeAll();
    const polygons = !geometry ? [] : geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const color = Cesium.Color.fromCssColorString('#ffd60a');
    for (const rings of polygons) {
      const [outer, ...holes] = rings.map(ring => Cesium.Cartesian3.fromDegreesArray(ring.flatMap(p => [p[0], p[1]])));
      highlightSource.entities.add({ polygon: { hierarchy: new Cesium.PolygonHierarchy(outer, holes.map(h => new Cesium.PolygonHierarchy(h))), material: color.withAlpha(0.28), classificationType: Cesium.ClassificationType.BOTH } });
      for (const positions of [outer, ...holes]) highlightSource.entities.add({ polyline: { positions, width: 3.5, material: color, clampToGround: true } });
    }
    viewer.scene.requestRender();
  }
  let pressPosition = null;
  let dragCandidate = null;
  let lastDataStamp = '';
  const signatures = new WeakMap();
  let lastBaseLayer = '';
  let moveSaveTimer = 0;
  let startingView = false;
  let terrainActive = false;

  const app = () => window.northstarApp;
  const canvasHost = () => document.querySelector('#cesiumMap');
  const message = (text) => {
    try { app()?.message?.(text); } catch {}
  };

  function globeLayerFor(layer) {
    if (layer === 'blank') return 'blank';
    if (RASTERS[layer]) return layer;
    return GLOBE_ALIASES[layer] || 'street';
  }

  // Can the globe draw this basemap as-is, or would it have to substitute one?
  function supportsLayer(layer) {
    return layer === 'blank' || !!RASTERS[layer] || !!GLOBE_ALIASES[layer];
  }


  function ensureCesium() {
    if (window.Cesium?.Viewer) return Promise.resolve(window.Cesium);
    if (loadPromise) return loadPromise;

    window.CESIUM_BASE_URL = CESIUM_BASE;
    loadPromise = new Promise((resolve, reject) => {
      let style = document.querySelector('#cesiumWidgetsStyles');
      if (!style) {
        style = document.createElement('link');
        style.id = 'cesiumWidgetsStyles';
        style.rel = 'stylesheet';
        style.href = CESIUM_STYLES;
        document.head.appendChild(style);
      }

      const removeScript = () => document.querySelector('script[data-northstar-cesium]')?.remove();
      const timer = setTimeout(() => {
        removeScript();
        reject(new Error('CesiumJS download timed out.'));
      }, 25000);
      const finish = () => {
        clearTimeout(timer);
        if (window.Cesium?.Viewer) resolve(window.Cesium);
        else reject(new Error('CesiumJS loaded without a Viewer API.'));
      };
      const fail = () => {
        clearTimeout(timer);
        removeScript();
        reject(new Error('CesiumJS could not be downloaded.'));
      };
      const existing = document.querySelector('script[data-northstar-cesium]');
      if (existing) {
        existing.addEventListener('load', finish, { once: true });
        existing.addEventListener('error', fail, { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = CESIUM_SCRIPT;
      script.async = true;
      script.dataset.northstarCesium = 'true';
      script.onload = finish;
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch((error) => {
      loadPromise = null;
      throw error;
    });
    return loadPromise;
  }

  function zoomToHeight(lat, zoom) {
    const canvasHeight = viewer?.scene?.canvas?.clientHeight || window.innerHeight || 800;
    const fov = viewer?.camera?.frustum?.fovy || Math.PI / 3;
    const metersPerPixel = 40075016.686 * Math.max(0.08, Math.cos(lat * Math.PI / 180)) / (256 * 2 ** zoom);
    const groundHeight = metersPerPixel * canvasHeight;
    return Math.max(35, groundHeight / (2 * Math.tan(fov / 2)));
  }

  function cameraZoom() {
    if (!viewer) return app()?.S?.zoom || 15;
    const Cesium = window.Cesium;
    try {
      const rectangle = viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
      if (rectangle) {
        const lonSpan = Cesium.Math.toDegrees(rectangle.east - rectangle.west);
        const canvasWidth = viewer.scene.canvas.clientWidth || window.innerWidth || 1000;
        if (lonSpan > 0 && lonSpan < 359) {
          const zoom = Math.log2(360 * canvasWidth / (256 * lonSpan));
          if (Number.isFinite(zoom)) return Math.max(2, Math.min(23, zoom));
        }
      }
    } catch {}
    const carto = Cesium.Cartographic.fromCartesian(viewer.camera.positionWC);
    if (!carto) return app()?.S?.zoom || 15;
    const height = Math.max(10, carto.height);
    const lat = Cesium.Math.toDegrees(carto.latitude);
    const canvasHeight = viewer.scene.canvas.clientHeight || window.innerHeight || 800;
    const fov = viewer.camera.frustum.fovy || Math.PI / 3;
    const groundHeight = 2 * height * Math.tan(fov / 2);
    const metersPerPixel = groundHeight / Math.max(1, canvasHeight);
    const zoom = Math.log2(40075016.686 * Math.max(0.08, Math.cos(lat * Math.PI / 180)) / (256 * metersPerPixel));
    return Math.max(2, Math.min(23, zoom));
  }

  function cameraCenter() {
    if (!viewer) return null;
    const Cesium = window.Cesium;
    const canvas = viewer.scene.canvas;
    const center = Cesium.Cartesian2.fromElements(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const ground = pickGround(center);
    const carto = ground ? Cesium.Cartographic.fromCartesian(ground) : Cesium.Cartographic.fromCartesian(viewer.camera.positionWC);
    if (!carto) return null;
    return {
      lat: Cesium.Math.toDegrees(carto.latitude),
      lon: Cesium.Math.toDegrees(carto.longitude)
    };
  }

  function providerFor(layer) {
    const spec = RASTERS[layer];
    if (!spec) return null;
    return new window.Cesium.UrlTemplateImageryProvider({
      url: spec.url,
      maximumLevel: spec.maximumLevel,
      credit: new window.Cesium.Credit(spec.credit)
    });
  }

  // Elevation from the open Terrain Tiles data set on AWS: no key, no account.
  // Each Terrarium PNG encodes metres as R*256 + G + B/256 - 32768.
  function openTerrain(Cesium) {
    const size = 65;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const provider = new Cesium.CustomHeightmapTerrainProvider({
      width: size,
      height: size,
      tilingScheme: new Cesium.WebMercatorTilingScheme(),
      credit: new Cesium.Credit('Elevation: Mapzen Terrain Tiles on AWS (USGS, SRTM and others)'),
      callback: async (x, y, level) => {
        const heights = new Float32Array(size * size);
        // Tiles stop at level 15; closer views sample their part of that ancestor.
        const deeper = Math.max(0, level - 15);
        const span = 2 ** deeper;
        const left = (x % span) / span;
        const top = (y % span) / span;
        try {
          const response = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${level - deeper}/${Math.floor(x / span)}/${Math.floor(y / span)}.png`);
          if (!response.ok) throw new Error('no elevation tile');
          const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, 256, 256).data;
          for (let row = 0; row < size; row += 1) {
            for (let column = 0; column < size; column += 1) {
              const i = (Math.round((top + row / (size - 1) / span) * 255) * 256 + Math.round((left + column / (size - 1) / span) * 255)) * 4;
              heights[row * size + column] = pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256 - 32768;
            }
          }
        } catch (error) {
          // A failed tile is filled from its parent; only the top tiles fall back to flat.
          if (level > 0) throw error;
        }
        return heights;
      }
    });
    return provider;
  }

  async function applyTerrain() {
    if (!viewer) return;
    const Cesium = window.Cesium;
    const settings = app()?.settings || {};
    const token = String(settings.cesiumIonToken || '').trim();
    const wanted = settings.cesiumTerrain === true;

    if (!wanted) {
      terrainActive = false;
      Cesium.Ion.defaultAccessToken = undefined;
      viewer.scene.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      viewer.scene.screenSpaceCameraController.enableCollisionDetection = false;
      viewer.scene.requestRender();
      return;
    }

    if (!token) {
      Cesium.Ion.defaultAccessToken = undefined;
      viewer.scene.terrainProvider = openTerrain(Cesium);
      terrainActive = true;
      viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
      viewer.scene.requestRender();
      return;
    }

    Cesium.Ion.defaultAccessToken = token;
    try {
      const terrain = Cesium.Terrain.fromWorldTerrain({ requestVertexNormals: true });
      viewer.scene.setTerrain(terrain);
      if (terrain.readyPromise) await terrain.readyPromise;
      terrainActive = true;
      viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
      viewer.scene.requestRender();
    } catch (error) {
      terrainActive = false;
      viewer.scene.setTerrain(undefined);
      viewer.scene.screenSpaceCameraController.enableCollisionDetection = false;
      viewer.scene.requestRender();
      message('Cesium World Terrain is unavailable · check the ion token or connection');
    }
  }

  async function refreshTerrain() {
    if (!active) return;
    await applyTerrain();
    const S = app()?.S;
    if (S?.center) setView(+S.center.lat, +S.center.lon, +S.zoom || 15, false);
  }

  function pickGround(windowPosition) {
    if (!viewer) return null;
    const Cesium = window.Cesium;
    const ray = viewer.camera.getPickRay(windowPosition);
    const ground = ray ? viewer.scene.globe.pick(ray, viewer.scene) : null;
    return ground || viewer.camera.pickEllipsoid(windowPosition, viewer.scene.globe.ellipsoid);
  }

  function applyBasemap(layer, force = false) {
    if (!viewer) return;
    const target = globeLayerFor(layer);
    if (!force && target === lastBaseLayer) return;
    lastBaseLayer = target;
    viewer.imageryLayers.removeAll();
    overlayLayers.clear();
    boundaryShown.clear();
    viewer.scene.globe.baseColor = window.Cesium.Color.fromCssColorString('#10151c');
    if (target === 'blank') {
      viewer.scene.globe.show = true;
    } else {
      const provider = providerFor(target);
      if (provider) viewer.imageryLayers.addImageryProvider(provider);
    }
    syncOverlays();
    viewer.scene.requestRender();
  }

  function setStatusReady() {
    const label = document.querySelector('#statusText');
    const error = document.querySelector('#mapError');
    if (error) error.hidden = true;
    if (label) label.textContent = '3D globe · drag to orbit, scroll to zoom';
  }

  function createViewer(Cesium) {
    const host = canvasHost();
    if (!host) throw new Error('The 3D globe container is missing.');

    const credits = document.createElement('div');
    credits.className = 'cesium-credits';
    credits.id = 'cesiumCredits';
    host.appendChild(credits);

    const initial = app()?.S || { center: { lat: 37.7749, lon: -122.4194 }, zoom: 15, layer: 'street' };
    const provider = providerFor(globeLayerFor(initial.layer));
    viewer = new Cesium.Viewer(host, {
      baseLayer: provider ? new Cesium.ImageryLayer(provider) : false,
      terrainProvider: new Cesium.EllipsoidTerrainProvider(),
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      vrButton: false,
      infoBox: false,
      selectionIndicator: false,
      creditContainer: credits,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      shouldAnimate: false
    });

    viewer.scene.globe.depthTestAgainstTerrain = false;
    viewer.scene.globe.enableLighting = false;
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 25;
    viewer.scene.screenSpaceCameraController.maximumZoomDistance = 24000000;
    viewer.scene.screenSpaceCameraController.enableCollisionDetection = false;

    dataSource = new Cesium.CustomDataSource('northstar-project');
    viewer.dataSources.add(dataSource);

    // Cesium only reports LEFT_CLICK when the pointer does not move at all
    // between press and release, so a normal trackpad wobble turned every click
    // into nothing. Treat a short press-and-release as a click ourselves and
    // leave real camera drags alone.
    clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    clickHandler.setInputAction((movement) => {
      pressPosition = movement.position;
      releaseRotate();
      dragCandidate = beginPointDrag(movement.position);
      if (dragCandidate) viewer.scene.canvas.style.cursor = 'grabbing';
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
    clickHandler.setInputAction((movement) => {
      const start = pressPosition;
      pressPosition = null;
      const end = movement.position;
      if (dragCandidate) {
        const dragged = endPointDrag();
        viewer.scene.canvas.style.cursor = '';
        if (dragged) return;
      }
      if (!start || !end) return;
      if (Math.hypot(end.x - start.x, end.y - start.y) > 6) return;
      handleClick(end);
    }, Cesium.ScreenSpaceEventType.LEFT_UP);
    clickHandler.setInputAction((movement) => {
      if (dragCandidate) updatePointDrag(movement.endPosition);
      const point = pickGround(movement.endPosition);
      if (point) {
        const carto = Cesium.Cartographic.fromCartesian(point);
        app()?.updateGeoStatus?.(Cesium.Math.toDegrees(carto.latitude), Cesium.Math.toDegrees(carto.longitude));
        app()?.mapHover?.(Cesium.Math.toDegrees(carto.latitude), Cesium.Math.toDegrees(carto.longitude),
          { x: movement.endPosition.x, y: movement.endPosition.y });
      }
      // Show that waypoints can be grabbed without having to click one first.
      if (!dragCandidate) {
        const grabbable = app()?.S?.tool === 'select' && nearestPointId(movement.endPosition, 12);
        viewer.scene.canvas.style.cursor = grabbable ? 'grab' : '';
      }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    // Releasing outside the canvas, or leaving the window mid-drag, must not
    // leave the camera controller stuck without rotation.
    window.addEventListener('blur', () => {
      pressPosition = null;
      if (dragCandidate) endPointDrag();
      if (viewer) viewer.scene.canvas.style.cursor = '';
    });
    clickHandler.setInputAction(() => saveCamera(), Cesium.ScreenSpaceEventType.RIGHT_CLICK);

    let lastView = '';
    viewer.scene.postRender.addEventListener(() => {
      if (!active) return;
      const camera = viewer.camera;
      const view = [camera.positionWC, camera.directionWC, camera.upWC].map(String).join() + viewer.canvas.clientWidth;
      if (view === lastView) return;
      lastView = view;
      const button = document.querySelector('#tiltBtn');
      if (button) {
        button.textContent = tiltDegrees() > 80 ? '3D' : '2D';
        button.title = tiltDegrees() > 80 ? 'Switch to 3D view' : 'Switch to 2D view';
        button.setAttribute('aria-label', button.title);
      }
      const needle = document.querySelector('#northNeedle');
      if (needle) needle.style.transform = `rotate(${-Cesium.Math.toDegrees(camera.heading)}deg)`;
      app()?.drawOverlay?.();
    });

    viewer.camera.moveEnd.addEventListener(() => {
      if (!active) return;
      clearTimeout(moveSaveTimer);
      moveSaveTimer = setTimeout(saveCamera, 350);
    });

    applyBasemap(initial.layer, true);
    setView(initial.center.lat, initial.center.lon, initial.zoom, false);
  }

  // Billboards are small targets on a 3D globe, and pin symbols sit above their
  // coordinate, so a picked entity is not the only way to hit a waypoint. When
  // nothing is picked, fall back to the nearest waypoint within a few pixels.
  function nearestPointId(position, radius = 22) {
    const Cesium = window.Cesium;
    const S = app()?.S;
    if (!Cesium || !viewer || !S || S.hidden?.points === true) return '';
    let best = '';
    let bestDistance = radius;
    S.points.forEach((point) => {
      if (point.arc) return;
      const lat = +point.lat;
      const lon = +point.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const screen = Cesium.SceneTransforms.worldToWindowCoordinates(
        viewer.scene,
        Cesium.Cartesian3.fromDegrees(lon, lat)
      );
      if (!screen) return;
      const y = screen.y - (point.symbol === 'pin' ? 7 : 0);
      const distance = Math.hypot(screen.x - position.x, y - position.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = point.id;
      }
    });
    return best;
  }

  function pickedId(position) {
    const picked = viewer?.scene?.pick(position);
    return picked?.id && typeof picked.id.id === 'string' ? picked.id.id : '';
  }

  function screenForPoint(point) {
    const Cesium = window.Cesium;
    if (!Cesium || !viewer) return null;
    return Cesium.SceneTransforms.worldToWindowCoordinates(
      viewer.scene,
      Cesium.Cartesian3.fromDegrees(+point.lon, +point.lat)
    );
  }

  // Only the Select tool drags waypoints, exactly like the 2D map. The Point
  // and Line tools keep their click behaviour so a stray press cannot nudge a
  // coordinate while collecting.
  function draggablePointAt(position) {
    const S = app()?.S;
    if (!S || S.tool !== 'select' || S.hidden?.points === true) return null;
    const entityId = pickedId(position);
    const pointId = entityId.startsWith('point:')
      ? entityId.slice(6)
      : (entityId ? '' : nearestPointId(position, 12));
    if (!pointId) return null;
    const point = S.points.find((item) => item.id === pointId);
    if (!point) return null;
    const screen = screenForPoint(point);
    return {
      id: pointId,
      startX: position.x,
      startY: position.y,
      startLat: +point.lat,
      startLon: +point.lon,
      // Keep the grab offset so the coordinate does not jump under the cursor.
      offsetX: screen ? screen.x - position.x : 0,
      offsetY: screen ? screen.y - position.y : 0,
      moved: false,
      frame: 0
    };
  }

  function releaseRotate() {
    if (viewer) viewer.scene.screenSpaceCameraController.enableRotate = true;
  }

  function dragTip() {
    const host = canvasHost();
    if (!host) return null;
    let tip = host.querySelector('#cesiumDragTip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'cesiumDragTip';
      tip.hidden = true;
      host.appendChild(tip);
    }
    return tip;
  }

  // The readout is anchored to the waypoint's live position, not the pointer,
  // so the coordinate stays readable when the grab point is off-centre.
  function showDragTip(point) {
    const tip = dragTip();
    if (!tip) return;
    const screen = screenForPoint(point);
    if (!screen) {
      tip.hidden = true;
      return;
    }
    if (!tip.firstChild) tip.append(document.createElement('small'), document.createTextNode(''));
    tip.firstChild.textContent = point.name;
    tip.lastChild.nodeValue = (+point.lat).toFixed(6) + ', ' + (+point.lon).toFixed(6);
    tip.style.left = screen.x + 'px';
    tip.style.top = screen.y + 'px';
    tip.hidden = false;
  }

  function hideDragTip() {
    const tip = canvasHost()?.querySelector('#cesiumDragTip');
    if (tip) tip.hidden = true;
  }

  function beginPointDrag(position) {
    const candidate = draggablePointAt(position);
    if (!candidate) return null;
    // Stop the globe from orbiting under the pointer while a waypoint is held.
    viewer.scene.screenSpaceCameraController.enableRotate = false;
    return candidate;
  }

  function updatePointDrag(position) {
    if (!dragCandidate) return;
    if (!dragCandidate.moved) {
      if (Math.hypot(position.x - dragCandidate.startX, position.y - dragCandidate.startY) < 4) return;
      dragCandidate.moved = true;
      // Selecting the point being moved matches the 2D drag, so the tree and
      // properties panel follow the coordinate as it changes.
      const active = app()?.S;
      if (active) active.selected = dragCandidate.id;
    }
    const Cesium = window.Cesium;
    const S = app()?.S;
    const point = S && S.points.find((item) => item.id === dragCandidate.id);
    if (!point) return;
    const target = pickGround({ x: position.x + dragCandidate.offsetX, y: position.y + dragCandidate.offsetY });
    if (!target) return;
    const carto = Cesium.Cartographic.fromCartesian(target);
    if (!carto) return;
    point.lat = Cesium.Math.toDegrees(carto.latitude);
    point.lon = Cesium.Math.toDegrees(carto.longitude);
    showDragTip(point);
    if (!dragCandidate.frame) {
      dragCandidate.frame = requestAnimationFrame(() => {
        if (!dragCandidate) return;
        dragCandidate.frame = 0;
        app()?.draw?.();
      });
    }
  }

  function endPointDrag() {
    const candidate = dragCandidate;
    dragCandidate = null;
    // Rotation stays off until the next press: turning it back on now would let
    // Cesium replay the drag as camera momentum.
    hideDragTip();
    if (!candidate) return false;
    if (candidate.frame) cancelAnimationFrame(candidate.frame);
    if (!candidate.moved) return false;
    const S = app()?.S;
    const point = S && S.points.find((item) => item.id === candidate.id);
    if (!point) return true;
    if (Math.abs(point.lat - candidate.startLat) < 1e-12 && Math.abs(point.lon - candidate.startLon) < 1e-12) {
      app()?.draw?.();
      return true;
    }
    // pushHistory stores the post-drag state, so Ctrl+Z restores the pre-drag
    // coordinate exactly as it does for a drag on the 2D map.
    app()?.pushHistory?.('move point');
    app()?.save?.();
    // select() refreshes the properties panel, tree and drawing, so the drop
    // commits once instead of redrawing three times.
    app()?.select?.(point.id);
    message(point.name + ' moved to ' + point.lat.toFixed(6) + ', ' + point.lon.toFixed(6));
    return true;
  }

  // Every tool runs the 2D map's own click logic, with screen positions taken
  // from the globe, so the two views cannot drift apart.
  function handleClick(position) {
    if (!viewer || !active) return;
    const S = app()?.S;
    if (!S) return;
    if (S.tool === 'select') {
      // Measures are Cesium entities here, so picking is the reliable hit test.
      const entityId = pickedId(position);
      if (entityId.startsWith('measure')) {
        app()?.select?.(entityId.split(':')[1]);
        return;
      }
    }
    const place = unproject(position.x, position.y);
    if (place) app()?.mapClick?.(place.lat, place.lon, { x: position.x, y: position.y });
  }

  function surfaceHeight(lat, lon) {
    if (!terrainActive) return 0;
    const height = viewer.scene.globe.getHeight(window.Cesium.Cartographic.fromDegrees(lon, lat));
    return Number.isFinite(height) ? height : 0;
  }

  /** Screen position of a coordinate; far off screen when it is behind the globe. */
  function project(lat, lon) {
    const hidden = { x: -1e7, y: -1e7 };
    if (!viewer) return hidden;
    const Cesium = window.Cesium;
    const world = Cesium.Cartesian3.fromDegrees(+lon, +lat, surfaceHeight(+lat, +lon));
    const toCamera = Cesium.Cartesian3.subtract(viewer.camera.positionWC, world, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.dot(toCamera, world) <= 0) return hidden;
    const screen = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world);
    return screen ? { x: screen.x, y: screen.y } : hidden;
  }

  function unproject(x, y) {
    const Cesium = window.Cesium;
    const picked = pickGround(new Cesium.Cartesian2(x, y));
    if (!picked) return null;
    const carto = Cesium.Cartographic.fromCartesian(picked);
    return { lat: Cesium.Math.toDegrees(carto.latitude), lon: Cesium.Math.toDegrees(carto.longitude) };
  }

  function saveCamera() {
    const S = app()?.S;
    if (!active || !S || startingView) return;
    const center = cameraCenter();
    if (!center) return;
    S.center = center;
    S.zoom = Math.round(cameraZoom() * 100) / 100;
    app()?.save?.();
    window.northstarParcels?.refresh();
  }

  /** The waypoint dot, matching the 2D map's point size setting. */
  function markerSize(selected) {
    const value = app()?.settings?.pointSize;
    const base = value === 'small' ? 11 : value === 'large' ? 20 : 14;
    return base + (selected ? 3 : 0);
  }

  function symbolImage(point, selected) {
    const appApi = app();
    if (appApi?.pointSymbolSVG) {
      const color = selected ? '#f47752' : (app()?.settings?.pointColor || '#3478f6');
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(appApi.pointSymbolSVG(point.symbol, color, selected, markerSize(selected)));
    }
    return undefined;
  }

  function labelText(point) {
    return point.showLabel
      ? `${point.name}\n${(+point.lat).toFixed(5)}, ${(+point.lon).toFixed(5)}`
      : point.name;
  }

  function colorFor(value, fallback) {
    return window.Cesium.Color.fromCssColorString(value || fallback) || window.Cesium.Color.fromCssColorString(fallback);
  }

  // Entities that have not changed are left alone, and changed lines and fills are
  // built in the same frame. Cesium's static geometry is built in the background,
  // so replacing it made a parcel blink on every click and drag step.
  function put(seen, spec) {
    seen.add(spec.id);
    const signature = JSON.stringify([terrainActive, spec]);
    const existing = dataSource.entities.getById(spec.id);
    if (existing && signatures.get(existing) === signature) return;
    if (existing) dataSource.entities.remove(existing);
    const Cesium = window.Cesium;
    const now = (value) => new Cesium.CallbackProperty(() => value, false);
    const live = { ...spec };
    if (live.polyline) live.polyline = { ...live.polyline, positions: now(live.polyline.positions) };
    if (live.polygon) live.polygon = { ...live.polygon, hierarchy: now(live.polygon.hierarchy) };
    signatures.set(dataSource.entities.add(live), signature);
  }

  function renderProject() {
    if (!viewer || !dataSource) return;
    const Cesium = window.Cesium;
    const S = app()?.S;
    if (!S) return;

    const stamp = JSON.stringify([
      S.points.map((p) => [p.id, p.name, p.lat, p.lon, p.symbol, p.showLabel === true]),
      S.lines.map((line) => [line.id, line.name, line.ids, line.closed, line.color]),
      (S.measures || []).map((measure) => {
        const ends = app()?.measureEndpoints?.(measure) || [];
        return [
          measure.id,
          measure.name,
          ends.map((end) => (end ? [+end.lat, +end.lon] : null)),
          app()?.measureLabel?.(measure) || '',
          S.selected === measure.id
        ];
      }),
      S.selected,
      S.hidden?.points === true,
      S.hidden?.boundary === true,
      app()?.settings?.pointSize,
      app()?.settings?.pointColor,
      terrainActive
    ]);
    if (stamp === lastDataStamp) return;
    lastDataStamp = stamp;
    const seen = new Set();

    if (S.hidden?.points !== true) {
      S.points.forEach((point) => {
        if (point.arc || !Number.isFinite(+point.lat) || !Number.isFinite(+point.lon)) return;
        const selected = S.selected === point.id;
        const image = symbolImage(point, selected);
        put(seen, {
          id: 'point:' + point.id,
          position: Cesium.Cartesian3.fromDegrees(+point.lon, +point.lat),
          billboard: {
            image,
            heightReference: terrainActive ? Cesium.HeightReference.CLAMP_TO_GROUND : Cesium.HeightReference.NONE,
            width: markerSize(selected),
            height: markerSize(selected),
            verticalOrigin: point.symbol === 'pin' ? Cesium.VerticalOrigin.BOTTOM : Cesium.VerticalOrigin.CENTER,
            scaleByDistance: new Cesium.NearFarScalar(100, 1.15, 300000, 0.75)
          },
          label: {
            text: labelText(point),
            show: point.showLabel === true || selected,
            font: '600 13px Roboto, Arial, sans-serif',
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.fromCssColorString('#10151c'),
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -22),
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString('#10151c').withAlpha(0.76),
            backgroundPadding: new Cesium.Cartesian2(8, 5),
            scaleByDistance: new Cesium.NearFarScalar(200, 1, 500000, 0.7)
          }
        });
      });
    }

    if (S.hidden?.boundary !== true) {
      S.lines.forEach((line) => {
        const points = (line.ids || [])
          .map((id) => S.points.find((point) => point.id === id))
          .filter(Boolean);
        if (points.length < 2) return;
        const positions = points.map((point) => Cesium.Cartesian3.fromDegrees(+point.lon, +point.lat));
        const selected = S.selected === line.id;
        const color = colorFor(line.color, '#21a67a');

        if (line.closed && positions.length >= 3) {
          put(seen, {
            id: 'line-fill:' + line.id,
            polygon: {
              hierarchy: new Cesium.PolygonHierarchy(positions),
              material: color.withAlpha(selected ? 0.28 : 0.16),
              outline: false,
              height: terrainActive ? undefined : 0
            }
          });
        }

        put(seen, {
          id: 'line:' + line.id,
          polyline: {
            positions: line.closed ? positions.concat([positions[0]]) : positions,
            width: selected ? 5 : 2.5,
            material: color,
            arcType: Cesium.ArcType.GEODESIC,
          clampToGround: terrainActive
          }
        });
      });
    }

    // Measures are decoration from the 2D tools: dashed amber segment, endpoint
    // dots and the project-unit distance at the midpoint, with the same selected
    // weight and label emphasis as the canvas and Leaflet layers.
    const measureAmber = Cesium.Color.fromCssColorString('#e8772e');
    const measureEndsOf = app()?.measureEndpoints;
    const measureLabelOf = app()?.measureLabel;
    (S.measures || []).forEach((measure) => {
      const ends = measureEndsOf ? measureEndsOf(measure) : [];
      const start = ends[0];
      const end = ends[1];
      if (!start || !end) return;
      if (!Number.isFinite(+start.lat) || !Number.isFinite(+start.lon)) return;
      if (!Number.isFinite(+end.lat) || !Number.isFinite(+end.lon)) return;
      const selected = S.selected === measure.id;
      const text = measureLabelOf ? measureLabelOf(measure) : '';
      const startPosition = Cesium.Cartesian3.fromDegrees(+start.lon, +start.lat);
      const endPosition = Cesium.Cartesian3.fromDegrees(+end.lon, +end.lat);
      put(seen, {
        id: 'measure:' + measure.id,
        polyline: {
          positions: [startPosition, endPosition],
          width: selected ? 5 : 2.5,
          material: new Cesium.PolylineDashMaterialProperty({ color: measureAmber, dashLength: 18 }),
          arcType: Cesium.ArcType.GEODESIC,
          clampToGround: terrainActive
        }
      });
      [startPosition, endPosition].forEach((position, index) => {
        put(seen, {
          id: 'measure-end:' + measure.id + ':' + index,
          position,
          point: {
            pixelSize: selected ? 9 : 7,
            color: Cesium.Color.WHITE,
            outlineColor: measureAmber,
            outlineWidth: 2,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          }
        });
      });
      if (text) {
        put(seen, {
          id: 'measure-label:' + measure.id,
          position: Cesium.Cartesian3.fromDegrees((+start.lon + +end.lon) / 2, (+start.lat + +end.lat) / 2),
          label: {
            text,
            font: '600 12px Roboto, Arial, sans-serif',
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.fromCssColorString('#10151c'),
            outlineWidth: 2,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            showBackground: true,
            backgroundColor: selected ? measureAmber.withAlpha(0.92) : Cesium.Color.fromCssColorString('#10151c').withAlpha(0.8),
            backgroundPadding: new Cesium.Cartesian2(8, 5),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new Cesium.NearFarScalar(200, 1, 500000, 0.75)
          }
        });
      }
    });

    if (typeof S.selected === 'string' && S.selected.startsWith('segment:')) {
      const [from, to] = S.selected.slice(8).split('|');
      const a = S.points.find((point) => point.id === from);
      const b = S.points.find((point) => point.id === to);
      if (a && b) {
        put(seen, {
          id: 'measurement-segment',
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray([+a.lon, +a.lat, +b.lon, +b.lat]),
            width: 5,
            material: Cesium.Color.fromCssColorString('#f47752'),
            arcType: Cesium.ArcType.GEODESIC,
          clampToGround: terrainActive
          }
        });
      }
    }

    dataSource.entities.values.slice().forEach((entity) => {
      if (!seen.has(entity.id)) dataSource.entities.remove(entity);
    });
    viewer.scene.requestRender();
  }

  function setView(lat, lon, zoom, animate = true) {
    if (!viewer) return;
    startingView = true;
    let ground = 0;
    if (terrainActive) {
      const Cesium = window.Cesium;
      const height = viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(lon, lat));
      ground = Number.isFinite(height) ? height : 600;
    }
    const destination = window.Cesium.Cartesian3.fromDegrees(lon, lat, ground + zoomToHeight(lat, zoom));
    const orientation = { heading: 0, pitch: -Math.PI / 2, roll: 0 };
    if (animate) {
      viewer.camera.flyTo({
        destination,
        orientation,
        duration: 0.8,
        complete: () => { startingView = false; }
      });
    } else {
      viewer.camera.setView({ destination, orientation });
      startingView = false;
    }
  }

  function focus(lat, lon, zoom = 16) {
    setView(lat, lon, zoom, true);
  }

  function fitPoints(points) {
    const S = app()?.S;
    if (!S || !viewer) return;
    const valid = (points || []).filter((point) => Number.isFinite(+point.lat) && Number.isFinite(+point.lon));
    if (!valid.length) return;
    if (valid.length === 1) {
      S.center = { lat: +valid[0].lat, lon: +valid[0].lon };
      S.zoom = Math.max(S.zoom || 15, 17);
      app()?.save?.();
      focus(S.center.lat, S.center.lon, S.zoom);
      return;
    }
    const lats = valid.map((point) => +point.lat);
    const lons = valid.map((point) => +point.lon);
    const south = Math.min(...lats);
    const north = Math.max(...lats);
    const west = Math.min(...lons);
    const east = Math.max(...lons);
    S.center = { lat: (south + north) / 2, lon: (west + east) / 2 };
    S.zoom = 15;
    app()?.save?.();
    viewer.camera.flyTo({
      destination: window.Cesium.Rectangle.fromDegrees(west, south, east, north),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration: 0.9
    });
  }

  function fit() {
    fitPoints(app()?.S?.points || []);
  }

  const tiltDegrees = () => (viewer ? Math.round(-window.Cesium.Math.toDegrees(viewer.camera.pitch)) : 90);

  /** Where the middle of the screen meets the ground, and how far away that is. */
  function lookingAt() {
    const canvas = viewer.scene.canvas;
    const target = pickGround(new window.Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2));
    return target && { target, range: window.Cesium.Cartesian3.distance(viewer.camera.positionWC, target) };
  }

  // Switches between overhead (2D) and an angled view (3D), turning about whatever
  // is in the middle of the screen. The button names the view it will switch to.
  function tilt() {
    if (!active || !viewer) return;
    const view = lookingAt();
    if (!view) return;
    const Cesium = window.Cesium;
    const current = tiltDegrees();
    const next = current > 80 ? 55 : 90;
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(view.target, 0), {
      offset: new Cesium.HeadingPitchRange(viewer.camera.heading, Cesium.Math.toRadians(-next), view.range),
      duration: 0.6
    });
    message(next === 90 ? '2D view' : '3D view · hold Ctrl and drag to turn');
  }

  // Turns back to north about the middle of the screen, keeping the tilt and distance.
  function resetNorth() {
    if (!active || !viewer) return;
    const view = lookingAt();
    if (!view) return;
    const Cesium = window.Cesium;
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(view.target, 0), {
      offset: new Cesium.HeadingPitchRange(0, viewer.camera.pitch, view.range),
      duration: 0.5
    });
    message('Facing north');
  }

  function zoom(delta) {
    if (!viewer) return;
    // At an angle, move along the line of sight so the tilt is kept.
    const view = tiltDegrees() < 85 && lookingAt();
    if (view) {
      viewer.camera.zoomIn(view.range * (1 - 2 ** -delta));
      viewer.scene.requestRender();
      return;
    }
    const center = cameraCenter();
    if (!center) return;
    const next = Math.max(3, Math.min(20, cameraZoom() + delta));
    setView(center.lat, center.lon, next, true);
  }

  async function activate(options = {}) {
    if (active) return;
    const token = ++activationToken;
    message('Loading 3D globe…');
    try {
      const Cesium = await ensureCesium();
      if (token !== activationToken) return;
      if (!viewer) createViewer(Cesium);
      if (token !== activationToken) return;

      active = true;
      const appApi = app();
      if (appApi?.S) {
        appApi.S.layer = globeLayerFor(appApi.S.layer);
        appApi.S.renderer = 'globe';
        appApi.save?.();
        appApi.syncMapPicker?.();
      }

      const host = canvasHost();
      if (host) host.hidden = false;
      document.body.classList.add('globe-engine');
      viewer.useDefaultRenderLoop = true;
      viewer.resize();
      applyBasemap(appApi?.S?.layer || 'street', true);
      await applyTerrain();
      const saved = appApi?.S;
      if (saved?.center) setView(+saved.center.lat, +saved.center.lon, +saved.zoom || 15, false);
      lastDataStamp = '';
      renderProject();
      setStatusReady();
      appApi?.draw?.();
      window.northstarParcels?.refresh(true);
      if (!options.silent) message('3D globe · drag to orbit, scroll to zoom');
    } catch (error) {
      if (token !== activationToken) return;
      active = false;
      document.body.classList.remove('globe-engine');
      const appApi = app();
      if (appApi?.S) {
        appApi.S.renderer = 'vector';
        appApi.syncMapPicker?.();
      }
      appApi?.draw?.();
      appApi?.refreshBaseLayer?.();
      message((error && error.message ? error.message : '3D globe unavailable') + ' · using the 2D map');
    }
  }

  function deactivate() {
    activationToken += 1;
    clearTimeout(moveSaveTimer);
    dragCandidate = null;
    pressPosition = null;
    releaseRotate();
    hideDragTip();
    if (viewer) viewer.scene.canvas.style.cursor = '';
    if (active) saveCamera();
    active = false;
    document.body.classList.remove('globe-engine');
    const host = canvasHost();
    if (host) host.hidden = true;
    if (viewer) viewer.useDefaultRenderLoop = false;
    app()?.syncMapPicker?.();
  }

  function sync() {
    if (!active || !viewer) return;
    const S = app()?.S;
    if (!S) return;
    if (globeLayerFor(S.layer) !== lastBaseLayer) applyBasemap(S.layer);
    renderProject();
  }

  window.northstarCesium = {
    highlightParcel,
    tilted: () => !!viewer && tiltDegrees() <= 80,
    version: CESIUM_VERSION,
    isActive: () => active,
    syncOverlays,
    showParcels,
    showBoundaries,
    activate,
    deactivate,
    refreshTerrain,
    sync,
    setBasemap: (layer) => applyBasemap(layer, true),
    globeLayerFor, supportsLayer,
    focus,
    fit,
    fitPoints,
    project,
    unproject,
    zoom,
    tilt,
    resetNorth,
    getZoom: cameraZoom,
    viewer: () => viewer
  };
})();

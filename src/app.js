/* Shared state and startup. The functions it calls are in app/*.js. */
try{localStorage.removeItem('northstar-firms-map-key')}catch{};
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],c=$('#mapCanvas'),x=c.getContext('2d'),wrap=$('#mapWrap');
let history=[],future=[],baselineCore=null,drawFrame=0,lineHover=null,lineHoverFrame=0,ptDraw=null,lineDraftId=null,measureDraft=null;
const POINT_SYMBOLS=[['circle','circle','Circle'],['pin','location_on','Pin'],['square','square','Square'],['triangle','change_history','Triangle'],['diamond','diamond','Diamond'],['star','star','Star'],['cross','close','Cross'],['flag','flag','Flag']];
const POINT_SYMBOL_ICONS=POINT_SYMBOLS.reduce((m,[value,icon])=>(m[value]=icon,m),{});
const POINT_SYMBOL_VALUES=new Set(POINT_SYMBOLS.map(([value])=>value));
const lengthUnits=[['m','Meters'],['ft','Feet'],['usft','US survey feet'],['yd','Yards'],['km','Kilometers'],['mi','Miles']],areaUnits=[['m2','Square meters'],['ft2','Square feet'],['yd2','Square yards'],['ac','Acres'],['ha','Hectares'],['km2','Square kilometers'],['mi2','Square miles']];
let S={center:{lat:37.7749,lon:-122.4194},zoom:15,layer:'openmaptiles',mapStyle:'street',historyYear:1900,workspaceName:'Survey workspace',points:[],boundary:[],tool:'pan',selected:null,boundaryName:'Boundary',boundaryClosed:false,measurements:[],measures:[],hidden:{},features:[]},w=0,h=0,drag=null,dragged=false,tiles={},map=null,surveyVectorLayer=null,surveyVectorStamp="",surveyVectorSelection=null,measurementLabelLayer=null,measurementLabelStamp="",measureLayer=null,measureStamp="";
try{Object.assign(S,JSON.parse(localStorage.getItem('northstar-project')||'{}'))}catch{};
S.points=(Array.isArray(S.points)?S.points:[]).filter(p=>p&&typeof p==='object').map(p=>({...p,symbol:POINT_SYMBOL_VALUES.has(p.symbol)?p.symbol:'circle',showLabel:p.showLabel===true}));
S.features=Array.isArray(S.features)?S.features:[];
S.measurements=Array.isArray(S.measurements)?S.measurements:[];
S.measures=Array.isArray(S.measures)?S.measures.filter(m=>m&&m.a&&m.b).map(m=>({...m})):[];
S.gnssJobs=Array.isArray(S.gnssJobs)?S.gnssJobs.filter(Boolean):[];
S.lines=Array.isArray(S.lines)?S.lines.filter(Boolean):[];
if(!S.lines.length&&S.boundary&&S.boundary.length)S.lines=[{id:'line-legacy',name:S.boundaryName||'Boundary',ids:S.boundary.filter(id=>S.points.some(p=>p.id===id)),closed:!!S.boundaryClosed}];
S.lines=S.lines.map((l,i)=>{let ids=Array.isArray(l.ids)?l.ids.filter(id=>S.points.some(p=>p.id===id)):[];return{curves:Array.isArray(l.curves)?l.curves:[],id:String(l.id||'line-'+(i+1)+'-'+Date.now()),name:String(l.name||'').trim()||'Boundary '+String(i+1),ids,closed:l.closed===true,color:l.color||'#21a67a',showAngles:l.showAngles===true}}).filter(l=>l.ids.length);
S.lines.forEach(l=>{if(l.closed&&l.ids.length<3)l.closed=false;if(!l.name)l.name='Boundary'});
delete S.boundary;
delete S.boundaryClosed;
delete S.boundaryName;
if(S.selected==='boundary'||S.selected==='area')S.selected=S.lines.find(l=>l.closed)?.id||null;
delete S.snapEnabled;
delete S.measurePoints;
S.mapStyle='street';
if(S.layer==='satellite'||!['street','aerial','imagery','imageryClarity','naip','topo','topoOpen','openmaptiles','blank','hot','openTopoVector','positron','darkMatter','openHistoricalMap','ohmWoodblock','ohmJapaneseScroll','ohmRailway','esriGray','esriDarkGray','esriNatgeo','inegiTopo'].includes(S.layer))S.layer='openmaptiles';
try{if(!localStorage.getItem('northstar-basemap-default')){if(S.layer==='street')S.layer='openmaptiles';localStorage.setItem('northstar-basemap-default','openmaptiles')}}catch{}
if(S.tool==='pan')S.tool='select';
S.workspaceName=S.workspaceName||'Survey workspace';
S.boundaryName=S.boundaryName||'Boundary';
try{baselineCore=baselineCore||coreState()}catch(e){baselineCore=coreState()}
S.renderer=(S.renderer==='vector'||S.renderer==='globe')?S.renderer:'vector';
S.overlays=S.overlays&&typeof S.overlays==='object'?S.overlays:{};
S.overlays={terrain:typeof S.overlays.terrain==='string'?S.overlays.terrain:'',geology:!!S.overlays.geology,hydro:!!S.overlays.hydro,plss:!!S.overlays.plss,publicLands:!!S.overlays.publicLands,continents:!!S.overlays.continents,countries:!!S.overlays.countries,states:!!S.overlays.states,counties:!!S.overlays.counties};
S.overlayOpacity=S.overlayOpacity&&typeof S.overlayOpacity==='object'?S.overlayOpacity:{};
S.overlayOpacity={terrain:Math.max(15,Math.min(100,Number(S.overlayOpacity.terrain)||75)),geology:Math.max(15,Math.min(100,Number(S.overlayOpacity.geology)||72)),hydro:Math.max(15,Math.min(100,Number(S.overlayOpacity.hydro)||90)),plss:Math.max(15,Math.min(100,Number(S.overlayOpacity.plss)||100)),publicLands:Math.max(15,Math.min(100,Number(S.overlayOpacity.publicLands)||42))};
const OHM_STYLE_IDS=['openHistoricalMap','ohmWoodblock','ohmJapaneseScroll','ohmRailway'],OHM_STYLE_URLS={openHistoricalMap:'https://www.openhistoricalmap.org/map-styles/main/main.json',ohmWoodblock:'https://www.openhistoricalmap.org/map-styles/woodblock/woodblock.json',ohmJapaneseScroll:'https://www.openhistoricalmap.org/map-styles/japanese_scroll/japanese_scroll.json',ohmRailway:'https://www.openhistoricalmap.org/map-styles/railway/railway.json'};
let ohmBuiltStyle='openHistoricalMap';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),my=y=>Math.log(Math.tan(Math.PI/4+y*Math.PI/360))*180/Math.PI,uy=y=>360/Math.PI*Math.atan(Math.exp(y*Math.PI/180))-90;
$('#undoBtn').onclick=undo;
$('#redoBtn').onclick=redo;
document.addEventListener('keydown',e=>{if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]'))return;if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'){e.preventDefault();undo()}else if(((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='y'||(e.shiftKey&&e.key.toLowerCase()==='z')))){e.preventDefault();redo()}});
document.getElementById('coordsReadout')?.addEventListener('click',()=>{let text=$('#cursorCoord').textContent;if(text&&text!=='—'){navigator.clipboard?.writeText(text).then(()=>message('Coordinates copied')).catch(()=>{})}});
let boundaryDeleteId=null;
$('#boundaryOnly').onclick=()=>deleteBoundary(false);
$('#boundaryAndPoints').onclick=()=>deleteBoundary(true);
$('#cancelBoundaryDelete').onclick=$('#closeBoundaryDelete').onclick=()=>{boundaryDeleteId=null;$('#boundaryDeleteDialog').close()};
const treeFolded=new Set();
let hitIndexDirty=true,hitPointIndex=null,hitSegmentIndex=null,hitPolygonIndex=null;
c.onclick=blankPointer;
let ptDrag=null;
wrap.addEventListener('pointerdown',e=>{if(S.tool!=='select'||e.button!==0||!e.target.closest('#vectorMap,#mapCanvas'))return;let r=wrap.getBoundingClientRect(),local={x:e.clientX-r.left,y:e.clientY-r.top},p=pointNear(local);if(!p)return;let q=pos(p);ptDrag={id:p.id,pointerId:e.pointerId,offX:q.x-local.x,offY:q.y-local.y,startX:e.clientX,startY:e.clientY,moved:false,frame:null};e.stopPropagation();e.preventDefault()},true);
document.addEventListener('pointermove',e=>{if(!ptDrag||e.pointerId!==ptDrag.pointerId)return;if(!ptDrag.moved&&Math.hypot(e.clientX-ptDrag.startX,e.clientY-ptDrag.startY)<4)return;ptDrag.moved=true;dragged=true;S.selected=ptDrag.id;document.body.style.cursor='grabbing';let r=wrap.getBoundingClientRect(),p=S.points.find(q=>q.id===ptDrag.id);if(!p)return;let ll=at(e.clientX-r.left+ptDrag.offX,e.clientY-r.top+ptDrag.offY);p.lat=ll.lat;p.lon=ll.lon;invalidateHitIndexes();if(!ptDrag.frame)ptDrag.frame=requestAnimationFrame(()=>{if(ptDrag){ptDrag.frame=null;draw();inspect();list()}});e.preventDefault()});
document.addEventListener('pointerup',endPointDrag);
document.addEventListener('pointercancel',endPointDrag);
c.onpointerdown=e=>{if(S.layer!=='blank'||S.tool!=='select')return;drag={pointerId:e.pointerId,x:e.clientX,y:e.clientY,c:{...S.center}};dragged=false;c.setPointerCapture(e.pointerId);c.classList.add('panning')};
c.addEventListener('mousemove',e=>{if(S.layer!=='blank'){return}let r=c.getBoundingClientRect(),p=at(e.clientX-r.left,e.clientY-r.top);updateGeoStatus(p.lat,p.lon);if(ptDraw&&ptDraw.a)ptGhostAt(p.lat,p.lon);lineHoverAt(p.lat,p.lon,{x:e.clientX-r.left,y:e.clientY-r.top})});
c.addEventListener('mouseleave',lineHoverClear);
c.onpointermove=e=>{if(!drag||drag.pointerId!==e.pointerId||S.layer!=='blank')return;if(Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)>3)dragged=true;let q=world(drag.c.lat,drag.c.lon);S.center=geo(q.x-(e.clientX-drag.x),q.y-(e.clientY-drag.y));draw()};
c.onpointerup=endPan;
c.onpointercancel=endPan;
c.onlostpointercapture=()=>{if(drag){drag=null;c.classList.remove('panning');if(dragged)save()}};
window.addEventListener('blur',()=>{if(drag){drag=null;c.classList.remove('panning');if(dragged)save()}});
let wheelZoomSave=0;
wrap.addEventListener('wheel',blankWheelZoom,{passive:false});
// Tauri serves a registered scheme as <scheme>:// on macOS and Linux, but as
// http://<scheme>.localhost on Windows and Android: WebView2 has no custom
// scheme URLs. Asking Windows for the native form reaches no handler, which is
// why the cached raster basemaps drew nothing there while the vector styles,
// which fetch their own URLs, were fine.
const TILE_WINDOWS=/Windows NT/i.test(navigator.userAgent||'');
const TILE_SCHEME=(TILE_WINDOWS?'http://northstar-tile.localhost/':'northstar-tile://')+'cache/?u=';
let eoxS2Layer=null,streetLayer=null,aerialLayer=null,worldImageryLayer=null,clarityLayer=null,naipLayer=null,topoLayer=null,topoOpenLayer=null,openMapTilesLayer=null,hotLayer=null,openTopoVectorLayer=null,positronLayer=null,darkLayer=null,ohmLayer=null,esriGrayLayer=null,esriDarkGrayLayer=null,esriNatgeoLayer=null,inegiTopoLayer=null,overlayPane=null,surveyOverlayLayers={terrain:null,geology:null,hydro:null,plss:null,publicLands:null};
const LIBERTY_GUARDED_LAYERS=['boundary_3','poi_r20','poi_r7','poi_r1','highway-shield-non-us','highway-shield-us-interstate','road_shield_us','label_country_3'];
let baseRefreshGeneration=0;
let ohmLiveBaseline=null,ohmLiveBusy=false,ohmLiveKick=false;
setInterval(()=>{pollOhmChanges()},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(()=>pollOhmChanges(),1200)});
let mapErrorFallbackDone=false;
if(window.L){map=L.map('vectorMap',{center:[S.center.lat,S.center.lon],zoom:S.zoom,zoomControl:false,attributionControl:false,worldCopyJump:true,inertia:false,preferCanvas:true,scrollWheelZoom:false,zoomSnap:0,zoomDelta:1,wheelPxPerZoomLevel:60,wheelDebounceTime:40,zoomAnimation:true,fadeAnimation:false});attachSmoothZoom(map);window.northstarLeafletMap=map;window.dispatchEvent(new CustomEvent('northstar:map-ready',{detail:{map}}));surveyVectorLayer=L.layerGroup().addTo(map);measurementLabelLayer=L.layerGroup().addTo(map);measureLayer=L.layerGroup().addTo(map);overlayPane=map.createPane('northstarOverlays');overlayPane.style.zIndex='450';overlayPane.style.pointerEvents='none';let terrainPane=map.createPane('northstarTerrain');terrainPane.style.zIndex='350';terrainPane.style.pointerEvents='none';let geologyPane=map.createPane('northstarGeology');geologyPane.style.zIndex='360';geologyPane.style.pointerEvents='none';let hydroPane=map.createPane('northstarHydro');hydroPane.style.zIndex='370';hydroPane.style.pointerEvents='none';let plssPane=map.createPane('northstarPLSS');plssPane.style.zIndex='380';plssPane.style.pointerEvents='none';let publicLandsPane=map.createPane('northstarPublicLands');publicLandsPane.style.zIndex='390';publicLandsPane.style.pointerEvents='none';streetLayer=rasterBaseLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',{subdomains:'abc',maxZoom:23,maxNativeZoom:20,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});aerialLayer=rasterBaseLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',{maxZoom:23,maxNativeZoom:16,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});worldImageryLayer=rasterBaseLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false',{maxZoom:23,maxNativeZoom:20,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});clarityLayer=rasterBaseLayer('https://clarity.maptiles.arcgis.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:23,maxNativeZoom:23,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});topoOpenLayer=rasterBaseLayer('https://tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:23,maxNativeZoom:17,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});hotLayer=rasterBaseLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',{subdomains:'abc',maxZoom:23,maxNativeZoom:20,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});positronLayer=fallbackMissingImages(L.maplibreGL({style:'https://tiles.openfreemap.org/styles/positron',maxZoom:23}));darkLayer=fallbackMissingImages(L.maplibreGL({style:'https://tiles.openfreemap.org/styles/dark',maxZoom:23}));esriGrayLayer=rasterBaseLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}?blankTile=false',{maxZoom:23,maxNativeZoom:16,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});esriDarkGrayLayer=rasterBaseLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}?blankTile=false',{maxZoom:23,maxNativeZoom:16,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});esriNatgeoLayer=rasterBaseLayer('https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}?blankTile=false',{maxZoom:23,maxNativeZoom:16,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});naipLayer=rasterBaseLayer('https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',{maxZoom:23,maxNativeZoom:19});topoLayer=rasterBaseLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',{maxZoom:23,maxNativeZoom:16,crossOrigin:true,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});eoxS2Layer=rasterBaseLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',{maxZoom:23,maxNativeZoom:14,crossOrigin:true,attribution:'<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2020) · CC BY-NC-SA 4.0',updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3});openMapTilesLayer=guardLibertyFilters(fallbackMissingImages(L.maplibreGL({style:'https://tiles.openfreemap.org/styles/liberty',maxZoom:23})));openTopoVectorLayer=fallbackMissingImages(L.maplibreGL({style:'https://tiles.openfreemap.org/styles/bright',maxZoom:23}));const ohmInitialStyle=isOhmStyle(S.layer)?S.layer:'openHistoricalMap';ohmBuiltStyle=ohmInitialStyle;ohmLayer=fallbackMissingImages(L.maplibreGL({style:ohmStyleUrl(ohmInitialStyle),maxZoom:19}));if(window.northstarParcels)northstarParcels.attach(map,{onStatus:text=>{const b=$('#parcelToggle');if(b)b.title=text||'Show parcel lines'}});surveyOverlayLayers.geology=L.tileLayer(tileTemplate('https://tiles.macrostrat.org/carto/{z}/{x}/{y}.png'),{pane:'northstarGeology',minZoom:0,maxZoom:19,maxNativeZoom:19,opacity:(S.overlayOpacity.geology||72)/100,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:1});surveyOverlayLayers.hydro=L.tileLayer(tileTemplate('https://basemap.nationalmap.gov/arcgis/rest/services/USGSHydroCached/MapServer/tile/{z}/{y}/{x}'),{pane:'northstarHydro',minZoom:3,maxZoom:16,maxNativeZoom:16,opacity:(S.overlayOpacity.hydro||90)/100,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:1});if(S.overlays.terrain)surveyOverlayLayers.terrain=make3DEPOverlay(S.overlays.terrain);surveyOverlayLayers.plss=makeArcGisOverlay('https://gis.blm.gov/natlplss/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer','show:2','northstarPLSS',9,S.overlayOpacity.plss,{dynamicLayers:PLSS_STYLE});surveyOverlayLayers.publicLands=makeArcGisOverlay('https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_PADUS_01/MapServer','show:3','northstarPublicLands',4,S.overlayOpacity.publicLands);/* A single failed tile is noise: panning and zooming abort requests, and a service
   answers 404 for the views it does not cover. The banner is for a basemap that is
   really down, so it waits for a run of failures with no tile arriving in between, and
   the next tile that loads takes it down again. */
function clearTileError(){const box=$('#mapError');if(box&&!box.hidden){box.hidden=true;setBaseStatus('Ready','ready')}}
function watchBaseTiles(layer,key,message){if(layer._northstarTileWatch)return;layer._northstarTileWatch=1;let failures=0;layer.on('tileload',()=>{failures=0;if(S.layer===key)clearTileError()});layer.on('tileerror',()=>{if(S.layer!==key)return;failures++;if(failures<3)return;setBaseStatus(message,'error');$('#mapError').hidden=false})}
inegiTopoLayer=inegiLayer('MapaBaseTopograficov61_sinsombreado',15);watchBaseTiles(streetLayer,'street','Map unavailable');watchBaseTiles(aerialLayer,'aerial','Aerial imagery unavailable');watchBaseTiles(worldImageryLayer,'imagery','World imagery unavailable');watchBaseTiles(clarityLayer,'imageryClarity','Archived imagery unavailable');watchBaseTiles(naipLayer,'naip','USDA NAIP imagery unavailable');watchBaseTiles(topoOpenLayer,'topoOpen','OpenTopoMap unavailable');watchBaseTiles(topoLayer,'topo','Topographic map unavailable');function scheduleMapDraw(){if(drawFrame)return;drawFrame=requestAnimationFrame(()=>{drawFrame=0;draw()})}map.on('zoomstart',()=>wrap.classList.add('map-zooming'));map.on('move zoom',()=>{let q=map.getCenter();S.center={lat:q.lat,lon:q.lng};S.zoom=map.getZoom();if(!map._animatingZoom){scheduleMapDraw();updateGeoStatus(S._cursor?.lat,S._cursor?.lon)}});map.on('zoomend',()=>{wrap.classList.remove('map-zooming');scheduleMapDraw();updateGeoStatus(S._cursor?.lat,S._cursor?.lon)});map.on('moveend',()=>{scheduleMapDraw();const center=map.getCenter();S.center={lat:center.lat,lon:center.lng};S.zoom=map.getZoom();save()});map.on('click',e=>handleMapClick(e.latlng.lat,e.latlng.lng,{x:e.containerPoint.x,y:e.containerPoint.y}));/* A MapLibre basemap paints on its own canvas, and that canvas is the element the pointer lands on, so Leaflet never sees the click. Waypoints are drawn as non-interactive markers and are only ever selected by the hit test in handleMapClick, so without this a GL basemap makes every point unselectable. */map.on('layeradd',e=>{const layer=e.layer,gl=layer&&typeof layer.getMaplibreMap==='function'?layer.getMaplibreMap():null;if(!gl||gl._northstarClickForward)return;gl._northstarClickForward=true;gl.on('click',c=>{if(!map||S.layer==='blank'||S.hidden.base)return;let q=map.latLngToContainerPoint([c.lngLat.lat,c.lngLat.lng]);handleMapClick(c.lngLat.lat,c.lngLat.lng,{x:q.x,y:q.y})});if(!gl._northstarTileGuard){gl._northstarTileGuard=true;let glFailures=0;gl.on('error',()=>{if(S.layer==='blank'||S.hidden.base)return;glFailures++;if(glFailures<3)return;setBaseStatus('Map source unavailable · check connection or retry','error');$('#mapError').hidden=false});gl.on('sourcedata',ev=>{if(!ev||ev.sourceDataType!=='content')return;glFailures=0;clearTileError()})}});map.on('mousemove',e=>{updateGeoStatus(e.latlng.lat,e.latlng.lng);if(ptDraw&&ptDraw.a)ptGhostAt(e.latlng.lat,e.latlng.lng);lineHoverAt(e.latlng.lat,e.latlng.lng,{x:e.containerPoint.x,y:e.containerPoint.y})});map.on('mouseout',lineHoverClear);refreshBaseLayer()}else{message('Map renderer could not load. Blank mode remains available.')}
$$('.tool[data-tool]').forEach(b=>b.onclick=()=>tool(b.dataset.tool));
$('#pointTool').onclick=()=>tool('point');
$('#addPointBtn').onclick=modal;
$('#pointForm').onsubmit=e=>{if(e.submitter&&e.submitter.id!=='savePoint')return;e.preventDefault();let f=e.currentTarget,raw=f.elements.coordinate.value.trim(),C=window.northstarCoords,pair=C?C.parse(raw):null;if(!pair||pair.error||!Number.isFinite(pair.lat)||!Number.isFinite(pair.lon)){return message(pair&&pair.error?pair.error:'Could not read that coordinate — enter decimal, DMS, DDM, UTM or MGRS')}let added=add({name:f.elements.name.value,lat:pair.lat,lon:pair.lon,symbol:f.elements.symbol.value,showLabel:f.elements.showLabel.checked});if(added)$('#pointDialog').close()};
$('#addDataBtn').onclick=()=>$('#fileInput').click();
$('#fileInput').onchange=async e=>{let f=e.target.files[0],t=await f.text(),a=[];try{if(/json/.test(f.name)){let j=JSON.parse(t),fs=j.type==='FeatureCollection'?j.features:[j];fs.forEach(o=>{let g=o.geometry||o;if(g.type==='Point')a.push({lon:g.coordinates[0],lat:g.coordinates[1],name:o.properties?.name})})}else if(/\.xml$/i.test(f.name)){a=parseLandXML(t)}else if(/\.gpx$/i.test(f.name)){for(let m of t.matchAll(/<(wpt|trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi)){let la=m[2].match(/lat=[\"']([^\"']+)/i),lo=m[2].match(/lon=[\"']([^\"']+)/i),nm=(m[3]||'').match(/<name>(.*?)<\/name>/i);if(la&&lo)a.push({lat:+la[1],lon:+lo[1],name:nm&&nm[1]})}}else if(/\.kml$/i.test(f.name)){for(let m of t.matchAll(/<Placemark[^>]*>([\s\S]*?)<\/Placemark>/gi)){let co=m[1].match(/<coordinates>\s*([^<]+)/i),nm=m[1].match(/<name>(.*?)<\/name>/i);if(co){let v=co[1].trim().split(/[\s,]+/);a.push({lon:+v[0],lat:+v[1],name:nm&&nm[1]})}}}else if(/\.dxf$/i.test(f.name)){const parsed=window.northstarDXF?window.northstarDXF.parse(t):[];if(!parsed.length){message('No points found in that DXF');e.target.value='';return}if(!window.northstarXYImport){message('DXF import is unavailable');e.target.value='';return}e.target.value='';window.northstarXYImport.open({rows:window.northstarDXF.rows(parsed),fileName:f.name,title:'Points from DXF',copy:'contains X/Y point coordinates. Pick the CRS the drawing uses; Northstar converts them to WGS 84.'});return}else{let rows=window.northstarXYImport&&window.northstarXYImport.readTable?window.northstarXYImport.readTable(t):t.trim().split(/\r?\n/).map(l=>l.split(/[,;\t]/));if(window.northstarXYImport&&window.northstarXYImport.needsDialog(rows)){e.target.value='';window.northstarXYImport.open({rows,fileName:f.name});return}let head=rows[0].map(v=>v.trim().toLowerCase()),pair=window.northstarXYImport&&window.northstarXYImport.pickColumns?window.northstarXYImport.pickColumns(rows[0]):null,li=pair?pair.y:head.findIndex(v=>/lat/.test(v)),oi=pair?pair.x:head.findIndex(v=>/lon|lng|long/.test(v)),ni=head.findIndex(v=>/name|id|label|point/.test(v)),st=li>=0&&oi>=0?1:0;rows.slice(st).forEach(r=>{let lat=r[li<0?0:li],lon=r[oi<0?1:oi];if(String(lat??'').trim()&&String(lon??'').trim()&&Number.isFinite(+lat)&&Number.isFinite(+lon))a.push({lat:+lat,lon:+lon,name:r[ni<0?2:ni]})})}}catch{}a.forEach(add);if(a.length)fit();else message('No points found');e.target.value=''};
$('#solutionInput').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const parsed=northstarGNSS.parsePos(await f.text());if(!parsed.epochs.length)return message('No solution epochs found in that file');const acc=northstarGNSS.acceptFixed(parsed.epochs);if(!acc)return message('No fixed epochs to accept: '+Object.entries(northstarGNSS.statusCounts(parsed.epochs)).map(([k,v])=>v+' '+k).join(', '));add({name:'GNSS '+f.name.replace(/\.pos$/i,''),lat:acc.lat,lon:acc.lon});S.accepted=Array.isArray(S.accepted)?S.accepted:[];S.accepted.push({pointId:S.selected,source:f.name,method:'mean of fixed epochs (Q=1)',epochCount:acc.epochCount,week:acc.week,firstTow:acc.firstTow,lastTow:acc.lastTow,height:acc.height,runProgram:(parsed.header.program||[''])[0],acceptedAt:new Date().toISOString()});inspect();if(history.length){history[history.length-1].state=coreState();history[history.length-1].label='accept GNSS coordinate'}save();message('Accepted '+acc.epochCount+' fixed epochs as a new waypoint')}catch(err){message('Solution import failed: '+err.message)}};
$('#mapPickerButton').onclick=()=>{let m=$('#mapPickerMenu'),open=m.classList.toggle('open');document.body.classList.toggle('map-picker-menu-open',open);$('#mapPickerButton').setAttribute('aria-expanded',String(open))};
document.addEventListener('click',e=>{const b=e.target.closest('[data-renderer]');if(!b)return;let want=b.dataset.renderer;let vectorLayers=['openmaptiles','openTopoVector','positron','darkMatter','openHistoricalMap','ohmWoodblock','ohmJapaneseScroll','ohmRailway'];S.renderer=want;if(want==='globe'){if(window.northstarCesium)S.layer=window.northstarCesium.globeLayerFor(S.layer);syncMapPicker();save();if(window.northstarCesium&&!window.northstarCesium.isActive())window.northstarCesium.activate();message('Renderer: 3D globe');return}if(window.northstarCesium&&window.northstarCesium.isActive())window.northstarCesium.deactivate();if(map){if(S.layer==='openmaptiles'||vectorLayers.includes(S.layer))c.style.pointerEvents='auto';requestAnimationFrame(()=>map.invalidateSize({pan:false}))}syncMapPicker();draw();save();refreshBaseLayer();message(want==='vector'?'Renderer: 2D map':'Renderer: 3D globe')});
$('#dockToggleBtn').onclick=()=>setDockCollapsed(!document.querySelector('.workspace').classList.contains('dock-collapsed'));

if(localStorage.getItem('northstar-dock-collapsed')==='1')requestAnimationFrame(()=>setDockCollapsed(true));
$('#parcelToggle').onclick=()=>{S.hidden.parcels=S.hidden.parcels===false;syncParcelOverlay();save();message(S.hidden.parcels?'Parcel lines hidden':'Parcel lines shown')};
$('#overlayToggle').onclick=()=>setOverlayMenuOpen($('#overlayMenu').hidden);
window.addEventListener('resize',()=>{if(!$('#overlayMenu').hidden)positionOverlayMenu()});
$('#terrainStyle').onchange=e=>{if(surveyOverlayLayers.terrain&&map.hasLayer(surveyOverlayLayers.terrain))map.removeLayer(surveyOverlayLayers.terrain);S.overlays.terrain=e.target.value;surveyOverlayLayers.terrain=null;if(e.target.value)surveyOverlayLayers.terrain=make3DEPOverlay(e.target.value);syncSurveyOverlays();syncSurveyOverlayControls();save();draw()};
$$('[data-overlay]').forEach(el=>el.onchange=()=>{let key=el.dataset.overlay;S.overlays[key]=el.checked;syncSurveyOverlays();save();draw();message((el.checked?'Enabled ':'Hidden ')+({hydro:'water features',geology:'geology',plss:'PLSS sections',publicLands:'public lands',continents:'continent outlines',countries:'country borders',states:'state lines',counties:'county lines'}[key]||key))});
$$('[data-opacity]').forEach(el=>el.oninput=()=>{let key=el.dataset.opacity;S.overlayOpacity[key]=+el.value;el.parentElement.querySelector('output').textContent=el.value+'%';syncSurveyOverlays();save()});
$('#terrainOpacity').oninput=e=>{S.overlayOpacity.terrain=+e.target.value;$('#terrainOpacityValue').textContent=e.target.value+'%';syncSurveyOverlays();save()};
$('#noaaCoastalButton').onclick=()=>window.open('https://coast.noaa.gov/dataviewer/#','_blank','noopener');
$$( '.map-choice').forEach(b=>b.onclick=()=>{let style=b.dataset.mapStyle;S.layer=style==='blank'?'blank':style;S.mapStyle='street';S.hidden.base=false;syncMapPicker();draw();save();if(map){if(S.layer==='blank')refreshBaseLayer();else requestAnimationFrame(()=>{map.invalidateSize({pan:false});map.setView([S.center.lat,S.center.lon],S.zoom,{animate:false});refreshBaseLayer()})}});
document.addEventListener('keydown',e=>{let typing=e.target instanceof Element&&!!e.target.closest('input,textarea,select,[contenteditable="true"]');if(e.key==='Escape'){clearSearchPin();if(!typing&&S.tool!=='select')tool('select');syncMapPicker();setOverlayMenuOpen(false)}if(!typing&&(e.key==='Delete'||e.key==='Backspace')&&S.selected){e.preventDefault();if(S.points.some(p=>p.id===S.selected))removeObject('point',S.selected);else if(S.lines.some(l=>l.id===S.selected))removeObject('line',S.selected);else if(S.measures.some(m=>m.id===S.selected))removeObject('measure',S.selected);else if(S.selected==='measures')removeObject('measures');else if(typeof S.selected==='string'&&S.selected.startsWith('segment:')){let s=S.selected.slice(8).split('|');if(sharedCutLines(s[0],s[1]).length>1)removePartitionCut(s[0],s[1]);else deleteSide(s[0],s[1])}else if(S.selected==='boundary')removeObject('boundary');else if(S.selected==='waypoints')removeObject('points')}});
document.addEventListener('click',e=>{if(!e.target.closest('.map-picker')){let m=$('#mapPickerMenu');if(m)m.classList.remove('open');document.body.classList.remove('map-picker-menu-open');$('#mapPickerButton')?.setAttribute('aria-expanded','false')}if(!e.target.closest('.overlay-control'))setOverlayMenuOpen(false);if(!e.target.closest('#pointSymbolMenu')&&!e.target.closest('[data-symbol-point]'))closePointSymbolMenu();if(!e.target.closest('#boundaryColorMenu')&&!e.target.closest('[data-color-boundary]'))closeBoundaryColorMenu()});
$('#zoomIn').onclick=()=>{if(window.northstarCesium&&window.northstarCesium.isActive()){window.northstarCesium.zoom(1);return}if(map&&S.layer!=='blank')smoothZoomBy(1);else{S.zoom=clamp(S.zoom+.5,3,23);save();draw();updateGeoStatus()}};
$('#zoomOut').onclick=()=>{if(window.northstarCesium&&window.northstarCesium.isActive()){window.northstarCesium.zoom(-1);return}if(map&&S.layer!=='blank')smoothZoomBy(-1);else{S.zoom=clamp(S.zoom-.5,3,19);save();draw()}};
$('#fitBtn').onclick=fit;(function(){const input=$('#historyYearInput');if(!input)return;const out=$('#historyYearOutput');input.addEventListener('input',()=>{S.historyYear=+input.value;if(out)out.textContent=input.value;applyOhmToActive()});input.addEventListener('change',()=>{save();message('Historical year '+input.value)})})();
const baseDraw=draw;
draw=function(){const result=baseDraw();if(window.northstarCesium&&window.northstarCesium.isActive())window.northstarCesium.sync();return result};
window.northstarApp={get S(){return S},mapClick:handleMapClick,mapHover:(lat,lon,point)=>{ptGhostAt(lat,lon);lineHoverAt(lat,lon,point)},drawOverlay:()=>draw(),save,pushHistory,draw,hitIndexRebuild:()=>{hitIndexDirty=true;const t0=performance.now();ensureHitIndexes();return performance.now()-t0},inspect:(...a)=>inspect(...a),message,refreshBaseLayer:()=>refreshBaseLayer(),add,refreshTree,addMany,get settings(){return appSettings},setSetting:(k,v)=>{appSettings[k]=v;commitSettings()},syncMapPicker:()=>syncMapPicker(),select:(id)=>{S.selected=id;inspect();refreshTree();draw()},linePick:linePickFromMap,updateGeoStatus,pointSymbolSVG,measureLabel,measureEndpoints:(m)=>[measurePoint(m&&m.a),measurePoint(m&&m.b)]};
const SETTINGS_KEY='northstar-settings',ACCENTS={blue:'#3478f6',green:'#33a982',orange:'#e8772e',violet:'#7c5cf0'};
const SETTINGS_DEFAULTS={theme:'light',accent:'blue',terrainProfile:false,pointSize:'standard',pointColor:'#3478f6',groundMode:false,groundHeight:0,groundHeightUnit:'ft',projectCrs:'EPSG:4326',measureAreaUnit:'ac',measureLenUnit:'ft',measurementTagsOutside:false,distanceDecimals:2,areaDecimals:2,angleDecimals:1,bearingDecimals:4,parcelSource:'auto',addressOnClick:false,cesiumTerrain:false,cesiumIonToken:''};
let appSettings={...SETTINGS_DEFAULTS};
try{Object.assign(appSettings,JSON.parse(localStorage.getItem(SETTINGS_KEY)||'{}'))}catch{};
if(!localStorage.getItem(SETTINGS_KEY)&&localStorage.getItem('northstar-theme'))appSettings.theme=localStorage.getItem('northstar-theme')==='dark'?'dark':'light';
const systemDark=matchMedia('(prefers-color-scheme: dark)');
let crsPicker=null;
applySettings();
syncSettingsUI();
$('#headerLengthUnit').onchange=e=>setHeaderUnit('length',e.target.value);
$('#headerAreaUnit').onchange=e=>setHeaderUnit('area',e.target.value);
systemDark.addEventListener('change',()=>{if(appSettings.theme==='system'){applySettings();draw()}});
$('#themeBtn').onclick=()=>{appSettings.theme=document.body.classList.contains('dark')?'light':'dark';commitSettings()};
$$('[data-setting]').forEach(g=>g.onclick=e=>{const b=e.target.closest('[data-value]');if(b&&g.contains(b)){appSettings[g.dataset.setting]=b.dataset.value;commitSettings()}});
$('#settingTerrainProfile').onchange=e=>{appSettings.terrainProfile=e.target.checked;commitSettings();inspect();message(e.target.checked?'Terrain profiles on · select a line':'Terrain profiles off')};
$('#settingAddressLookup').onchange=e=>{appSettings.addressOnClick=e.target.checked;commitSettings();message(e.target.checked?'Address lookup on map click on':'Address lookup on map click off')};
$('#settingCesiumTerrain').onchange=e=>{appSettings.cesiumTerrain=e.target.checked;commitSettings();window.northstarCesium?.refreshTerrain?.();message(e.target.checked?'3D terrain on · hold Ctrl and drag to tilt':'3D terrain off')};
$('#settingCesiumIonToken').onchange=e=>{appSettings.cesiumIonToken=e.target.value.trim();commitSettings();window.northstarCesium?.refreshTerrain?.();message(appSettings.cesiumIonToken?'Cesium ion token saved in this browser':'Cesium ion token cleared')};
$('#settingGroundMode').onchange=e=>{appSettings.groundMode=e.target.checked;commitSettings();inspect();message(e.target.checked?'Ground reduction on':'Ground reduction off')};
$('#settingMeasurementTagsOutside').onchange=e=>{appSettings.measurementTagsOutside=e.target.checked;commitSettings();message(e.target.checked?'Side measurement tags placed outside':'Side measurement tags placed on the line')};
$$('[data-decimals]').forEach(el=>el.onchange=()=>{appSettings[el.dataset.decimals]=Number(el.value);commitSettings();inspect()});
$('#settingGroundHeight').onchange=()=>{const v=Number($('#settingGroundHeight').value);appSettings.groundHeight=Number.isFinite(v)?(appSettings.groundHeightUnit==='m'?v:v*0.3048):0;commitSettings();inspect()};
$('#settingGroundHeightUnit').onchange=e=>{appSettings.groundHeightUnit=e.target.value==='m'?'m':'ft';commitSettings();inspect()};
$('#useTerrainHeight').onclick=async()=>{const pts=groundSelectionPoints();if(!pts)return message('Select a line or side first');try{const profile=await window.northstarTerrain.profile(pts);const mean=profile.samples.reduce((sum,s)=>sum+s.elevation,0)/profile.samples.length;appSettings.groundHeight=mean;appSettings.groundHeightUnit='m';commitSettings();inspect();message('Project height set to '+groundHeightText()+' from the terrain profile')}catch(error){message(error&&error.message||'Terrain elevation is unavailable for this selection')}};
$('#settingsBtn').onclick=()=>{syncSettingsUI();$('#settingsDialog').showModal()};
$$('[data-settings-tab]').forEach(b=>b.onclick=()=>showSettingsTab(b.dataset.settingsTab));
$('#settingPointColorHex')?.addEventListener('change',e=>{const raw=String(e.target.value||'').trim();if(!/^#?[0-9a-f]{6}$/i.test(raw)){e.target.value=pointColor();message('Enter a colour as #rrggbb');return}appSettings.pointColor='#'+raw.replace('#','').toLowerCase();commitSettings()});
$('#settingPointColorHex')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur()}});
$('#closeSettings').onclick=$('#doneSettings').onclick=()=>$('#settingsDialog').close();
$('#resetSettings').onclick=()=>{appSettings={...SETTINGS_DEFAULTS};commitSettings();inspect();window.northstarCesium?.refreshTerrain?.();message('Settings reset to defaults')};
initParcelSource();
let searchPin=null,searchPinMarker=null,searchPinKey='',searchPinTimer=null;
const addressStreetStop=new Set(['east','west','north','south','street','st','avenue','ave','road','rd','drive','dr','court','ct','lane','ln','boulevard','blvd','way','place','pl','circle','cir','highway','hwy','suite','ste','unit','apt','box','california','ca','county','united','states','usa','america','zip']);
const addressStreetSuffix=new Set(['street','st','avenue','ave','road','rd','drive','dr','court','ct','lane','ln','boulevard','blvd','way','place','pl','circle','cir','highway','hwy','terrace','ter','trail','trl','parkway','pkwy','loop','alley','aly']);
const geoCache=new Map();
let lastGeocodeAt=0;
const addressCache=new Map();
let lastParcelLookup=null;
const parcelCache=new Map();
$('#placeSearchToggle').onclick=()=>{const form=$('#placeSearch'),expanded=form.classList.toggle('expanded');$('#placeSearchToggle').setAttribute('aria-expanded',String(expanded));$('#placeSearchToggle').setAttribute('aria-label',expanded?'Close address search':'Open address search');if(expanded)requestAnimationFrame(()=>$('#placeQuery').focus())};
$('#placeQuery').addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();$('#placeSearch').classList.remove('expanded');$('#placeSearchToggle').setAttribute('aria-expanded','false');$('#placeSearchToggle').setAttribute('aria-label','Open address search');$('#placeSearchToggle').focus()}});
$('#placeSearch').onsubmit=async e=>{e.preventDefault();const q=$('#placeQuery').value.trim(),box=$('#placeResults');box.hidden=true;if(!q)return;clearSearchPin();const C=window.northstarCoords,c=C?C.parse(q):null;if(c&&c.error)return message(c.error);if(c){goToPlace(c.lat,c.lon,17);showSearchPin(c.lat,c.lon,c.format,c.label);message('Centered on '+c.lat.toFixed(6)+', '+c.lon.toFixed(6)+' · '+c.format);return}const looksCoordinate=/[°"]/.test(q)||/^\s*(?:utm|mgrs)\b/i.test(q)||/^[\d\s.,;+\-NSEWnsew]+$/.test(q)||/^\s*\d{1,2}\s*[C-X]\s*[A-Z]{2}\s*\d/i.test(q);if(looksCoordinate&&/\d/.test(q))return message('Coordinates not recognized. Try decimal 37.7749, -122.4194 · DMS 37°46\'29.6"N 122°25\'9.8"W · DDM 37°46.494\'N 122°25.164\'W · UTM 10N 550678 4181617 · MGRS 10SEG5067781617');message('Searching for address…');try{let list=[],geoError=null;try{list=await geocodeAddress(q)}catch(err){geoError=err}const parcel=await assessorAddressMatch(q,list[0]);if(parcel){const title=(parcel.addr+', '+(parcel.city||'')+' '+(parcel.zip||'')).replace(/\s+/g,' ').trim().toLowerCase().replace(/(^|[\s-])([a-z])/g,(m,a,b)=>a+b.toUpperCase());pickPlace({lat:parcel.lat,lon:parcel.lon,name:title+' · assessor parcel '+(parcel.apn||'')});return message('Assessor parcel '+(parcel.apn||'')+' · '+parcel.addr+', '+[parcel.city,parcel.zip].filter(Boolean).join(' '))}if(geoError)throw geoError;if(!list.length)return message('No address match. Try a more specific address or coordinates.');if(list.length===1)return pickPlace(list[0]);box.innerHTML=list.map((r,i)=>'<button type="button" class="place-result" data-i="'+i+'">'+escapeText(r.name)+'</button>').join('')+'<div class="place-attrib">Search © OpenStreetMap contributors</div>';box.hidden=false;box.onclick=ev=>{const b=ev.target.closest('[data-i]');if(b)pickPlace(list[+b.dataset.i])}}catch(err){message('Address search failed: '+err.message)}};
document.addEventListener('click',e=>{if(!e.target.closest('#placeSearch')){const form=$('#placeSearch');$('#placeResults').hidden=true;form.classList.remove('expanded');$('#placeSearchToggle').setAttribute('aria-expanded','false');$('#placeSearchToggle').setAttribute('aria-label','Open address search')}});
const conv={lat:{d:'#convLatDeg',m:'#convLatMin',s:'#convLatSec',h:'#convLatHemi',max:90},lon:{d:'#convLonDeg',m:'#convLonMin',s:'#convLonSec',h:'#convLonHemi',max:180}};
let convValue=null;
Object.values(conv).forEach(c=>[c.d,c.m,c.s,c.h].forEach(id=>$(id).addEventListener('input',()=>{const paste=$('#convPaste');if(paste&&paste.value)paste.value='';updateConverter()})));
if($('#convPaste')){$('#convPaste').addEventListener('input',()=>{const el=$('#convPaste'),C=window.northstarCoords;if(!el.value.trim()){updateConverter();return}const p=C?C.parse(el.value):null;if(p&&!p.error)convFromPaste()});$('#convPaste').addEventListener('change',convFromPaste);$('#convPaste').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();convFromPaste()}})}
$('#toolsMenuBtn').onclick=e=>{e.stopPropagation();const p=$('#toolsMenuPanel');p.hidden=!p.hidden;$('#toolsMenuBtn').setAttribute('aria-expanded',String(!p.hidden))};
$('#toolsMenuPanel').onclick=e=>{const item=e.target.closest('[data-tools-action]');if(!item)return;$('#toolsMenuPanel').hidden=true;$('#toolsMenuBtn').setAttribute('aria-expanded','false');if(item.dataset.toolsAction==='converter'){const paste=$('#convPaste');if(paste)paste.value='';updateConverter();$('#converterDialog').showModal()}else if(item.dataset.toolsAction==='convert'){window.northstarConvert?.open()}else if(item.dataset.toolsAction==='rinex-inspect'){window.northstarRinexInspect?.open()}else if(item.dataset.toolsAction==='gnss-solution'){$('#solutionInput').click()}else if(item.dataset.toolsAction==='post-processing'){window.northstarPostprocess?.open()}else if(item.dataset.toolsAction==='gnss-jobs'){window.northstarPostprocess?.openJobs()}};
document.addEventListener('click',e=>{if(!e.target.closest('#toolsMenu')){$('#toolsMenuPanel').hidden=true;$('#toolsMenuBtn').setAttribute('aria-expanded','false')}});
$('#closeConverter').onclick=()=>$('#converterDialog').close();
$('#copyConverted').onclick=async()=>{if(!convValue)return message('Enter a complete coordinate first');const t=convValue.lat.toFixed(6)+', '+convValue.lon.toFixed(6);try{await navigator.clipboard.writeText(t);message('Copied '+t)}catch{message('Copy failed')}};
$('#goConverted').onclick=()=>{if(!convValue)return message('Enter a complete coordinate first');goToPlace(convValue.lat,convValue.lon,17);$('#converterDialog').close();message('Centered on '+convValue.lat.toFixed(6)+', '+convValue.lon.toFixed(6))};
$('#treeChildren').addEventListener('scroll',closeTreePopovers,{passive:true});
window.addEventListener('resize',closeTreePopovers);
document.addEventListener('keydown',e=>{ if(e.key==='Escape')closeTreePopovers() });
$('#treeChildren').onclick=e=>{if(!e.target.closest('#pointSymbolMenu'))closePointSymbolMenu();closeBoundaryColorMenu();let symbolTrigger=e.target.closest('[data-symbol-point]');if(symbolTrigger){e.stopPropagation();const point=S.points.find(p=>p.id===symbolTrigger.dataset.symbolPoint);if(!point)return;openPointSymbolMenu(symbolTrigger,point);return}let fold=e.target.closest('[data-fold]');if(fold){e.stopPropagation();let fid=fold.dataset.fold;treeFolded.has(fid)?treeFolded.delete(fid):treeFolded.add(fid);refreshTree();return}let bRem=e.target.closest('[data-remove-line]');if(bRem&&S.lines.find(l=>l.id===bRem.dataset.removeLine&&l.closed)){e.stopPropagation();let bid=bRem.dataset.removeLine;let L=S.lines.find(l=>l.id===bid);openBoundaryDelete(bid);return}let rem=e.target.closest('[data-remove],[data-remove-point],[data-remove-line],[data-remove-measure]');if(rem){e.stopPropagation();if(rem.dataset.removePoint)removeObject('point',rem.dataset.removePoint);else if(rem.dataset.removeLine)removeObject('line',rem.dataset.removeLine);else if(rem.dataset.removeMeasure)removeObject('measure',rem.dataset.removeMeasure);else removeObject(rem.dataset.remove);return}let vis=e.target.closest('[data-visibility]');if(vis){e.stopPropagation();let k=vis.dataset.visibility;S.hidden[k]=!S.hidden[k];if(k==='base'&&!S.hidden.base&&S.layer==='street'&&map)map.setView([S.center.lat,S.center.lon],S.zoom,{animate:false});save();draw();return}let measureRow=e.target.closest('[data-measure-id]');if(measureRow){S.selected=measureRow.dataset.measureId;inspect();refreshTree();draw();return}let point=e.target.closest('[data-point-id]');if(point){S.selected=point.dataset.pointId;let p=S.points.find(a=>a.id===S.selected);if(p){S.center={lat:p.lat,lon:p.lon};if(map&&S.layer!=='blank')map.panTo([p.lat,p.lon],{animate:false})}inspect();draw();refreshTree();return}let lineRow=e.target.closest('[data-line-id]');if(lineRow){S.selected=lineRow.dataset.lineId;inspect();refreshTree();return}let row=e.target.closest('[data-select]');if(row){S.selected=row.dataset.select;inspect();refreshTree();if(S.selected==='waypoints')list()}};
$('[data-select="survey"]').onclick=e=>{if(e.target.closest('[data-remove]')){e.stopPropagation();removeObject('survey')}else{S.selected='survey';inspect();refreshTree()}};
$('#headerWorkspaceName').addEventListener('input',e=>{setWorkspaceName(e.target.value,'editing');save()});
$('#headerWorkspaceName').addEventListener('change',e=>{let value=e.target.value.trim()||'Survey workspace';S.workspaceName=value;e.target.value=value;save();setWorkspaceName(value,'saved');message('Project renamed')});
$('#headerWorkspaceName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur()}});
$('#northStarMenuBtn').onclick=e=>{e.stopPropagation();let panel=$('#northStarMenuPanel');panel.hidden=!panel.hidden;$('#northStarMenuBtn').setAttribute('aria-expanded',String(!panel.hidden))};
document.addEventListener('click',e=>{if(!e.target.closest('#northStarMenu')){$('#northStarMenuPanel').hidden=true;$('#northStarMenuBtn').setAttribute('aria-expanded','false')}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){$('#northStarMenuPanel').hidden=true;$('#northStarMenuBtn').setAttribute('aria-expanded','false')}});
$('#northStarMenuPanel').addEventListener('click',e=>{let item=e.target.closest('[data-project-action]');if(!item)return;let action=item.dataset.projectAction;$('#northStarMenuPanel').hidden=true;$('#northStarMenuBtn').setAttribute('aria-expanded','false');if(action==='export-project')$('#exportProjectBtn').click();else if(action==='export-points')$('#exportPointsBtn').click();else if(action==='import-project')$('#importProjectInput').click();else if(action==='import-data')$('#fileInput').click();else if(action==='rename'){let input=$('#headerWorkspaceName');input.focus();input.select()}else if(action==='project-info'){inspect('survey');refreshTree()}else if(action==='save-browser'){save();message('Project saved in this browser')}});
$('#importProjectInput').addEventListener('change',async e=>{let file=e.target.files[0];if(!file)return;try{let text=await file.text();let data=JSON.parse(text);let project=data.format==='NorthStar Project'?data.project:data;if(!project||typeof project!=='object')throw new Error('missing project');if(!Array.isArray(project.points))throw new Error('no waypoints');if(window.northstarDesktop?.importDocument)return await window.northstarDesktop.importDocument(project);S.crsProject=project.crsProject||'EPSG:4326';S.center=project.center||S.center;S.zoom=Number(project.zoom)||S.zoom;S.layer=['street','aerial','imagery','imageryClarity','naip','topo','topoOpen','openmaptiles','blank','hot','openTopoVector','positron','darkMatter','openHistoricalMap','ohmWoodblock','ohmJapaneseScroll','ohmRailway','esriGray','esriDarkGray','esriNatgeo','inegiTopo'].includes(project.layer)?project.layer:'street';if(Number.isFinite(Number(project.historyYear)))S.historyYear=Math.min(2026,Math.max(1700,Math.round(Number(project.historyYear))));S.workspaceName=project.workspaceName||S.workspaceName;S.points=project.points.map(p=>({...p,symbol:POINT_SYMBOL_VALUES.has(p.symbol)?p.symbol:'circle',showLabel:p.showLabel===true,id:String(p.id),name:String(p.name||'Point'),lat:Number(p.lat),lon:Number(p.lon)})).filter(p=>Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180);S.lines=Array.isArray(project.lines)?project.lines.filter(Boolean):[];S.measurements=Array.isArray(project.measurements)?project.measurements.filter(Boolean):[];S.measures=Array.isArray(project.measures)?project.measures.filter(m=>m&&m.a&&m.b):[];S.features=Array.isArray(project.features)?project.features.filter(Boolean):[];S.accepted=Array.isArray(project.accepted)?project.accepted.filter(Boolean):[];S.gnssJobs=Array.isArray(project.gnssJobs)?project.gnssJobs.filter(Boolean):[];S.selected=null;$('#headerWorkspaceName').value=S.workspaceName;syncMapPicker();refreshBaseLayer();save();counts();list();inspect();fit();message('Project imported · '+S.points.length+' waypoints')}catch(err){message('Import failed: invalid .northstar.json file')}finally{e.target.value=''}});
$('#exportProjectBtn').onclick=()=>{let project=JSON.parse(JSON.stringify(S)),tree={workspace:project.workspaceName,coordinateSystem:'WGS 84 / EPSG:4326',waypoints:project.points.map((p,i)=>({order:i+1,id:p.id,name:p.name,latitude:p.lat,longitude:p.lon})),perimeters:project.lines.map(l=>({id:l.id,name:l.name,closed:!!l.closed,waypointIds:l.ids,waypointNames:l.ids.map(id=>project.points.find(p=>p.id===id)?.name).filter(Boolean)})),measurements:project.measurements.map(m=>({...m,value:measurementText(m,2)})),measures:project.measures.map(m=>({name:m.name,distance:measureLabel(m)})),features:project.features.map(f=>({id:f.id,name:f.name,kind:f.kind,geometryType:f.geometry?.type}))},data={format:'NorthStar Project',version:3,exportedAt:new Date().toISOString(),objectTree:tree,project};exportFile(exportName('northstar.json'),JSON.stringify(data,null,2),'application/json').then(path=>{message(path?'NorthStar project saved to '+path:'Project export cancelled')},error=>message('Project export failed: '+error))};
$('#exportPointsBtn').onclick=()=>{renderExportPoints();$('#exportDialog').showModal()};
$('#closeExportDialog').onclick=()=>$('#exportDialog').close();
$('#exportPointChoices').onchange=updateExportCount;
$('#toggleExportPoints').onclick=()=>{let selectAll=exportPointsSelected().length!==S.points.length;$$('#exportPointChoices input').forEach(el=>el.checked=selectAll);updateExportCount()};
/* Whole-project DXF for CADCraft. Positions go to the project CRS (or a UTM
   zone when the project CRS is geographic). Labels are geodesic (times the
   ground factor), so the grid geometry is divided by the local grid scale about
   the first waypoint to make the drawing measure what the labels say. */
function dxfGridScale(points,projection,unitMetres){
  const G=window.northstarGeodesy;
  if(!G||!G.lengthMeters||!points.length||projection.label==='WGS 84')return 1;
  const lat=points.reduce((s,p)=>s+p.lat,0)/points.length,lon=points.reduce((s,p)=>s+p.lon,0)/points.length,d=0.0005;
  const scales=[[[lon-d,lat],[lon+d,lat]],[[lon,lat-d],[lon,lat+d]]].map(([a,b])=>{
    const p=projection.point({lon:a[0],lat:a[1]}),q=projection.point({lon:b[0],lat:b[1]});
    return p&&q?Math.hypot(q.easting-p.easting,q.northing-p.northing)*unitMetres/G.lengthMeters('geographiclib',a,b):NaN;
  });
  const k=(scales[0]+scales[1])/2;
  return Number.isFinite(k)&&k>0?k:1;
}
function buildDXFProject(){
  const C=window.northstarCRS,G=window.northstarGeodesy;
  const points=S.points.filter(p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon));
  const lines=Array.isArray(S.lines)?S.lines:[];
  if(!points.length&&!lines.length)return '';
  const projection=landXmlProjection(points);
  const crsLabel=projection.label||'WGS 84';
  const unit=C&&C.get(crsLabel)&&C.units(crsLabel)==='US ft'?'usft':'m';
  const areaUnit=unit==='usft'?'ft2':'m2';
  const ground=appSettings.groundMode===true?groundFactor(appSettings.groundHeight):1;
  const unitMetres=unit==='usft'?1200/3937:1;
  const scale=ground/dxfGridScale(points,projection,unitMetres);
  const anchor=points.length?projection.point(points[0]):null;
  const originX=anchor?Number(anchor.easting):0,originY=anchor?Number(anchor.northing):0;
  const projected=new Map();
  points.forEach(p=>{const q=projection.point(p);if(!q||!Number.isFinite(q.easting)||!Number.isFinite(q.northing))return;projected.set(p.id,{x:originX+(q.easting-originX)*scale,y:originY+(q.northing-originY)*scale,name:p.name,lat:p.lat,lon:p.lon})});
  const model={name:S.workspaceName||'Northstar project',points:[],polylines:[],sides:[],angles:[],areas:[],notes:[]};
  points.forEach(p=>{const q=projected.get(p.id);if(q)model.points.push({x:q.x,y:q.y,name:p.name})});
  let worst=0;
  lines.forEach(line=>{
    const verts=(line.ids||[]).map(id=>projected.get(id)).filter(Boolean);
    if(verts.length<2)return;
    const closed=!!line.closed&&verts.length>2;
    model.polylines.push({name:line.name,closed:closed,points:verts.map(v=>({x:v.x,y:v.y}))});
    let twice=0;
    if(closed)for(let i=0;i<verts.length;i++){const a=verts[i],b=verts[(i+1)%verts.length];twice+=a.x*b.y-b.x*a.y}
    const winding=twice>=0?1:-1;
    const sides=verts.length-(closed?0:1);
    for(let i=0;i<sides;i++){
      const a=verts[i],b=verts[(i+1)%verts.length];
      const metres=G&&G.lengthMeters?G.lengthMeters('geographiclib',[a.lon,a.lat],[b.lon,b.lat]):null;
      const az=G&&G.forwardAzimuth?G.forwardAzimuth('geographiclib',[a.lon,a.lat],[b.lon,b.lat]):null;
      const value=metres==null||!Number.isFinite(metres)?null:metres*ground;
      if(value>0)worst=Math.max(worst,Math.abs(Math.hypot(b.x-a.x,b.y-a.y)*unitMetres/value-1));
      model.sides.push({a:{x:a.x,y:a.y},b:{x:b.x,y:b.y},shift:closed?-winding*2.4:2.4,label:value==null?'':formatUnitValue(value,unit,2),bearing:az==null||!Number.isFinite(az)?'':dxfBearingText(az)});
    }
    if(closed){
      for(let i=0;i<verts.length;i++){
        const prev=verts[(i-1+verts.length)%verts.length],v=verts[i],next=verts[(i+1)%verts.length];
        const inX=v.x-prev.x,inY=v.y-prev.y,outX=next.x-v.x,outY=next.y-v.y;
        const turn=Math.atan2(inX*outY-inY*outX,inX*outX+inY*outY);
        const angle=Math.PI-winding*turn;
        const startRay=winding>0?next:prev,endRay=winding>0?prev:next;
        model.angles.push({vertex:{x:v.x,y:v.y},radius:Math.min(Math.hypot(inX,inY),Math.hypot(outX,outY))*0.22,start:Math.atan2(startRay.y-v.y,startRay.x-v.x)*180/Math.PI,end:Math.atan2(endRay.y-v.y,endRay.x-v.x)*180/Math.PI,label:dxfDmsText(angle*180/Math.PI)});
      }
      const sqm=G&&G.areaSquareMeters?G.areaSquareMeters('geographiclib',verts.map(v=>[v.lon,v.lat])):null;
      const centre=dxfPolygonCentroid(verts);
      const areaValue=sqm==null||!Number.isFinite(sqm)?null:sqm*ground*ground;
      model.areas.push({x:centre.x,y:centre.y,label:areaValue==null?'Area —':'Area '+formatUnitValue(areaValue,areaUnit,2)});
    }
  });
  model.notes=[
    model.name+' - Northstar Field CAD project',
    'Coordinate system: '+crsLabel,
    'Drawing units: '+(unit==='usft'?'US survey feet':'metres')+'. Distances and areas use the same unit.',
    'Distances and areas are geodesic (WGS 84 ellipsoid)'+(ground===1?'.':', reduced to ground.'),
    'Geometry: grid positions scaled by '+scale.toFixed(8)+' about '+(points.length?points[0].name:'origin')+' to match the labels; not true grid coordinates.',
    'Largest drawn-to-labelled side difference: '+Math.ceil(worst*1e6)+' ppm.',
    'Ground reduction: '+(ground===1?'not applied':'applied at '+groundHeightText()+' (factor '+ground.toFixed(8)+')'),
    'Bearings are true north on WGS 84; the drawing Y axis is grid north. Interior angles run inside each closed parcel.',
    points.length+' waypoints, '+lines.length+' lines and parcels, '+model.sides.length+' sides.',
    'Exported '+new Date().toISOString().slice(0,10)+'. Reference only, not a legal survey.'
  ];
  return window.northstarDXF?window.northstarDXF.buildProject(model):'';
}
$('#exportDialog').addEventListener('click',e=>{let button=e.target.closest('[data-export-format]');if(!button)return;if(button.dataset.exportFormat==='plan'){$('#exportDialog').close();openPlanSheet();return}if(button.dataset.exportFormat==='dxfProject'){let contents=buildDXFProject();if(!contents)return message('Add waypoints or a line before exporting a DXF project');$('#exportDialog').close();exportFile(exportName('project.dxf'),contents,'application/dxf').then(path=>{message(path?'DXF project saved to '+path:'DXF export cancelled')},error=>message('DXF export failed: '+error));return}let points=exportPointsSelected();if(!points.length)return;let filename,contents,type;if(button.dataset.exportFormat==='csv'){filename=exportName('csv');contents='name,latitude,longitude,utm_zone,utm_easting_m,utm_northing_m,utm_epsg\r\n'+points.map(p=>{const u=northstarUTM.forward(p.lat,p.lon);return[p.name,p.lat,p.lon,u?u.zone+u.hemisphere:'',u?u.easting.toFixed(3):'',u?u.northing.toFixed(3):'',u?u.epsg:''].map(csvEscape).join(',')}).join('\r\n');type='text/csv;charset=utf-8'}else if(button.dataset.exportFormat==='dxf'){filename=exportName('dxf');contents=buildDXF(points);type='application/dxf'}else if(button.dataset.exportFormat==='geojson'){filename=exportName('geojson');contents=JSON.stringify(selectedGeoJSON(points),null,2);type='application/geo+json'}else if(button.dataset.exportFormat==='xml'){filename=exportName('xml');contents=buildLandXML(points);type='application/xml'}else if(button.dataset.exportFormat==='kml'){filename=exportName('kml');let marks=points.map(p=>'<Placemark><name>'+xmlEscape(p.name)+'</name><Point><coordinates>'+p.lon+','+p.lat+',0</coordinates></Point></Placemark>').join('');contents='<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+xmlEscape(S.workspaceName)+'</name>'+marks+'</Document></kml>';type='application/vnd.google-earth.kml+xml'}else if(button.dataset.exportFormat==='gpx'){filename=exportName('gpx');let wpts=points.map(p=>'<wpt lat="'+p.lat+'" lon="'+p.lon+'"><name>'+xmlEscape(p.name)+'</name></wpt>').join(''),trk=points.length>1?'<trk><name>'+xmlEscape(S.workspaceName+' path')+'</name><trkseg>'+points.map(p=>'<trkpt lat="'+p.lat+'" lon="'+p.lon+'"><name>'+xmlEscape(p.name)+'</name></trkpt>').join('')+'</trkseg></trk>':'';contents='<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="NorthStar" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>'+xmlEscape(S.workspaceName)+'</name></metadata>'+wpts+trk+'</gpx>';type='application/gpx+xml'}else if(button.dataset.exportFormat==='pdf'){exportPDF(points);$('#exportDialog').close();return}else return;$('#exportDialog').close();exportFile(filename,contents,type).then(path=>{message(path?points.length+' waypoint'+(points.length===1?'':'s')+' saved to '+path:'Export cancelled')},error=>message('Export failed: '+error))});
$('#workspaceForm').elements.name.value=S.workspaceName;
$('#workspaceForm').elements.name.addEventListener('input',e=>{S.workspaceName=e.target.value;$('#headerWorkspaceName').value=S.workspaceName;save()});
$('#workspaceForm').onsubmit=e=>{e.preventDefault();S.workspaceName=e.currentTarget.elements.name.value.trim()||'Survey workspace';$('#headerWorkspaceName').value=S.workspaceName;save();$('#workspaceDialog').close()};
$('#retryMap').onclick=()=>refreshBaseLayer();
$('#dismissMapError').onclick=()=>{$('#mapError').hidden=true};
$('#refreshMapBtn').onclick=()=>{refreshBaseLayer(true);message('Refreshing selected map')};
new ResizeObserver(resize).observe(wrap);
$('#headerWorkspaceName').value=S.workspaceName;
syncMapPicker();
syncSurveyOverlayControls();
counts();
list();
inspect();
resize()
// Lightweight QGIS-inspired editing and geoprocessing tools.
S.features=S.features.filter(f=>f&&f.geometry);
$('#closeLineBtn').onclick=closeBoundary;
let pendingMeasurement=null;
$('#measurementForm').onsubmit=e=>{if(e.submitter?.id!=='saveMeasurement')return;e.preventDefault();if(!pendingMeasurement)return;let item={...pendingMeasurement,unit:measureUnit(pendingMeasurement.kind),method:$('#measurementMethod').value,placement:appSettings.measurementTagsOutside?'outside':'standard'};let i=S.measurements.findIndex(m=>m.id===item.id);if(i<0)S.measurements.push(item);else S.measurements[i]=item;pendingMeasurement=null;$('#measurementDialog').close();save();draw();message('Measurement saved')};
$('#measurementDialog').addEventListener('close',()=>{pendingMeasurement=null});
/* ---- Measure tool ----
   A free-standing distance between two clicks. An endpoint snaps to a waypoint
   inside 14 px, otherwise it keeps its own coordinates. Measures live in their own
   S.measures list: nothing here touches lines, boundaries or the side-measurement
   tags, so a measure can never close an area or add a vertex. */
function measureColor(){return '#e8772e'}
/* Select tool hit test for a measure: the amber tag first, then the dashed line.
   Without this, a measure is drawn but never becomes S.selected, so neither the
   inspector nor Delete/Backspace can reach it. */
function measureHitAt(point){
  if(!point)return null;
  const live=!!(map&&S.layer!=='blank'&&!S.hidden.base);
  let tag=null,segment=null;
  (S.measures||[]).forEach(m=>{
    const a=measurePoint(m.a),b=measurePoint(m.b);
    if(!a||!b)return;
    const p=pos(a),q=pos(b),mid={x:(p.x+q.x)/2,y:(p.y+q.y)/2};
    const tagY=live?mid.y:mid.y-16,halfW=measureTagWidth(measureLabel(m))/2;
    const dy=Math.abs(point.y-tagY);
    if(Math.abs(point.x-mid.x)<=halfW+4&&dy<=13&&(!tag||dy<tag.d))tag={m,d:dy};
    const d=lineDistance(point,p,q);
    if(d<=9&&(!segment||d<segment.d))segment={m,d}
  });
  return tag?{measure:tag.m,onTag:true}:segment?{measure:segment.m,onTag:false}:null
}
$('#treeChildren').addEventListener('click',e=>{let f=e.target.closest('[data-feature-id]');if(f){S.selected=f.dataset.featureId;inspect();draw();refreshTree()}let rm=e.target.closest('[data-remove-feature]');if(rm){e.stopPropagation();S.features=S.features.filter(q=>q.id!==rm.dataset.removeFeature);if(S.selected===rm.dataset.removeFeature)S.selected=null;save();inspect();draw();refreshTree()}});
let priorInspect=inspect;
inspect=function(...args){let selected=S.selected,line=S.lines.find(q=>q.id===selected),kind=null,seg=null;if(line&&line.closed&&line.ids.length>=3){kind='area';seg={lineId:line.id}}else if(typeof selected==='string'&&selected.startsWith('segment:')){let ids=selected.slice(8).split('|');if(ids.length===2&&S.points.some(p=>p.id===ids[0])&&S.points.some(p=>p.id===ids[1])){kind='length';seg={from:ids[0],to:ids[1]}}}if(!kind){priorInspect(...args);let f=S.features.find(q=>q.id===selected);if(f){$('#inspectorContent').innerHTML='<div class="inspector-details"><div class="selected-name selected-line-name">'+escapeText(f.name)+'</div><div class="coord-pair"><span>Geometry</span><b>'+escapeText(f.geometry.type)+'</b></div><div class="inspector-actions"><button class="remove-button" id="removeFeature">Remove</button></div></div>';$('#removeFeature').onclick=()=>{$('#treeChildren').querySelector('[data-remove-feature="'+f.id+'"]')?.click()}}return}let id=measurementId(kind,seg),saved=S.measurements.find(m=>m.id===id),unit=measureUnit(kind),title=kind==='length'?'Boundary side':'Area';$('#inspectorContent').innerHTML='<div class="inspector-details"><div class="selected-name selected-line-name">'+title+'</div><div class="coord-pair"><span>'+ (kind==='length'?'Between waypoints':'Parcel')+'</span><b>'+ (kind==='length'?escapeText(S.points.find(p=>p.id===seg.from)?.name||'Point')+' to '+escapeText(S.points.find(p=>p.id===seg.to)?.name||'Point'):escapeText(line.name))+'</b></div>'+(line?'<label class="rename-field">Parcel name<input id="parcelNameInput" value="'+escapeText(line.name)+'"></label>':'')+(kind==='length'?'<div class="coord-pair"><span>Bearing</span><b>'+escapeText(sideBearing(seg.from,seg.to,saved?.method))+'</b></div>':'')+'<label class="measurement-field">Method<select id="propertyMeasureMethod">'+Object.entries(northstarGeodesy.METHODS).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select></label><div class="coord-pair"><span>Units</span><b>'+escapeText(unitText(unit))+'</b></div><label class="settings-check measurement-ground-check"><input id="propertyMeasureGround" type="checkbox"> Apply ground factor</label><div class="measurement-preview" id="propertyMeasurePreview"></div><div class="inspector-actions"><button class="secondary-button icon-only-button" id="zoomSelected" type="button" aria-label="Zoom to" title="Zoom to"><span class="material-symbols" aria-hidden="true">zoom_in_map</span></button><button class="primary-button" id="savePropertyMeasurement">'+(saved?'Update measurement':'Add measurement')+'</button>'+(kind==='length'&&S.lines.some(l=>{const n=l.ids.length;return l.ids.some((q,i)=>q===seg.from&&(l.closed||i<n-1)&&l.ids[(i+1)%n]===seg.to)})?'<button class="remove-button" id="deleteBoundarySide">Delete side</button>':'')+(saved?'<button class="remove-button" id="removePropertyMeasurement">Remove</button>':'')+'</div>'+(line?'<div class="parcel-actions"><span class="parcel-actions-label">Parcel boundary</span><button class="text-button" id="removeParcelLine" type="button">Remove parcel</button></div>':'')+'</div>';let meth=$('#propertyMeasureMethod'),preview=$('#propertyMeasurePreview'),groundCb=$('#propertyMeasureGround'),ground=saved?!!saved.ground:!!appSettings.groundMode,height=saved&&Number.isFinite(+saved.height)?+saved.height:appSettings.groundHeight;meth.value=saved?(saved.method||'turf'):'geographiclib';groundCb.checked=ground;function updatePreview(){let draft={id,kind,from:seg?.from,to:seg?.to,lineId:seg?.lineId,unit:measureUnit(kind),method:meth.value,ground:groundCb.checked,height,heightSource:'project',placement:appSettings.measurementTagsOutside?'outside':'standard'};preview.textContent=(saved?'Saved measurement: ':'Calculated from WGS 84 coordinates: ')+measurementText(draft)+' · '+northstarGeodesy.label(meth.value)+(draft.ground?' · Ground h='+groundHeightText()+' · factor '+groundFactor(height).toFixed(6):'')}meth.onchange=updatePreview;groundCb.onchange=updatePreview;updatePreview();$('#zoomSelected').onclick=zoomToSelected;$('#savePropertyMeasurement').onclick=()=>{let item={id,kind,from:seg?.from,to:seg?.to,lineId:seg?.lineId,unit:measureUnit(kind),method:meth.value,ground:groundCb.checked,height,heightSource:'project',placement:appSettings.measurementTagsOutside?'outside':'standard'};let i=S.measurements.findIndex(m=>m.id===id);let adding=i<0;if(adding)S.measurements.push(item);else S.measurements[i]=item;pushHistory(adding?'save measurement':'update measurement');save();inspect();draw();message('Measurement saved')};$('#removePropertyMeasurement')?.addEventListener('click',()=>{S.measurements=S.measurements.filter(m=>m.id!==id);pushHistory('remove measurement');save();inspect();draw();message('Measurement removed')});$('#deleteBoundarySide')?.addEventListener('click',()=>{if(sharedCutLines(seg.from,seg.to).length>1)removePartitionCut(seg.from,seg.to);else deleteSide(seg.from,seg.to)});let pn=$('#parcelNameInput');{pn?.addEventListener('input',()=>{line.name=pn.value;save();refreshTree();draw()});pn?.addEventListener('change',()=>{line.name=pn.value.trim()||'Boundary';pn.value=line.name;save();inspect();refreshTree();draw()});$('#removeParcelLine')?.addEventListener('click',()=>removeObject('line',line.id))}};;
const workspace=$('.workspace'),leftPanel=$('.left-panel'),dockPanels=$('.dock-panels');
let dockWidth=Number(localStorage.getItem('northstar-dock-width'));
if(dockWidth>=260&&dockWidth<=520){workspace.style.setProperty('--dock-width',dockWidth+'px');workspace.style.gridTemplateColumns=dockWidth+'px 7px minmax(0,1fr)'}
let dockSizes={};
try{dockSizes=JSON.parse(localStorage.getItem('northstar-dock-pane-sizes')||'{}')}catch{};
const paneDefs=[{id:'treeDockSplitter',key:'tree',element:'#treeSection',min:90,max:520},{id:'propertiesDockSplitter',key:'properties',element:'#inspectorContent',min:90,max:480},{id:'waypointsDockSplitter',key:'waypoints',element:'#waypointContent',min:70,max:520}];
const dockH={tree:210,properties:220,waypoints:170};
const dockVis={};
try{Object.assign(dockVis,JSON.parse(localStorage.getItem('northstar-dock-visible')||'{}'))}catch{};
const dockSectionEls={tree:['#treeSection'],properties:['.right-heading','#inspectorContent'],waypoints:['.waypoint-heading','#waypointContent']};
const dockLabels={tree:'object tree',properties:'properties',waypoints:'waypoints'};
$$('[data-dock-view]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.dockView,on=!dockShown(k);if(!on&&['tree','properties','waypoints'].filter(dockShown).length===1){message('Keep at least one dock section visible');return}dockVis[k]=on;localStorage.setItem('northstar-dock-visible',JSON.stringify(dockVis));layoutDock();syncDockViewButtons()});
layoutDock();
syncDockViewButtons();
const splitter=$('#dockSplitter');
bindResize(splitter,e=>({pointerId:e.pointerId,start:e.clientX,width:leftPanel.getBoundingClientRect().width}), (a,e)=>{let max=Math.max(300,Math.min(520,workspace.getBoundingClientRect().width-420)),width=clamp(a.width+e.clientX-a.start,260,max);workspace.style.setProperty('--dock-width',width+'px');workspace.style.gridTemplateColumns=width+'px 7px minmax(0,1fr)';localStorage.setItem('northstar-dock-width',String(width));resize()},()=>{});
for(const def of paneDefs){let handle=$('#'+def.id),el=$(def.element),saved=Number(dockSizes[def.key]);if(saved>=def.min&&saved<=def.max)updatePaneRows(def.key,saved);bindResize(handle,e=>({pointerId:e.pointerId,start:e.clientY,height:el.getBoundingClientRect().height}), (a,e)=>updatePaneRows(def.key,clamp(a.height+(def.key==='waypoints'?-1:1)*(e.clientY-a.start),def.min,def.max)),()=>{dockSizes[def.key]=Math.round(el.getBoundingClientRect().height);localStorage.setItem('northstar-dock-pane-sizes',JSON.stringify(dockSizes))})}
inspect();
refreshTree();
document.addEventListener('keydown',e=>{if(e.key==='Escape')syncMapPicker();if(e.key.toLowerCase()==='c'&&S.tool!=='measure'&&!(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]'))){const cLine=activeLine()||S.lines.find(l=>l.id===S.selected&&!l.closed);if(cLine&&cLine.ids.length>=3){e.preventDefault();closeBoundary(cLine)}}if(e.key.toLowerCase()==='v'&&!(e.target instanceof Element&&e.target.closest('input,textarea,select')))tool('select');if(e.key.toLowerCase()==='m'&&!(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]')))tool('measure')});
$$('.dialog-close').forEach(button=>button.onclick=()=>button.closest('dialog')?.close());
$$('.dialog-cancel').forEach(button=>button.onclick=()=>button.closest('dialog')?.close());
const oldSave=save;
save=function(){oldSave();let state=JSON.parse(localStorage.getItem('northstar-project')||'{}');state.features=S.features;state.measurements=S.measurements;localStorage.setItem('northstar-project',JSON.stringify(state))};
/* ---- Parcel partition tool ----
   Splits a closed parcel by sweeping a cut line (area split, equal parts) or by a straight
   cut between two non-adjacent vertices. Geometry runs in a local metric plane around the
   parcel (spherical R = 6371008.8 m, matching Turf). Preview and commit share one plan. */
const PT_R=6371008.8;
let ptPlan=null,ptParentId=null,ptDrawnCut=null,ptEscHandler=null;
let ptGhostFrame=0;
let ptTimer=null;
const PT_PALETTE=['#cfe3ff','#d6f5e6','#ffe9c7','#eadcff','#d8f3f3','#ffd6e7'];
/* Wire the tool into the existing inspector, draw loop, and keyboard. */
let ptPriorInspect=inspect;
inspect=function(...args){ptPriorInspect(...args);const line=S.lines.find(q=>q.id===S.selected);if(line&&line.closed&&line.ids.length>=3){const host=$('#inspectorContent .inspector-details');if(host){host.insertAdjacentHTML('afterbegin','<div class="inspector-top-action"><button class="primary-button" id="partitionParcelBtn" type="button">Partition parcel…</button></div>');host.insertAdjacentHTML('beforeend',ptSurvey(line));$('#partitionParcelBtn')?.addEventListener('click',()=>ptOpen(line.id))}}};
let ptPriorDraw=draw;
draw=function(){ptPriorDraw();drawPartitionPreview();drawCutGhost()};
$('#partitionMethod').addEventListener('change',()=>{ptRows();ptSchedule()});
$('#partitionDrawMode').addEventListener('change',()=>{ptRows();ptUpdateDrawNote();ptSchedule()});
$('#partitionDrawAxis').addEventListener('change',()=>{if(ptDrawnCut){ptDrawnCut=null;ptPlan=null;ptThumb();draw();ptPreview()}else ptUpdateDrawNote()});
$('#partitionDrawBtn').addEventListener('click',ptDrawStart);
$('#partitionOrient').addEventListener('change',()=>{ptRows();ptSchedule()});
$('#partitionSideA').addEventListener('change',()=>{ptSyncSideB();ptSchedule()});
$('#partitionSideB').addEventListener('change',ptSchedule);
$('#partitionDialog').addEventListener('input',e=>{if(e.target.id==='partitionAllowExceptions'){ptUpdateAccept();return}ptSchedule()});
$('#partitionDialog').addEventListener('close',()=>{clearTimeout(ptTimer);ptPlan=null;draw()});
$('#partitionPreviewBtn').onclick=ptPreview;
$('#partitionAutoFit').onclick=ptAutoFit;
$('#partitionAcceptBtn').onclick=ptCommit;
document.addEventListener('keydown',e=>{if(e.key.toLowerCase()!=='d'||e.ctrlKey||e.metaKey||e.altKey)return;if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]'))return;const line=S.lines.find(q=>q.id===S.selected&&q.closed);if(line){e.preventDefault();ptOpen(line.id)}});
const boundaryPalette=['#21a67a','#3478f6','#f47752','#9b59b6','#e2a328','#e34d72','#168aad','#606c38'];
$('#treeChildren').addEventListener('click',e=>{const trigger=e.target.closest('[data-color-boundary]');if(!trigger)return;e.stopPropagation();const line=S.lines.find(l=>l.id===trigger.dataset.colorBoundary);if(!line)return;openBoundaryColorMenu(trigger,line)},{capture:true});
let terrainProfileToken=0;
const priorAngleInspect=inspect;
inspect=function(...args){priorAngleInspect(...args);toggleAngleControl();renderTerrainProfile()};
inspect();
window.addEventListener('offline',syncOfflineBanner);
window.addEventListener('online',()=>{syncOfflineBanner();if(S.layer!=='blank')refreshBaseLayer(true);message('Back online · reloading selected map')});
$('#offlineBlankButton').onclick=()=>{S.layer='blank';S.hidden.base=false;syncMapPicker();save();refreshBaseLayer();draw();syncOfflineBanner();message('Blank grid ready · project remains saved on this device')};
syncOfflineBanner();
if(S.renderer==='globe'&&window.northstarCesium)requestAnimationFrame(()=>window.northstarCesium.activate({silent:true}));
setTimeout(liftBootVeil,120);
setTimeout(liftBootVeil,8000);
window.northstarApp.printReport=printReport;

// Printable plan sheet. Details are kept with the project.
const PLAN_FIELDS={title:'#planTitle',location:'#planLocation',surveyor:'#planSurveyor',license:'#planLicense',client:'#planClient',job:'#planJob',notes:'#planNotes',paper:'#planPaper',format:'#planFormat'};
function openPlanSheet(){const saved=S.plan||{};for(const [key,id] of Object.entries(PLAN_FIELDS))if(saved[key]!==undefined)$(id).value=saved[key];$('#planDialog').showModal()}
function planData(){const info={};for(const [key,id] of Object.entries(PLAN_FIELDS))info[key]=$(id).value.trim();const length=measureUnit('length'),points=S.points.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)),projection=points.length?landXmlProjection(points):null,C=window.northstarCRS;
return{info,paper:info.paper,points,lines:S.lines,date:new Date().toLocaleDateString(window.northstarI18n.rtl?'ar-u-nu-latn':window.northstarI18n.language==='en'?undefined:window.northstarI18n.language),showAngles:$('#planAngles').checked,
measures:(S.measures||[]).map(m=>({a:measurePoint(m.a),b:measurePoint(m.b)})).filter(m=>m.a&&m.b),
measurements:(S.measurements||[]).map((m,i)=>({label:window.northstarI18n.t(m.kind==='length'?'Distance':'Area')+' '+(i+1),value:measurementText(m)})),
features:(S.features||[]).flatMap(f=>{const g=f.geometry;return g&&g.type==='Polygon'?g.coordinates:g&&g.type==='MultiPolygon'?g.coordinates.flat():[]}),
lengthUnit:{factor:unitFactor(length),label:unitText(length)},areaUnit:measureUnit('area'),places:{distance:decimalPlaces('distanceDecimals'),area:decimalPlaces('areaDecimals'),bearing:0},
ground:appSettings.groundMode?{factor:groundFactor(appSettings.groundHeight),height:groundHeightText()}:null,
grid:projection&&projection.label!=='WGS 84'?{label:projection.label,point:projection.point,unit:C&&C.isProjected(projection.label)?C.units(projection.label):'m'}:null}}
async function savePlanSheet(){const data=planData();S.plan=data.info;save();const plan=window.northstarPlan.build(data);if(!plan)return message('Add waypoints before making a plan sheet');$('#planDialog').close();
try{let path;if(data.info.format==='png'){const url=window.northstarPlan.toCanvas(plan).toDataURL('image/png');const native=window.northstarNative;if(native&&native.saveExport)path=await native.saveExport(exportName('plan.png'),url.slice(url.indexOf(',')+1),true);else path=await exportFile(exportName('plan.png'),await(await fetch(url)).blob(),'image/png')}else path=await exportFile(exportName('plan.pdf'),window.northstarPlan.toPDF(plan),'application/pdf');message(path?'Plan sheet saved to '+path:'Plan sheet export cancelled')}catch(error){message('Plan sheet failed: '+error)}}
$('#planSave').onclick=savePlanSheet;$('#planCancel').onclick=$('#planClose').onclick=()=>$('#planDialog').close();
$('#tiltBtn').onclick=()=>window.northstarCesium?.tilt();
$('#northBtn').onclick=()=>window.northstarCesium?.resetNorth();
$('#northStarMenuPanel').addEventListener('click',e=>{if(!e.target.closest('[data-project-action="plan-sheet"]'))return;$('#northStarMenuPanel').hidden=true;$('#northStarMenuBtn').setAttribute('aria-expanded','false');openPlanSheet()});

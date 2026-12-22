/* Functions split from app.js; loaded before it and sharing its global scope. */
function selectedGeometry(){let p=S.points.find(q=>q.id===S.selected);if(p)return turf.point([p.lon,p.lat]);{let l=S.lines.find(q=>q.id===S.selected);if(l){let ids=l.ids.filter(id=>S.points.some(p=>p.id===id));if(l.closed){let poly=polygonFeature(ids);if(poly)return poly}return ids.length>1?turf.lineString(ids.map(id=>{let q=S.points.find(p=>p.id===id);return[q.lon,q.lat]})):null}}let f=S.features.find(q=>q.id===S.selected);return f?{type:'Feature',properties:{},geometry:f.geometry}:null}
function drawSpatialLayers(){if(!x||!w)return;S.features.forEach(f=>{let g=f.geometry;if(!g)return;let polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];polys.forEach(poly=>{if(!Array.isArray(poly))return;poly.forEach((ring,ri)=>{if(!Array.isArray(ring)||ring.length<2||!Array.isArray(ring[0]))return;x.beginPath();ring.forEach((coord,i)=>{if(!Array.isArray(coord)||coord.length<2)return;let [lon,lat]=coord,q=pos({lat,lon});i?x.lineTo(q.x,q.y):x.moveTo(q.x,q.y)});if(ring.length)x.closePath();if(ri===0){x.fillStyle=f.id===S.selected?'rgba(255,145,0,.22)':'rgba(255,145,0,.12)';x.fill()}x.strokeStyle=f.id===S.selected?'#ff7a00':'#f39b26';x.lineWidth=f.id===S.selected?2.5:1.7;x.setLineDash(f.kind==='buffer'?[6,3]:[]);x.stroke();x.setLineDash([])})})});}
function updateCloseLineButton(){let b=$('#closeLineBtn');if(!b)return;let l=activeLine()||selectedOpenLine();let available=!!(S.tool==='polyline'&&l&&l.ids.length>=3);b.hidden=!available;b.textContent=available?'Close poly line (C)':'Close poly line'}
function sideBearing(fromId,toId,method){let a=S.points.find(p=>p.id===fromId),b=S.points.find(p=>p.id===toId);if(!a||!b)return '—';let la=a.lat*Math.PI/180,lb=b.lat*Math.PI/180,dl=(b.lon-a.lon)*Math.PI/180;let y=Math.sin(dl)*Math.cos(lb),x=Math.cos(la)*Math.sin(lb)-Math.sin(la)*Math.cos(lb)*Math.cos(dl);let brg=(method==='geographiclib'||method==='ground')&&window.northstarGeodesy?(northstarGeodesy.forwardAzimuth('geographiclib',[a.lon,a.lat],[b.lon,b.lat])+360)%360:(Math.atan2(y,x)*180/Math.PI+360)%360;let ns=brg<=90||brg>=270?'N':'S',ew=brg<=180?'E':'W';let ang=brg<=90?brg:brg<=180?180-brg:brg<=270?brg-180:360-brg;return ns+' '+ang.toFixed(decimalPlaces('bearingDecimals'))+'\u00b0 '+ew}
function measurementId(kind,seg){return kind==='length'?'length:'+seg.from+'|'+seg.to:'area:'+seg.lineId}
function pointInScreenRing(x,y,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if(((a.y>y)!==(b.y>y))&&(x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x))inside=!inside}return inside}
function measurementSide(m){for(const line of S.lines){const n=line.ids.length;for(let i=0;i<n-(line.closed?0:1);i++){const a=line.ids[i],b=line.ids[(i+1)%n];if(a===m.from&&b===m.to)return{line,i,reversed:false};if(a===m.to&&b===m.from)return{line,i,reversed:true}}}return null}
function measurementAreaPoints(m){const line=S.lines.find(l=>l.id===m.lineId),ids=(line?line.ids:String(m.id||'').slice(5).split('|')).filter(id=>S.points.some(p=>p.id===id));return ids.map(id=>S.points.find(p=>p.id===id)).filter(Boolean)}
function measurementOutsideNormal(pa,pb,ring){const dx=pb.x-pa.x,dy=pb.y-pa.y,L=Math.hypot(dx,dy)||1,n={x:-dy/L,y:dx/L},o={x:-n.x,y:-n.y};if(!ring||ring.length<3)return n;const mx=(pa.x+pb.x)/2,my=(pa.y+pb.y)/2,step=18,inN=pointInScreenRing(mx+n.x*step,my+n.y*step,ring),inO=pointInScreenRing(mx+o.x*step,my+o.y*step,ring);return inN!==inO?(inN?o:n):n}
function measurementOpenNormal(pa,pb){const dx=pb.x-pa.x,dy=pb.y-pa.y,L=Math.hypot(dx,dy)||1,n={x:-dy/L,y:dx/L},o={x:-n.x,y:-n.y};if(Math.abs(dy)>=Math.abs(dx))return n.x>=o.x?n:o;return n.y>=o.y?n:o}
function measurementLabelLayout(m,width){const outside=appSettings.measurementTagsOutside===true;if(m.kind==='length'){const a=S.points.find(p=>p.id===m.from),b=S.points.find(p=>p.id===m.to);if(!a||!b)return null;const pa=pos(a),pb=pos(b),mid={x:(pa.x+pb.x)/2,y:(pa.y+pb.y)/2};if(!outside)return{x:mid.x,y:mid.y,angle:0};const side=measurementSide(m),ring=side?.line.closed?side.line.ids.map(id=>S.points.find(p=>p.id===id)).filter(Boolean).map(pos):null,n=ring?measurementOutsideNormal(pa,pb,ring):measurementOpenNormal(pa,pb),halfW=Math.max(54,width)/2,halfH=11,gap=10,margin=8,offset=gap+Math.abs(n.x)*halfW+Math.abs(n.y)*halfH,x=Math.min(Math.max(mid.x+n.x*offset,halfW+margin),w-halfW-margin),y=Math.min(Math.max(mid.y+n.y*offset,halfH+margin),h-halfH-margin);return{x,y,angle:0,outside:true,leader:{x:mid.x,y:mid.y}}}const pts=measurementAreaPoints(m);if(pts.length<3)return null;if(map&&S.layer!=='blank'&&!S.hidden.base){try{const poly=polygonFeature(pts.map(p=>p.id));if(poly){const point=turf.pointOnFeature(poly).geometry.coordinates,q=pos({lat:point[1],lon:point[0]});return{x:q.x,y:q.y,angle:0}}}catch{}}const screen=pts.map(pos),q={x:screen.reduce((sum,p)=>sum+p.x,0)/screen.length,y:screen.reduce((sum,p)=>sum+p.y,0)/screen.length};return{x:q.x,y:q.y,angle:0}}
function measurementLabelWidth(text){return Math.max(54,Math.ceil(text.length*6.4)+16)}
function measurementLabelItems(){const items=[];for(const m of S.measurements||[]){const text=measurementText(m),width=measurementLabelWidth(text),layout=measurementLabelLayout(m,width);if(layout)items.push({m,text,width,layout})}const placed=[];for(const item of [...items.filter(i=>i.m.kind==='area'),...items.filter(i=>i.m.kind!=='area')]){if(item.m.kind==='area'){placed.push(item);continue}const {layout,width}=item,halfW=width/2,halfH=11;let dx=layout.leader?layout.x-layout.leader.x:1,dy=layout.leader?layout.y-layout.leader.y:0,L=Math.hypot(dx,dy);if(!L){dx=1;dy=0;L=1}dx/=L;dy/=L;for(let step=0;step<24;step++){const hit=placed.some(other=>Math.abs(layout.x-other.layout.x)<halfW+other.width/2+6&&Math.abs(layout.y-other.layout.y)<halfH+11+6);if(!hit)break;layout.x=Math.min(Math.max(layout.x+dx*10,halfW+8),w-halfW-8);layout.y=Math.min(Math.max(layout.y+dy*10,halfH+8),h-halfH-8)}placed.push(item)}return items}
function measurementMeters(m){if(m.ground){const base=measurementMeters({...m,ground:false});if(base===null)return null;const h=Number.isFinite(+m.height)?+m.height:appSettings.groundHeight,f=groundFactor(h);return base*(m.kind==='length'?f:f*f)}if(m.kind==='length'){let a=S.points.find(p=>p.id===m.from),b=S.points.find(p=>p.id===m.to);if(!a||!b)return null;if(m.method==='geographiclib')return northstarGeodesy.lengthMeters('geographiclib',[a.lon,a.lat],[b.lon,b.lat]);return turf.length(turf.lineString([[a.lon,a.lat],[b.lon,b.lat]]),{units:'meters'})}let l=S.lines.find(q=>q.id===m.lineId);let ids=l?l.ids.filter(id=>S.points.some(p=>p.id===id)):String(m.id||'').slice(5).split('|');let poly=polygonFeature(ids);if(!poly)return null;let pts=ids.map(id=>S.points.find(p=>p.id===id)).filter(Boolean);if(pts.length<3)return null;let lat0=pts.reduce((a,p)=>a+p.lat,0)/pts.length,lon0=pts.reduce((a,p)=>a+p.lon,0)/pts.length,ky=6371008.8*Math.PI/180,kx=ky*Math.cos(lat0*Math.PI/180);let ring=pts.map(p=>({x:(p.lon-lon0)*kx,y:(p.lat-lat0)*ky}));if(ptSelfIntersects(ring))return null;if(m.method==='geographiclib')return northstarGeodesy.areaSquareMeters('geographiclib',poly.geometry.coordinates[0]);return turf.area(poly)}
function unitFactor(unit){return({m:1,ft:0.3048,usft:1200/3937,yd:0.9144,km:1000,mi:1609.344,m2:1,ft2:0.09290304,yd2:0.83612736,ac:4046.8564224,ha:10000,km2:1000000,mi2:2589988.110336})[unit]||1}
function unitText(unit){return({m:'m',ft:'ft',usft:'US ft',yd:'yd',km:'km',mi:'mi',m2:'m²',ft2:'ft²',yd2:'yd²',ac:'ac',ha:'ha',km2:'km²',mi2:'mi²'})[unit]||unit}
function measureUnit(kind){const list=kind==='length'?lengthUnits:areaUnits,key=kind==='length'?'measureLenUnit':'measureAreaUnit',fallback=kind==='length'?'ft':'ac',value=appSettings[key];return list.some(([v])=>v===value)?value:fallback}
function decimalPlaces(key){const n=Number(appSettings[key]);return Number.isInteger(n)&&n>=0&&n<=6?n:SETTINGS_DEFAULTS[key]}
function fixedDecimals(v,places){const tiny=Math.abs(v)>0&&Math.abs(v)<10**-places;return new Intl.NumberFormat(undefined,tiny?{maximumSignificantDigits:3}:{minimumFractionDigits:places,maximumFractionDigits:places}).format(v)}
function unitDecimals(unit){return decimalPlaces(/2$|^(ac|ha)$/.test(unit)?'areaDecimals':'distanceDecimals')}
function formatUnitValue(value,unit,places=unitDecimals(unit)){return fixedDecimals(value/unitFactor(unit),places)+' '+unitText(unit)}
function measurementText(m,places){let value=measurementMeters(m);if(value===null)return '—';return formatUnitValue(value,measureUnit(m.kind),places)+(m.ground?' ground':'')}
function openMeasurement(kind,seg){pendingMeasurement={kind,id:measurementId(kind,seg),from:seg?.from,to:seg?.to,lineId:seg?.lineId,placement:appSettings.measurementTagsOutside?'outside':'standard'};pendingMeasurement.ground=appSettings.groundMode===true;pendingMeasurement.height=appSettings.groundHeight;pendingMeasurement.heightSource='project';let existing=S.measurements.find(m=>m.id===pendingMeasurement.id);if(existing){pendingMeasurement.ground=existing.ground===true;pendingMeasurement.height=Number.isFinite(+existing.height)?+existing.height:appSettings.groundHeight;pendingMeasurement.heightSource=existing.heightSource||'project'}let methodSel=$('#measurementMethod');methodSel.value=existing?(existing.method||'turf'):'geographiclib';pendingMeasurement.method=methodSel.value;methodSel.onchange=()=>{pendingMeasurement.method=methodSel.value;updatePreview()};let groundCb=$('#measurementGround');groundCb.checked=!!pendingMeasurement.ground;groundCb.onchange=()=>{pendingMeasurement.ground=groundCb.checked;updatePreview()};$('#measurementKindLabel').textContent=kind==='length'?'SIDE MEASUREMENT':'AREA MEASUREMENT';$('#measurementTitle').textContent=kind==='length'?'Measure this side':'Measure this area';$('#measurementHelp').textContent=(kind==='length'?'Uses the project distance unit ('+unitText(measureUnit('length'))+').':'Uses the project area unit ('+unitText(measureUnit('area'))+').')+(appSettings.groundMode?' Ground reduction is on; uncheck it for ellipsoidal values.':'')+' Change units in the header.';function updatePreview(){let draft={...pendingMeasurement,kind,method:methodSel.value};let note=$('#measurementGroundNote'),detail=draft.ground?'h='+groundHeightText()+' · factor '+groundFactor(draft.height).toFixed(6):'';if(note)note.textContent=detail;$('#measurementResult').textContent='Calculated value: '+measurementText(draft)+(detail?' · '+detail:'')}updatePreview();$('#measurementDialog').showModal()}
function syncMeasurementLabels(){if(!measurementLabelLayer)return;if(map&&(map._animatingZoom||wrap.classList.contains('map-zooming'))){if(!map.hasLayer(measurementLabelLayer))measurementLabelLayer.addTo(map);return}if(!map||S.layer==='blank'||S.hidden.base){if(measurementLabelStamp){measurementLabelLayer.clearLayers();measurementLabelStamp=''}return}const stamp=JSON.stringify([S.measurements,S.points.map(p=>[p.id,p.lat,p.lon]),S.lines.map(l=>[l.id,l.ids]),map.getZoom(),w,h,appSettings.measurementTagsOutside,appSettings.distanceDecimals,appSettings.areaDecimals,measureUnit('length'),measureUnit('area')]);if(stamp===measurementLabelStamp){if(!map.hasLayer(measurementLabelLayer))measurementLabelLayer.addTo(map);return}measurementLabelLayer.clearLayers();for(const {text,width,layout} of measurementLabelItems()){if(layout.leader){const from=map.containerPointToLatLng([layout.leader.x,layout.leader.y]),to=map.containerPointToLatLng([layout.x,layout.y]);L.polyline([from,to],{color:'#94a3b8',weight:1,opacity:.8,dashArray:'3 3',interactive:false}).addTo(measurementLabelLayer);L.circleMarker(from,{radius:2,color:'#64748b',fillColor:'#64748b',fillOpacity:1,weight:0,interactive:false}).addTo(measurementLabelLayer)}const anchor=map.containerPointToLatLng([layout.x,layout.y]);const rotate=layout.angle?' style="transform:rotate('+layout.angle.toFixed(2)+'deg)"':'';const icon=L.divIcon({className:'measurement-map-icon',html:'<span class="measurement-map-tag'+(layout.outside?' measurement-map-tag-outside':'')+'"'+rotate+'>'+escapeText(text)+'</span>',iconSize:[width,24],iconAnchor:[width/2,12]});L.marker(anchor,{icon,interactive:false,keyboard:false}).addTo(measurementLabelLayer)}measurementLabelStamp=stamp}
function measureName(){let n=1,used=new Set(S.measures.map(m=>m.name));while(used.has('Measure '+String(n).padStart(3,'0')))n++;return 'Measure '+String(n).padStart(3,'0')}
function measureAnchorAt(lat,lon,point){
  if(point){const near=indexedPoints(point,14).map(p=>({p,d:Math.hypot(pos(p).x-point.x,pos(p).y-point.y)})).sort((a,b)=>a.d-b.d)[0];if(near&&near.d<=14)return{pointId:near.p.id}}
  return{lat,lon}
}
function measurePoint(anchor){
  if(!anchor)return null;
  if(anchor.pointId){const p=S.points.find(q=>q.id===anchor.pointId);return p||null}
  return Number.isFinite(anchor.lat)&&Number.isFinite(anchor.lon)?anchor:null
}
function measureMeters(measure){
  const a=measurePoint(measure.a),b=measurePoint(measure.b);
  if(!a||!b)return null;
  const G=window.northstarGeodesy;
  if(G&&G.lengthMeters)return G.lengthMeters('geographiclib',[a.lon,a.lat],[b.lon,b.lat]);
  if(window.turf)return turf.length(turf.lineString([[a.lon,a.lat],[b.lon,b.lat]]),{units:'meters'});
  return null
}
function measureLabel(measure){const m=measureMeters(measure);return m==null?'—':formatUnitValue(m,measureUnit('length'))}
function measureTagWidth(text){return Math.max(38,Math.ceil(text.length*6.4)+14)}
function measureClick(lat,lon,point){
  const anchor=measureAnchorAt(lat,lon,point);
  if(!measureDraft){measureDraft=anchor;S.selected=null;inspect();draw();message('Measure started — click a second point');return}
  const first=measureDraft;
  if((first.pointId&&first.pointId===anchor.pointId)||(!first.pointId&&!anchor.pointId&&Math.abs(first.lat-lat)<1e-9&&Math.abs(first.lon-lon)<1e-9))return message('Click a second point somewhere else');
  const measure={id:'measure-'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),name:measureName(),a:first,b:anchor};
  measureDraft=null;
  S.measures.push(measure);
  pushHistory('add measurement');
  S.selected=measure.id;
  save();inspect();refreshTree();draw();
  message(measure.name+' · '+measureLabel(measure))
}
function measureTag(ctx,cx,cy,text,selected){
  ctx.save();
  ctx.font='600 11px Roboto,Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  const tw=ctx.measureText(text).width+14,dark=document.body.classList.contains('dark');
  const bx=Math.min(Math.max(4,cx-tw/2),w-tw-4),by=Math.min(Math.max(13,cy-16),h-14);
  ctx.fillStyle=dark?'rgba(32,36,44,.95)':'rgba(255,255,255,.96)';
  ctx.beginPath();ctx.roundRect(bx,by-10,tw,20,6);ctx.fill();
  ctx.strokeStyle=selected?measureColor():hexToRgba(measureColor(),.45);ctx.lineWidth=1;ctx.stroke();
  ctx.fillStyle=selected?measureColor():(dark?'#f2d6bf':'#8a3f10');
  ctx.fillText(text,bx+tw/2,by);
  ctx.restore()
}
function drawMeasures(){
  if(!x||!w)return;
  const live=!globeOn()&&!!(map&&S.layer!=='blank'&&!S.hidden.base);
  const items=live||globeOn()?[]:S.measures.map(m=>({m,a:measurePoint(m.a),b:measurePoint(m.b)})).filter(o=>o.a&&o.b);
  const draft=measureDraft?measurePoint(measureDraft):null;
  if(!items.length&&!draft)return;
  x.save();x.lineJoin='round';x.lineCap='round';
  items.forEach(({m,a,b})=>{
    const p=pos(a),q=pos(b),sel=S.selected===m.id;
    x.setLineDash([7,5]);x.beginPath();x.moveTo(p.x,p.y);x.lineTo(q.x,q.y);
    x.strokeStyle=measureColor();x.lineWidth=sel?3:2;x.stroke();
    x.setLineDash([]);
    [p,q].forEach(v=>{x.beginPath();x.arc(v.x,v.y,4.5,0,Math.PI*2);x.fillStyle='#fff';x.fill();x.strokeStyle=measureColor();x.lineWidth=1.8;x.stroke()});
    measureTag(x,(p.x+q.x)/2,(p.y+q.y)/2,measureLabel(m),sel)
  });
  if(draft){
    const p=pos(draft);
    x.beginPath();x.arc(p.x,p.y,5,0,Math.PI*2);x.fillStyle='#fff';x.fill();x.strokeStyle=measureColor();x.lineWidth=2;x.stroke();
    if(lineHover){
      const near=indexedPoints({x:lineHover.x,y:lineHover.y},14).map(t=>({t,d:Math.hypot(pos(t).x-lineHover.x,pos(t).y-lineHover.y)})).sort((a,b)=>a.d-b.d)[0];
      const snap=near&&near.d<=14?near.t:null,q=snap?pos(snap):{x:lineHover.x,y:lineHover.y};
      x.setLineDash([6,5]);x.globalAlpha=.8;x.beginPath();x.moveTo(p.x,p.y);x.lineTo(q.x,q.y);x.strokeStyle=measureColor();x.lineWidth=2;x.stroke();x.globalAlpha=1;x.setLineDash([]);
      if(snap){x.beginPath();x.arc(q.x,q.y,7,0,Math.PI*2);x.strokeStyle=measureColor();x.lineWidth=2;x.stroke()}
      const dist=measureMeters({a:{lat:draft.lat,lon:draft.lon},b:{lat:snap?snap.lat:lineHover.lat,lon:snap?snap.lon:lineHover.lon}});
      measureTag(x,(p.x+q.x)/2,(p.y+q.y)/2,dist==null?'—':formatUnitValue(dist,measureUnit('length')),false)
    }
  }
  x.restore()
}
function syncMeasureLayer(){
  if(!measureLayer||!map)return;
  if(S.layer==='blank'||S.hidden.base){if(measureStamp){measureLayer.clearLayers();measureStamp=''}return}
  const stamp=JSON.stringify([S.measures,S.points.map(p=>[p.id,p.lat,p.lon]),S.selected,measureUnit('length'),appSettings.distanceDecimals]);
  if(stamp===measureStamp){if(!map.hasLayer(measureLayer))measureLayer.addTo(map);return}
  measureLayer.clearLayers();
  S.measures.forEach(m=>{
    const a=measurePoint(m.a),b=measurePoint(m.b);
    if(!a||!b)return;
    const sel=S.selected===m.id;
    L.polyline([[a.lat,a.lon],[b.lat,b.lon]],{color:measureColor(),weight:sel?3:2,opacity:1,dashArray:'7 5',interactive:false}).addTo(measureLayer);
    [a,b].forEach(v=>L.circleMarker([v.lat,v.lon],{radius:4.5,color:measureColor(),weight:1.8,fillColor:'#fff',fillOpacity:1,interactive:false}).addTo(measureLayer));
    const icon=L.divIcon({className:'measure-map-icon',html:'<span class="measure-map-tag'+(sel?' measure-map-tag-selected':'')+'">'+escapeText(measureLabel(m))+'</span>',iconSize:[0,0],iconAnchor:[0,0]});
    L.marker([(a.lat+b.lat)/2,(a.lon+b.lon)/2],{icon,interactive:false,keyboard:false,zIndexOffset:2250}).addTo(measureLayer)
  });
  measureStamp=stamp
}
function drawMeasurements(){if(!globeOn()&&map&&measurementLabelLayer&&S.layer!=='blank'&&!S.hidden.base)return;if(!S.measurements?.length)return;const items=measurementLabelItems();x.save();x.font='600 11px Roboto,Arial,sans-serif';x.textAlign='center';x.textBaseline='middle';for(const {layout} of items){if(!layout.leader)continue;x.save();x.strokeStyle='#94a3b8';x.globalAlpha=.8;x.lineWidth=1;x.setLineDash([3,3]);x.beginPath();x.moveTo(layout.leader.x,layout.leader.y);x.lineTo(layout.x,layout.y);x.stroke();x.setLineDash([]);x.fillStyle='#64748b';x.beginPath();x.arc(layout.leader.x,layout.leader.y,2,0,Math.PI*2);x.fill();x.restore()}for(const {text,width,layout} of items){x.save();x.translate(layout.x,layout.y);if(layout.angle)x.rotate(layout.angle*Math.PI/180);x.fillStyle='#ffffffed';x.strokeStyle='#cbd5e3';x.lineWidth=1;x.beginPath();x.roundRect(-width/2,-11,width,22,6);x.fill();x.stroke();x.fillStyle='#263244';x.fillText(text,0,0);x.restore()}x.restore()}

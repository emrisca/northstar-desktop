/* Functions split from app.js; loaded before it and sharing its global scope. */
function lineDistance(point,a,b){let dx=b.x-a.x,dy=b.y-a.y,t=clamp(((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(point.x-(a.x+t*dx),point.y-(a.y+t*dy))}
function invalidateHitIndexes(){hitIndexDirty=true}
function ensureHitIndexes(){if(!window.RBush||!map)return; if(!hitIndexDirty&&hitPointIndex)return;hitPointIndex=new RBush();hitSegmentIndex=new RBush();hitPolygonIndex=new RBush();let pts=new Map(S.points.map(p=>[p.id,p]));hitPointIndex.load(S.points.filter(p=>!p.arc).map(p=>{let q=map.project([p.lat,p.lon],0);return{minX:q.x,minY:q.y,maxX:q.x,maxY:q.y,point:p}}));let segments=[],polygons=[];for(const line of S.lines){let ids=line.ids.filter(id=>pts.has(id));for(let i=0;i<ids.length-(line.closed?0:1);i++){let a=pts.get(ids[i]),b=pts.get(ids[(i+1)%ids.length]),pa=map.project([a.lat,a.lon],0),pb=map.project([b.lat,b.lon],0);segments.push({minX:Math.min(pa.x,pb.x),minY:Math.min(pa.y,pb.y),maxX:Math.max(pa.x,pb.x),maxY:Math.max(pa.y,pb.y),lineId:line.id,index:i,from:a.id,to:b.id})}if(line.closed&&ids.length>=3){let coords=ids.map(id=>{let p=pts.get(id);return[p.lon,p.lat]}),xs=coords.map(c=>map.project([c[1],c[0]],0).x),ys=coords.map(c=>map.project([c[1],c[0]],0).y);polygons.push({minX:Math.min(...xs),minY:Math.min(...ys),maxX:Math.max(...xs),maxY:Math.max(...ys),lineId:line.id})}}hitSegmentIndex.load(segments);hitPolygonIndex.load(polygons);hitIndexDirty=false}
function mapHitTesting(){return !globeOn()&&!!(map&&S.layer!=='blank'&&!S.hidden.base)}
function indexedPoints(point,radius){if(!mapHitTesting()||!window.RBush)return S.points.filter(p=>!p.arc);ensureHitIndexes();let ll=map.containerPointToLatLng([point.x,point.y]),q=map.project(ll,0),r=radius/Math.pow(2,map.getZoom());return hitPointIndex.search({minX:q.x-r,minY:q.y-r,maxX:q.x+r,maxY:q.y+r}).map(v=>v.point)}
function indexedSegments(point,radius){if(!mapHitTesting()||!window.RBush)return null;ensureHitIndexes();let ll=map.containerPointToLatLng([point.x,point.y]),q=map.project(ll,0),r=radius/Math.pow(2,map.getZoom());return hitSegmentIndex.search({minX:q.x-r,minY:q.y-r,maxX:q.x+r,maxY:q.y+r})}
function indexedPolygons(lon,lat){if(!mapHitTesting()||!window.RBush)return S.lines.filter(l=>l.closed);ensureHitIndexes();let q=map.project([lat,lon],0);let ids=new Set(hitPolygonIndex.search({minX:q.x,minY:q.y,maxX:q.x,maxY:q.y}).map(v=>v.lineId));return S.lines.filter(l=>ids.has(l.id)&&l.closed)}
function nearestBoundarySegment(point,reach){let best=null,limit=reach||13,candidates=indexedSegments(point,13);if(!candidates){candidates=[];for(const l of S.lines){let ids=l.ids.filter(id=>S.points.some(p=>p.id===id));for(let i=0;i<ids.length-(l.closed?0:1);i++)candidates.push({lineId:l.id,index:i,from:ids[i],to:ids[(i+1)%ids.length]})}}const lineOrder=new Map(S.lines.map((l,i)=>[l.id,i]));candidates.sort((a,b)=>(lineOrder.get(a.lineId)||0)-(lineOrder.get(b.lineId)||0)||a.index-b.index);for(const seg of candidates){let from=seg.from,to=seg.to,a=S.points.find(p=>p.id===from),b=S.points.find(p=>p.id===to);if(!a||!b)continue;let pa=pos(a),pb=pos(b),dx=pb.x-pa.x,dy=pb.y-pa.y,t=clamp(((point.x-pa.x)*dx+(point.y-pa.y)*dy)/(dx*dx+dy*dy||1),0,1),hit={x:pa.x+t*dx,y:pa.y+t*dy},d=Math.hypot(point.x-hit.x,point.y-hit.y);if(d<limit){best={index:seg.index,from,to,lineId:seg.lineId,x:hit.x,y:hit.y,d};limit=d}}return best}
function deleteSide(from,to){const line=S.lines.find(l=>{const n=l.ids.length;return l.ids.some((id,i)=>id===from&&(l.closed||i<n-1)&&l.ids[(i+1)%n]===to)});if(!line)return message('That side is not part of a line');const n=line.ids.length,i=line.ids.findIndex((id,k)=>id===from&&(line.closed||k<n-1)&&line.ids[(k+1)%n]===to);if(!line.closed){const before=line.ids.slice(0,i+1),after=line.ids.slice(i+1),parts=[before,after].filter(ids=>ids.length>=2);if(!parts.length){S.lines=S.lines.filter(l=>l!==line);if(S.selected===line.id||S.selected==='segment:'+from+'|'+to)S.selected=null;pruneMeasurements();pushHistory('delete side');save();list();inspect();refreshTree();draw();message('Side removed. The line had no other sides, so it was removed.')}else{line.ids=parts[0];const split=!!parts[1];if(split){const extra={id:nextLineId(),name:line.name+' (2)',ids:parts[1],closed:false,color:line.color||'#21a67a',showAngles:false};S.lines.splice(S.lines.indexOf(line)+1,0,extra)}pruneMeasurements();pushHistory('delete side');S.selected=line.id;save();list();inspect();refreshTree();draw();message(split?'Side removed. The line was split into two lines.':'Side removed.')}}else{line.ids=line.ids.slice(i+1).concat(line.ids.slice(0,i+1));line.closed=false;pruneMeasurements();pushHistory('delete side');S.selected=line.id;save();list();inspect();refreshTree();draw();message('Side removed. The line is open again: use the Line tool or press C to close it.')}}
function sharedCutLines(from,to){return S.lines.filter(l=>{if(!l.closed)return false;const n=l.ids.length;return l.ids.some((id,i)=>(id===from&&l.ids[(i+1)%n]===to)||(id===to&&l.ids[(i+1)%n]===from))})}
function addPointOrBreak(lat,lon,local){const seg=local?nearestBoundarySegment(local):null,line=seg?S.lines.find(l=>l.id===seg.lineId):null;if(!seg||!line)return add({lat,lon});const from=S.points.find(p=>p.id===seg.from),to=S.points.find(p=>p.id===seg.to);if(!from||!to)return add({lat,lon});const i=line.ids.indexOf(seg.from);if(i<0||line.ids[(i+1)%line.ids.length]!==seg.to)return add({lat,lon});const pa=pos(from),pb=pos(to),dx=pb.x-pa.x,dy=pb.y-pa.y,t=clamp(((local.x-pa.x)*dx+(local.y-pa.y)*dy)/(dx*dx+dy*dy||1),0.02,0.98),q={id:String(Date.now()+Math.random()),name:'Point '+String(S.points.length+1).padStart(3,'0'),lat:from.lat+(to.lat-from.lat)*t,lon:from.lon+(to.lon-from.lon)*t};S.points.push(q);line.ids.splice(i+1,0,q.id);pruneMeasurements(line.id);pushHistory('add break');S.selected=q.id;save();list();inspect();refreshTree();draw();message('Break added to '+line.name)}
function removePartitionCut(from,to){let A=null,B=null;for(const l of S.lines){if(!l.closed)continue;let n=l.ids.length;for(let i=0;i<n;i++){let p=l.ids[i],q=l.ids[(i+1)%n];if(p===from&&q===to&&!A)A=l;else if(p===to&&q===from&&!B&&l!==A)B=l}}if(!A||!B)return message('That side is not a shared cut');let na=A.ids.length,nb=B.ids.length,ia=A.ids.indexOf(to),ib=B.ids.indexOf(from);let ring=[];for(let k=0;k<na;k++)ring.push(A.ids[(ia+k)%na]);for(let k=1;k<=nb-2;k++)ring.push(B.ids[(ib+k)%nb]);let merged={id:A.id,name:A.name,ids:ring,closed:true};let idx=S.lines.indexOf(A);S.lines=S.lines.filter(l=>l!==A&&l!==B);S.lines.splice(Math.min(idx,S.lines.length),0,merged);pruneMeasurements();pushHistory('remove partition cut');S.selected=merged.id;save();inspect();refreshTree();draw();message('Cut removed, parts merged')}
function drawSelectedSide(){if(typeof S.selected!=='string'||!S.selected.startsWith('segment:'))return;let ids=S.selected.slice(8).split('|');let a=S.points.find(p=>p.id===ids[0]),b=S.points.find(p=>p.id===ids[1]);if(!a||!b)return;let pa=pos(a),pb=pos(b);x.beginPath();x.moveTo(pa.x,pa.y);x.lineTo(pb.x,pb.y);x.strokeStyle='#f47752';x.lineWidth=4;x.lineCap='round';x.stroke()}
function polygonFeature(ids){ids=Array.isArray(ids)?ids:[];let pts=ids.map(id=>S.points.find(p=>p.id===id)).filter(Boolean);if(pts.length<3)return null;let ring=pts.map(p=>[p.lon,p.lat]);if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])ring.push([...ring[0]]);return turf.polygon([ring])}
function insideFeature(lon,lat){for(const feature of S.features){if(feature.geometry?.type==='Polygon'&&turf.booleanPointInPolygon(turf.point([lon,lat]),feature)||feature.geometry?.type==='MultiPolygon'&&turf.booleanPointInPolygon(turf.point([lon,lat]),feature))return feature}return null}
function insideLine(lon,lat){let candidates=indexedPolygons(lon,lat);for(let li=0;li<candidates.length;li++){let l=candidates[li];if(!l.closed||l.ids.length<3)continue;let poly=polygonFeature(l.ids);if(poly&&turf.booleanPointInPolygon(turf.point([lon,lat]),poly))return l}return null}
function nextLineName(){if(!S.lines.some(l=>String(l.name).trim()==='Boundary'))return'Boundary';let n=1+S.lines.filter(l=>/^Boundary( \d+)?$/.test(String(l.name).trim())).length;return'Boundary '+n}
function nextLineId(){let max=0;S.lines.forEach(l=>{let m=/^line-(\d+)-/.exec(String(l.id));if(m)max=Math.max(max,+m[1])});return'line-'+(max+1)+'-'+String(Date.now())}
function selectedOpenLine(){return S.lines.find(l=>l.id===S.selected&&!l.closed)||null}
function activeLine(){return lineDraftId?(S.lines.find(l=>l.id===lineDraftId&&!l.closed)||null):null}
function pruneMeasurements(changedLineId){let sides=new Set();S.lines.forEach(l=>{let ids=l.ids.filter(id=>S.points.some(p=>p.id===id));for(let i=0;i<ids.length-(l.closed?0:1);i++)sides.add(ids[i]+'|'+ids[(i+1)%ids.length])});S.measurements=S.measurements.filter(m=>{if(m.kind==='length')return sides.has(m.from+'|'+m.to);if(m.lineId)return changedLineId!==m.lineId&&S.lines.some(l=>l.id===m.lineId);let ids=String(m.id||'').slice(5).split('|');return ids.length>=3&&S.lines.some(l=>l.ids.join('|')===ids.join('|'))})}
function closeBoundary(target){let l=target||activeLine()||selectedOpenLine();if(!l||l.ids.length<3)return message('Add at least three waypoints before closing the area');l.closed=true;if(lineDraftId===l.id)lineDraftId=null;pruneMeasurements();pushHistory('close area');S.selected=l.id;save();inspect();refreshTree();draw();message(S.tool==='polyline'?'Area closed · click a waypoint to start a new poly line':'Area closed, click a side or inside it to measure')}
function linePickFromMap(pointId){
  const point=S.points.find(p=>p.id===pointId);
  if(!point)return false;
  const simple=S.tool==='line';
  let building=activeLine();
  if(building&&building.ids.includes(pointId)){
    if(!simple&&pointId===building.ids[0]&&building.ids.length>=3){closeBoundary(building);return true}
    message(simple?'Choose a different waypoint to finish the line':'That waypoint is already in this poly line');
    return false
  }
  if(!building){
    building={id:nextLineId(),name:nextLineName(),ids:[],closed:false};
    S.lines.push(building);
    lineDraftId=building.id
  }
  building.ids.push(pointId);
  if(simple&&building.ids.length>=2)lineDraftId=null;
  pruneMeasurements(building.id);
  pushHistory('add vertex');
  S.selected=building.id;
  save();inspect();refreshTree();draw();
  message(simple
    ?(building.ids.length===1?'Line started at '+point.name+' — click a second waypoint':'Line complete · click another waypoint to start a new line')
    :(building.ids.length===1?'Poly line started at '+point.name+' — click another waypoint':building.ids.length>=3?'Waypoint connected · click the first waypoint to close the area':'Waypoint connected · '+building.ids.length+' vertices'));
  return true
}
function handleMapClick(lat,lon,point){if(window.northstarPick){window.northstarPick(lat,lon);return}if(ptDraw){ptDrawClick(lat,lon,point);return}if(S.tool==='point'){addPointOrBreak(lat,lon,point);return}if(S.tool==='measure'){measureClick(lat,lon,point);return}if(S.tool==='line'||S.tool==='polyline'){let nearest=indexedPoints(point,14).map(p=>({p,d:Math.hypot(pos(p).x-point.x,pos(p).y-point.y)})).sort((a,b)=>a.d-b.d)[0];if(nearest&&nearest.d<=14)linePickFromMap(nearest.p.id);else{const made=add({lat,lon});if(made){draftPoints.add(made.id);linePickFromMap(made.id)}}return}if(S.tool==='select'){let nearest=indexedPoints(point,14).map(p=>({p,d:Math.hypot(pos(p).x-point.x,pos(p).y-point.y)})).sort((a,b)=>a.d-b.d)[0];if(nearest&&nearest.d<13)S.selected=nearest.p.id;else{let hitMeasure=measureHitAt(point),seg=hitMeasure&&hitMeasure.onTag?null:nearestBoundarySegment(point);if(seg)S.selected='segment:'+seg.from+'|'+seg.to;else if(hitMeasure)S.selected=hitMeasure.measure.id;else{let inside=insideLine(lon,lat),feature=inside?null:insideFeature(lon,lat);S.selected=inside?inside.id:feature?feature.id:null}}inspect();refreshTree();draw();if(!S.selected&&window.northstarParcelInfo?.enabled()){window.northstarParcelInfo.show(lat,lon)}else{window.northstarParcelInfo?.hide();if(!S.selected&&appSettings.addressOnClick===true)lookupAddress(lat,lon)}}}
function blankPointer(e){if(S.layer!=='blank')return;if(ptDraw){let r=c.getBoundingClientRect(),p=at(e.clientX-r.left,e.clientY-r.top);ptDrawClick(p.lat,p.lon,{x:e.clientX-r.left,y:e.clientY-r.top});return}if(dragged){dragged=false;return}let r=c.getBoundingClientRect(),p=at(e.clientX-r.left,e.clientY-r.top);if(S.tool==='point'){addPointOrBreak(p.lat,p.lon,{x:e.clientX-r.left,y:e.clientY-r.top})}else handleMapClick(p.lat,p.lon,{x:e.clientX-r.left,y:e.clientY-r.top})}
function pointNear(local){let best=null,bd=12;indexedPoints(local,12).forEach(p=>{let q=pos(p),d=Math.hypot(q.x-local.x,q.y-local.y);if(d<=bd){bd=d;best=p}});return best}
function endPointDrag(e){if(!ptDrag||e.pointerId!==ptDrag.pointerId)return;let d=ptDrag;ptDrag=null;document.body.style.cursor='';if(d.frame)cancelAnimationFrame(d.frame);let p=S.points.find(q=>q.id===d.id);if(!p)return;if(!d.moved)return;pushHistory('move point');save();inspect();list();draw();message(p.name+' moved to '+p.lat.toFixed(6)+', '+p.lon.toFixed(6))}
function endPan(e){if(!drag||e&&e.pointerId!==undefined&&drag.pointerId!==e.pointerId)return;let active=drag;drag=null;c.classList.remove('panning');if(active&&c.hasPointerCapture(active.pointerId))c.releasePointerCapture(active.pointerId);if(dragged)save()}
function blankWheelZoom(e){
  if(S.layer!=='blank'&&!S.hidden.base)return;
  if(e.target!==c&&e.target!==wrap)return;
  let delta=e.deltaY;
  if(e.deltaMode===1)delta*=16;
  else if(e.deltaMode===2)delta*=100;
  if(!delta)return;
  const rate=e.ctrlKey?0.01:0.005;
  const next=clamp(S.zoom-clamp(delta*rate,-1.5,1.5),3,23);
  if(next===S.zoom){e.preventDefault();return}
  const r=wrap.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  const anchor=at(x,y),q=world(anchor.lat,anchor.lon,next);
  S.center=geo(q.x-(x-w/2),q.y-(y-h/2),next);
  S.zoom=next;
  lineHoverClear();
  draw();
  updateGeoStatus(anchor.lat,anchor.lon);
  clearTimeout(wheelZoomSave);
  wheelZoomSave=setTimeout(save,180);
  e.preventDefault();
}
function polygonFeature(ids){ids=Array.isArray(ids)?ids:[];let pts=ids.map(id=>S.points.find(p=>p.id===id)).filter(Boolean);if(pts.length<3)return null;let ring=pts.map(p=>[p.lon,p.lat]);if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])ring.push([...ring[0]]);return turf.polygon([ring])}

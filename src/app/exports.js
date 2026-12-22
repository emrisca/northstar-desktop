/* Functions split from app.js; loaded before it and sharing its global scope. */
function exportFile(filename,contents,type){const bridge=window.northstarNative;if(bridge&&bridge.saveExport)return bridge.saveExport(filename,contents);let blob=new Blob([contents],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return Promise.resolve(filename)}
function exportName(ext){let base=(S.workspaceName||'NorthStar Project').trim().replace(/[\\/:*?"<>|]+/g,'-').replace(/\\s+/g,'-');return(base||'NorthStar-Project')+'.'+ext}
function renderExportPoints(){let box=$('#exportPointChoices');box.innerHTML=S.points.length?S.points.map((p,i)=>'<label class="export-point-choice"><input type="checkbox" value="'+escapeText(p.id)+'" checked><span>'+String(i+1).padStart(2,'0')+'. '+escapeText(p.name)+'</span><small>'+p.lat.toFixed(7)+', '+p.lon.toFixed(7)+'</small></label>').join(''):'<div class="export-empty">Add waypoints to enable exports.</div>';$$('[data-export-format]').forEach(b=>b.disabled=b.dataset.exportFormat==='dxfProject'?!S.points.length&&!S.lines.length:!S.points.length);$('#toggleExportPoints').disabled=!S.points.length;updateExportCount()}
function exportPointsSelected(){let ids=new Set($$('#exportPointChoices input:checked').map(el=>el.value));return S.points.filter(p=>ids.has(p.id))}
function updateExportCount(){let count=exportPointsSelected().length,total=S.points.length;$('#exportSelectionCount').textContent=count?count+' of '+total+' waypoint'+(total===1?'':'s')+' selected.':'Select one or more waypoints to export.';$('#toggleExportPoints').textContent=count===total&&total?'Select none':'Select all';$$('[data-export-format]').forEach(b=>b.disabled=b.dataset.exportFormat==='dxfProject'?!S.points.length&&!S.lines.length:!count)}
function csvEscape(value){return'"'+String(value).replace(/"/g,'""')+'"'}
function selectedGeoJSON(points){let features=points.map((p,i)=>({type:'Feature',id:p.id,properties:{name:p.name,order:i+1,latitude:p.lat,longitude:p.lon},geometry:{type:'Point',coordinates:[p.lon,p.lat]}}));if(points.length>1)features.push({type:'Feature',properties:{name:(S.workspaceName||'NorthStar')+' path',kind:'waypoint-path'},geometry:{type:'LineString',coordinates:points.map(p=>[p.lon,p.lat])}});return{type:'FeatureCollection',name:S.workspaceName||'NorthStar waypoints',crs:{type:'name',properties:{name:'urn:ogc:def:crs:OGC:1.3:CRS84'}},features}}
function landXmlProjection(points){
  const C=window.northstarCRS,id=S.crsProject||appSettings.projectCrs||'EPSG:4326';
  if(C&&C.isProjected(id))return{label:id,point(p){const q=C.fromWGS84(id,p.lat,p.lon);return q?{northing:q.y,easting:q.x}:null}};
  if(window.northstarUTM&&window.proj4&&points.length){
    const first=points[0],zone=window.northstarUTM.zoneFor(first.lon),south=first.lat<0,def='+proj=utm +zone='+zone+(south?' +south':'')+' +datum=WGS84 +units=m +no_defs';
    return{label:'WGS 84 / UTM zone '+zone+(south?'S':'N'),point(p){const q=window.proj4('WGS84',def,[p.lon,p.lat]);return q?{northing:q[1],easting:q[0]}:null}};
  }
  return{label:'WGS 84',point(p){return{northing:p.lat,easting:p.lon}}};
}
function buildLandXML(points){
  const stamp=new Date().toISOString(),projection=landXmlProjection(points),surfaceName=String(S.workspaceName||'Northstar').trim()||'Northstar';
  const C=window.northstarCRS,crsUnit=C&&C.isProjected(projection.label)?C.units(projection.label):'m';
  const linear=crsUnit==='US ft'?'USSurveyFoot':crsUnit==='ft'?'foot':null;
  const units=linear?'<Imperial areaUnit="squareFoot" linearUnit="'+linear+'" volumeUnit="cubicFeet" temperatureUnit="fahrenheit" pressureUnit="inchHG" diameterUnit="inch" angularUnit="decimal degrees" directionUnit="decimal degrees"></Imperial>':'<Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" diameterUnit="millimeter" angularUnit="decimal degrees" directionUnit="decimal degrees"></Metric>';
  const marks=points.map((p,index)=>{
    const q=projection.point(p)||{northing:p.lat,easting:p.lon};
    return '<P id="'+(index+1)+'">'+Number(q.northing).toFixed(3)+' '+Number(q.easting).toFixed(3)+' 0.000</P>';
  }).join('\n                       ');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.landxml.org/schema/LandXML-1.2 http://www.landxml.org/schema/LandXML-1.2/LandXML-1.2.xsd" date="'+stamp.slice(0,10)+'" time="'+stamp.slice(11,19)+'" version="1.2" language="English" readOnly="false">\n<Units>\n'+units+'\n</Units>\n<Project name="'+xmlEscape(surfaceName)+'"></Project>\n    <Surfaces>\n         <Surface name="'+xmlEscape(surfaceName)+'">\n               <SourceData>\n                     <Breaklines>\n                     </Breaklines>\n               </SourceData>\n               <Definition surfType="TIN">\n                   <Pnts>\n                       '+marks+'\n                   </Pnts>\n                </Definition>\n            </Surface>\n    </Surfaces>\n</LandXML>\n';
}
function buildDXF(points){
  const projection=landXmlProjection(points);
  const projected=points.map(point=>{const q=projection.point(point);return q?{x:q.easting,y:q.northing,name:point.name}:null}).filter(Boolean);
  return window.northstarDXF?window.northstarDXF.build(projected):'';
}
function parseLandXML(text){
  let doc;try{doc=new DOMParser().parseFromString(text,'application/xml')}catch(_){return []}
  if(doc.getElementsByTagName('parsererror').length)return [];
  const nodes=Array.from(doc.getElementsByTagNameNS('*','CgPoint'));
  return nodes.map((node,index)=>{
    const attribute=name=>node.getAttribute(name)?Number(node.getAttribute(name)):NaN;
    let lat=attribute('latitude'),lon=attribute('longitude');
    if(!Number.isFinite(lat)||!Number.isFinite(lon)){
      const parts=(node.textContent||'').trim().split(/\s+/).map(Number);
      if(parts.length>=2&&Math.abs(parts[0])<=90&&Math.abs(parts[1])<=180){lat=parts[0];lon=parts[1]}
    }
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
    return {name:node.getAttribute('name')||('Point '+(index+1)),lat,lon};
  }).filter(Boolean);
}
function xmlEscape(value){return String(value).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]))}
function pdfEscape(value){let out='';for(const ch of String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'')){const code=ch.charCodeAt(0);out+=(code===92||ch==='('||ch===')')?String.fromCharCode(92)+ch:(code>=32&&code<=126?ch:'?')}return out}
function pdfClip(value,length){let text=String(value);return text.length>length?text.slice(0,length-2)+'..':text}
function buildNorthstarPDF(points){
let pages=[],page=null;
function text(x,y,size,value,font){page.ops.push('BT /'+(font||'F1')+' '+size+' Tf '+x+' '+y+' Tm ('+pdfEscape(value)+') Tj ET')}
function rule(y){page.ops.push('0.8 w 56 '+y+' m 556 '+y+' l S')}
function start(){page={ops:[],y:748};pages.push(page);if(pages.length===1){text(56,742,20,'Survey Report','F2');text(56,718,13,S.workspaceName||'NorthStar project');text(56,702,9,'WGS 84 - EPSG:4326 - '+new Date().toLocaleString());rule(692);page.y=664}else{text(56,742,13,S.workspaceName+' - waypoint coordinates (continued)','F2');rule(732);page.y=708}}
function tableHead(){text(56,page.y,8,'#','F2');text(80,page.y,8,'WAYPOINT','F2');text(330,page.y,8,'LATITUDE (DD)','F2');text(452,page.y,8,'LONGITUDE (DD)','F2');rule(page.y-5);page.y-=20}
function need(space){if(page.y-space<70){start();tableHead();return true}return false}
start();
if(S.lines.length){for(let k=0;k<S.lines.length;k++){if(page.y<120){start();text(56,page.y,12,'Lines (continued)','F2');page.y-=20}text(56,page.y,10,'Line: '+pdfClip(S.lines[k].name,60)+' - '+S.lines[k].ids.length+' vertices - '+(S.lines[k].closed?'closed':'open'));page.y-=16}}
text(56,page.y,10,'Selected waypoints: '+points.length);page.y-=24;
text(56,page.y,12,'Saved measurements','F2');page.y-=16;
if(S.measurements.length){for(const m of S.measurements){if(page.y<90){start();text(56,page.y,12,'Saved measurements (continued)','F2');page.y-=20}text(66,page.y,10,'- '+(m.kind==='length'?'Distance':'Area')+': '+measurementText(m));page.y-=14}}
else{text(66,page.y,10,'No saved measurements.');page.y-=14}
page.y-=12;
if(page.y<160){start()}
text(56,page.y,12,'Waypoint coordinates','F2');page.y-=20;
tableHead();
points.forEach((p,i)=>{need(16);text(56,page.y,9,String(i+1));text(80,page.y,9,pdfClip(p.name,48));text(330,page.y,9,p.lat.toFixed(7));text(452,page.y,9,p.lon.toFixed(7));page.y-=15});
for(const pg of pages){pg.ops.push('BT /F1 8 Tf 56 36 Tm ('+pdfEscape('Northstar Field CAD - project reference, not a legal survey.')+') Tj ET');pg.ops.push('BT /F1 8 Tf 508 36 Tm ('+pdfEscape('Page '+(pages.indexOf(pg)+1)+' of '+pages.length)+') Tj ET')}
let objs=[],offsets=[],n;
objs[1]='<< /Type /Catalog /Pages 2 0 R >>';
objs[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
objs[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
pages.forEach((pg,index)=>{let pageObj=5+index*2,contentObj=6+index*2,content=pg.ops.join('\n');objs[pageObj]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+contentObj+' 0 R >>';objs[contentObj]='<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream'});
objs[2]='<< /Type /Pages /Kids ['+pages.map((_,index)=>(5+index*2)+' 0 R').join(' ')+'] /Count '+pages.length+' >>';
n=objs.length-1;
let out='%PDF-1.4\n';
for(let index=1;index<=n;index++){offsets[index]=out.length;out+=index+' 0 obj\n'+objs[index]+'\nendobj\n'}
let xref=out.length;
out+='xref\n0 '+(n+1)+'\n0000000000 65535 f \n';
for(let index=1;index<=n;index++)out+=String(offsets[index]).padStart(10,'0')+' 00000 n \n';
out+='trailer\n<< /Size '+(n+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
return out}
function exportPDF(points){exportFile(exportName('pdf'),buildNorthstarPDF(points),'application/pdf').then(path=>{message(path?'PDF report saved to '+path:'PDF export cancelled')},error=>message('PDF export failed: '+error))}

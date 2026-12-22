(()=>{
const A=window.northstarApp;if(!A)return;
const $=s=>document.querySelector(s);
const dlg=$('#offsetDialog');
function openOffset(){const S=A.S;const sel=$('#offsetLine');const lines=S.lines.filter(l=>l.ids.length>=2);
 if(!lines.length)return A.message('Draw a line with at least two waypoints first');
 sel.innerHTML=lines.map(l=>'<option value="'+l.id+'">'+l.name.replace(/</g,'&lt;')+'</option>').join('');
 const pre=S.lines.find(l=>l.id===S.selected);if(pre&&lines.includes(pre))sel.value=pre.id;
 $('#offsetDistanceUnit').textContent=unitText(measureUnit('length'));dlg.showModal();}
// Offset on a local metric plane. Positive distance is left of travel.
function offsetPath(pts,distance,closed){
 const rad=Math.PI/180,lat0=pts.reduce((sum,p)=>sum+p.lat,0)/pts.length,lon0=pts[0].lon;
 const sin=Math.sin(lat0*rad),e2=0.00669437999014,w=Math.sqrt(1-e2*sin*sin);
 const ky=6378137*(1-e2)/(w*w*w)*rad,kx=6378137/w*Math.cos(lat0*rad)*rad;
 const v=pts.map(p=>({x:(((p.lon-lon0+540)%360)-180)*kx,y:(p.lat-lat0)*ky}))
  .filter((q,i,all)=>!i||Math.hypot(q.x-all[i-1].x,q.y-all[i-1].y)>1e-6);
 const n=v.length,count=closed?n:n-1;if(count<1)return [];
 const normal=[];for(let i=0;i<count;i++){const a=v[i],b=v[(i+1)%n],len=Math.hypot(b.x-a.x,b.y-a.y);normal.push({x:-(b.y-a.y)/len,y:(b.x-a.x)/len});}
 const out=[],shift=(q,m,k)=>out.push({x:q.x+m.x*k,y:q.y+m.y*k});
 for(let i=0;i<n;i++){
  const before=closed?normal[(i-1+n)%n]:normal[i-1],after=closed?normal[i]:normal[i];
  if(!before||!after){shift(v[i],before||after,distance);continue;}
  const dot=before.x*after.x+before.y*after.y;
  // Very sharp turns would throw the mitre far away, so square them off.
  if(dot<-0.98){shift(v[i],before,distance);shift(v[i],after,distance);continue;}
  shift(v[i],{x:before.x+after.x,y:before.y+after.y},distance/(1+dot));
 }
 return out.map(q=>({lat:lat0+q.y/ky,lon:((lon0+q.x/kx+540)%360)-180}));
}
window.northstarOffset={offsetPath};
function create(){const S=A.S;const line=S.lines.find(l=>l.id===$('#offsetLine').value);const d=Number($('#offsetDistance').value);
 if(!line)return A.message('Choose a line');if(!(d>0))return A.message('Enter a distance greater than zero');
 const pts=line.ids.map(id=>S.points.find(p=>p.id===id)).filter(Boolean);if(pts.length<2)return A.message('That line needs two waypoints');
 const closed=!!line.closed&&pts.length>2;
 // The box is in the project's distance unit; a ground distance is reduced to the ellipsoid.
 const unit=measureUnit('length'),metres=d*unitFactor(unit)/(appSettings.groundMode?groundFactor(appSettings.groundHeight):1);
 const out=offsetPath(pts,$('#offsetSide').value==='left'?metres:-metres,closed);
 if(out.length<2)return A.message('That line is too short to offset');
 const ids=out.map((c,i)=>{const id=String(Date.now()+Math.random())+'-'+i;S.points.push({id,name:line.name+' offset '+(i+1),lat:c.lat,lon:c.lon,symbol:'circle',showLabel:false});return id});
 const name=line.name+' offset '+d+' '+unitText(unit);
 S.lines.push({id:'line-'+Date.now(),name,ids,closed});
 S.selected=S.lines[S.lines.length-1].id;
 A.pushHistory('offset line');A.save();A.draw();A.inspect();dlg.close();A.message('Offset line created with '+ids.length+' waypoints');}
$('#offsetCreate').onclick=create;$('#offsetCancel').onclick=$('#offsetClose').onclick=()=>dlg.close();
document.querySelector('#toolsMenuPanel').addEventListener('click',e=>{const it=e.target.closest('[data-tools-action="offset"]');if(!it)return;document.querySelector('#toolsMenuPanel').hidden=true;openOffset()});
})();

/* Functions split from app.js; loaded before it and sharing its global scope. */
function ddmsToDecimal(c){const d=$(c.d).value,m=$(c.m).value,s=$(c.s).value;if(d===''&&m===''&&s==='')return{error:'enter degrees'};const deg=d===''?0:+d,min=m===''?0:+m,sec=s===''?0:+s;if([deg,min,sec].some(v=>!isFinite(v)||v<0))return{error:'values must be zero or positive'};if(min>=60||sec>=60)return{error:'minutes and seconds must be less than 60'};const total=deg+min/60+sec/3600;if(total>c.max)return{error:'out of range (max '+c.max+'°)'};const neg=$(c.h).value==='S'||$(c.h).value==='W';return{value:neg?-total:total}}
function updateConverter(){const la=ddmsToDecimal(conv.lat),lo=ddmsToDecimal(conv.lon),out=$('#convOutput');out.classList.remove('error');if(la.error==='enter degrees'&&lo.error==='enter degrees'){out.textContent='Enter a coordinate to see the result.';convValue=null;return}if(la.error||lo.error){out.classList.add('error');out.textContent=(la.error?'Latitude: '+la.error:'')+(la.error&&lo.error?' · ':'')+(lo.error?'Longitude: '+lo.error:'');convValue=null;return}convValue={lat:la.value,lon:lo.value};out.textContent='Decimal degrees: '+la.value.toFixed(6)+', '+lo.value.toFixed(6)}
function convSetFields(lat,lon){['lat','lon'].forEach(k=>{const c=conv[k],v=k==='lat'?lat:lon,a=Math.abs(v);let d=Math.floor(a),m=Math.floor((a-d)*60),s=Math.round(((a-d)*60-m)*60*1000)/1000;if(s>=60){s=0;m+=1}if(m>=60){m=0;d+=1}$(c.d).value=String(d);$(c.m).value=String(m);$(c.s).value=s?String(s):'';$(c.h).value=v<0?(k==='lat'?'S':'W'):(k==='lat'?'N':'E')})}
function convFromPaste(){const el=$('#convPaste'),out=$('#convOutput');if(!el)return;const text=el.value.trim();if(!text){updateConverter();return}const C=window.northstarCoords,p=C?C.parse(text):null;if(!p||p.error||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)){out.classList.add('error');out.textContent=p&&p.error?p.error:'Could not read that coordinate — enter decimal, DMS, DDM, UTM or MGRS';convValue=null;return}convSetFields(p.lat,p.lon);convValue={lat:p.lat,lon:p.lon};out.classList.remove('error');const utm=C.formatUTM?C.formatUTM(p.lat,p.lon):'',mgrs=C.toMGRS?C.toMGRS(p.lat,p.lon,5):'',extra=[];if(utm&&p.format!=='UTM')extra.push('UTM '+utm);if(mgrs&&p.format!=='MGRS')extra.push('MGRS '+mgrs);out.textContent='Decimal degrees: '+p.lat.toFixed(6)+', '+p.lon.toFixed(6)+' · read as '+p.format+(extra.length?' · '+extra.join(' · '):'')}
function closePointSymbolMenu(){ $('#pointSymbolMenu')?.remove() }
function closeBoundaryColorMenu(){ $('#boundaryColorMenu')?.remove() }
function closeTreePopovers(){ closePointSymbolMenu(); closeBoundaryColorMenu() }
function positionTreePopover(menu,trigger){
  menu.style.visibility='hidden';
  document.body.append(menu);
  const triggerRect=trigger.getBoundingClientRect(),menuRect=menu.getBoundingClientRect();
  let left=Math.max(8,Math.min(window.innerWidth-menuRect.width-8,triggerRect.right-menuRect.width));
  let top=triggerRect.bottom+6;
  if(top+menuRect.height>window.innerHeight-8) top=triggerRect.top-menuRect.height-6;
  menu.style.left=Math.round(left)+'px';
  menu.style.top=Math.round(Math.max(8,top))+'px';
  menu.style.visibility='visible';
}
function applyPointSymbol(pointId,value){ const point=S.points.find(p=>p.id===pointId); if(!point)return; point.symbol=pointSymbolValue(value); pushHistory('change point symbol'); save(); draw(); refreshTree(); inspect(); message('Point symbol updated') }
function applyPointLabel(pointId){ const point=S.points.find(p=>p.id===pointId); if(!point)return; point.showLabel=!point.showLabel; pushHistory('toggle point label'); save(); draw(); refreshTree(); inspect(); message(point.showLabel?'Point label shown':'Point label hidden') }
function openPointSymbolMenu(trigger,point){
  closeTreePopovers();
  const menu=document.createElement('div');
  menu.id='pointSymbolMenu';
  menu.className='boundary-color-menu point-symbol-menu';
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','Point symbol for '+point.name);
  menu.innerHTML=POINT_SYMBOLS.map(([value,icon,label])=>'<button type="button" data-pick-symbol="'+value+'" data-point-id="'+point.id+'" aria-label="'+label+'" title="'+label+'"><span class="material-symbols">'+icon+'</span></button>').join('')+'<button type="button" class="point-symbol-label-toggle" data-toggle-point-label="'+point.id+'"><span class="material-symbols">'+(point.showLabel?'visibility':'visibility_off')+'</span>'+(point.showLabel?'Hide label':'Show label')+'</button>';
  menu.onclick=e=>{ e.stopPropagation(); const pick=e.target.closest('[data-pick-symbol]'); if(pick){ applyPointSymbol(point.id,pick.dataset.pickSymbol); closePointSymbolMenu(); return } const labelToggle=e.target.closest('[data-toggle-point-label]'); if(labelToggle){ applyPointLabel(point.id); closePointSymbolMenu() } };
  positionTreePopover(menu,trigger);
}
function openBoundaryColorMenu(trigger,line){
  closeTreePopovers();
  const menu=document.createElement('div');
  menu.id='boundaryColorMenu';
  menu.className='boundary-color-menu';
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','Color for '+line.name);
  menu.innerHTML=boundaryPalette.map(color=>'<button type="button" data-pick-color="'+color+'" data-line-id="'+line.id+'" aria-label="Set boundary color '+color+'" title="'+color+'" style="--swatch:'+color+'"></button>').join('');
  menu.onclick=e=>{ e.stopPropagation(); const pick=e.target.closest('[data-pick-color]'); if(!pick)return; const target=S.lines.find(l=>l.id===pick.dataset.lineId); if(!target)return; target.color=pick.dataset.pickColor; save(); draw(); refreshTree(); closeBoundaryColorMenu() };
  positionTreePopover(menu,trigger);
}
function setWorkspaceName(value,label){S.workspaceName=value;$('#headerWorkspaceName').value=S.workspaceName;let dot=$('#savedDot');if(dot)dot.classList.toggle('unsaved',label==='editing');let smallEl=$('#workspaceSaveLabel');if(smallEl)smallEl.textContent=label==='editing'?'Editing…':'Saved'}

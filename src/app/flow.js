/* Drawing flow: keyboard shortcuts and backing out of a half-drawn line one step at a time.
   Loaded before app.js and sharing its global scope. */
const draftPoints=new Set();

function discardStubLine(){
  const line=activeLine();
  if(line&&line.ids.length<2){S.lines=S.lines.filter(l=>l!==line);if(S.selected===line.id)S.selected=null;}
}

// A point made by clicking while drawing goes away with its corner; an existing one stays.
function dropDraftPoint(id){
  if(!draftPoints.delete(id))return;
  if(S.lines.some(l=>l.ids.includes(id))||(S.measures||[]).some(m=>m.a.pointId===id||m.b.pointId===id))return;
  S.points=S.points.filter(p=>p.id!==id);
}

function stepBack(){
  const line=activeLine();
  if(!line)return;
  const id=line.ids.pop();
  dropDraftPoint(id);
  if(!line.ids.length){S.lines=S.lines.filter(l=>l!==line);lineDraftId=null;S.selected=null;}
  pruneMeasurements(line.id);pushHistory('remove corner');save();list();inspect();refreshTree();draw();
  message(line.ids.length?'Last corner removed':'Line cancelled');
}

function endDraft(){
  const hadLine=activeLine();
  if(hadLine&&hadLine.ids.length<2){while(activeLine())stepBack();}
  lineDraftId=null;measureDraft=null;draftPoints.clear();draw();
}

window.addEventListener('keydown',e=>{
  const typing=e.target instanceof Element&&!!e.target.closest('input,textarea,select,[contenteditable="true"]');
  if(typing)return;
  const erase=e.key==='Delete'||e.key==='Backspace';
  // Keys must not reach the drawing behind an open dialog.
  if(document.querySelector('dialog[open]')){if(erase)e.stopImmediatePropagation();return;}
  if(ptDraw||e.ctrlKey||e.metaKey||e.altKey)return;
  const drawing=!!activeLine();
  if(e.key==='Escape'&&(drawing||measureDraft)){
    e.preventDefault();e.stopImmediatePropagation();endDraft();message('Drawing stopped · press Esc again to select');
  }else if(erase&&drawing){
    e.preventDefault();e.stopImmediatePropagation();stepBack();
  }else if(e.key==='Enter'&&drawing&&!(e.target instanceof Element&&e.target.closest('button'))){
    e.preventDefault();endDraft();message('Line finished');
  }else{
    const next={l:'line',b:'polyline',p:'point'}[e.key.toLowerCase()];
    if(next)tool(next);
  }
},true);

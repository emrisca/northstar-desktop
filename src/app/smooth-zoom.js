/* Continuous wheel and button zoom for the 2D map, eased frame by frame like the globe.
   Leaflet's own wheel zoom moves in separate 250 ms steps. This drives it the way its
   pinch gesture does: tiles scale while the zoom moves and reload once it settles. */
let smoothZoomBy=null;

function attachSmoothZoom(map){
  let target=null,anchor=null,point=null,last=0,frame=0,applied=null;
  const limit=z=>Math.max(Math.max(3,map.getMinZoom()),Math.min(23,map.getMaxZoom(),z));
  const centerFor=zoom=>map.unproject(map.project(anchor,zoom).subtract(point.subtract(map.getSize().divideBy(2))),zoom);

  function finish(){
    if(target===null)return;
    cancelAnimationFrame(frame);
    const zoom=map.getZoom();
    target=null;
    map._move(map.getCenter(),zoom);
    map._moveEnd(true);
  }

  function step(now){
    // Something else moved the map (search, fit, a saved view): leave it there.
    if(applied!==null&&Math.abs(map.getZoom()-applied)>1e-6){target=null;map._moveEnd(true);return}
    const ease=1-Math.exp(-Math.max(0,Math.min(64,now-last))/90); // a frame stamp can predate the event
    last=now;
    const current=map.getZoom(),done=Math.abs(target-current)<0.004;
    applied=done?target:current+(target-current)*ease;
    map._move(centerFor(applied),applied,{pinch:true,round:false});
    if(done)finish();else frame=requestAnimationFrame(step);
  }

  smoothZoomBy=(levels,at)=>{
    const where=at||map.getSize().divideBy(2);
    const starting=target===null;
    if(starting){map.stop();map._moveStart(true,false);applied=null;last=performance.now()}
    if(starting||where.distanceTo(point)>1){point=where;anchor=map.containerPointToLatLng(where)}
    target=limit((starting?map.getZoom():target)+levels);
    if(starting)frame=requestAnimationFrame(step);
  };

  const box=map.getContainer();
  box.addEventListener('wheel',event=>{
    event.preventDefault();
    const pixels=event.deltaY*(event.deltaMode===1?20:event.deltaMode===2?400:1);
    if(!pixels)return;
    // A trackpad pinch arrives as ctrl+wheel with small deltas.
    const levels=-pixels/(event.ctrlKey?70:180);
    smoothZoomBy(Math.max(-1,Math.min(1,levels)),map.mouseEventToContainerPoint(event));
  },{passive:false});
  box.addEventListener('pointerdown',finish,true);
}

/* Zooming past a map's imagery: where a tile does not exist, enlarge the matching
   piece of the closest one that does, instead of leaving a gap. */
const FILL_SCHEME='northstar-fill';

// The address MapLibre is given; the real template travels along inside it.
const fillTemplate=url=>FILL_SCHEME+'://{z}/{x}/{y}?u='+encodeURIComponent(url);

async function filledTile(address,signal){
  const [,z,x,y,template]=address.match(/:\/\/(\d+)\/(\d+)\/(\d+)\?u=(.*)$/);
  const url=tileTemplate(decodeURIComponent(template));
  for(let up=0;up<=6&&up<=+z;up++){
    const k=2**up,px=Math.floor(x/k),py=Math.floor(y/k);
    let response=null;
    // Esri's "no such tile" answer carries no CORS header, so fetch rejects rather than returning 404.
    try{response=await fetch(url.replace('{z}',z-up).replace('{x}',px).replace('{y}',py),{signal})}
    catch(error){if(signal.aborted||!navigator.onLine)throw error}
    if(!response?.ok)continue;
    if(!up)return response.arrayBuffer();
    const image=await createImageBitmap(await response.blob());
    const tile=document.createElement('canvas');
    tile.width=image.width;tile.height=image.height;
    const w=image.width/k,h=image.height/k;
    tile.getContext('2d').drawImage(image,(x-px*k)*w,(y-py*k)*h,w,h,0,0,tile.width,tile.height);
    return (await new Promise(resolve=>tile.toBlob(resolve))).arrayBuffer();
  }
  throw new Error('No tile');
}

window.maplibregl?.addProtocol(FILL_SCHEME,(request,done)=>{
  const stop=new AbortController();
  filledTile(request.url,stop.signal).then(data=>done(null,data),error=>done(error));
  return {cancel:()=>stop.abort()};
});

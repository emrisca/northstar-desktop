/* Mexico's national mapping agency (INEGI): free, no account. 2D map only.
   Its server refuses requests that carry an Origin header, so these are plain images
   with no crossOrigin. Where it has nothing it sends a white picture, not an error. */
const INEGI_WMS='https://gaiamapas.inegi.org.mx/mdmCache/service/wms';

function inegiTile(layer,x,y,z){
  const edge=20037508.342789244,size=2*edge/2**z;
  return INEGI_WMS+'?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&STYLES=&SRS=EPSG:900913&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg'
    +'&LAYERS='+layer+'&BBOX='+[x*size-edge,edge-(y+1)*size,(x+1)*size-edge,edge-y*size].join(',');
}

function inegiLayer(layer,maxNativeZoom){
  const Layer=L.GridLayer.extend({
    createTile(coords,done){
      const tile=document.createElement('img');
      tile.alt='';
      tile.onload=()=>done(null,tile);
      tile.onerror=error=>done(error,tile);
      tile.src=inegiTile(layer,coords.x,coords.y,coords.z);
      return tile;
    }
  });
  const grid=new Layer({maxZoom:23,maxNativeZoom,updateWhenIdle:true,updateWhenZooming:false,keepBuffer:3,attribution:'© INEGI'});
  grid.northstarEngine='leaflet';
  return grid;
}

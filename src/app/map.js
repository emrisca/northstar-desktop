/* Functions split from app.js; loaded before it and sharing its global scope. */
function isOhmStyle(layer){return OHM_STYLE_IDS.indexOf(layer)>=0}
function ohmStyleUrl(layer){return OHM_STYLE_URLS[layer]||OHM_STYLE_URLS.openHistoricalMap}
function world(lat,lon,z=S.zoom){let n=256*2**z;return{x:(lon+180)/360*n,y:(1-my(lat)/180)/2*n}}
function geo(a,b,z=S.zoom){let n=256*2**z;return{lon:a/n*360-180,lat:uy((1-b/n*2)*180)}}
function ctr(){return world(S.center.lat,S.center.lon)}
function globeOn(){return !!(window.northstarCesium&&window.northstarCesium.isActive())}
function pos(p){if(globeOn())return window.northstarCesium.project(p.lat,p.lon);if(map&&S.layer!=='blank'&&!S.hidden.base){let q=map.latLngToContainerPoint([p.lat,p.lon]);return{x:q.x,y:q.y}}let a=ctr(),b=world(p.lat,p.lon);return{x:b.x-a.x+w/2,y:b.y-a.y+h/2}}
function at(a,b){if(globeOn())return window.northstarCesium.unproject(a,b)||{...S.center};if(map&&S.layer!=='blank'&&!S.hidden.base){let q=map.containerPointToLatLng([a,b]);return{lat:q.lat,lon:q.lng}}let q=ctr();return geo(q.x+a-w/2,q.y+b-h/2)}

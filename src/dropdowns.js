// Close any open dropdown as soon as a press lands outside it.
// Runs in the capture phase on pointerdown, so map drags and buttons that stop
// their own click events (the other menus' buttons) still close it.
(()=>{
const byId=id=>document.getElementById(id);
const shut=(panel,button)=>{byId(panel).hidden=true;byId(button)?.setAttribute('aria-expanded','false')};
const menus=[
  // [what counts as inside, is it open, close it]
  ['#northStarMenu',()=>!byId('northStarMenuPanel').hidden,()=>shut('northStarMenuPanel','northStarMenuBtn')],
  ['#toolsMenu',()=>!byId('toolsMenuPanel').hidden,()=>shut('toolsMenuPanel','toolsMenuBtn')],
  ['.overlay-control, #overlayMenu',()=>!byId('overlayMenu').hidden,()=>setOverlayMenuOpen(false)],
  ['#mapStylePanel, .map-picker',()=>!byId('mapStylePanel').hidden,()=>byId('mapStyleClose').click()],
  ['#pointSymbolMenu, [data-symbol-point]',()=>!!byId('pointSymbolMenu'),()=>closePointSymbolMenu()],
  ['#boundaryColorMenu, [data-color-boundary]',()=>!!byId('boundaryColorMenu'),()=>closeBoundaryColorMenu()],
];
document.addEventListener('pointerdown',e=>{
  if(!(e.target instanceof Element))return;
  for(const [inside,isOpen,close] of menus)if(isOpen()&&!e.target.closest(inside))close();
},true);
})();

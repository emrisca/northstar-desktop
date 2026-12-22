/* Left panel: Objects and Waypoints share one full-height area behind two tabs. */
(() => {
  const panel = document.querySelector('#leftPanel');
  if (!panel) return;
  const bar = document.createElement('div');
  bar.className = 'panel-tabs';
  bar.setAttribute('role', 'tablist');
  bar.innerHTML = '<button type="button" role="tab" data-panel-tab="objects">Objects</button><button type="button" role="tab" data-panel-tab="waypoints">Waypoints <em id="tabWaypointCount">0</em></button>';
  panel.prepend(bar);
  const show = tab => {
    panel.dataset.tab = tab;
    bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.panelTab === tab)));
    try { localStorage.setItem('northstar-panel-tab', tab); } catch {}
  };
  bar.addEventListener('click', e => { const b = e.target.closest('[data-panel-tab]'); if (b) show(b.dataset.panelTab); });
  let saved = null;
  try { saved = localStorage.getItem('northstar-panel-tab'); } catch {}
  show(saved === 'waypoints' ? 'waypoints' : 'objects');
  const count = document.querySelector('#waypointCount');
  const sync = () => { document.querySelector('#tabWaypointCount').textContent = count.textContent; };
  new MutationObserver(sync).observe(count, { childList: true, characterData: true, subtree: true });
  sync();
})();

export const ARTIFACT_JS = String.raw`
(function () {
  var DATA = window.__ATLAS__ || { nodes: {}, edges: [] };

  // ---- layer tabs ----
  function showLayer(id) {
    document.querySelectorAll('.layer').forEach(function (l) { l.classList.toggle('active', l.id === 'layer-' + id); });
    document.querySelectorAll('.tabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.layer === id); });
    if (id === 'system') requestAnimationFrame(drawEdges);
  }
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () { showLayer(b.dataset.layer); });
  });

  // ---- edge overlay ----
  function center(el, host) {
    var r = el.getBoundingClientRect(), h = host.getBoundingClientRect();
    return { x: r.left - h.left + r.width / 2, y: r.top - h.top + r.height / 2,
             w: r.width, h: r.height, left: r.left - h.left, top: r.top - h.top, right: r.right - h.left, bottom: r.bottom - h.top };
  }
  function drawEdges() {
    var svg = document.getElementById('edge-svg');
    var host = document.getElementById('graph-host');
    if (!svg || !host) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var byId = {};
    host.querySelectorAll('[data-node-id]').forEach(function (el) { byId[el.getAttribute('data-node-id')] = el; });
    (DATA.edges || []).forEach(function (e) {
      var a = byId[e.from], b = byId[e.to];
      if (!a || !b) return;
      var ca = center(a, host), cb = center(b, host);
      var x1 = ca.right, y1 = ca.y, x2 = cb.left, y2 = cb.y;
      if (cb.left < ca.left) { x1 = ca.left; x2 = cb.right; }
      var mx = (x1 + x2) / 2;
      var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ', ' + mx + ' ' + y2 + ', ' + x2 + ' ' + y2);
      if (e.hot) p.setAttribute('class', 'hot');
      svg.appendChild(p);
    });
  }
  window.addEventListener('resize', function () { requestAnimationFrame(drawEdges); });

  // ---- popover ----
  var pop = document.getElementById('pop');
  function hidePop() { if (pop) pop.style.display = 'none'; }
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-node-id]') : null;
    if (!el) { if (!ev.target.closest || !ev.target.closest('#pop')) hidePop(); return; }
    var id = el.getAttribute('data-node-id');
    var n = DATA.nodes[id];
    if (!n || !pop) return;
    var html = '<h4>' + esc(n.name) + ' <span style="color:var(--muted);font-weight:400">' + esc(n.kind || '') + '</span></h4>';
    (n.evidence || []).forEach(function (e) { html += '<div class="ev">• ' + esc(e) + '</div>'; });
    if (n.inferred) html += '<div class="ev inf">◇ inferred, not extracted</div>';
    if (n.href) html += '<div style="margin-top:6px"><a href="' + esc(n.href) + '">open in editor →</a></div>';
    pop.innerHTML = html;
    pop.style.display = 'block';
    var px = Math.min(ev.clientX + 12, window.innerWidth - 360);
    var py = Math.min(ev.clientY + 12, window.innerHeight - 160);
    pop.style.left = px + 'px'; pop.style.top = py + 'px';
    ev.stopPropagation();
  });
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  // ---- zoom ----
  var scale = 1;
  function applyZoom() {
    var g = document.getElementById('graph-host');
    if (!g) return;
    g.style.transform = 'scale(' + scale + ')';
    g.style.transformOrigin = 'top left';
    requestAnimationFrame(drawEdges);
  }
  var zi = document.getElementById('zoom-in'), zo = document.getElementById('zoom-out'), zr = document.getElementById('zoom-reset');
  if (zi) zi.addEventListener('click', function () { scale = Math.min(2, scale + 0.15); applyZoom(); });
  if (zo) zo.addEventListener('click', function () { scale = Math.max(0.5, scale - 0.15); applyZoom(); });
  if (zr) zr.addEventListener('click', function () { scale = 1; applyZoom(); });

  // initial
  var first = document.querySelector('.tabs button.active') || document.querySelector('.tabs button');
  if (first) showLayer(first.dataset.layer);
  requestAnimationFrame(drawEdges);
  setTimeout(drawEdges, 60);
})();
`;

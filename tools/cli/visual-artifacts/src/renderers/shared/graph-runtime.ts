import { EDITABLE_TARGET_GUARD_JS } from '../html-runtime/keynav';
import { RUNTIME_BOOTSTRAP_JS } from './runtime-bootstrap';

export const GRAPH_RUNTIME_JS = `${RUNTIME_BOOTSTRAP_JS}
  ${EDITABLE_TARGET_GUARD_JS}
  var searchInput = document.getElementById('va-search');
  var countLabel = document.getElementById('va-count');
  var drawer = document.getElementById('va-drawer');
  var drawerTitle = document.getElementById('va-drawer-title');
  var drawerDescription = drawer === null ? null : drawer.querySelector('[data-drawer-field="description"]');
  var drawerMeta = drawer === null ? null : drawer.querySelector('[data-drawer-field="meta"]');
  var drawerClose = drawer === null ? null : drawer.querySelector('.va-drawer-close');
  var query = '';
  var activeKinds = {};
  var lastFocused = null;

  function sceneViews() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-scene]'));
  }
  function nodesOf(viewport) {
    return Array.prototype.slice.call(viewport.querySelectorAll('g.va-node'));
  }
  function edgesOf(viewport) {
    return Array.prototype.slice.call(viewport.querySelectorAll('path[data-edge]'));
  }
  function worldOf(viewport) {
    return viewport.querySelector('[data-world]');
  }
  function graphBounds(viewport) {
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;
    function include(rect) {
      minX = Math.min(minX, Number(rect.getAttribute('x')));
      minY = Math.min(minY, Number(rect.getAttribute('y')));
      maxX = Math.max(maxX, Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')));
      maxY = Math.max(maxY, Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')));
    }
    nodesOf(viewport).forEach(function (node) {
      include(node.querySelector('rect'));
    });
    Array.prototype.slice.call(viewport.querySelectorAll('g.va-boundary rect')).forEach(include);
    if (minX === Infinity) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  function installScene(viewport) {
    var sceneId = viewport.getAttribute('data-scene');
    var world = worldOf(viewport);
    if (world === null) {
      return;
    }
    var state = { scale: 1, panX: 0, panY: 0 };
    function applyTransform() {
      world.setAttribute('transform', 'translate(' + state.panX + ' ' + state.panY + ') scale(' + state.scale + ')');
    }
    function fitToView() {
      var bounds = viewport.getBoundingClientRect();
      var graph = graphBounds(viewport);
      if (bounds.width <= 0 || bounds.height <= 0 || graph.width <= 0 || graph.height <= 0) {
        applyTransform();
        return;
      }
      var padding = 32;
      var nextScale = Math.min(1, Math.max(0.1, Math.min((bounds.width - padding * 2) / graph.width, (bounds.height - padding * 2) / graph.height)));
      state.scale = nextScale;
      state.panX = (bounds.width - graph.width * nextScale) / 2 - graph.x * nextScale;
      state.panY = (bounds.height - graph.height * nextScale) / 2 - graph.y * nextScale;
      applyTransform();
    }
    function zoomAt(pointerX, pointerY, factor) {
      var nextScale = Math.min(4, Math.max(0.1, state.scale * factor));
      if (nextScale === state.scale) {
        return;
      }
      state.panX = pointerX - ((pointerX - state.panX) * nextScale) / state.scale;
      state.panY = pointerY - ((pointerY - state.panY) * nextScale) / state.scale;
      state.scale = nextScale;
      applyTransform();
    }
    function zoomBy(factor) {
      var bounds = viewport.getBoundingClientRect();
      zoomAt(bounds.width / 2, bounds.height / 2, factor);
    }
    viewport.addEventListener('wheel', function (event) {
      event.preventDefault();
      var bounds = viewport.getBoundingClientRect();
      var factor = event.deltaY < 0 ? 1.1 : 0.9;
      zoomAt(event.clientX - bounds.left, event.clientY - bounds.top, factor);
    }, { passive: false });
    var panning = null;
    var clickSuppressed = false;
    viewport.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) {
        return;
      }
      clickSuppressed = false;
      panning = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, panX: state.panX, panY: state.panY, moved: false };
    });
    viewport.addEventListener('pointermove', function (event) {
      if (panning === null) {
        return;
      }
      if (!panning.moved && event.buttons === 0) {
        panning = null;
        viewport.classList.remove('va-panning');
        return;
      }
      var dx = event.clientX - panning.startX;
      var dy = event.clientY - panning.startY;
      if (!panning.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
        panning.moved = true;
        viewport.classList.add('va-panning');
        if (viewport.setPointerCapture) {
          viewport.setPointerCapture(panning.pointerId);
        }
      }
      if (!panning.moved) {
        return;
      }
      state.panX = panning.panX + dx;
      state.panY = panning.panY + dy;
      applyTransform();
    });
    function endPan(event) {
      if (panning === null || event.pointerId !== panning.pointerId) {
        return;
      }
      clickSuppressed = panning.moved;
      viewport.classList.remove('va-panning');
      if (viewport.hasPointerCapture && viewport.hasPointerCapture(event.pointerId)) {
        viewport.releasePointerCapture(event.pointerId);
      }
      panning = null;
    }
    window.addEventListener('pointerup', endPan);
    window.addEventListener('pointercancel', endPan);
    var controls = document.querySelector('[data-zoom="' + sceneId + '"]');
    if (controls !== null) {
      var buttons = controls.querySelectorAll('button');
      var zoomIn = buttons[0];
      var zoomOut = buttons[1];
      var fit = buttons[2];
      if (zoomIn !== undefined) {
        zoomIn.addEventListener('click', function () { zoomBy(1.2); });
      }
      if (zoomOut !== undefined) {
        zoomOut.addEventListener('click', function () { zoomBy(1 / 1.2); });
      }
      if (fit !== undefined) {
        fit.addEventListener('click', fitToView);
      }
    }
    nodesOf(viewport).forEach(function (group) {
      group.addEventListener('pointerenter', function () {
        var id = group.getAttribute('data-node-id');
        edgesOf(viewport).forEach(function (path) {
          if (path.getAttribute('data-from') === id || path.getAttribute('data-to') === id) {
            path.classList.add('va-edge-active');
          }
        });
      });
      group.addEventListener('pointerleave', function () {
        edgesOf(viewport).forEach(function (path) {
          path.classList.remove('va-edge-active');
        });
      });
      group.addEventListener('click', function () {
        if (clickSuppressed) {
          return;
        }
        openDrawer(group);
      });
      group.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDrawer(group);
        }
      });
    });
    fitToView();
  }

  function openDrawer(group) {
    if (drawer === null || drawerTitle === null) {
      return;
    }
    lastFocused = group;
    drawerTitle.textContent = group.getAttribute('data-label');
    var description = group.getAttribute('data-description');
    if (drawerDescription !== null) {
      drawerDescription.hidden = description === null;
      drawerDescription.textContent = description === null ? '' : description;
    }
    if (drawerMeta !== null) {
      var lines = [];
      var sublabel = group.getAttribute('data-sublabel');
      var badge = group.getAttribute('data-badge');
      var nodeKind = group.getAttribute('data-kind');
      var nodeGroup = group.getAttribute('data-group');
      if (sublabel !== null) {
        lines.push('Sublabel: ' + sublabel);
      }
      if (badge !== null) {
        lines.push('Badge: ' + badge);
      }
      if (nodeKind !== null) {
        lines.push('Kind: ' + nodeKind);
      }
      if (nodeGroup !== null) {
        lines.push('Group: ' + nodeGroup);
      }
      var metaRaw = group.getAttribute('data-meta');
      if (metaRaw !== null) {
        var parsedMeta = [];
        try {
          parsedMeta = JSON.parse(metaRaw);
        } catch (error) {
          parsedMeta = [];
        }
        parsedMeta.forEach(function (entry) {
          lines.push(entry[0] + ': ' + entry[1]);
        });
      }
      drawerMeta.hidden = lines.length === 0;
      drawerMeta.textContent = lines.join('\\n');
    }
    nodesOf(document).forEach(function (node) {
      node.classList.toggle('va-node-selected', node === group);
      node.setAttribute('aria-expanded', node === group ? 'true' : 'false');
    });
    drawer.hidden = false;
    if (drawerClose !== null) {
      drawerClose.focus();
    }
  }

  function closeDrawer() {
    if (drawer === null || drawer.hidden) {
      return;
    }
    drawer.hidden = true;
    nodesOf(document).forEach(function (node) {
      node.classList.remove('va-node-selected');
      node.setAttribute('aria-expanded', 'false');
    });
    var previous = lastFocused;
    lastFocused = null;
    if (previous !== null && previous.focus) {
      previous.focus();
    }
  }

  if (drawerClose !== null) {
    drawerClose.addEventListener('click', closeDrawer);
  }

  function matchesQuery(group) {
    var needle = query.trim().toLowerCase();
    if (needle === '') {
      return true;
    }
    var haystack = [
      group.getAttribute('data-label'),
      group.getAttribute('data-node-id'),
      group.getAttribute('data-kind'),
      group.getAttribute('data-description'),
      group.getAttribute('data-sublabel'),
      group.getAttribute('data-badge'),
      group.getAttribute('data-group')
    ].filter(function (value) {
      return typeof value === 'string';
    }).join(' ').toLowerCase();
    return haystack.indexOf(needle) !== -1;
  }

  function kindActive(group) {
    var kind = group.getAttribute('data-kind');
    return kind === null || activeKinds[kind] !== false;
  }

  function applyFilters() {
    var visibleCount = 0;
    var total = 0;
    sceneViews().forEach(function (viewport) {
      var visibleById = {};
      nodesOf(viewport).forEach(function (group) {
        total += 1;
        var visible = matchesQuery(group) && kindActive(group);
        if (visible) {
          visibleCount += 1;
          visibleById[group.getAttribute('data-node-id')] = true;
        }
        group.classList.toggle('va-node-dim', !visible);
      });
      edgesOf(viewport).forEach(function (path) {
        var visible = visibleById[path.getAttribute('data-from')] === true && visibleById[path.getAttribute('data-to')] === true;
        path.classList.toggle('va-edge-dim', !visible);
      });
    });
    if (countLabel !== null) {
      countLabel.textContent = visibleCount + ' of ' + total + ' elements';
    }
  }

  if (searchInput !== null) {
    searchInput.addEventListener('input', function () {
      query = searchInput.value;
      applyFilters();
    });
  }
  Array.prototype.slice.call(document.querySelectorAll('[data-kind-toggle]')).forEach(function (checkbox) {
    checkbox.addEventListener('change', function () {
      activeKinds[checkbox.getAttribute('data-kind-toggle')] = checkbox.checked;
      applyFilters();
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      closeDrawer();
      return;
    }
    var targetIsField = vaIsEditableTarget(event.target);
    if (event.key === '/' && !targetIsField && searchInput !== null) {
      event.preventDefault();
      searchInput.focus();
    }
  });
  sceneViews().forEach(installScene);
  applyFilters();
})();`;

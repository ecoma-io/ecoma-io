export const TIMELINE_RUNTIME_JS = `(function () {
  'use strict';
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  if (payloadElement === null || rootElement === null) {
    return;
  }
  var searchInput = document.getElementById('va-search');
  var statusSelect = document.getElementById('va-status-filter');
  var countLabel = document.getElementById('va-count');
  var events = Array.prototype.slice.call(document.querySelectorAll('[data-event]'));
  var query = '';
  var status = 'all';
  function matches(event) {
    var needle = query.trim().toLowerCase();
    if (needle !== '') {
      var haystack = (event.getAttribute('data-search') || '').toLowerCase();
      if (haystack.indexOf(needle) === -1) {
        return false;
      }
    }
    if (status !== 'all') {
      return event.getAttribute('data-status') === status;
    }
    return true;
  }
  function applyFilters() {
    var visibleCount = 0;
    events.forEach(function (event) {
      var visible = matches(event);
      event.hidden = !visible;
      if (visible) {
        visibleCount += 1;
      }
    });
    if (countLabel !== null) {
      countLabel.textContent = visibleCount + ' of ' + events.length + ' entries';
    }
  }
  if (searchInput !== null) {
    searchInput.addEventListener('input', function () {
      query = searchInput.value;
      applyFilters();
    });
  }
  if (statusSelect !== null) {
    statusSelect.addEventListener('change', function () {
      status = statusSelect.value;
      applyFilters();
    });
  }
  applyFilters();
})();`;

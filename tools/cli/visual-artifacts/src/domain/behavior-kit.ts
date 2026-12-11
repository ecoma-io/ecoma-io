export const UI_CHROME_CSS = `:root {
  --va-bg: #f8fafc;
  --va-fg: #0f172a;
  --va-surface: #ffffff;
  --va-border: #e2e8f0;
  --va-muted: #475569;
  --va-accent: #1d4ed8;
  --va-pass: #15803d;
  --va-fail: #b91c1c;
  color-scheme: light;
}
.dark {
  --va-bg: #0b1120;
  --va-fg: #e2e8f0;
  --va-surface: #111827;
  --va-border: #1f2937;
  --va-muted: #94a3b8;
  --va-accent: #93c5fd;
  --va-pass: #4ade80;
  --va-fail: #f87171;
  color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: Noto Sans, system-ui, sans-serif; color: var(--va-fg); background: var(--va-bg); line-height: 1.55; }
.va-page { max-width: 1120px; margin: 0 auto; padding: 32px 24px 72px; }
.va-toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; margin: 0 0 24px; padding: 12px; background: var(--va-surface); border: 1px solid var(--va-border); border-radius: 10px; }
.va-toolbar-group { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.va-toolbar label { font-size: 13px; color: var(--va-muted); }
.va-h1 { margin: 0 0 6px; font-size: 30px; line-height: 1.2; }
.va-h2 { margin: 36px 0 12px; font-size: 21px; }
.va-h3 { margin: 22px 0 8px; font-size: 16px; }
.va-lede { margin: 0 0 8px; font-size: 15px; color: var(--va-muted); max-width: 78ch; }
.va-source { margin: 0 0 18px; font-size: 12px; color: var(--va-muted); font-family: DejaVu Sans Mono, ui-monospace, monospace; overflow-wrap: anywhere; }
.va-button { appearance: none; border: 1px solid var(--va-border); background: var(--va-surface); color: var(--va-fg); border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.va-button:hover { border-color: var(--va-accent); }
.va-button[aria-pressed="true"] { border-color: var(--va-accent); background: var(--va-bg); outline: 2px solid var(--va-accent); outline-offset: 1px; }
.va-button:focus-visible, .va-toolbar select:focus-visible, .va-toolbar input:focus-visible, .va-disclosure summary:focus-visible { outline: 2px solid var(--va-accent); outline-offset: 2px; }
.va-toolbar select, .va-toolbar input { border: 1px solid var(--va-border); background: var(--va-surface); color: var(--va-fg); border-radius: 8px; padding: 5px 8px; font: inherit; font-size: 13px; }
.va-canvas { margin: 0 auto; width: 100%; }
.va-screen { padding: 18px; background: var(--va-surface); border: 1px solid var(--va-border); border-radius: 12px; }
.va-node { margin: 0 0 14px; }
.va-card { padding: 14px; background: var(--va-surface); border: 1px solid var(--va-border); border-radius: 10px; }
.va-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; padding: 0; margin: 0; list-style: none; }
.va-chip { display: inline-block; padding: 1px 8px; border: 1px solid var(--va-border); border-radius: 999px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 11px; color: var(--va-muted); }
.va-chip-level { border-color: var(--va-accent); color: var(--va-accent); font-weight: 700; }
.va-table { width: 100%; border-collapse: collapse; font-size: 13px; background: var(--va-surface); }
.va-table caption { text-align: left; font-size: 12px; color: var(--va-muted); padding: 0 0 6px; }
.va-table th, .va-table td { padding: 6px 10px; border-bottom: 1px solid var(--va-border); text-align: left; vertical-align: top; }
.va-table thead th { font-size: 12px; text-transform: uppercase; letter-spacing: 0.03em; color: var(--va-muted); }
.va-table code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; }
.va-muted { color: var(--va-muted); font-size: 13px; }
.va-severity { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; color: #ffffff; }
.va-severity-critical { background: #b91c1c; }
.va-severity-serious { background: #c2410c; }
.va-severity-moderate { background: #a16207; }
.va-severity-minor { background: #4d7c0f; }
.va-pass { color: var(--va-pass); font-weight: 700; }
.va-fail { color: var(--va-fail); font-weight: 700; }
.va-quote { margin: 8px 0; padding: 10px 12px; border-left: 3px solid var(--va-accent); background: var(--va-bg); font-size: 13px; overflow-wrap: anywhere; }
.va-quote code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; }
.va-disclosure { margin: 8px 0 0; }
.va-disclosure summary { cursor: pointer; font-size: 13px; color: var(--va-accent); }
.va-annotations { margin: 8px 0 0; padding-left: 18px; font-size: 13px; color: var(--va-muted); }
.va-annotation-id { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 11px; color: var(--va-accent); }
.va-nav { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; }
.va-nav button { appearance: none; display: inline-block; padding: 5px 10px; border: 1px solid var(--va-border); border-radius: 8px; color: var(--va-accent); background: var(--va-surface); font: inherit; font-size: 13px; text-decoration: none; cursor: pointer; }
.va-nav button:hover, .va-nav button:focus-visible { border-color: var(--va-accent); outline: 2px solid var(--va-accent); outline-offset: 1px; }
.va-stage { padding: 18px; background: var(--va-surface); border: 1px solid var(--va-border); border-radius: 12px; }
.va-stage:focus { outline: none; }
.va-live-screen { display: grid; gap: 12px; }
.va-cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 14px; padding: 0; margin: 0; list-style: none; }
.va-cell { display: flex; flex-direction: column; gap: 8px; padding: 12px; background: var(--va-surface); border: 1px solid var(--va-border); border-radius: 10px; }
.va-cell-preview { display: flex; align-items: center; justify-content: center; min-height: 56px; padding: 10px; background: var(--va-bg); border-radius: 8px; }
.va-cell-meta { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 11px; color: var(--va-muted); overflow-wrap: anywhere; }
@media (max-width: 640px) { .va-page { padding: 18px 12px 48px; } .va-h1 { font-size: 24px; } }
`;

export const BEHAVIOR_KIT_JS = `(function () {
  'use strict';
  var root = document.documentElement;
  function themeToggle(button) {
    button.addEventListener('click', function () {
      var dark = root.classList.toggle('dark');
      button.setAttribute('aria-pressed', dark ? 'true' : 'false');
    });
  }
  function viewportButtons() {
    var canvas = document.querySelector('[data-va-canvas]');
    var buttons = document.querySelectorAll('[data-va-viewport]');
    buttons.forEach(function (button) {
      button.addEventListener('click', function () {
        buttons.forEach(function (other) {
          other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
        });
        if (canvas === null) {
          return;
        }
        var width = button.getAttribute('data-va-viewport');
        canvas.style.maxWidth = width === null ? '' : width + 'px';
      });
    });
  }
  function discloser(trigger) {
    var targetId = trigger.getAttribute('data-va-target');
    if (targetId === null) {
      return;
    }
    var target = document.getElementById(targetId);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('click', function () {
      if (target === null) {
        return;
      }
      var show = target.hidden;
      target.hidden = !show;
      trigger.setAttribute('aria-expanded', show ? 'true' : 'false');
      if (!show) {
        trigger.focus();
      }
    });
  }
  function applyFilters() {
    var items = document.querySelectorAll('[data-va-item]');
    var selects = document.querySelectorAll('select[data-va-filter]');
    var search = document.querySelector('input[data-va-search]');
    var counter = document.querySelector('[data-va-count]');
    var query = search === null ? '' : search.value.trim().toLowerCase();
    var visible = 0;
    items.forEach(function (item) {
      var matches = true;
      selects.forEach(function (select) {
        var key = select.getAttribute('data-va-filter');
        var value = select.value;
        if (value !== 'all' && item.getAttribute('data-va-' + key) !== value) {
          matches = false;
        }
      });
      if (matches && query !== '' && item.textContent.toLowerCase().indexOf(query) === -1) {
        matches = false;
      }
      item.hidden = !matches;
      if (matches) {
        visible += 1;
      }
    });
    if (counter !== null) {
      counter.textContent = visible + ' of ' + items.length + ' shown.';
    }
  }
  function filters() {
    var controls = document.querySelectorAll('[data-va-filter], [data-va-search]');
    if (controls.length === 0) {
      return;
    }
    controls.forEach(function (control) {
      control.addEventListener('input', applyFilters);
      control.addEventListener('change', applyFilters);
    });
    applyFilters();
  }
  function gotoButtons() {
    document.querySelectorAll('[data-va-goto]').forEach(function (button) {
      button.addEventListener('click', function () {
        var selector = button.getAttribute('data-va-goto');
        if (selector === null) {
          return;
        }
        var target =
          selector.charAt(0) === '#'
            ? document.getElementById(selector.slice(1))
            : document.querySelector(selector);
        if (target === null) {
          return;
        }
        target.scrollIntoView({ block: 'start' });
        target.focus({ preventScroll: true });
      });
    });
  }
  document.querySelectorAll('[data-va-action="theme"]').forEach(themeToggle);
  viewportButtons();
  document.querySelectorAll('[data-va-target]').forEach(discloser);
  gotoButtons();
  filters();
})();
`;

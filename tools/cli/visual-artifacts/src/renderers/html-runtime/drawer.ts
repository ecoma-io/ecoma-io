export const DRAWER_RUNTIME_JS = `VA.createDrawer = function () {
  var invokerNode = null;
  var backdrop = VA.el('div', 'va-drawer-backdrop');
  backdrop.hidden = true;
  var panel = VA.el('div', 'va-drawer');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'va-drawer-title');
  panel.tabIndex = -1;
  var heading = VA.el('h2', 'va-drawer-title');
  heading.id = 'va-drawer-title';
  var body = VA.el('div', 'va-drawer-body');
  var closeButton = VA.button('Close', 'va-button va-drawer-close', function () {
    hide();
  });
  panel.appendChild(heading);
  panel.appendChild(body);
  panel.appendChild(closeButton);
  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);
  backdrop.addEventListener('click', function (event) {
    if (event.target === backdrop) {
      hide();
    }
  });
  function focusables() {
    return Array.prototype.slice.call(panel.querySelectorAll('button, [tabindex="0"]'));
  }
  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      hide();
      return;
    }
    if (event.key !== 'Tab') {
      return;
    }
    var items = focusables();
    if (items.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  function show(invoker, titleText, nodes) {
    invokerNode = invoker;
    heading.textContent = titleText;
    body.textContent = '';
    nodes.forEach(function (node) {
      body.appendChild(node);
    });
    backdrop.hidden = false;
    panel.focus();
    document.addEventListener('keydown', onKeydown);
  }
  function hide() {
    backdrop.hidden = true;
    document.removeEventListener('keydown', onKeydown);
    if (invokerNode !== null && typeof invokerNode.focus === 'function') {
      invokerNode.focus();
    }
    invokerNode = null;
  }
  return { show: show, hide: hide };
};`;

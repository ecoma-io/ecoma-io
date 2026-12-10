export const EDITABLE_TARGET_GUARD_JS = `function vaIsEditableTarget(target) {
  if (target === null || target === undefined) {
    return false;
  }
  var tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
};`;

export const KEYNAV_RUNTIME_JS = `${EDITABLE_TARGET_GUARD_JS}
VA.onKey = function (handler) {
  document.addEventListener('keydown', function (event) {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    if (vaIsEditableTarget(event.target)) {
      return;
    }
    handler(event);
  });
};`;

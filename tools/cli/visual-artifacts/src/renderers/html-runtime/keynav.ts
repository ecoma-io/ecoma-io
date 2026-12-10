export const KEYNAV_RUNTIME_JS = `VA.onKey = function (handler) {
  document.addEventListener('keydown', function (event) {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    var target = event.target;
    if (target !== null && target !== undefined) {
      var tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true) {
        return;
      }
    }
    handler(event);
  });
};`;

export const RUNTIME_BOOTSTRAP_JS = `(function () {
  'use strict';
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  if (payloadElement === null || rootElement === null) {
    return;
  }`;

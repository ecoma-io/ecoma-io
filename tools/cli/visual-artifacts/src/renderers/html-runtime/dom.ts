export const DOM_RUNTIME_JS = `VA.el = function (tag, className, text) {
  var node = document.createElement(tag);
  if (className !== undefined && className !== '') {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
};
VA.button = function (label, className, onClick) {
  var node = VA.el('button', className, label);
  node.type = 'button';
  if (onClick !== undefined) {
    node.addEventListener('click', onClick);
  }
  return node;
};
VA.code = function (text, className) {
  var classes = className === undefined ? 'va-code' : 'va-code ' + className;
  return VA.el('code', classes, text);
};
VA.chipLine = function (nodes) {
  var line = VA.el('div', 'va-chips');
  nodes.forEach(function (node) {
    if (node !== undefined && node !== null) {
      line.appendChild(node);
    }
  });
  return line;
};
VA.section = function (id, titleText) {
  var node = VA.el('section', 'va-section');
  node.id = id;
  node.setAttribute('aria-labelledby', id + '-title');
  var heading = VA.el('h2', 'va-section-title', titleText);
  heading.id = id + '-title';
  node.appendChild(heading);
  return node;
};
VA.list = function (className, items) {
  var node = VA.el('ul', className);
  items.forEach(function (item) {
    if (item !== undefined && item !== null) {
      node.appendChild(item);
    }
  });
  return node;
};
VA.item = function () {
  var node = VA.el('li');
  for (var index = 0; index < arguments.length; index += 1) {
    if (arguments[index] !== undefined && arguments[index] !== null) {
      node.appendChild(arguments[index]);
    }
  }
  return node;
};
VA.empty = function (text) {
  return VA.el('p', 'va-empty', text);
};`;

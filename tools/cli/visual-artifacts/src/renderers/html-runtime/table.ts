export const TABLE_RUNTIME_JS = `VA.createTable = function (options) {
  var columns = options.columns;
  var table = VA.el('table', 'va-table');
  table.appendChild(VA.el('caption', 'va-table-caption', options.caption));
  var thead = VA.el('thead');
  var headRow = VA.el('tr');
  var tbody = VA.el('tbody');
  var records = options.rows.map(function (data) {
    var row = VA.el('tr');
    columns.forEach(function (column) {
      var cell = VA.el('td', column.numeric === true ? 'va-num' : '');
      if (column.render !== undefined) {
        cell.appendChild(column.render(data));
      } else {
        cell.textContent = String(column.value(data));
      }
      row.appendChild(cell);
    });
    return { data: data, element: row };
  });
  columns.forEach(function (column, index) {
    var cell = VA.el('th', column.numeric === true ? 'va-num' : '');
    cell.setAttribute('scope', 'col');
    if (column.sortable === false) {
      cell.textContent = column.label;
    } else {
      cell.setAttribute('aria-sort', 'none');
      cell.appendChild(VA.button(column.label, 'va-sort', function () {
        toggleSort(index);
      }));
    }
    headRow.appendChild(cell);
  });
  var direction = 1;
  var sortIndex = -1;
  function toggleSort(index) {
    if (sortIndex === index) {
      direction = -direction;
    } else {
      sortIndex = index;
      direction = 1;
    }
    var column = columns[index];
    records.sort(function (left, right) {
      var a = column.value(left.data);
      var b = column.value(right.data);
      var result = column.numeric === true
        ? (typeof a === 'number' && typeof b === 'number' ? a - b : 0)
        : String(a).localeCompare(String(b));
      return result * direction;
    });
    records.forEach(function (record) {
      tbody.appendChild(record.element);
    });
    Array.prototype.slice.call(headRow.children).forEach(function (cell, position) {
      cell.setAttribute('aria-sort', position === index ? (direction === 1 ? 'ascending' : 'descending') : 'none');
    });
  }
  thead.appendChild(headRow);
  table.appendChild(thead);
  table.appendChild(tbody);
  records.forEach(function (record) {
    tbody.appendChild(record.element);
  });
  return table;
};`;

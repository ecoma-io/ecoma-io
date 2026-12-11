export const CLAIM_VIEW_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: Noto Sans, system-ui, sans-serif; color: #0f172a; background: #f8fafc; line-height: 1.55; }
.va-report { max-width: 960px; margin: 0 auto; padding: 32px 24px 64px; }
.va-report h1 { margin: 0 0 8px; font-size: 30px; line-height: 1.2; }
.va-summary { margin: 0 0 8px; font-size: 16px; color: #334155; }
.va-scope { margin: 0 0 8px; font-size: 14px; color: #475569; }
.va-stats { margin: 0 0 24px; font-size: 13px; color: #64748b; }
.va-section-title { margin: 32px 0 12px; font-size: 20px; }
.va-filters { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; padding: 16px; margin-bottom: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-filter { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: #475569; }
.va-filter select, .va-filter input { padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; font: inherit; font-weight: 400; color: #0f172a; }
.va-filter-search { flex: 1 1 200px; }
.va-filter-search input { width: 100%; }
.va-result-count { margin: 0 0 12px; font-size: 13px; color: #475569; }
.va-empty { margin: 16px 0; font-size: 14px; color: #64748b; }
.va-claim { margin-bottom: 16px; padding: 16px 20px; background: #ffffff; border: 1px solid #e2e8f0; border-left-width: 4px; border-radius: 8px; }
.va-claim[data-kind="fact"] { border-left-color: #15803d; }
.va-claim[data-kind="assumption"] { border-left-color: #a16207; }
.va-claim[data-kind="hypothesis"] { border-left-color: #6d28d9; }
.va-claim[data-kind="decision"] { border-left-color: #1d4ed8; }
.va-claim[data-kind="recommendation"] { border-left-color: #be185d; }
.va-claim-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
.va-badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
.va-badge.va-kind { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; }
.va-badge.va-kind-fact { background: #dcfce7; color: #14532d; border: 1px solid #86efac; }
.va-badge.va-kind-assumption { background: #fef3c7; color: #713f12; border: 1px solid #fcd34d; }
.va-badge.va-kind-hypothesis { background: #ede9fe; color: #4c1d95; border: 1px solid #c4b5fd; }
.va-badge.va-kind-decision { background: #dbeafe; color: #1e3a8a; border: 1px solid #93c5fd; }
.va-badge.va-kind-recommendation { background: #fce7f3; color: #831843; border: 1px solid #f9a8d4; }
.va-badge.va-claim-status { background: #e2e8f0; color: #0f172a; }
.va-confidence { font-size: 12px; color: #64748b; }
.va-claim-statement { margin: 0 0 6px; font-size: 15px; }
.va-claim-counts { margin: 0 0 8px; font-size: 12px; color: #64748b; }
.va-claim-basis { margin: 0 0 8px; font-size: 13px; color: #475569; }
.va-claim h3 { margin: 12px 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
.va-evidence { margin: 0; padding-left: 18px; }
.va-evidence li { margin-bottom: 8px; font-size: 14px; }
.va-evidence code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
.va-evidence-kind { margin-right: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; }
.va-evidence-place { margin-left: 8px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-evidence-detail { margin: 2px 0 0; font-size: 13px; color: #475569; }
.va-quote { display: block; margin: 4px 0 0; padding-left: 10px; border-left: 3px solid #e2e8f0; font-style: italic; font-size: 13px; color: #475569; }
.va-cite { margin-left: 8px; padding: 1px 8px; border: 1px solid #cbd5e1; border-radius: 999px; background: #ffffff; font: inherit; font-size: 12px; color: #1d4ed8; cursor: pointer; }
.va-cite[aria-expanded="true"] { background: #eff6ff; }
.va-cite-card { margin: 8px 0 0; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-cite-row { display: flex; gap: 8px; font-size: 12px; }
.va-cite-key { flex: 0 0 96px; font-weight: 600; color: #475569; }
.va-cite-value { font-family: DejaVu Sans Mono, ui-monospace, monospace; overflow-wrap: anywhere; }
.va-cite-link { color: #1d4ed8; text-decoration: underline; overflow-wrap: anywhere; }
.va-claim-links { margin: 8px 0 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 8px; }
.va-claim-target { padding: 1px 8px; border: 1px dashed #cbd5e1; border-radius: 999px; background: #ffffff; font: inherit; font-size: 12px; color: #334155; cursor: pointer; }
.va-link-note { margin-left: 6px; font-size: 12px; color: #64748b; }
.va-falsifiers { margin-top: 10px; padding: 8px 12px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; }
.va-falsifier-list { margin: 0; padding-left: 18px; font-size: 13px; color: #713f12; }
.va-sources { margin-top: 40px; }
.va-source { margin-bottom: 10px; padding: 10px 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-source-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 14px; }
.va-source-id { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-source-ref { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; color: #334155; overflow-wrap: anywhere; }
.va-source-meta { margin: 4px 0 0; font-size: 12px; color: #64748b; }
@media (max-width: 640px) { .va-report { padding: 20px 14px 48px; } .va-report h1 { font-size: 24px; } }`;

export const CLAIM_VIEW_RUNTIME = `function vaCreate(tag, className, text) {
  var element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== null && text !== undefined) {
    element.textContent = text;
  }
  return element;
}
function vaIsHttpRef(ref) {
  return /^https?:\\/\\/\\S+$/i.test(ref);
}
function vaCitationLink(ref) {
  var anchor = vaCreate('a', 'va-cite-link', ref);
  anchor.href = ref;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}
function vaRefValue(ref, className) {
  var element = vaCreate('code', className);
  if (vaIsHttpRef(ref)) {
    element.appendChild(vaCitationLink(ref));
  } else {
    element.textContent = ref;
  }
  return element;
}
function vaBadge(text, modifier) {
  return vaCreate('span', 'va-badge ' + modifier, text);
}
function vaKindBadge(kind) {
  return vaCreate('span', 'va-badge va-kind va-kind-' + kind, kind);
}
function vaSection(id, titleText, parent) {
  var section = vaCreate('section', 'va-section');
  section.setAttribute('aria-labelledby', id);
  var title = vaCreate('h2', 'va-section-title', titleText);
  title.id = id;
  section.appendChild(title);
  parent.appendChild(section);
  return section;
}
function vaTargetButton(text, targetId) {
  var button = vaCreate('button', 'va-claim-target', text);
  button.type = 'button';
  button.addEventListener('click', function () {
    var element = document.getElementById('claim-' + targetId);
    if (element) {
      element.scrollIntoView({ block: 'start' });
    }
  });
  return button;
}
function vaRelationsOf(claims) {
  var relations = { inbound: {}, outbound: {} };
  claims.forEach(function (claim) {
    relations.outbound[claim.id] = relations.outbound[claim.id] || [];
    relations.inbound[claim.id] = relations.inbound[claim.id] || [];
    (claim.links || []).forEach(function (link) {
      relations.outbound[claim.id].push(link);
      relations.inbound[link.target] = relations.inbound[link.target] || [];
      relations.inbound[link.target].push({ rel: link.rel, from: claim.id, note: link.note });
    });
  });
  return relations;
}
function vaCount(relations, id, rel) {
  var out = (relations.outbound[id] || []).filter(function (link) { return link.rel === rel; }).length;
  var into = (relations.inbound[id] || []).filter(function (link) { return link.rel === rel; }).length;
  return out + into;
}
function vaCiteCard(source, entry) {
  var card = vaCreate('div', 'va-cite-card');
  card.hidden = true;
  var rows = [['source', source.id + ' (' + source.classification + ')']];
  if (source.title) {
    rows.push(['title', source.title]);
  }
  rows.push(['ref', source.ref, vaIsHttpRef(source.ref)]);
  var provenance = source.provenance || {};
  if (provenance.retrievedAt) {
    rows.push(['retrieved', provenance.retrievedAt]);
  }
  if (provenance.contentSha256) {
    rows.push(['digest', provenance.contentSha256]);
  }
  if (provenance.captureNote) {
    rows.push(['capture', provenance.captureNote]);
  }
  if (entry.quote) {
    rows.push(['quote', entry.quote]);
  }
  rows.forEach(function (row) {
    var line = vaCreate('div', 'va-cite-row');
    line.appendChild(vaCreate('span', 'va-cite-key', row[0]));
    line.appendChild(vaRefValue(row[1], 'va-cite-value'));
    card.appendChild(line);
  });
  return card;
}
function vaEvidenceList(evidence, sourcesById) {
  var list = vaCreate('ul', 'va-evidence');
  evidence.forEach(function (entry, index) {
    var item = vaCreate('li', 'va-evidence-item');
    item.appendChild(vaCreate('span', 'va-evidence-kind', entry.kind));
    item.appendChild(vaRefValue(entry.ref, 'va-evidence-ref'));
    if (entry.path) {
      item.appendChild(vaCreate('span', 'va-evidence-place', entry.line === undefined ? entry.path : entry.path + ':' + entry.line));
    }
    var source = entry.sourceId && sourcesById[entry.sourceId] ? sourcesById[entry.sourceId] : null;
    if (source) {
      var button = vaCreate('button', 'va-cite', '[' + (index + 1) + '] ' + source.id);
      button.type = 'button';
      button.setAttribute('aria-expanded', 'false');
      var card = vaCiteCard(source, entry);
      button.addEventListener('click', function () {
        var expanded = button.getAttribute('aria-expanded') === 'true';
        button.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        card.hidden = expanded;
      });
      item.appendChild(button);
      item.appendChild(card);
    } else if (entry.quote) {
      item.appendChild(vaCreate('blockquote', 'va-quote', entry.quote));
    }
    if (entry.detail) {
      item.appendChild(vaCreate('p', 'va-evidence-detail', entry.detail));
    }
    list.appendChild(item);
  });
  return list;
}
function vaClaimCard(claim, sourcesById, relations) {
  var card = vaCreate('article', 'va-claim');
  card.id = 'claim-' + claim.id;
  card.setAttribute('data-kind', claim.kind);
  card.setAttribute('data-status', claim.status);
  card.setAttribute('data-confidence', claim.confidence);
  var head = vaCreate('div', 'va-claim-head');
  head.appendChild(vaKindBadge(claim.kind));
  head.appendChild(vaBadge(claim.status, 'va-claim-status'));
  head.appendChild(vaCreate('span', 'va-confidence', 'confidence: ' + claim.confidence));
  card.appendChild(head);
  card.appendChild(vaCreate('p', 'va-claim-statement', claim.statement));
  var counts = ['evidence ' + claim.evidence.length];
  var supports = vaCount(relations, claim.id, 'supports');
  var contradicts = vaCount(relations, claim.id, 'contradicts');
  if (supports > 0) {
    counts.push('supports ' + supports);
  }
  if (contradicts > 0) {
    counts.push('contradicts ' + contradicts);
  }
  card.appendChild(vaCreate('p', 'va-claim-counts', counts.join(', ')));
  if (claim.basis) {
    card.appendChild(vaCreate('p', 'va-claim-basis', 'Basis: ' + claim.basis));
  }
  card.appendChild(vaEvidenceList(claim.evidence, sourcesById));
  var links = claim.links || [];
  if (links.length > 0) {
    var linkList = vaCreate('ul', 'va-claim-links');
    links.forEach(function (link) {
      var item = vaCreate('li', 'va-claim-link');
      item.appendChild(vaTargetButton(link.rel + ' ' + link.target, link.target));
      if (link.note) {
        item.appendChild(vaCreate('span', 'va-link-note', link.note));
      }
      linkList.appendChild(item);
    });
    card.appendChild(linkList);
  }
  var falsifiers = claim.falsifiers || [];
  if (falsifiers.length > 0) {
    var box = vaCreate('div', 'va-falsifiers');
    box.appendChild(vaCreate('h3', 'va-falsifiers-title', 'How this claim could be falsified'));
    var falsifierList = vaCreate('ul', 'va-falsifier-list');
    falsifiers.forEach(function (text) {
      falsifierList.appendChild(vaCreate('li', 'va-falsifier', text));
    });
    box.appendChild(falsifierList);
    card.appendChild(box);
  }
  return card;
}
function vaAddSelect(bar, labelText, values, allLabel, onSelect) {
  var wrapper = vaCreate('label', 'va-filter');
  wrapper.appendChild(vaCreate('span', 'va-filter-label', labelText));
  var select = vaCreate('select', 'va-filter-select');
  var allOption = vaCreate('option', 'va-filter-option', allLabel);
  allOption.value = 'all';
  select.appendChild(allOption);
  values.forEach(function (value) {
    var option = vaCreate('option', 'va-filter-option', value);
    option.value = value;
    select.appendChild(option);
  });
  select.addEventListener('change', function () {
    onSelect(select.value);
  });
  wrapper.appendChild(select);
  bar.appendChild(wrapper);
  return select;
}
function vaAddSearch(bar, placeholder, onInput) {
  var wrapper = vaCreate('label', 'va-filter va-filter-search');
  wrapper.appendChild(vaCreate('span', 'va-filter-label', 'Search'));
  var input = vaCreate('input', 'va-filter-input');
  input.type = 'search';
  input.placeholder = placeholder;
  input.addEventListener('input', function () {
    onInput(input.value);
  });
  wrapper.appendChild(input);
  bar.appendChild(wrapper);
  return input;
}
function vaPresentValues(items, field, order) {
  return order.filter(function (value) {
    return items.some(function (item) { return item[field] === value; });
  });
}
function vaFilterClaims(claims, cards, state, countElement, emptyElement, noun) {
  var shown = 0;
  claims.forEach(function (claim, index) {
    var query = state.query.trim().toLowerCase();
    var matches = (state.kind === 'all' || claim.kind === state.kind)
      && (state.status === 'all' || claim.status === state.status)
      && (state.confidence === 'all' || claim.confidence === state.confidence)
      && (query === ''
        || claim.statement.toLowerCase().indexOf(query) !== -1
        || claim.id.indexOf(query) !== -1);
    cards[index].hidden = !matches;
    if (matches) {
      shown += 1;
    }
  });
  countElement.textContent = shown + ' of ' + claims.length + ' ' + noun + ' shown.';
  emptyElement.hidden = shown !== 0;
}
function vaSourceList(sources) {
  var list = vaCreate('div', 'va-source-list');
  sources.forEach(function (source) {
    var card = vaCreate('div', 'va-source');
    var head = vaCreate('div', 'va-source-head');
    head.appendChild(vaKindBadge(source.kind));
    head.appendChild(vaBadge(source.classification, 'va-claim-status'));
    head.appendChild(vaCreate('span', 'va-source-id', source.id));
    card.appendChild(head);
    if (source.title) {
      card.appendChild(vaCreate('p', 'va-source-title', source.title));
    }
    var refElement = vaCreate('p', 'va-source-ref');
    if (vaIsHttpRef(source.ref)) {
      refElement.appendChild(vaCitationLink(source.ref));
    } else {
      refElement.textContent = source.ref;
    }
    card.appendChild(refElement);
    var provenance = source.provenance || {};
    var meta = [];
    if (provenance.retrievedAt) {
      meta.push('retrieved ' + provenance.retrievedAt);
    }
    if (provenance.contentSha256) {
      meta.push('digest ' + provenance.contentSha256);
    }
    if (provenance.captureNote) {
      meta.push('capture ' + provenance.captureNote);
    }
    if (meta.length > 0) {
      card.appendChild(vaCreate('p', 'va-source-meta', meta.join(', ')));
    }
    list.appendChild(card);
  });
  return list;
}`;

import { escapeHtmlText } from '../../domain/html';
import { createEngineeringReportRenderer } from '../engineering-report-html';
import {
  parseDependencyAuditPayload,
  type DependencyAuditPayload,
} from '../../domain/types/dependency-audit';

function lockfileTableHtml(payload: DependencyAuditPayload): string {
  const rows = payload.inventory.lockfiles.map((lockfile) =>
    [
      '<tr>',
      `<td><code>${escapeHtmlText(lockfile.path)}</code></td>`,
      `<td>${escapeHtmlText(lockfile.ecosystem)}</td>`,
      `<td>${lockfile.sha256 === undefined ? '' : `<code>${escapeHtmlText(lockfile.sha256)}</code>`}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<table class="va-table">',
    '<thead><tr><th scope="col">Lockfile</th><th scope="col">Ecosystem</th><th scope="col">sha256</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function vulnerabilitiesTableHtml(payload: DependencyAuditPayload): string {
  const vulnerabilities = payload.vulnerabilities ?? [];
  if (vulnerabilities.length === 0) {
    return '<p class="va-empty">No vulnerability advisories are recorded in this report.</p>';
  }
  const rows = vulnerabilities.map((vulnerability) =>
    [
      '<tr>',
      `<td><code>${escapeHtmlText(vulnerability.advisory_id)}</code></td>`,
      `<td>${escapeHtmlText(vulnerability.package)} <code>${escapeHtmlText(vulnerability.installed_version)}</code></td>`,
      `<td>${escapeHtmlText(vulnerability.severity)}</td>`,
      `<td>${escapeHtmlText(vulnerability.analysis_state)}</td>`,
      `<td>${escapeHtmlText(vulnerability.reachability)}</td>`,
      `<td>${vulnerability.fixed_in === undefined ? '' : escapeHtmlText(vulnerability.fixed_in)}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<table class="va-table">',
    '<thead><tr><th scope="col">Advisory</th><th scope="col">Package</th><th scope="col">Severity</th><th scope="col">Analysis state</th><th scope="col">Reachability</th><th scope="col">Fixed in</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function licensesTableHtml(payload: DependencyAuditPayload): string {
  const licenses = payload.licenses ?? [];
  if (licenses.length === 0) {
    return '';
  }
  const rows = licenses.map((license) =>
    [
      '<tr>',
      `<td>${escapeHtmlText(license.package)}</td>`,
      `<td>${escapeHtmlText(license.license)}</td>`,
      `<td>${escapeHtmlText(license.policy)}</td>`,
      `<td>${license.rationale === undefined ? '' : escapeHtmlText(license.rationale)}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<h3 class="va-subtitle">Licenses</h3>',
    '<table class="va-table">',
    '<thead><tr><th scope="col">Package</th><th scope="col">License</th><th scope="col">Policy</th><th scope="col">Rationale</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function supplyChainTableHtml(payload: DependencyAuditPayload): string {
  const checks = payload.supply_chain ?? [];
  if (checks.length === 0) {
    return '';
  }
  const rows = checks.map((check) =>
    [
      '<tr>',
      `<td>${escapeHtmlText(check.check)}</td>`,
      `<td>${escapeHtmlText(check.status)}</td>`,
      `<td>${escapeHtmlText(check.risk)}</td>`,
      `<td>${check.detail === undefined ? '' : escapeHtmlText(check.detail)}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<h3 class="va-subtitle">Supply chain checks</h3>',
    '<table class="va-table">',
    '<thead><tr><th scope="col">Check</th><th scope="col">Status</th><th scope="col">Risk</th><th scope="col">Detail</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function upgradePlanTableHtml(payload: DependencyAuditPayload): string {
  const upgrades = payload.upgrade_plan ?? [];
  if (upgrades.length === 0) {
    return '';
  }
  const rows = upgrades.map((upgrade) =>
    [
      '<tr>',
      `<td>${escapeHtmlText(upgrade.package)}</td>`,
      `<td><code>${escapeHtmlText(upgrade.from)}</code> → <code>${escapeHtmlText(upgrade.to)}</code></td>`,
      `<td>${escapeHtmlText(upgrade.rationale)}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<h3 class="va-subtitle">Upgrade plan</h3>',
    '<table class="va-table">',
    '<thead><tr><th scope="col">Package</th><th scope="col">Version</th><th scope="col">Rationale</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function renderDependencyView(payload: DependencyAuditPayload): string {
  const counts = Object.entries(payload.inventory.counts)
    .map(([ecosystem, count]) => `${ecosystem} ${count}`)
    .join(' · ');
  return [
    '<h2 class="va-panel-title">Inventory</h2>',
    `<p class="va-note">Components: ${escapeHtmlText(counts)}</p>`,
    lockfileTableHtml(payload),
    '<h3 class="va-subtitle">Vulnerability advisories</h3>',
    vulnerabilitiesTableHtml(payload),
    licensesTableHtml(payload),
    supplyChainTableHtml(payload),
    upgradePlanTableHtml(payload),
  ].join('');
}

function renderDependencyOverview(payload: DependencyAuditPayload): string {
  return [
    `<p class="va-note">Lockfiles: ${payload.inventory.lockfiles.map((lockfile) => lockfile.path).join(', ')}</p>`,
    `<p class="va-note">Vulnerability advisories: ${(payload.vulnerabilities ?? []).length} · licenses reviewed: ${(payload.licenses ?? []).length} · supply chain checks: ${(payload.supply_chain ?? []).length}</p>`,
  ].join('');
}

export const dependencyAuditHtmlRenderer =
  createEngineeringReportRenderer<DependencyAuditPayload>({
    typeId: 'dependency-audit',
    kindLabel: 'Dependency audit',
    parse: parseDependencyAuditPayload,
    findings: (payload) => payload.findings,
    view: {
      tabLabel: 'Inventory',
      render: renderDependencyView,
      overview: renderDependencyOverview,
    },
  });

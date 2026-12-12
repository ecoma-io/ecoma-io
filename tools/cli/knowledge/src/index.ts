import { execFileSync } from 'node:child_process';
import { defineCommand } from 'citty';
import {
  analyzeImpact,
  buildGraph,
  validateGraphSemantics,
  type ArtifactRelation,
  type KnowledgeArtifact,
} from '@workspace/knowledge-model';
import {
  checkAllEvidence,
  evidenceFile,
  recordEvidence,
  checkEvidence,
  type EvidenceRecord,
} from './evidence.ts';
import {
  adoptBaseline,
  adoptedBaselineName,
  adoptionStatus,
  baselineFile,
  baselineSummary,
  createBaseline,
  latestBaselineName,
  verifyBaseline,
} from './baseline.ts';
import {
  linkRelation,
  linkSource,
  proposeArtifact,
  proposeFromScan,
  reconcile,
} from './proposals.ts';
import {
  loadManifests,
  ratificationFile,
  ratifyManifest,
  ratifiedArtifactIds,
  verifyManifests,
} from './governance.ts';
import { scanSemanticIds } from './scan.ts';
import { shouldFailImpact } from './impact.ts';
import { checkSupersession, loadSupersessionChanges } from './supersession.ts';
import {
  graphSummary,
  loadCanonical,
  loadProposals,
  locateArtifact,
  resolveRoot,
} from './workspace.ts';

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function findArtifact(root: string, id: string) {
  const canonical = loadCanonical(root);
  const artifact = canonical.artifacts.find((candidate) => candidate.id === id);
  const file = canonical.files.get(id);
  if (artifact === undefined || file === undefined) {
    throw new Error(`Artifact "${id}" does not exist in know/artifacts.`);
  }
  return { artifact, file, canonical };
}

const rootArg = {
  root: {
    type: 'string' as const,
    description: 'Workspace root',
    default: '.',
  },
};

const validate = defineCommand({
  meta: {
    name: 'validate',
    description: 'Validate canonical artifacts and proposals',
  },
  args: rootArg,
  run({ args }) {
    const root = resolveRoot(args.root);
    const canonical = loadCanonical(root);
    const proposals = loadProposals(root);
    const manifests = loadManifests(
      root,
      new Set([...canonical.files.keys(), ...proposals.files.keys()]),
    );
    const graph = buildGraph(canonical.artifacts);
    const findings = [
      ...canonical.findings,
      ...proposals.findings,
      ...manifests.findings,
      ...graph.unresolved.map((relation) => ({
        file: relation.from,
        path: 'relations',
        message: `Unresolved relation "${relation.type}" to "${relation.target}".`,
      })),
      ...graph.duplicateIds.map((id) => ({
        file: id,
        path: 'id',
        message: `Duplicate canonical artifact id "${id}".`,
      })),
      ...validateGraphSemantics(graph).map((finding) => ({
        file: finding.artifactId,
        path: finding.path,
        message: finding.message,
      })),
    ];
    print({
      canonical: canonical.artifacts.length,
      proposals: proposals.artifacts.length,
      manifests: manifests.manifests.length,
      findings,
    });
    if (findings.length > 0) {
      process.exitCode = 1;
    }
  },
});

const graph = defineCommand({
  meta: { name: 'graph', description: 'Print the semantic knowledge graph' },
  args: rootArg,
  run({ args }) {
    const canonical = loadCanonical(resolveRoot(args.root));
    const summary = graphSummary(canonical);
    print(summary);
    if (
      canonical.findings.length > 0 ||
      summary.unresolved.length > 0 ||
      summary.duplicates.length > 0
    ) {
      process.exitCode = 1;
    }
  },
});

const inspect = defineCommand({
  meta: { name: 'inspect', description: 'Print one artifact' },
  args: { ...rootArg, id: { type: 'positional', required: true } },
  run({ args }) {
    const located = locateArtifact(resolveRoot(args.root), args.id);
    if (located === undefined) {
      throw new Error(`Artifact "${args.id}" was not found.`);
    }
    print(located);
  },
});

const propose = defineCommand({
  meta: {
    name: 'propose',
    description:
      'Validate a draft artifact and write it as an authored proposal',
  },
  args: {
    ...rootArg,
    file: { type: 'string', required: true },
    author: { type: 'string', default: 'agent' },
    engagement: { type: 'string', default: 'shared' },
  },
  run({ args }) {
    const output = proposeArtifact(
      resolveRoot(args.root),
      args.file,
      args.author,
      new Date(),
      args.engagement,
    );
    print({ proposal: output });
  },
});

const link = defineCommand({
  meta: {
    name: 'link',
    description: 'Propose a source mapping for an artifact',
  },
  args: {
    ...rootArg,
    id: { type: 'positional', required: true },
    path: { type: 'string', required: true },
    symbol: { type: 'string', required: true },
    role: { type: 'string', default: 'implementation' },
    engagement: { type: 'string', default: 'shared' },
  },
  run({ args }) {
    const file = linkSource(
      resolveRoot(args.root),
      args.id,
      {
        role: args.role,
        path: args.path,
        symbol: args.symbol,
      },
      new Date(),
      args.engagement,
    );
    print({ proposal: file });
  },
});

const linkRelationCommand = defineCommand({
  meta: {
    name: 'link-relation',
    description: 'Propose adding a relation to an existing artifact',
  },
  args: {
    ...rootArg,
    id: { type: 'positional', required: true },
    type: { type: 'string', default: 'upstream-of' },
    target: { type: 'string', required: true },
    via: { type: 'string' },
    engagement: { type: 'string', default: 'shared' },
  },
  run({ args }) {
    const file = linkRelation(
      resolveRoot(args.root),
      args.id,
      {
        type: args.type as ArtifactRelation['type'],
        target: args.target,
        ...(args.via === undefined
          ? {}
          : { via: args.via as ArtifactRelation['via'] }),
      },
      new Date(),
      args.engagement,
    );
    print({ proposal: file });
  },
});

const scan = defineCommand({
  meta: {
    name: 'scan',
    description: 'Scan declared semantic ids and optionally propose artifacts',
  },
  args: {
    ...rootArg,
    propose: { type: 'boolean', default: false },
    engagement: { type: 'string', default: 'shared' },
  },
  run({ args }) {
    const root = resolveRoot(args.root);
    const scanned = scanSemanticIds(root);
    print({
      scanned,
      proposals: args.propose
        ? proposeFromScan(root, new Date(), args.engagement)
        : null,
    });
  },
});

const impact = defineCommand({
  meta: {
    name: 'impact',
    description: 'Compute default-deny impact from files, artifact or diff',
  },
  args: {
    ...rootArg,
    artifact: { type: 'string' },
    files: { type: 'string' },
    diff: { type: 'string' },
    'fail-on-impact': { type: 'boolean', default: false },
    'review-scoped': { type: 'boolean', default: false },
  },
  run({ args }) {
    const root = resolveRoot(args.root);
    const changed: string[] = [];
    if (args.files !== undefined) {
      changed.push(
        ...args.files
          .split(',')
          .map((file) => file.trim())
          .filter((file) => file.length > 0),
      );
    }
    if (args.diff !== undefined) {
      const revision = args.diff.trim().length > 0 ? args.diff : 'HEAD';
      const changedFiles = execFileSync(
        'git',
        ['diff', '--name-only', revision],
        { cwd: root, encoding: 'utf8' },
      );
      const untracked = execFileSync(
        'git',
        ['ls-files', '--others', '--exclude-standard'],
        { cwd: root, encoding: 'utf8' },
      );
      changed.push(
        ...[...changedFiles.split('\n'), ...untracked.split('\n')].filter(
          (line) => line.length > 0,
        ),
      );
    }
    const canonical = loadCanonical(root);
    if (args.artifact !== undefined) {
      const artifact = canonical.artifacts.find(
        (candidate) => candidate.id === args.artifact,
      );
      if (artifact === undefined) {
        throw new Error(`Artifact "${args.artifact}" does not exist.`);
      }
      changed.push(...artifact.sourceMappings.map((mapping) => mapping.path));
    }
    if (changed.length === 0) {
      throw new Error('Provide --artifact, --files or --diff.');
    }
    const report = analyzeImpact(buildGraph(canonical.artifacts), [
      ...new Set(changed),
    ]);
    const ownedIds = args['review-scoped']
      ? ratifiedArtifactIds(root)
      : undefined;
    const reverifiedIds = new Set<string>();
    if (args['review-scoped']) {
      for (const id of report.mustReverify) {
        const artifact = canonical.artifacts.find(
          (candidate) => candidate.id === id,
        );
        const artifactFile = canonical.files.get(id);
        if (
          artifact !== undefined &&
          artifactFile !== undefined &&
          checkEvidence(root, artifact, artifactFile).fresh
        ) {
          reverifiedIds.add(id);
        }
      }
    }
    print(report);
    if (
      shouldFailImpact(report, {
        failOnImpact: args['fail-on-impact'],
        reviewScoped: args['review-scoped'],
        ownedIds,
        reverifiedIds,
      })
    ) {
      process.exitCode = 1;
    }
  },
});

const evidenceRecord = defineCommand({
  meta: {
    name: 'record',
    description: 'Run a verification runner and record its evidence',
  },
  args: { ...rootArg, id: { type: 'positional', required: true } },
  run({ args }) {
    const root = resolveRoot(args.root);
    const { artifact, file } = findArtifact(root, args.id);
    const record: EvidenceRecord = recordEvidence(root, artifact, file);
    print({ evidence: evidenceFile(root, artifact.id), record });
  },
});

const evidenceCheck = defineCommand({
  meta: {
    name: 'check',
    description: 'Fail closed when evidence is missing, stale or tampered',
  },
  args: {
    ...rootArg,
    id: { type: 'positional', required: false },
    all: { type: 'boolean', default: false },
  },
  run({ args }) {
    const root = resolveRoot(args.root);
    if (args.all) {
      const audit = checkAllEvidence(root);
      print(audit);
      if (!audit.fresh) {
        process.exitCode = 1;
      }
      return;
    }
    if (args.id === undefined) {
      throw new Error('Provide an artifact id or --all.');
    }
    const { artifact, file } = findArtifact(root, args.id);
    const check = checkEvidence(root, artifact, file);
    print(check);
    if (!check.fresh) {
      process.exitCode = 1;
    }
  },
});

const evidence = defineCommand({
  meta: {
    name: 'evidence',
    description: 'Record and check verification evidence',
  },
  subCommands: { record: evidenceRecord, check: evidenceCheck },
});

const baselineCreate = defineCommand({
  meta: { name: 'create', description: 'Create an immutable baseline' },
  args: {
    ...rootArg,
    name: { type: 'positional', required: true },
    by: { type: 'string', default: 'agent' },
  },
  run({ args }) {
    const root = resolveRoot(args.root);
    const baseline = createBaseline(root, args.name, new Date(), args.by);
    print({ baseline: baselineFile(root, args.name), record: baseline });
  },
});

const baselineVerify = defineCommand({
  meta: { name: 'verify', description: 'Verify drift against a baseline' },
  args: {
    ...rootArg,
    name: { type: 'positional', required: false },
    latest: { type: 'boolean', default: false },
    adopted: { type: 'boolean', default: false },
  },
  run({ args }) {
    const root = resolveRoot(args.root);
    const name = args.adopted
      ? adoptedBaselineName(root)
      : args.latest
        ? latestBaselineName(root)
        : args.name;
    if (name === undefined) {
      throw new Error(
        args.adopted
          ? 'No baseline has been adopted in know/adoption.yaml.'
          : 'Provide a baseline name or --latest.',
      );
    }
    const verification = verifyBaseline(root, name);
    print({ name, ...verification });
    if (!verification.ok) {
      process.exitCode = 1;
    }
  },
});

const baselineAdopt = defineCommand({
  meta: {
    name: 'adopt',
    description: 'Adopt a verified baseline as the active reference',
  },
  args: {
    ...rootArg,
    name: { type: 'positional', required: true },
    by: { type: 'string', required: true },
  },
  run({ args }) {
    const record = adoptBaseline(resolveRoot(args.root), args.name, args.by);
    print({ adoption: record });
  },
});

const baselineStatus = defineCommand({
  meta: { name: 'status', description: 'Show adopted and latest baselines' },
  args: rootArg,
  run({ args }) {
    print(adoptionStatus(resolveRoot(args.root)));
  },
});

const baseline = defineCommand({
  meta: { name: 'baseline', description: 'Create and verify baselines' },
  subCommands: {
    create: baselineCreate,
    verify: baselineVerify,
    adopt: baselineAdopt,
    status: baselineStatus,
  },
});

const reconcileCommand = defineCommand({
  meta: {
    name: 'reconcile',
    description: 'Propose corrections for code drift without editing artifacts',
  },
  args: {
    ...rootArg,
    engagement: { type: 'string', default: 'shared' },
  },
  run({ args }) {
    print(reconcile(resolveRoot(args.root), new Date(), args.engagement));
  },
});

const governanceRatify = defineCommand({
  meta: {
    name: 'ratify',
    description: 'Record a ratified named set of artifact ids as a manifest',
  },
  args: {
    ...rootArg,
    name: { type: 'positional', required: true },
    ids: { type: 'string', required: true },
    checkpoint: { type: 'string', required: true },
    engagement: { type: 'string', default: 'shared' },
    by: { type: 'string', required: true },
    note: { type: 'string' },
  },
  run({ args }) {
    const root = resolveRoot(args.root);
    const ids = args.ids
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0);
    const record = ratifyManifest(root, {
      name: args.name,
      engagement: args.engagement,
      checkpoint: args.checkpoint,
      artifactIds: ids,
      approvedBy: args.by,
      note: args.note,
    });
    print({ manifest: ratificationFile(root, record.name), record });
  },
});

const governanceVerify = defineCommand({
  meta: {
    name: 'verify',
    description: 'Validate every ratified manifest fail-closed',
  },
  args: rootArg,
  run({ args }) {
    const audit = verifyManifests(resolveRoot(args.root));
    print(audit);
    if (!audit.ok) {
      process.exitCode = 1;
    }
  },
});

const governance = defineCommand({
  meta: {
    name: 'governance',
    description: 'Ratify named artifact sets and verify manifests',
  },
  subCommands: { ratify: governanceRatify, verify: governanceVerify },
});

const source = defineCommand({
  meta: { name: 'source', description: 'Source scanning commands' },
  subCommands: { scan },
});

const supersession = defineCommand({
  meta: {
    name: 'supersession',
    description:
      'Flag in-place rewrites of canonical knowledge outside the supersession flow',
  },
  args: { ...rootArg, diff: { type: 'string' } },
  run({ args }) {
    const root = resolveRoot(args.root);
    const revision =
      args.diff !== undefined && args.diff.trim().length > 0
        ? args.diff
        : 'HEAD';
    const changes = loadSupersessionChanges(root, revision);
    const findings = changes
      .map((change) => checkSupersession(change))
      .filter((finding) => finding !== undefined);
    print({ files: changes.length, findings });
    if (findings.length > 0) {
      process.exitCode = 1;
    }
  },
});

export const app = defineCommand({
  meta: {
    name: 'know',
    description: 'Ecoma knowledge engine CLI',
  },
  subCommands: {
    validate,
    graph,
    inspect,
    propose,
    link,
    'link-relation': linkRelationCommand,
    source,
    impact,
    evidence,
    baseline,
    governance,
    supersession,
    reconcile: reconcileCommand,
    summary: defineCommand({
      meta: { name: 'summary', description: 'Baseline and graph summary' },
      args: { ...rootArg, name: { type: 'positional', required: true } },
      run({ args }) {
        print(baselineSummary(resolveRoot(args.root), args.name));
      },
    }),
  },
});

export type { KnowledgeArtifact };

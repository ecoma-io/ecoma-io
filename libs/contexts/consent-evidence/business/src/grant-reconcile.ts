export interface ConsentGrantProbe {
  readonly sourceGrantId: string;
  readonly subjectId: string;
}

export function missingArtifacts(
  grants: readonly ConsentGrantProbe[],
  backedSourceGrantIds: ReadonlySet<string>,
): ConsentGrantProbe[] {
  return grants.filter(
    (grant) => !backedSourceGrantIds.has(grant.sourceGrantId),
  );
}

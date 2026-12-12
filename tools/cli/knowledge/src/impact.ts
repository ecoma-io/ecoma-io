import type { ImpactReport } from '@workspace/knowledge-model';

export interface ImpactGateOptions {
  readonly failOnImpact: boolean;
  readonly reviewScoped: boolean;
  readonly ownedIds?: ReadonlySet<string>;
  readonly reverifiedIds?: ReadonlySet<string>;
}

export function shouldFailImpact(
  report: ImpactReport,
  options: ImpactGateOptions,
): boolean {
  if (options.failOnImpact) {
    return (
      report.unknown.length > 0 ||
      report.mustReview.length > 0 ||
      report.mustReverify.length > 0
    );
  }
  if (options.reviewScoped) {
    const owned = options.ownedIds ?? new Set<string>();
    const reverified = options.reverifiedIds ?? new Set<string>();
    return (
      report.mustReview.some((id) => !owned.has(id)) ||
      report.mustReverify.some((id) => !reverified.has(id))
    );
  }
  return false;
}

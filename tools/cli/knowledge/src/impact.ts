import type { ImpactReport } from '@workspace/knowledge-model';

export interface ImpactGateOptions {
  readonly failOnImpact: boolean;
  readonly reviewScoped: boolean;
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
    return report.mustReview.length > 0 || report.mustReverify.length > 0;
  }
  return false;
}

import type { CodebaseMapPayload } from '../domain/types/codebase-map';
import type { StoryboardTemplateId } from '../domain/types/video';

export interface TitleSceneData {
  readonly kicker?: string;
  readonly title: string;
  readonly subtitle?: string;
}

export interface SectionSceneData {
  readonly label: string;
  readonly index?: number;
  readonly total?: number;
}

export interface CodeStep {
  readonly lines: readonly string[];
  readonly highlight?: readonly number[];
  readonly caption?: string;
}

export interface CodeStepsSceneData {
  readonly file: string;
  readonly language?: string;
  readonly steps: readonly CodeStep[];
}

export interface DiffHunk {
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly highlight?: readonly number[];
}

export interface DiffWalkSceneData {
  readonly file: string;
  readonly language?: string;
  readonly hunks: readonly DiffHunk[];
}

export type TerminalLineKind = 'cmd' | 'out' | 'ok' | 'err';

export interface TerminalLine {
  readonly text: string;
  readonly kind: TerminalLineKind;
}

export interface TerminalSceneData {
  readonly prompt?: string;
  readonly lines: readonly TerminalLine[];
}

export interface DiagramSceneData {
  readonly payload: CodebaseMapPayload;
  readonly focus?: readonly string[];
}

export interface ChartSeries {
  readonly label: string;
  readonly value: number;
}

export interface ChartSceneData {
  readonly title?: string;
  readonly kind: 'bar' | 'line' | 'stat';
  readonly series: readonly ChartSeries[];
  readonly unit?: string;
  readonly emphasis?: number;
}

export interface EndCardSceneData {
  readonly title: string;
  readonly lines?: readonly string[];
  readonly url?: string;
}

export interface DiagramNodeGeometry {
  readonly id: string;
  readonly label: string;
  readonly kind: string;
  readonly group: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DiagramEdgeGeometry {
  readonly from: string;
  readonly to: string;
  readonly variant?: string;
}

export interface DiagramBoundaryGeometry {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DiagramGeometry {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly DiagramNodeGeometry[];
  readonly edges: readonly DiagramEdgeGeometry[];
  readonly boundaries: readonly DiagramBoundaryGeometry[];
}

export interface SceneSpec {
  readonly id: string;
  readonly template: StoryboardTemplateId;
  readonly duration: number;
  readonly width: number;
  readonly height: number;
  readonly data: Record<string, unknown>;
  readonly geometry?: DiagramGeometry;
}

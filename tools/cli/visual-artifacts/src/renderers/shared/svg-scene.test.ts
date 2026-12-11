import { describe, expect, it } from 'vitest';

import {
  placeNode,
  renderSceneDrawer,
  renderSceneToolbar,
  renderSvgScene,
  renderViewSection,
  type SceneNode,
  type SceneSpec,
} from './svg-scene';

const NODES: SceneNode[] = [
  placeNode(
    {
      id: 'a',
      label: 'Alpha',
      kind: 'core',
      description: 'First element',
      meta: [['Owner', 'platform team']],
    },
    { x: 0, y: 0, width: 120, height: 40 },
  ),
  placeNode(
    { id: 'b', label: 'Beta', kind: 'generic' },
    { x: 200, y: 60, width: 120, height: 40 },
  ),
];

const SCENE: SceneSpec = {
  id: 'scene-1',
  ariaLabel: 'Test scene',
  nodes: NODES,
  edges: [
    { from: 'a', to: 'b', label: 'link', variant: 'emphasis' },
    { from: 'a', to: 'boundary-1' },
  ],
  boundaries: [
    {
      id: 'boundary-1',
      label: 'Zone',
      x: 190,
      y: 50,
      width: 160,
      height: 80,
    },
  ],
};

describe('svg scene rendering', () => {
  it('produces identical markup for the same scene', () => {
    expect(renderSvgScene(SCENE)).toBe(renderSvgScene(SCENE));
  });

  it('scopes arrow markers to the scene id', () => {
    const html = renderSvgScene(SCENE);
    expect(html).toContain('id="va-arrow-scene-1"');
    expect(html).toContain('id="va-arrow-emphasis-scene-1"');
    expect(renderSvgScene({ ...SCENE, id: 'scene-2' })).toContain(
      'id="va-arrow-scene-2"',
    );
  });

  it('renders an edge whose endpoint is a boundary', () => {
    expect(renderSvgScene(SCENE)).toContain('data-to="boundary-1"');
  });

  it('skips edges to endpoints that are not part of the scene', () => {
    const html = renderSvgScene({
      ...SCENE,
      edges: [{ from: 'a', to: 'ghost' }],
    });
    expect(html).not.toContain('data-to="ghost"');
    expect(html).toContain('<g class="va-edges"></g>');
  });

  it('carries node data attributes for runtime interaction', () => {
    const html = renderSvgScene(SCENE);
    expect(html).toContain('data-node-id="a"');
    expect(html).toContain('data-label="Alpha"');
    expect(html).toContain('data-kind="core"');
    expect(html).toContain('data-description="First element"');
    expect(html).toContain(
      'data-meta="[[&quot;Owner&quot;,&quot;platform team&quot;]]"',
    );
    expect(html).toContain('aria-label="Alpha, core"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="button"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="va-drawer"');
  });

  it('emits focus and selection ring rects for every node', () => {
    const html = renderSvgScene(SCENE);
    expect(html).toContain(
      '<rect class="va-node-ring" x="-3" y="-3" width="126" height="46" rx="10"></rect>',
    );
    expect(html).toContain(
      '<rect class="va-node-ring-outer" x="-5.5" y="-5.5" width="131" height="51" rx="12"></rect>',
    );
  });
});

describe('scene view sections', () => {
  it('renders a heading, zoom controls and a viewport scoped to the scene', () => {
    const html = renderViewSection({ scene: SCENE, title: 'Landscape' });
    expect(html).toContain('<h2>Landscape</h2>');
    expect(html).toContain('data-zoom="scene-1"');
    expect(html).toContain('data-scene="scene-1"');
    expect(html).toContain('aria-label="Fit graph to view"');
  });

  it('renders the empty state instead of a viewport when there are no nodes', () => {
    const html = renderViewSection({
      scene: { ...SCENE, nodes: [] },
      title: 'Empty',
    });
    expect(html).toContain('No elements to display.');
    expect(html).not.toContain('data-scene=');
  });
});

describe('scene toolbar', () => {
  it('renders a checked kind toggle per legend kind', () => {
    const html = renderSceneToolbar({
      entityNoun: 'elements',
      searchPlaceholder: 'Search elements (press /)',
      kinds: [
        { kind: 'core', label: 'Core domain' },
        { kind: 'generic', label: 'Generic domain' },
      ],
    });
    expect(html).toContain('data-kind-toggle="core"');
    expect(html).toContain('aria-label="Show kind core"');
    expect(html).toContain('checked');
    expect(html).toContain('Core domain');
  });

  it('renders variant lines and the boundary hint when provided', () => {
    const html = renderSceneToolbar({
      entityNoun: 'elements',
      searchPlaceholder: 'Search',
      kinds: [],
      variants: [{ variant: 'emphasis', label: 'emphasis = primary path' }],
      boundaryLabel: 'boundary = owning system',
    });
    expect(html).toContain('va-legend-line-emphasis');
    expect(html).toContain('emphasis = primary path');
    expect(html).toContain('va-legend-boundary');
    expect(html).toContain('boundary = owning system');
  });

  it('renders a live element count', () => {
    const html = renderSceneToolbar({
      entityNoun: 'elements',
      searchPlaceholder: 'Search',
      kinds: [],
    });
    expect(html).toContain('id="va-count"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
  });
});

describe('scene drawer', () => {
  it('renders a hidden drawer with labelled fields and a close control', () => {
    const html = renderSceneDrawer();
    expect(html).toContain('id="va-drawer"');
    expect(html).toContain('aria-labelledby="va-drawer-title"');
    expect(html).toContain('data-drawer-field="description"');
    expect(html).toContain('data-drawer-field="meta"');
    expect(html).toContain('aria-label="Close details"');
    expect(html).toContain('hidden');
  });
});

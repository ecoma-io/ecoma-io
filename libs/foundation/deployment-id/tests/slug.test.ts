import { describe, expect, it } from 'vitest';

import { deploymentSlug, fnv1a32 } from '../index';

describe('deployment slug', () => {
  it('hashes deterministically with fnv-1a 32', () => {
    expect(fnv1a32('local_abc')).toBe(fnv1a32('local_abc'));
    expect(fnv1a32('local_abc')).not.toBe(fnv1a32('local_abd'));
  });

  it('renders a fixed-length hex slug for container naming', () => {
    const slug = deploymentSlug(
      'local_L2hvbWUvam9obml0dm4vb3Jrc3BhY2VzL2Vjb21hLWlvL3By',
    );

    expect(slug).toMatch(/^[0-9a-f]{8}$/u);
    expect(deploymentSlug('local_x', 4)).toMatch(/^[0-9a-f]{4}$/u);
  });
});

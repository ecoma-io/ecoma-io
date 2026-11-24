import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { ECOMA_LOGO_HORIZONTAL_SVG_URL, EcomaLogo } from './lib';

describe('public surface', () => {
  it('exports the component and its asset URL from the single public entry', () => {
    expect(surface.EcomaLogo).toBe(EcomaLogo);
    expect(surface.ECOMA_LOGO_HORIZONTAL_SVG_URL).toBe(
      ECOMA_LOGO_HORIZONTAL_SVG_URL,
    );
  });
});

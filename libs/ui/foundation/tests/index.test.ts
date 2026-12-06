import * as foundation from '../src/index';

describe('public API surface', () => {
  it('exports exactly the foundation contracts', () => {
    expect(Object.keys(foundation).sort()).toEqual([
      'brandTokenNames',
      'compositeOver',
      'contrastRatio',
      'darkThemeClassName',
      'lightThemeClassName',
      'motionDurationNames',
      'motionEaseNames',
      'motionPresetNames',
      'parseCssColor',
      'playSound',
      'relativeLuminance',
      'resolveTextDirection',
      'semanticTokenNames',
      'setSoundEnabled',
      'setSoundVolume',
      'soundPresetNames',
    ]);
  });
});

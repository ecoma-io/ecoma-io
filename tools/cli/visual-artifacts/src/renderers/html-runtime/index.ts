import { CHIPS_RUNTIME_JS } from './chips';
import { DOM_RUNTIME_JS } from './dom';
import { DRAWER_RUNTIME_JS } from './drawer';
import { KEYNAV_RUNTIME_JS } from './keynav';
import { TABLE_RUNTIME_JS } from './table';

export const RUNTIME_LIBRARY_JS = [
  'var VA = {};',
  DOM_RUNTIME_JS,
  CHIPS_RUNTIME_JS,
  DRAWER_RUNTIME_JS,
  TABLE_RUNTIME_JS,
  KEYNAV_RUNTIME_JS,
].join('\n');

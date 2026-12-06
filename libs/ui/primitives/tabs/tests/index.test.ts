import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  tabsContentVariants,
  tabsListVariants,
  tabsTriggerVariants,
} from '../src/lib';

describe('public surface', () => {
  it('exports the components and their variants from the single public entry', () => {
    expect(surface.Tabs).toBe(Tabs);
    expect(surface.TabsList).toBe(TabsList);
    expect(surface.TabsTrigger).toBe(TabsTrigger);
    expect(surface.TabsContent).toBe(TabsContent);
    expect(surface.tabsListVariants).toBe(tabsListVariants);
    expect(surface.tabsTriggerVariants).toBe(tabsTriggerVariants);
    expect(surface.tabsContentVariants).toBe(tabsContentVariants);
  });
});

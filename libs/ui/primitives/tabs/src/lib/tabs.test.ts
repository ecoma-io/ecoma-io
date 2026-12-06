import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, nextTick, ref } from 'vue';

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  tabsContentVariants,
  tabsListVariants,
  tabsTriggerVariants,
} from './index';

// Fixture chuẩn: 3 tab, tab cuối disabled.
// Lưu ý DOM của reka TabsContent: TẤT CẢ panel đều render (force-mount),
// panel inactive mang hidden + slot rỗng, chỉ panel active có nội dung.
const TabsFixture = defineComponent({
  components: { Tabs, TabsList, TabsTrigger, TabsContent },
  setup() {
    const active = ref('notifications');
    return { active };
  },
  template: `
    <div>
      <Tabs v-model="active" id="settings-tabs">
        <TabsList aria-label="Settings sections">
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          <TabsTrigger value="billing" disabled>Billing</TabsTrigger>
        </TabsList>
        <TabsContent value="account">Account panel</TabsContent>
        <TabsContent value="notifications">Notifications panel</TabsContent>
        <TabsContent value="billing">Billing panel</TabsContent>
      </Tabs>
    </div>
  `,
});

function findTrigger(wrapper: ReturnType<typeof mount>, name: string) {
  return wrapper
    .findAll('[role="tab"]')
    .find((trigger) => trigger.text() === name);
}

describe('Tabs composition', () => {
  it('renders tablist/tab/tabpanel roles with aria wiring', async () => {
    const wrapper = mount(TabsFixture);
    // reka đăng ký content id qua effect sau mount, aria-controls chỉ xuất
    // hiện trên trigger sau khi flush hai nextTick.
    await nextTick();
    await nextTick();

    const list = wrapper.find('[role="tablist"]');
    expect(list.exists()).toBe(true);
    expect(list.attributes('aria-label')).toBe('Settings sections');

    const triggers = wrapper.findAll('[role="tab"]');
    expect(triggers).toHaveLength(3);

    expect(
      findTrigger(wrapper, 'Notifications')?.attributes('aria-selected'),
    ).toBe('true');
    expect(findTrigger(wrapper, 'Account')?.attributes('aria-selected')).toBe(
      'false',
    );

    const activeTrigger = findTrigger(wrapper, 'Notifications');
    expect(activeTrigger?.attributes('aria-controls')).toBeTruthy();
    expect(
      findTrigger(wrapper, 'Account')?.attributes('aria-controls'),
    ).toBeTruthy();

    // reka force-mount: cả 3 panel div đều trong DOM; panel active không
    // hidden và chứa nội dung, panel inactive hidden + slot rỗng.
    const panels = wrapper.findAll('[role="tabpanel"]');
    expect(panels).toHaveLength(3);
    const activePanel = panels.find(
      (p) => p.attributes('hidden') === undefined,
    );
    expect(activePanel?.text()).toContain('Notifications panel');
    expect(activePanel?.attributes('aria-labelledby')).toBe(
      activeTrigger?.attributes('id'),
    );
    const inactivePanels = panels.filter(
      (p) => p.attributes('hidden') !== undefined,
    );
    expect(inactivePanels).toHaveLength(2);
    for (const panel of inactivePanels) {
      expect(panel.text()).toBe('');
    }
  });

  it('switches active tab on click and syncs v-model', async () => {
    const wrapper = mount(TabsFixture);

    // reka kích hoạt tab trên mousedown (button trái) chứ không phải click.
    await findTrigger(wrapper, 'Account')?.trigger('mousedown', { button: 0 });

    expect(findTrigger(wrapper, 'Account')?.attributes('aria-selected')).toBe(
      'true',
    );
    expect(
      findTrigger(wrapper, 'Notifications')?.attributes('aria-selected'),
    ).toBe('false');
    expect((wrapper.vm as unknown as { active: string }).active).toBe(
      'account',
    );

    const panels = wrapper.findAll('[role="tabpanel"]');
    const activePanel = panels.find(
      (p) => p.attributes('hidden') === undefined,
    );
    expect(activePanel?.text()).toContain('Account panel');
    expect(
      panels.filter((p) => p.attributes('hidden') !== undefined),
    ).toHaveLength(2);
  });

  it('marks the active trigger and content with data-state', async () => {
    const wrapper = mount(TabsFixture);

    expect(
      findTrigger(wrapper, 'Notifications')?.attributes('data-state'),
    ).toBe('active');
    expect(findTrigger(wrapper, 'Account')?.attributes('data-state')).toBe(
      'inactive',
    );

    await findTrigger(wrapper, 'Account')?.trigger('mousedown', { button: 0 });
    expect(findTrigger(wrapper, 'Account')?.attributes('data-state')).toBe(
      'active',
    );

    const panels = wrapper.findAll('[role="tabpanel"]');
    expect(
      panels
        .find((p) => p.attributes('hidden') === undefined)
        ?.attributes('data-state'),
    ).toBe('active');
    expect(
      panels.filter((p) => p.attributes('data-state') === 'inactive'),
    ).toHaveLength(2);
  });

  it('does not activate a disabled trigger on click', async () => {
    const wrapper = mount(TabsFixture);
    const billing = findTrigger(wrapper, 'Billing');

    expect(billing?.attributes('disabled')).toBeDefined();

    await billing?.trigger('mousedown', { button: 0 });

    expect(billing?.attributes('aria-selected')).toBe('false');
    expect((wrapper.vm as unknown as { active: string }).active).toBe(
      'notifications',
    );
  });

  it('falls through attrs (id, class, aria) to each part root', () => {
    const wrapper = mount(
      defineComponent({
        components: { Tabs, TabsList, TabsTrigger, TabsContent },
        template: `
        <div>
          <Tabs id="settings-tabs" class="root-attr">
            <TabsList id="settings-list" class="list-attr">
              <TabsTrigger id="trigger-account" class="trigger-attr" value="account">
                Account
              </TabsTrigger>
            </TabsList>
            <TabsContent id="panel-account" class="panel-attr" value="account">
              Panel
            </TabsContent>
          </Tabs>
        </div>
      `,
      }),
    );

    expect(wrapper.find('#settings-tabs').classes()).toContain('root-attr');
    expect(wrapper.find('#settings-list').classes()).toContain('list-attr');
    expect(wrapper.find('#trigger-account').classes()).toContain(
      'trigger-attr',
    );
    expect(wrapper.find('#panel-account').classes()).toContain('panel-attr');
  });

  it('applies the variant class contracts to each part', () => {
    const wrapper = mount(TabsFixture);

    const triggerClasses = findTrigger(wrapper, 'Account')?.classes() ?? [];
    for (const cls of tabsTriggerVariants().split(' ')) {
      expect(triggerClasses).toContain(cls);
    }
    expect(tabsTriggerVariants()).toContain('transition');
    expect(tabsTriggerVariants()).toContain('duration-micro');
    expect(tabsTriggerVariants()).toContain('motion-safe:active:scale-95');
    expect(tabsTriggerVariants()).toContain('motion-reduce:transition-none');
    expect(tabsTriggerVariants()).toContain(
      'data-[state=active]:bg-background',
    );

    // Content: fade-in chỉ khi active, gated motion-safe (Motion contract).
    expect(tabsContentVariants()).toContain(
      'motion-safe:data-[state=active]:animate-ecoma-fade-in',
    );
    expect(tabsContentVariants()).toContain('focus-visible:outline-ring');
    const panel = wrapper.findAll('[role="tabpanel"]')[0];
    const panelClasses = panel?.classes() ?? [];
    for (const cls of tabsContentVariants().split(' ')) {
      expect(panelClasses).toContain(cls);
    }

    const listClasses = wrapper.find('[role="tablist"]').classes();
    for (const cls of tabsListVariants().split(' ')) {
      expect(listClasses).toContain(cls);
    }
    expect(tabsListVariants()).toContain('bg-muted');
  });

  it('supports uncontrolled default value without v-model', () => {
    const wrapper = mount(
      defineComponent({
        components: { Tabs, TabsList, TabsTrigger, TabsContent },
        template: `
        <Tabs default-value="second">
          <TabsList>
            <TabsTrigger value="first">First</TabsTrigger>
            <TabsTrigger value="second">Second</TabsTrigger>
          </TabsList>
          <TabsContent value="first">First panel</TabsContent>
          <TabsContent value="second">Second panel</TabsContent>
        </Tabs>
      `,
      }),
    );

    expect(
      wrapper.findAll('[role="tab"]')[0]?.attributes('aria-selected'),
    ).toBe('false');
    expect(
      wrapper.findAll('[role="tab"]')[1]?.attributes('aria-selected'),
    ).toBe('true');
    const panels = wrapper.findAll('[role="tabpanel"]');
    expect(
      panels.find((p) => p.attributes('hidden') === undefined)?.text(),
    ).toContain('Second panel');
  });
});

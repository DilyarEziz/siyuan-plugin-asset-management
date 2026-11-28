'use strict';

/**
 * v3.0.0 回归测试：下拉 / 浮层「再点同一个位置即收起」。
 *
 * 用户反馈：表单里的下拉（标签 / 品牌 / 购买渠道）点开后再点同一个触发器无法收起，
 * 应该所有同类浮层都一致。
 *
 * 根因（两处叠加）：
 *   - 触发器只开不关（panel.hidden = false），再点一次仍是打开；
 *   - 外部点击判定要么把触发器排除在外，要么被 stopPropagation 拦掉收不到。
 *
 * 覆盖：
 *   T1 标签 popover：同一触发器 开 → 关 → 开；点面板内不关；点外部空白关
 *   T2 品牌 / 购买渠道 popover：同一触发器切换；两个面板互斥
 *   T3 跨组件：标签开着时点品牌触发器 → 标签收起（外部点击判定改捕获阶段）
 *   T4 「•••」菜单：同一触发器再点收起；换一个触发器则改挂到新的
 *   T5 首页到期气泡：同一锚点再点收起
 *   T6 旧版 dock 选择菜单 _openPickerMenu：同一触发器再点收起；点在触发器的子元素上也算「点在触发器上」
 *   T7 标签颜色选择器：同一锚点再点收起
 *
 * 事件时序按真实浏览器模拟：mousedown 先走表单 mask 的捕获阶段外部点击判定，再冒泡，最后 click。
 * linkedom 不派发祖先节点的捕获阶段监听，所以捕获阶段那条判定由测试按真实时序显式调用
 * （_closeAssetFormPopoversOnOutside），并用静态断言确认它确实挂在捕获阶段。
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness } = require('./formal-workflow-harness');
const { newFormalV2Asset } = require('../api/assets');

const source = fs.readFileSync(path.join(__dirname, '../src.template.js'), 'utf8');

const NOW = new Date().toISOString();
const NEW_ASSET_ID = 'e2100000-0000-4000-8000-0000000000a1';

const click = (win, el) => el.dispatchEvent(new win.Event('click', { bubbles: true, cancelable: true }));
const mouse = (win, el) => el.dispatchEvent(new win.Event('mousedown', { bubbles: true, cancelable: true }));
/** 真实点击的时序：mousedown 先到表单 mask 的捕获阶段（外部点击判定），再冒泡，最后 click。 */
const capture = (plugin, mask, el) => plugin._closeAssetFormPopoversOnOutside({ target: el }, mask);
const tap = (win, el, plugin, mask) => { if (plugin) capture(plugin, mask, el); mouse(win, el); click(win, el); };
const press = (win, el, plugin, mask) => { if (plugin) capture(plugin, mask, el); mouse(win, el); };

function openPhysicalSheet(plugin, document) {
    plugin.openFormalAssetSheet('physical', { asset: null, id: NEW_ASSET_ID });
    const mask = document.querySelector('.am-edit-sheet-mask');
    if (!mask) throw new Error('physical sheet did not open');
    return mask;
}

(async () => {
    // ---------- T1：标签 popover ----------
    {
        const { plugin, document } = createHarness([]);
        const window = global.window;   // harness 把 linkedom window 挂在全局
        const mask = openPhysicalSheet(plugin, document);
        const trigger = mask.querySelector('[data-tag-popover-trigger]');
        const panel = mask.querySelector('[data-tag-popover-panel]');
        assert.ok(trigger && panel, 'tag popover is rendered in the form');
        assert.equal(panel.hidden, true, 'closed initially');

        tap(window, trigger, plugin, mask);
        assert.equal(panel.hidden, false, 'first tap opens the tag popover');
        tap(window, trigger, plugin, mask);
        assert.equal(panel.hidden, true, 'tapping the same trigger again collapses it (the reported bug)');
        tap(window, trigger, plugin, mask);
        assert.equal(panel.hidden, false, 'a third tap opens it again');

        // 点面板内部（选项）不收起
        const option = panel.querySelector('[data-tag-pick]');
        if (option) { press(window, option, plugin, mask); assert.equal(panel.hidden, false, 'clicking inside the panel keeps it open'); }
        // 点表单其它位置（外部）收起
        const nameInput = mask.querySelector('input[name="name"]');
        press(window, nameInput, plugin, mask);
        assert.equal(panel.hidden, true, 'clicking elsewhere in the form closes it');
        // 捕获阶段确实挂上了这条判定（外部点击才能在 stopPropagation 之前命中）
        assert.match(source, /mask\.addEventListener\('mousedown', event => this\._closeAssetFormPopoversOnOutside\(event, mask\), true\);/,
            'the outside-close check is registered in the capture phase');
    }

    // ---------- T2：品牌 / 购买渠道 popover ----------
    {
        const { plugin, document } = createHarness([]);
        const window = global.window;   // harness 把 linkedom window 挂在全局
        const mask = openPhysicalSheet(plugin, document);
        const brandRoot = mask.querySelector('[data-dimension-popover="brand"]');
        const channelRoot = mask.querySelector('[data-dimension-popover="channel"]');
        assert.ok(brandRoot && channelRoot, 'brand and channel popovers are rendered');
        const brandTrigger = brandRoot.querySelector('[data-dimension-popover-trigger]');
        const brandPanel = brandRoot.querySelector('[data-dimension-popover-panel]');
        const channelTrigger = channelRoot.querySelector('[data-dimension-popover-trigger]');
        const channelPanel = channelRoot.querySelector('[data-dimension-popover-panel]');

        tap(window, brandTrigger, plugin, mask);
        assert.equal(brandPanel.hidden, false, 'brand popover opens');
        tap(window, brandTrigger, plugin, mask);
        assert.equal(brandPanel.hidden, true, 'tapping the same brand trigger again collapses it');

        tap(window, brandTrigger, plugin, mask);
        tap(window, channelTrigger, plugin, mask);
        assert.equal(channelPanel.hidden, false, 'channel popover opens');
        assert.equal(brandPanel.hidden, true, 'the brand popover collapses when another popover opens');
    }

    // ---------- T3：跨组件——标签开着时点品牌触发器 ----------
    {
        const { plugin, document } = createHarness([]);
        const window = global.window;   // harness 把 linkedom window 挂在全局
        const mask = openPhysicalSheet(plugin, document);
        const tagPanel = mask.querySelector('[data-tag-popover-panel]');
        const brandRoot = mask.querySelector('[data-dimension-popover="brand"]');
        tap(window, mask.querySelector('[data-tag-popover-trigger]'), plugin, mask);
        assert.equal(tagPanel.hidden, false, 'tag popover opens');
        tap(window, brandRoot.querySelector('[data-dimension-popover-trigger]'), plugin, mask);
        assert.equal(tagPanel.hidden, true, 'the tag popover collapses when the brand trigger is tapped');
        assert.equal(brandRoot.querySelector('[data-dimension-popover-panel]').hidden, false, 'the brand popover is open');
        // 反向：品牌开着时点标签触发器
        tap(window, mask.querySelector('[data-tag-popover-trigger]'), plugin, mask);
        assert.equal(brandRoot.querySelector('[data-dimension-popover-panel]').hidden, true, 'the brand popover collapses when the tag trigger is tapped');
        assert.equal(tagPanel.hidden, false, 'the tag popover is open');
    }

    // ---------- T4：「•••」菜单 ----------
    {
        const { plugin, document } = createHarness([]);
        const window = global.window;   // harness 把 linkedom window 挂在全局
        const first = document.createElement('button');
        const second = document.createElement('button');
        document.body.appendChild(first);
        document.body.appendChild(second);
        const items = [{ label: 'A', click() {} }];
        plugin._openItemMenu(first, items);
        assert.ok(plugin._itemMenu && plugin._itemMenu.dropdown.isConnected, 'menu opens on the first trigger');
        plugin._openItemMenu(first, items);
        assert.equal(plugin._itemMenu, null, 'tapping the same trigger again collapses the menu');
        plugin._openItemMenu(second, items);
        assert.equal(plugin._itemMenu && plugin._itemMenu.trigger, second, 'another trigger moves the menu');
        plugin._openItemMenu(second, items);
        assert.equal(plugin._itemMenu, null, 'and collapses on a second tap too');
        void window;
    }

    // ---------- T5：首页到期气泡 ----------
    {
        const { plugin, document } = createHarness([]);
        const asset = newFormalV2Asset({
            id: 'e2100000-0000-4000-8000-0000000000b1', kind: 'physical', name: 'Kettle', status: 'active', currency: 'CNY',
            acquiredOn: '2026-11-01', statusChangedOn: '2026-11-01', tagIds: [], cover: { kind: 'none' }, notes: '',
            createdAt: NOW, updatedAt: NOW, details: { warrantyEndsOn: '2026-12-01', costGoal: null },
        });
        plugin._getExpiringSoonList = () => [{ card: asset, date: '2026-12-01', days: 3 }];
        const anchor = document.createElement('button');
        document.body.appendChild(anchor);
        plugin._openHomeExpiryPopover(anchor);
        assert.equal(document.querySelectorAll('[data-home-expiry-pop]').length, 1, 'expiry popover opens');
        plugin._openHomeExpiryPopover(anchor);
        assert.equal(document.querySelectorAll('[data-home-expiry-pop]').length, 0, 'tapping the same anchor again collapses it');
        plugin._openHomeExpiryPopover(anchor);
        assert.equal(document.querySelectorAll('[data-home-expiry-pop]').length, 1, 'and opens again');
        plugin._closeHomeExpiryPopover();
    }

    // ---------- T6：旧版 dock 选择菜单（_openPickerMenu，直接调用——其上层 openCategoryPicker 已无入口） ----------
    {
        const { plugin, document } = createHarness([]);
        const window = global.window;   // harness 把 linkedom window 挂在全局
        const dock = document.createElement('div');
        document.body.appendChild(dock);
        plugin.dockElement = dock;
        // 触发器带子元素：点在子元素上也算「点在触发器上」。
        const trigger = document.createElement('button');
        trigger.innerHTML = '<span>分类</span>';
        dock.appendChild(trigger);
        const inner = trigger.firstElementChild;

        // 真实用法：触发器的 onclick 调 _openPickerMenu（点子元素时 click 冒泡到触发器）。
        const items = [{ label: '全部', click() {} }, { label: '数码', click() {} }];
        trigger.onclick = () => plugin._openPickerMenu(trigger, items, 'category');
        trigger.onclick();
        assert.equal(dock.querySelectorAll('.am-dropdown').length, 1, 'category menu opens');
        await new Promise(resolve => setTimeout(resolve, 5));   // 等外部点击监听挂上
        mouse(window, inner);
        assert.equal(dock.querySelectorAll('.am-dropdown').length, 1, 'mousedown on a child of the trigger is not treated as outside');
        click(window, inner);
        assert.equal(dock.querySelectorAll('.am-dropdown').length, 0, 'the following click toggles the menu closed');
        assert.equal(plugin._pickerMenuTrigger, null, 'trigger bookkeeping is cleared');

        trigger.onclick();
        assert.equal(dock.querySelectorAll('.am-dropdown').length, 1, 'menu opens again');
        await new Promise(resolve => setTimeout(resolve, 5));
        mouse(window, document.body);
        assert.equal(dock.querySelectorAll('.am-dropdown').length, 0, 'an outside mousedown closes it');
    }

    // ---------- T7：标签颜色选择器 ----------
    {
        const { plugin, document } = createHarness([]);
        const tag = { id: 'e2100000-0000-4000-8000-0000000000c1', label: '工具', color: '1' };
        const anchor = document.createElement('button');
        document.body.appendChild(anchor);
        await plugin._openTagColorPicker(tag, anchor, async () => {});
        assert.equal(document.querySelectorAll('[data-tag-color-picker]').length, 1, 'color picker opens');
        await plugin._openTagColorPicker(tag, anchor, async () => {});
        assert.equal(document.querySelectorAll('[data-tag-color-picker]').length, 0, 'tapping the same anchor again collapses it');
        assert.equal(plugin._tagColorPickerCloseFn, null, 'picker bookkeeping is cleared');
        await plugin._openTagColorPicker(tag, anchor, async () => {});
        assert.equal(document.querySelectorAll('[data-tag-color-picker]').length, 1, 'and opens again');
        plugin._closeTagColorPicker();
        assert.equal(plugin._tagColorPickerAnchor, null, 'closing clears the tracked anchor');
    }

    console.log('[v300-popover-toggle] passed');
})().catch(error => { console.error('[v300-popover-toggle] failed:', error.stack || error.message); process.exit(1); });

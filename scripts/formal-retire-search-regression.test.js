'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness, wireForms } = require('./formal-workflow-harness.js');
const { projectFormalPrepaid } = require('../api/assets.js');

async function main() {
    const h = createHarness([]);
    const p = h.plugin;

    const physical = await p.addAsset({
        kind: 'physical', name: '退役转让测试', status: 'active', currency: 'CNY',
        acquiredOn: '2026-01-01', statusChangedOn: '2026-01-01', tagIds: [],
        cover: { kind: 'none' }, notes: '', details: { warrantyEndsOn: null, costGoal: null },
    }, { purchaseAmountMinor: 10000 });
    await p.recordPhysicalSaleAsset(physical.id, { priceMinor: 12000, soldOn: '2026-01-10', note: '' });
    const retired = p.assets.find(item => item.id === physical.id);
    const vm = p._formalVm(retired);
    const info = p._formalRetireInfo(retired, vm);
    assert.equal(vm.projection.financials.netAmountMinor, -2000, '¥100 purchase and ¥120 transfer project net cost -¥20');
    assert.equal(p._formalCashProfitMinor(vm), 2000, 'cash profit is +¥20');
    assert.equal(p._formatSignedProfitMinor(p._formalCashProfitMinor(vm), 'CNY'), '+¥20.00', 'cash profit display includes its positive sign');
    assert.equal(info.serviceDays, 10, 'retirement service period includes both start and end dates');
    assert.equal(info.finalDailyMinor, -200, 'final daily amount uses net cost over the actual 10 service days');
    const physicalCardHost = h.document.createElement('div');
    await p.openFormalProductCard(retired.id, physicalCardHost);
    const physicalCard = physicalCardHost.querySelector('.am-product-card');
    assert.match(physicalCard.textContent, /\+¥20\.00/, 'physical detail shows positive cash profit');
    assert.match(physicalCard.textContent, /-¥2\.00\/天/, 'physical detail shows the signed final daily amount');
    assert.equal(physicalCard.querySelector('[data-formal-reactivate]'), null, 'retired detail has no duplicate reactivate button');
    p.closeProductCard();

    const restoreHarness = createHarness([]);
    const restoreAsset = await restoreHarness.plugin.addAsset({
        kind: 'physical', name: '编辑恢复实物', status: 'active', currency: 'CNY',
        acquiredOn: '2026-01-01', statusChangedOn: '2026-01-01', tagIds: [],
        cover: { kind: 'none' }, notes: '', details: { warrantyEndsOn: null, costGoal: null },
    }, { purchaseAmountMinor: 10000 });
    await restoreHarness.plugin.setStatus(restoreAsset.id, 'retired', { changedOn: '2026-01-10' });
    const editMask = restoreHarness.plugin.openFormalAssetSheet('physical', {
        asset: restoreHarness.plugin.assets.find(item => item.id === restoreAsset.id), id: restoreAsset.id,
    });
    wireForms(editMask);
    editMask.querySelector('[data-status-pill="active"]').onclick();
    const editForm = editMask.querySelector('form');
    await editForm.onsubmit({ preventDefault() {}, currentTarget: editForm });
    const restored = restoreHarness.plugin.assets.find(item => item.id === restoreAsset.id);
    assert.equal(restored.status, 'active', 'physical edit form restores the asset to active');
    assert.ok(restoreHarness.plugin._lifecycleEvents.some(event => event.assetId === restoreAsset.id && event.kind === 'restored'),
        'physical edit restore writes a restored lifecycle event');
    assert.ok(restoreHarness.plugin._lifecycleEvents.some(event => event.assetId === restoreAsset.id && event.kind === 'retired'),
        'physical edit restore preserves the prior retirement lifecycle');

    const prepaidHarness = createHarness([]);
    const prepaid = await prepaidHarness.plugin.addAsset({
        kind: 'prepaidAmount', name: '退役预付卡', status: 'active', currency: 'CNY',
        acquiredOn: '2026-01-01', statusChangedOn: '2026-01-01', tagIds: [],
        cover: { kind: 'none' }, notes: '', details: { provider: 'Store', expiresOn: null },
    }, { purchaseAmountMinor: 50000, prepaidInitialAmountMinor: 50000 });
    await prepaidHarness.plugin.setStatus(prepaid.id, 'retired', { changedOn: '2026-01-10' });
    const prepaidAsset = prepaidHarness.plugin.assets.find(item => item.id === prepaid.id);
    const prepaidHost = prepaidHarness.document.createElement('div');
    await prepaidHarness.plugin.openFormalProductCard(prepaid.id, prepaidHost);
    const prepaidCard = prepaidHost.querySelector('.am-product-card');
    assert.match(prepaidCard.textContent, /预付流水/, 'retired prepaid card keeps its ledger entry');
    assert.match(prepaidCard.textContent, /¥50\.00/, 'retired prepaid card retains its balance detail');
    assert.equal(prepaidCard.querySelectorAll('[data-prepaid-quick]').length, 0, 'retired prepaid card hides active quick actions');
    assert.ok(projectFormalPrepaid(prepaidAsset, prepaidHarness.plugin._prepaidTransactions, prepaidHarness.plugin._financialEvents),
        'prepaid projection remains available after retirement');
    prepaidHarness.plugin.closeProductCard();

    const wishHarness = createHarness([
        {
            kind: 'physical', name: '相机', status: 'wishlist', currency: 'CNY', createdAt: '2026-01-01T00:00:00.000Z',
            cover: { kind: 'none' }, wishlist: { expectedAmountMinor: 100000, reason: '旅行拍照', targetGroup: 'physical' },
        },
        {
            kind: 'virtualPerpetual', name: '剪辑软件', status: 'wishlist', currency: 'CNY', createdAt: '2026-01-02T00:00:00.000Z',
            cover: { kind: 'none' }, wishlist: { expectedAmountMinor: 200000, reason: '后期', targetGroup: 'virtual' },
        },
        {
            kind: 'virtualSubscription', name: '云端会员', status: 'wishlist', currency: 'USD', createdAt: '2026-01-03T00:00:00.000Z',
            cover: { kind: 'none' }, wishlist: { expectedAmountMinor: 1500, reason: '视频同步', targetGroup: 'virtual' },
        },
    ]);
    const wishPlugin = wishHarness.plugin;
    const wishRoot = wishHarness.document.createElement('div');
    const searchHandlers = new Map();
    wishRoot.addEventListener = (type, handler) => {
        const listeners = searchHandlers.get(type) || [];
        listeners.push(handler);
        searchHandlers.set(type, listeners);
    };
    wishPlugin.dockElement = wishRoot;
    wishPlugin.activeTab = 'wishlistPool';
    wishPlugin.wishlistPoolTab = 'pool';
    wishPlugin._wishlistEventsLoaded = true;
    wishPlugin.wishlistPoolSearch = '';
    wishPlugin.wishlistEvents = [
        {
            id: '81000000-0000-4000-8000-000000000001', eventType: 'purchased',
            sourceWishlistId: '82000000-0000-4000-8000-000000000001',
            targetAssetId: '83000000-0000-4000-8000-000000000001',
            occurredAt: '2026-01-04T00:00:00.000Z', currency: 'CNY',
            sourceSnapshot: { name: '已购相机', cover: { kind: 'none' }, currency: 'CNY',
                wishlist: { expectedAmountMinor: 100000, targetGroup: 'physical' } },
        },
        {
            id: '81000000-0000-4000-8000-000000000002', eventType: 'purchased',
            sourceWishlistId: '82000000-0000-4000-8000-000000000002',
            targetAssetId: '83000000-0000-4000-8000-000000000002',
            occurredAt: '2026-01-05T00:00:00.000Z', currency: 'USD',
            sourceSnapshot: { name: '已购会员', cover: { kind: 'none' }, currency: 'USD',
                wishlist: { expectedAmountMinor: 1500, targetGroup: 'virtual' } },
        },
        {
            id: '81000000-0000-4000-8000-000000000006', eventType: 'purchased',
            sourceWishlistId: '82000000-0000-4000-8000-000000000001',
            targetAssetId: '83000000-0000-4000-8000-000000000001',
            occurredAt: '2026-01-03T12:00:00.000Z', currency: 'CNY',
            sourceSnapshot: { name: '重复的旧购买事件', cover: { kind: 'none' }, currency: 'CNY',
                wishlist: { expectedAmountMinor: 100000, targetGroup: 'physical' } },
        },
        {
            id: '81000000-0000-4000-8000-000000000003', eventType: 'abandoned',
            sourceWishlistId: '82000000-0000-4000-8000-000000000003',
            targetAssetId: null, occurredAt: '2026-01-06T00:00:00.000Z', currency: 'CNY',
            sourceSnapshot: { name: '已拔草键盘', cover: { kind: 'none' }, currency: 'CNY',
                wishlist: { expectedAmountMinor: 50000, targetGroup: 'physical' } },
            abandonReason: '',
        },
        {
            id: '81000000-0000-4000-8000-000000000004', eventType: 'heartbeat',
            sourceWishlistId: '82000000-0000-4000-8000-000000000001',
            occurredAt: '2026-01-07T00:00:00.000Z',
        },
        {
            id: '81000000-0000-4000-8000-000000000005', eventType: 'expectedPriceChanged',
            sourceWishlistId: '82000000-0000-4000-8000-000000000002',
            occurredAt: '2026-01-08T00:00:00.000Z',
        },
    ];
    wishPlugin.refreshMainContent = () => {
        wishRoot.innerHTML = wishPlugin.renderMainPanel();
        wishPlugin.bindWishlistPoolEvents(wishRoot);
    };
    wishPlugin._bindHomeSearchEvents(wishRoot);
    wishPlugin.refreshMainContent();
    const search = wishRoot.querySelector('[data-wishlist-search]');
    assert.match(wishRoot.innerHTML, /class="am-search-box"/, 'wishlist uses the shared search box wrapper');
    assert.match(wishRoot.innerHTML, /class="am-search-box__input" data-wishlist-search/, 'wishlist search uses the home topbar slot');
    assert.match(wishRoot.innerHTML, /data-wishlist-search-clear/, 'wishlist search includes a clear control');
    const wishlistPage = wishRoot.querySelector('[data-page="wishlistPool"]');
    const tabs = wishlistPage.querySelector('.am-wishlist-subtab');
    const tabButtons = Array.from(tabs.querySelectorAll('.am-wishlist-subtab__pill'));
    assert.equal(tabButtons.length, 3, 'three complete wishlist tab buttons render');
    assert.equal(tabs.querySelectorAll('.am-wishlist-count-summary').length, 0,
        'there is no separate count summary at the right of the tabs');
    const tabByKey = Object.fromEntries(tabButtons.map(button => [button.dataset.subtab, button]));
    for (const [key, label, count] of [
        ['pool', '种草中', '3'],
        ['purchased', '已购买', '2'],
        ['abandoned', '已拔草', '1'],
    ]) {
        const button = tabByKey[key];
        assert.ok(button, `${key} tab button exists`);
        assert.equal(button.parentNode, tabs, `${key} tab and count share one complete button`);
        assert.equal(button.querySelector('.am-wishlist-subtab__label').textContent, label);
        assert.equal(button.querySelector(`[data-wishlist-count="${key}"]`).textContent, count,
            `${key} count matches its deduplicated product rows`);
        assert.equal(button.getAttribute('aria-label'), `${label} ${count}`,
            `${key} tab exposes its label and count accessibly`);
    }
    assert.doesNotMatch(tabs.outerHTML, /CNY|USD|¥|\$|€|£|期望价|最低|最高|\d[–—-]\d/,
        'tab labels contain no currency or monetary range');
    wishPlugin.activeTab = 'home';
    const homeTopbarHtml = wishPlugin.renderTopBar();
    wishPlugin.activeTab = 'wishlistPool';
    assert.match(homeTopbarHtml, /class="am-search-box__input" data-home-search/, 'home search uses the shared search renderer');
    assert.doesNotMatch(wishRoot.querySelector('[data-page="wishlistPool"]').textContent, /搜索名称、理由或类型/, 'wishlist body no longer renders a second search box');
    search.value = 'virtual';
    searchHandlers.get('input').forEach(handler => handler({ target: search, isComposing: false }));
    assert.equal(wishPlugin.wishlistPoolSearch, 'virtual', 'wishlist input applies its query immediately');
    assert.equal(wishPlugin.filter.search, '', 'wishlist query does not alter the home search filter');
    assert.doesNotMatch(wishRoot.textContent, /相机/, 'wishlist filter retains non-matching type exclusion');
    assert.match(wishRoot.textContent, /剪辑软件/, 'wishlist filter retains localized type matching');
    const filteredTabs = wishRoot.querySelector('.am-wishlist-subtab');
    assert.equal(wishRoot.querySelectorAll('.am-wishlist-card--pool').length, 2, 'search filters the pool cards independently');
    assert.equal(filteredTabs.querySelector('[data-wishlist-count="pool"]').textContent, '3',
        'search results do not replace the all-products wishlist count');
    assert.equal(filteredTabs.querySelector('[data-wishlist-count="purchased"]').textContent, '2', 'search keeps purchased history count unchanged');
    assert.equal(filteredTabs.querySelector('[data-wishlist-count="abandoned"]').textContent, '1', 'search keeps abandoned history count unchanged');
    const clear = wishRoot.querySelector('[data-wishlist-search-clear]');
    assert.equal(clear.hidden, false, 'clear control becomes visible while searching');
    searchHandlers.get('click').forEach(handler => handler({ target: clear, preventDefault() {} }));
    assert.equal(wishPlugin.wishlistPoolSearch, '', 'clear control clears wishlist query');
    assert.match(wishRoot.textContent, /相机/, 'clearing search restores the unfiltered pool');
    wishPlugin.filter.search = 'home-only';
    wishPlugin.activeTab = 'home';
    assert.match(wishPlugin.renderTopBar(), /data-home-search[^>]*value="home-only"/, 'home tab keeps its own search value');
    wishPlugin.activeTab = 'wishlistPool';
    wishPlugin.switchWishlistSubtab('purchased');
    assert.equal(wishRoot.querySelector('[data-wishlist-search]'), null, 'wishlist history tabs hide the pool search');
    assert.equal(wishRoot.querySelectorAll('.am-wishlist-card--purchased').length, 2,
        'purchased count is derived from the rows the purchased tab renders');
    assert.match(wishRoot.textContent, /已购相机/, 'newest purchase snapshot is retained');
    assert.doesNotMatch(wishRoot.textContent, /重复的旧购买事件/);
    assert.equal(wishRoot.querySelector('[data-wishlist-count="purchased"]').textContent, '2');
    wishPlugin.switchWishlistSubtab('abandoned');
    assert.equal(wishRoot.querySelectorAll('.am-wishlist-card--abandoned').length, 1,
        'abandoned count is derived from the rows the abandoned tab renders');
    assert.equal(wishRoot.querySelector('[data-wishlist-count="abandoned"]').textContent, '1');
    wishPlugin.switchWishlistSubtab('pool');
    assert.ok(wishRoot.querySelector('[data-wishlist-search]'), 'returning to the pool restores the pool search slot');
    assert.equal(wishRoot.querySelector('[data-wishlist-search]').value, '', 'returning to the pool restores the cleared pool value');
    wishPlugin.wishlistEvents = [{
        id: '80000000-0000-4000-8000-000000000001', eventType: 'heartbeat',
        sourceWishlistId: wishPlugin.assets[0].id, occurredAt: '2026-01-03T00:00:00.000Z',
    }];
    const poolCardHtml = wishPlugin._renderWishlistPoolAssetItem(wishPlugin.assets[0]);
    assert.doesNotMatch(poolCardHtml, /🌱|🌿|☘️|🌷|🌸|🌰/, 'pool heartbeat count has no decorative emoji');
    const detailHtml = wishPlugin._renderWishlistHeartbeatSectionHtml(wishPlugin.assets[0]);
    assert.doesNotMatch(detailHtml, /class="am-wish-heartbeat-emoji"/, 'detail heartbeat count has no decorative stage emoji');
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8');
    assert.match(css, /\.am-asset-item\.am-formal-card\.am-wishlist-card--pool\s*\{\s*padding:\s*8px 10px/s, 'wishlist pool cards use compact padding after shared card styles');
    assert.match(css, /\.am-wishpool-page__list--pool\s*\{\s*gap:\s*8px/s, 'wishlist pool card spacing is compact');
    assert.match(css, /\.am-wishlist-subtab\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s,
        'three tabs keep equal widths');
    assert.match(css, /\.am-wishlist-subtab__pill\s*\{[^}]*flex-wrap:\s*wrap/s,
        'label and count can wrap inside their own button on narrow screens');
    assert.match(css, /\.am-wishlist-subtab__label,[\s\S]*?white-space:\s*nowrap/s,
        'each tab label and count remain intact and cannot overlap');

    const template = fs.readFileSync(path.join(__dirname, '..', 'src.template.js'), 'utf8');
    assert.doesNotMatch(template, /_renderReactivatePillHtml|data-formal-reactivate/, 'retired card footer no longer renders a duplicate reactivate control');
    assert.match(template, /FORMAL_ASSET_KIND\.PHYSICAL \|\| activeKind === FORMAL_ASSET_KIND\.VIRTUAL_PERPETUAL/,
        'physical status transitions use the same domain setStatus path as prepaid and perpetual assets');
    const searchCss = fs.readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8');
    assert.match(searchCss, /\.am-search-box__clear[\s\S]*?\.am-search-box__clear\[hidden\]/, 'shared search clear control has visible and hidden styles');
    console.log('[formal-retire-search-regression] passed');
}

main().catch(error => {
    console.error('[formal-retire-search-regression] failed:', error && error.stack || error);
    process.exit(1);
});

'use strict';

const assert = require('node:assert/strict');
const { newFormalV2Asset, normalizeFinancialRecord, createFormalV2AssetWrapper } = require('../api/assets');
const { buildFormalReport } = require('../api/report');
const { createHarness, wireForms, NOW } = require('./formal-workflow-harness.js');

const TODAY = '2026-12-23';
const id = suffix => 'e3200000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const eventId = suffix => 'e3210000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const asset = (suffix, include, status) => newFormalV2Asset({
    id: id(suffix), kind: 'physical', name: 'Asset ' + suffix, status: status || 'active',
    currency: 'CNY', acquiredOn: '2026-12-01', statusChangedOn: TODAY,
    tagIds: [], details: {}, includeInAssetTotal: include,
}, { now: NOW, today: TODAY });
const financial = (owner, suffix, direction, amountMinor, eventType) => normalizeFinancialRecord({
    id: eventId(suffix), assetId: owner.id, occurredAt: NOW, effectiveDate: TODAY, createdAt: NOW,
    source: 'user', direction, eventType: eventType || (direction === 'inflow' ? 'sale' : 'purchase'),
    currency: owner.currency, amountMinor, metadata: {},
}, { now: NOW });

const included = asset(1, true);
const excluded = asset(2, false);
const retired = asset(3, true, 'retired');
const events = [
    financial(included, 1, 'outflow', 10000),
    financial(excluded, 2, 'outflow', 30000),
    financial(retired, 3, 'outflow', 40000),
    financial(retired, 4, 'inflow', 50000),
];
const snapshot = {
    assets: createFormalV2AssetWrapper([included, excluded, retired], { updatedAt: NOW }),
    tags: { schemaVersion: 1, tags: [], updatedAt: NOW },
    financialEvents: { schemaVersion: 1, events, updatedAt: NOW },
    lifecycleEvents: { schemaVersion: 1, events: [], updatedAt: NOW },
    subscriptionPeriods: { schemaVersion: 1, records: [], updatedAt: NOW },
    prepaidTransactions: { schemaVersion: 1, records: [], updatedAt: NOW },
    maintenance: { schemaVersion: 1, records: [], updatedAt: NOW },
    wishlistEvents: { schemaVersion: 1, events: [], updatedAt: NOW },
    operationLogs: { schemaVersion: 1, logs: [], updatedAt: NOW },
    exchangeRates: { schemaVersion: 1, baseCurrency: 'CNY', rates: {}, updatedAt: NOW },
};
const report = buildFormalReport(snapshot, { dateFrom: '2026-12-01', endDate: TODAY }, { now: NOW });
assert.equal(report.amounts.netByCurrency.CNY.netAmountMinor, 10000, 'excluded and retired assets stay out of active total');
assert.deepEqual(report.rankings.byCurrency.CNY.map(item => item.assetId), [included.id], 'ranking only includes active included assets');
assert.equal(report.amounts.retiredSaleByCurrency.CNY.saleAmountMinor, 50000, 'excluded-total switch does not erase retirement history');
assert.throws(() => normalizeFinancialRecord({ amountMinor: null }), /amountMinor/, 'explicit null amount is rejected');
assert.throws(() => normalizeFinancialRecord({ amountMinor: Number.MAX_SAFE_INTEGER + 1 }), /amountMinor/, 'unsafe amount is rejected');
assert.equal(newFormalV2Asset({
    id: id(9), kind: 'physical', name: 'Legacy', status: 'active', tagIds: [], details: {},
}, { now: NOW, today: TODAY }).includeInAssetTotal, true, 'legacy missing switch defaults to included');
assert.throws(() => newFormalV2Asset({
    id: id(10), kind: 'physical', name: 'Invalid', status: 'active', tagIds: [], details: {}, includeInAssetTotal: null,
}, { now: NOW, today: TODAY }), /includeInAssetTotal/, 'explicit null switch is rejected');

(async () => {
    const h = createHarness([]);
    await h.plugin.addAsset({
        kind: 'physical', name: 'Toggle total', status: 'active', currency: 'CNY',
        acquiredOn: TODAY, statusChangedOn: TODAY, tagIds: [], cover: { kind: 'none' },
        notes: '', details: { warrantyEndsOn: null, costGoal: null },
    }, { purchaseAmountMinor: 12300 });
    const existing = h.plugin.assets[0];
    assert.equal(existing.includeInAssetTotal, true, 'new assets default to included');
    const defaultMask = h.plugin.openFormalAssetSheet('physical', { asset: existing, id: existing.id });
    wireForms(defaultMask);
    const defaultChoices = Array.from(defaultMask.querySelectorAll('[name="includeInAssetTotal"]'));
    assert.equal(defaultChoices.length, 2, 'new owned form exposes two total-recording choices');
    assert.equal(defaultChoices.filter(control => control.hasAttribute('checked')).length, 1, 'total-recording radio choices are mutually exclusive');
    assert.equal(defaultChoices.find(control => control.hasAttribute('checked')).value, 'true', 'new asset defaults to included');
    defaultMask.remove();
    await h.plugin.updateAsset(existing.id, { includeInAssetTotal: false });
    assert.equal(h.plugin.assets[0].includeInAssetTotal, false, 'excluded setting can be persisted by the domain patch');
    const mask = h.plugin.openFormalAssetSheet('physical', { asset: h.plugin.assets[0], id: existing.id });
    wireForms(mask);
    const totalChoices = Array.from(mask.querySelectorAll('[name="includeInAssetTotal"]'));
    assert.equal(totalChoices.length, 2, 'owned form exposes the mutually exclusive total recording choices');
    assert.equal(totalChoices.filter(control => control.hasAttribute('checked')).length, 1, 'exactly one total recording choice is selected');
    assert.equal(totalChoices.find(control => control.hasAttribute('checked')).value, 'false', 'editing restores the excluded setting');
    totalChoices.forEach(control => { control.checked = control.hasAttribute('checked'); });
    const statusHeader = mask.querySelector('[data-status-row]').parentNode;
    assert.equal(statusHeader.nextSibling.getAttribute('data-asset-total-record'), '', 'total recording choice follows the physical status row');
    const physicalStatusRow = mask.querySelector('[data-status-row]');
    assert.ok(physicalStatusRow.classList.contains('am-form-segmented'), 'physical status choices use the shared segmented control');
    assert.equal(Array.from(physicalStatusRow.querySelectorAll('[aria-pressed="true"]')).length, 1,
        'physical active/retired choices expose exactly one pressed state');
    assert.equal(physicalStatusRow.parentNode.firstElementChild.textContent, '物品状态',
        'physical status label stays on the left of its segmented choices');
    totalChoices.find(control => control.value === 'true').checked = true;
    totalChoices.find(control => control.value === 'false').checked = false;
    totalChoices.find(control => control.value === 'true').dispatchEvent(new h.document.defaultView.Event('change', { bubbles: true }));
    await mask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: mask.querySelector('form') });
    assert.equal(h.plugin.toasts.length, 0, 'saving the form succeeds with the selected total-recording choice');
    assert.equal(h.plugin.assets[0].includeInAssetTotal, true, 'editing and saving restores inclusion');

    const excludeMask = h.plugin.openFormalAssetSheet('physical', { asset: h.plugin.assets[0], id: h.plugin.assets[0].id });
    wireForms(excludeMask);
    const excludeChoice = excludeMask.querySelector('[name="includeInAssetTotal"][value="false"]');
    excludeChoice.checked = true;
    excludeMask.querySelector('[name="includeInAssetTotal"][value="true"]').checked = false;
    excludeChoice.dispatchEvent(new h.document.defaultView.Event('change', { bubbles: true }));
    await excludeMask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: excludeMask.querySelector('form') });
    assert.equal(h.plugin.assets[0].includeInAssetTotal, false, 'editing and saving excludes the asset from total');

    const activePurchase = owner => (h.plugin._financialEvents || [])
        .filter(event => event && event.assetId === owner.id && event.eventType === 'purchase' && !event.voidedAt)
        .sort((left, right) => String(left.createdAt || '').localeCompare(String(right.createdAt || '')))[0];
    const redrawMask = h.plugin.openFormalAssetSheet('physical', { asset: h.plugin.assets[0], id: h.plugin.assets[0].id });
    wireForms(redrawMask);
    const redrawAmount = redrawMask.querySelector('[name="amount"]');
    redrawAmount.value = '222';
    redrawAmount.dispatchEvent(new h.document.defaultView.Event('input', { bubbles: true }));
    redrawMask.querySelector('[data-status-pill="retired"]').click();
    assert.equal(redrawMask.querySelector('[data-status-pill="retired"]').getAttribute('aria-pressed'), 'true');
    assert.equal(redrawMask.querySelector('[data-status-pill="active"]').getAttribute('aria-pressed'), 'false');
    assert.ok(redrawMask.querySelector('[name="retiredDate"]'));
    assert.equal(redrawMask.querySelector('[name="amount"]').value, '222', 'price edit survives a form redraw');
    redrawMask.querySelector('[data-status-pill="active"]').click();
    assert.equal(redrawMask.querySelector('[data-status-pill="active"]').getAttribute('aria-pressed'), 'true');
    assert.equal(redrawMask.querySelector('[name="retiredDate"]'), null);
    assert.equal(redrawMask.querySelector('[name="amount"]').value, '222', 'price edit survives returning to the original status');
    redrawMask.remove();

    const priceMask = h.plugin.openFormalAssetSheet('physical', { asset: h.plugin.assets[0], id: h.plugin.assets[0].id });
    wireForms(priceMask);
    const priceInput = priceMask.querySelector('[name="amount"]');
    assert.equal(priceInput.value, '123', 'physical edit form projects the purchase event price');
    priceInput.value = '111';
    await priceMask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: priceMask.querySelector('form') });
    assert.equal(h.plugin.toasts.length, 0, 'physical price correction succeeds');
    assert.equal(activePurchase(h.plugin.assets[0]).amountMinor, 11100, 'physical purchase event is replaced with the corrected amount');

    const clearMask = h.plugin.openFormalAssetSheet('physical', { asset: h.plugin.assets[0], id: h.plugin.assets[0].id });
    wireForms(clearMask);
    clearMask.querySelector('[name="amount"]').value = '';
    await clearMask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: clearMask.querySelector('form') });
    assert.match(h.plugin.toasts.at(-1), /购买价格/, 'clearing an existing purchase price is rejected');
    assert.equal(activePurchase(h.plugin.assets[0]).amountMinor, 11100, 'rejected clearing leaves the purchase event unchanged');

    const perpetual = await h.plugin.addAsset({
        kind: 'virtualPerpetual', name: 'Perpetual price', status: 'active', currency: 'CNY',
        acquiredOn: TODAY, statusChangedOn: TODAY, tagIds: [], cover: { kind: 'none' },
        notes: '', details: { licenseAccountLabel: null },
    }, { purchaseAmountMinor: 50000 });
    const perpetualMask = h.plugin.openFormalAssetSheet('virtualPerpetual', { asset: perpetual, id: perpetual.id });
    wireForms(perpetualMask);
    assert.equal(perpetualMask.querySelector('[name="amount"]').value, '500', 'perpetual edit form projects the purchase event price');
    const perpetualKindRow = perpetualMask.querySelector('[data-switch-kind="virtualSubscription"]').closest('[data-type-pill-row]');
    assert.ok(perpetualKindRow.classList.contains('am-form-segmented'), 'virtual kind switch uses the shared segmented control');
    assert.equal(Array.from(perpetualKindRow.querySelectorAll('[aria-pressed="true"]')).length, 1,
        'virtual subscription/perpetual choices expose exactly one pressed state');
    assert.equal(perpetualKindRow.parentNode.querySelector('.am-fpc1-row__label').textContent, '类型',
        'virtual kind label stays on the left of its segmented choices');
    assert.ok(perpetualMask.querySelector('[data-status-row].am-form-segmented'),
        'owned perpetual status choices use the shared segmented control');

    const subscription = await h.plugin.addAsset({
        kind: 'virtualSubscription', name: 'Subscription price', status: 'active', currency: 'CNY',
        acquiredOn: TODAY, statusChangedOn: TODAY, tagIds: [], cover: { kind: 'none' },
        notes: '', details: { planName: 'Plan', accountLabel: null, billingPlan: { cycle: 'monthly' }, autoRenew: true },
    }, { purchaseAmountMinor: 10000, subscriptionPeriodEnd: TODAY });
    const subscriptionMask = h.plugin.openFormalAssetSheet('virtualSubscription', { asset: subscription, id: subscription.id });
    wireForms(subscriptionMask);
    assert.equal(subscriptionMask.querySelector('[name="amount"]').value, '100', 'subscription edit form projects the current payment price');
    const subscriptionKindRow = subscriptionMask.querySelector('[data-switch-kind="virtualPerpetual"]').closest('[data-type-pill-row]');
    assert.ok(subscriptionKindRow.classList.contains('am-form-segmented'), 'subscription kind choices use the shared segmented control');
    assert.equal(Array.from(subscriptionKindRow.querySelectorAll('[aria-pressed="true"]')).length, 1,
        'subscription kind choices expose exactly one pressed state');
    const subscriptionAutoRenewCard = subscriptionMask.querySelector('[name="autoRenew"]').parentNode.parentNode.parentNode;
    assert.ok(subscriptionAutoRenewCard.nextElementSibling.querySelector('[data-asset-total-record]'),
        'subscription total-recording choice follows auto-renew settings');
    subscriptionMask.querySelector('[name="amount"]').value = '';
    await subscriptionMask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: subscriptionMask.querySelector('form') });
    assert.match(h.plugin.toasts.at(-1), /订阅价格/, 'clearing an existing subscription price is rejected');

    const prepaid = newFormalV2Asset({
        id: id(80), kind: 'prepaidAmount', name: 'Prepaid kind switch', status: 'active', currency: 'CNY',
        acquiredOn: TODAY, statusChangedOn: TODAY, tagIds: [], cover: { kind: 'none' },
        notes: '', details: { provider: null, expiresOn: null },
    }, { now: NOW, today: TODAY });
    const prepaidHarness = createHarness([prepaid]);
    const prepaidMask = prepaidHarness.plugin.openFormalAssetSheet('prepaidAmount', { asset: prepaid, id: prepaid.id });
    wireForms(prepaidMask);
    const prepaidKindRow = prepaidMask.querySelector('[data-switch-kind="prepaidCount"]').closest('[data-type-pill-row]');
    assert.ok(prepaidKindRow.classList.contains('am-form-segmented'), 'prepaid amount/count choices use the shared segmented control');
    assert.equal(Array.from(prepaidKindRow.querySelectorAll('[aria-pressed="true"]')).length, 1,
        'prepaid amount/count choices expose exactly one pressed state');
    assert.equal(prepaidKindRow.parentNode.querySelector('.am-fpc1-row__label').textContent, '权益类型',
        'prepaid kind label stays on the left of its segmented choices');
    assert.ok(prepaidMask.querySelector('[data-status-row].am-form-segmented'),
        'owned prepaid status choices use the shared segmented control');
    const newPrepaid = prepaidHarness.plugin.openFormalAssetSheet('prepaidAmount');
    wireForms(newPrepaid);
    const countChoice = newPrepaid.querySelector('button[type="button"][data-switch-kind="prepaidCount"]');
    countChoice.click();
    assert.equal(newPrepaid.querySelector('[data-switch-kind="prepaidCount"]').getAttribute('aria-pressed'), 'true');
    assert.equal(newPrepaid.querySelector('[data-switch-kind="prepaidAmount"]').getAttribute('aria-pressed'), 'false');
    assert.ok(newPrepaid.querySelector('[name="openingCount"]'));
    newPrepaid.querySelector('[data-switch-kind="prepaidAmount"]').click();
    assert.ok(newPrepaid.querySelector('[name="initialAmount"]'));
    assert.equal(newPrepaid.querySelector('[name="openingCount"]'), null);

    const wishHarness = createHarness([
        newFormalV2Asset({
            id: id(20), kind: 'physical', name: 'Camera', status: 'wishlist', currency: 'CNY',
            cover: { kind: 'none' }, wishlist: { expectedAmountMinor: 100000, reason: '拍照', targetGroup: 'physical' },
        }, { now: NOW }),
        newFormalV2Asset({
            id: id(21), kind: 'virtualPerpetual', name: 'Editor', status: 'wishlist', currency: 'CNY',
            cover: { kind: 'none' }, wishlist: { expectedAmountMinor: 200000, reason: '剪辑', targetGroup: 'virtual' },
        }, { now: NOW }),
    ]);
    wishHarness.plugin._wishlistEventsLoaded = true;
    wishHarness.plugin.wishlistEvents = [
        { id: eventId(20), eventType: 'purchased', sourceWishlistId: id(20), targetAssetId: id(30), occurredAt: NOW },
        { id: eventId(24), eventType: 'purchased', sourceWishlistId: id(20), targetAssetId: id(30), occurredAt: '2026-01-02T00:00:00.000Z' },
        { id: eventId(21), eventType: 'abandoned', sourceWishlistId: id(21), targetAssetId: null, occurredAt: NOW },
        { id: eventId(22), eventType: 'heartbeat', sourceWishlistId: id(20), targetAssetId: null, occurredAt: NOW },
        { id: eventId(23), eventType: 'expectedPriceChanged', sourceWishlistId: id(21), targetAssetId: null, occurredAt: NOW },
    ];
    const wishlistHtml = wishHarness.plugin._renderWishlistSubtabContent('pool');
    assert.match(wishlistHtml, /Camera/);
    assert.match(wishlistHtml, /Editor/);
    const wishlistPageRoot = wishHarness.document.createElement('div');
    wishlistPageRoot.innerHTML = wishHarness.plugin.renderWishlistPoolPage();
    const wishlistTabs = Array.from(wishlistPageRoot.querySelectorAll('.am-wishlist-subtab__pill'));
    assert.equal(wishlistTabs.length, 3, 'wishlist renders exactly three complete tab buttons');
    const wishlistTabByKey = Object.fromEntries(wishlistTabs.map(button => [button.dataset.subtab, button]));
    assert.equal(wishlistTabByKey.pool.querySelector('.am-wishlist-subtab__label').textContent, '种草中');
    assert.equal(wishlistTabByKey.pool.querySelector('[data-wishlist-count="pool"]').textContent, '2',
        'wishlist count is inside the wishing tab');
    assert.equal(wishlistTabByKey.purchased.querySelector('.am-wishlist-subtab__label').textContent, '已购买');
    assert.equal(wishlistTabByKey.purchased.querySelector('[data-wishlist-count="purchased"]').textContent, '1',
        'purchased count is deduplicated by source wishlist inside its tab');
    assert.equal(wishlistTabByKey.abandoned.querySelector('.am-wishlist-subtab__label').textContent, '已拔草');
    assert.equal(wishlistTabByKey.abandoned.querySelector('[data-wishlist-count="abandoned"]').textContent, '1',
        'abandoned count is inside its tab');
    assert.equal(wishlistPageRoot.querySelectorAll('.am-wishlist-count-summary').length, 0,
        'no separate right-side count summary is rendered');
    assert.equal(wishHarness.plugin._getWishlistHistoryEvents('purchased').length, 1,
        'repeated purchased events for one source wishlist render as one product row');
    assert.doesNotMatch(wishlistPageRoot.querySelector('.am-wishlist-subtab').outerHTML, /CNY|USD|¥|\$|€|£|期望价|最低|最高|\d[–—-]\d/,
        'wishlist tabs contain no currency or monetary range');
    wishHarness.plugin.wishlistPoolSearch = 'virtual';
    const filteredWishlistHtml = wishHarness.plugin._renderWishlistSubtabContent('pool');
    assert.doesNotMatch(filteredWishlistHtml, /Camera/, 'wishlist search filters by localized asset type');
    assert.match(filteredWishlistHtml, /Editor/, 'wishlist search keeps the matching item');
    assert.equal(wishHarness.plugin._getWishlistPoolTabCounts().pool, 2,
        'search does not silently change the all-products category count');

    const searchTemplate = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src.template.js'), 'utf8');
    assert.match(searchTemplate, /_bindWishlistSearchEvents/, 'wishlist search uses the shared delegated search behavior');
    assert.match(searchTemplate, /_formalKindLabel\(asset\.kind\)\.toLocaleLowerCase\(\)\.includes\(query\)/, 'wishlist search includes localized type labels');
    assert.match(searchTemplate, /_formatSignedProfitMinor\(this\._formalCashProfitMinor\(vm\), currency\)/, 'retirement cash profit uses explicit signed formatting');
    console.log('[formal-v32-regression] passed');
})().catch(error => {
    console.error('[formal-v32-regression] failed:', error);
    process.exit(1);
});

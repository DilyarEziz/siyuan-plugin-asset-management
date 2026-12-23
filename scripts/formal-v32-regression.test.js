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
    const mask = h.plugin.openFormalAssetSheet('physical', { asset: existing, id: existing.id });
    wireForms(mask);
    const toggle = mask.querySelector('[name="includeInAssetTotal"]');
    assert.ok(toggle, 'asset form exposes the total inclusion switch');
    assert.ok(toggle.hasAttribute('checked'), 'switch defaults to included');
    toggle.checked = false;
    toggle.removeAttribute('checked');
    await mask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: mask.querySelector('form') });
    assert.equal(h.plugin.toasts.length, 0, 'saving the switch succeeds');
    assert.equal(h.plugin.assets[0].includeInAssetTotal, false, 'switch value persists on the asset');

    const activePurchase = owner => (h.plugin._financialEvents || [])
        .filter(event => event && event.assetId === owner.id && event.eventType === 'purchase' && !event.voidedAt)
        .sort((left, right) => String(left.createdAt || '').localeCompare(String(right.createdAt || '')))[0];
    const redrawMask = h.plugin.openFormalAssetSheet('physical', { asset: h.plugin.assets[0], id: h.plugin.assets[0].id });
    wireForms(redrawMask);
    const redrawAmount = redrawMask.querySelector('[name="amount"]');
    redrawAmount.value = '222';
    redrawAmount.dispatchEvent(new h.document.defaultView.Event('input', { bubbles: true }));
    redrawMask.querySelector('[data-status-pill="retired"]').click();
    assert.equal(redrawMask.querySelector('[name="amount"]').value, '222', 'price edit survives a form redraw');
    redrawMask.querySelector('[data-status-pill="active"]').click();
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

    const subscription = await h.plugin.addAsset({
        kind: 'virtualSubscription', name: 'Subscription price', status: 'active', currency: 'CNY',
        acquiredOn: TODAY, statusChangedOn: TODAY, tagIds: [], cover: { kind: 'none' },
        notes: '', details: { planName: 'Plan', accountLabel: null, billingPlan: { cycle: 'monthly' }, autoRenew: true },
    }, { purchaseAmountMinor: 10000, subscriptionPeriodEnd: TODAY });
    const subscriptionMask = h.plugin.openFormalAssetSheet('virtualSubscription', { asset: subscription, id: subscription.id });
    wireForms(subscriptionMask);
    assert.equal(subscriptionMask.querySelector('[name="amount"]').value, '100', 'subscription edit form projects the current payment price');
    subscriptionMask.querySelector('[name="amount"]').value = '';
    await subscriptionMask.querySelector('form').onsubmit({ preventDefault() {}, currentTarget: subscriptionMask.querySelector('form') });
    assert.match(h.plugin.toasts.at(-1), /订阅价格/, 'clearing an existing subscription price is rejected');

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
    const wishlistHtml = wishHarness.plugin._renderWishlistSubtabContent('pool');
    assert.match(wishlistHtml, /Camera/);
    assert.match(wishlistHtml, /Editor/);
    assert.match(wishlistHtml, /最低 ¥1,000\.00 · 最高 ¥2,000\.00/, 'wishlist pool displays the expected-price range');
    wishHarness.plugin.wishlistPoolSearch = 'virtual';
    const filteredWishlistHtml = wishHarness.plugin._renderWishlistSubtabContent('pool');
    assert.doesNotMatch(filteredWishlistHtml, /Camera/, 'wishlist search filters by localized asset type');
    assert.match(filteredWishlistHtml, /Editor/, 'wishlist search keeps the matching item');

    const searchTemplate = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src.template.js'), 'utf8');
    assert.match(searchTemplate, /data-wishlist-search[\s\S]*?oninput = \(\) =>/, 'wishlist search input is bound to live filtering');
    assert.match(searchTemplate, /_formalKindLabel\(asset\.kind\)\.toLocaleLowerCase\(\)\.includes\(query\)/, 'wishlist search includes localized type labels');
    assert.match(searchTemplate, /_formatSignedMinor\(this\._formalCashProfitMinor\(vm\), currency\)/, 'retirement cash profit uses signed formatting');
    console.log('[formal-v32-regression] passed');
})().catch(error => {
    console.error('[formal-v32-regression] failed:', error);
    process.exit(1);
});

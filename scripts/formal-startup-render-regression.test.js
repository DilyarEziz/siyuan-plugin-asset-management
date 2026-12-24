'use strict';

const assert = require('node:assert/strict');
const { createHarness, flushDialog } = require('./formal-workflow-harness');
const { todayISO } = require('../api/algorithms');

function dateAfter(days) {
    const date = new Date(`${todayISO()}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

const RUN = async () => {
    const h = createHarness([]);
    const plugin = h.plugin;
    const asset = await plugin.addAsset({
        kind: 'physical',
        name: 'Sold above purchase price',
        status: 'active',
        currency: 'CNY',
        acquiredOn: '2026-01-01',
        statusChangedOn: '2026-01-01',
        tagIds: [],
        cover: { kind: 'none' },
        notes: '',
        details: { warrantyEndsOn: null, costGoal: null },
    }, { purchaseAmountMinor: 10000 });
    await plugin.recordPhysicalSaleAsset(asset.id, {
        priceMinor: 15000,
        soldOn: '2026-01-02',
    });

    const retired = plugin.assets.find(item => item.id === asset.id);
    assert.equal(plugin._formalVm(retired).projection.financials.netAmountMinor, -5000,
        'fixture has sale proceeds above purchase cost');
    assert.equal(plugin._formalCardData(retired).dailyMinor, -2500,
        'fixture projects negative daily cost');

    assert.doesNotThrow(() => plugin.renderMainPanel(),
        'opening the plugin home must survive a negative daily amount');
    for (const [mode, render] of [
        ['list', () => plugin.renderFormalAssetListCard(retired)],
        ['matrix', () => plugin.renderFormalAssetMatrixCard(retired)],
    ]) {
        const html = render();
        assert.match(html, /class="am-asset-item__daily-text">-¥25\.00\/天/,
            `${mode} card preserves the sign of negative daily cost`);
    }

    // Re-open the saved snapshot in a fresh production instance. The host can
    // mount its dock before the asynchronous data read has completed.
    const dock = h.document.createElement('div');
    h.document.body.appendChild(dock);
    const commands = {};
    const originalFetch = global.fetch;
    const startup = new plugin.constructor({
        loadData: plugin.loadData,
        saveData: plugin.saveData,
        removeData: plugin.removeData,
        addIcons() {}, addTopBar() {},
        addCommand(command) { commands[command.langKey] = command.callback; },
        addDock(config) { config.init({ element: dock }); },
        eventBus: { on() {}, off() {} },
    });
    startup._startAgentWriteQueuePolling = () => {};
    startup._maybeAutoRefreshExchangeRates = async () => {};
    startup.loadPresetIconManifest = async () => {};
    global.fetch = async () => ({ ok: false, json: async () => ({ code: -1 }) });
    try {
        const loading = startup.onload();
        assert.ok(dock.querySelector('[data-asset-load-pending]'));
        await loading;
        assert.equal(dock.querySelector('.am-asset-item__daily-text').textContent, '-¥25.00/天');
        for (const [mode, selector] of [['list', '.am-asset-item'], ['matrix', '.am-asset-matrix']]) {
            startup.settings.viewMode = mode;
            startup.renderDock();
            commands.openPanel();
            await flushDialog();
            for (const root of [dock, startup._modalContainer]) {
                assert.equal(root.querySelector(`${selector} .am-asset-item__daily-text`).textContent, '-¥25.00/天');
            }
            startup._modalDialog.destroy();
        }
    } finally {
        startup.onunload();
        global.fetch = originalFetch;
        dock.remove();
    }

    // A reactivated asset keeps its sale history. The hidden report page is
    // also rendered on startup, including both total and ranking.
    await plugin.setStatus(asset.id, 'active', { changedOn: '2026-01-03' });
    const panel = h.document.createElement('div');
    panel.innerHTML = plugin.renderMainPanel();
    assert.match(panel.querySelector('.am-dashboard-summary').textContent, /-¥50\.00/);
    assert.match(panel.querySelector('.am-dashboard-ranking').textContent, /-¥50\.00/);

    const subscription = await plugin.addAsset({
        kind: 'virtualSubscription',
        name: 'Renewal placement',
        status: 'active',
        currency: 'CNY',
        acquiredOn: todayISO(),
        statusChangedOn: todayISO(),
        tagIds: [],
        cover: { kind: 'none' },
        notes: '',
        details: {
            planName: 'Monthly',
            accountLabel: null,
            billingPlan: { cycle: 'monthly' },
            autoRenew: false,
        },
    }, { purchaseAmountMinor: 3000, subscriptionPeriodEnd: dateAfter(14) });
    const matrixHost = h.document.createElement('div');
    matrixHost.innerHTML = plugin.renderFormalAssetMatrixCard(subscription);
    const matrixCard = matrixHost.querySelector('.am-asset-matrix');
    const matrixRenewal = matrixCard.querySelector('[data-action="card-renew"]');
    assert.ok(matrixRenewal, 'matrix card keeps its renewal action');
    assert.equal(matrixCard.querySelector('.am-asset-item__actions [data-action="card-renew"]'), null,
        'matrix renewal action leaves the upper operation row');
    assert.equal(matrixCard.querySelector('.am-asset-item__bottom [data-action="card-renew"]'), matrixRenewal,
        'matrix renewal action sits beside the daily row');
    let renewedId = null;
    plugin.openRenewSheet = id => { renewedId = id; };
    plugin.bindActionDelegate(matrixHost);
    matrixRenewal.click();
    assert.equal(renewedId, subscription.id, 'matrix renewal action still opens the same renewal flow');

    const listHost = h.document.createElement('div');
    listHost.innerHTML = plugin.renderFormalAssetListCard(subscription);
    const listCard = listHost.querySelector('.am-asset-item');
    assert.ok(listCard.querySelector('.am-asset-item__bottom [data-action="card-renew"]'),
        'list renewal action remains in the original footer');
    assert.equal(listCard.querySelector('.am-asset-item__actions'), null,
        'list markup does not gain a matrix-only action slot');
    renewedId = null;
    plugin.bindActionDelegate(listHost);
    listCard.querySelector('[data-action="card-renew"]').click();
    assert.equal(renewedId, subscription.id);

    const pendingSubscription = await plugin.addAsset({
        kind: 'virtualSubscription',
        name: 'Pending renewal',
        status: 'active',
        currency: 'CNY',
        acquiredOn: dateAfter(-31),
        statusChangedOn: dateAfter(-31),
        tagIds: [],
        cover: { kind: 'none' },
        notes: '',
        details: {
            planName: 'Monthly',
            accountLabel: null,
            billingPlan: { cycle: 'monthly' },
            autoRenew: true,
        },
    }, { purchaseAmountMinor: 3000, subscriptionPeriodEnd: dateAfter(-1) });
    assert.equal(plugin._formalCardData(pendingSubscription).subState, 'pendingConfirmation',
        'fixture enters the existing pending-confirmation state');
    const pendingHost = h.document.createElement('div');
    pendingHost.innerHTML = plugin.renderFormalAssetMatrixCard(pendingSubscription);
    const pendingCard = pendingHost.querySelector('.am-asset-matrix');
    assert.ok(pendingCard.querySelector('.am-asset-item__bottom [data-action="card-renew"]'),
        'pending-confirmation renewal stays beside the daily row');
    assert.ok(pendingCard.querySelector('.am-asset-item__actions [data-action="card-no-renew"]'),
        'the separate stop-renewal action remains in the upper operation row');
    assert.equal(pendingCard.querySelector('.am-asset-item__actions [data-action="card-renew"]'), null,
        'only the renewal action moves down');
    listHost.innerHTML = plugin.renderFormalAssetListCard(pendingSubscription);
    assert.deepEqual(Array.from(listHost.querySelectorAll('.am-asset-item__bottom button'), el => el.dataset.action),
        ['card-renew', 'card-no-renew']);
    let stopped = null;
    plugin.toggleSubscriptionAutoRenew = async (id, enabled) => { stopped = [id, enabled]; };
    plugin.bindActionDelegate(pendingHost);
    pendingCard.querySelector('[data-action="card-no-renew"]').click();
    assert.deepEqual(stopped, [pendingSubscription.id, false], 'upper action disables automatic renewal');
    const expired = { ...pendingSubscription, details: { ...pendingSubscription.details, autoRenew: false } };
    pendingHost.innerHTML = plugin.renderFormalAssetMatrixCard(expired);
    const resubscribe = pendingHost.querySelector('.am-asset-item__bottom > [data-action="card-renew"]');
    assert.equal(resubscribe.textContent, '再次订阅');
    resubscribe.click();
    assert.equal(renewedId, expired.id);

    console.log('[formal-startup-render-regression] passed');
};

RUN().catch(error => {
    console.error('[formal-startup-render-regression] failed:', error);
    process.exitCode = 1;
});

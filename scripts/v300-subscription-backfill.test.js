'use strict';

/**
 * v3.0.0 回归测试：订阅历程可补录 / 可修改（用户需求：订阅中断前或更早的订阅想把
 * 时间与金额记下来）。
 *
 * 覆盖：
 *   B. backfillSubscriptionPeriod（补录历史订阅周期）
 *     B-1 同事务写 subscriptionPayment + billing period + lifecycle + opLog；
 *         不改计费计划周期 / autoRenew / status / acquiredOn（与续订的关键差异）
 *     B-2 早于订阅开始日期的周期可补录，acquiredOn 不动
 *     B-3 结束日期晚于今天 → 拒绝且数据无变更
 *     B-4 与既有周期重叠 → 拒绝且数据无变更
 *     B-5 起止颠倒 / 金额非法 → 拒绝
 *     B-6 金额支持 major 字符串
 *     B-7 补录后当前期投影不变，财务净额含补录金额
 *     B-8 opLog type 'subscription-backfill' 通过存储严格校验
 *   C. 历程管理补全
 *     C-1 deleteSubscriptionPeriod 任意一期可删；不存在的周期拒绝；仅剩一期拒绝
 *     C-2 correctSubscriptionPaymentAmount 支持 periodId 定向（历史期也能改）；
 *         不传 periodId 保持「最新一期」原口径
 *     C-3 updateSubscriptionPeriod 金额与日期同事务（付款 void-and-replace + 周期重指）；
 *         不传 / 传空金额不动付款（原行为）
 *   U. UI
 *     U-1 补录 sheet 结构（周期 / 开始 / 结束 / 金额 + 默认金额）
 *     U-2 编辑周期 sheet 金额为可编辑输入并预填
 *
 * 走 production 路径：*_commitAssetAuditMutation -> storage.mutateFormalAssetDomain
 * （含 assertFormalDomainSnapshot 严格校验）。
 */

const assert = require('node:assert/strict');
const { createHarness } = require('./formal-workflow-harness');
const {
    newFormalV2Asset, normalizeSubscriptionPeriodRecord, normalizeFinancialRecord,
    projectFormalSubscription, projectFormalFinancials, validateFinancialReplacementChain,
} = require('../api/assets');
const { minorToMajorString } = require('../api/algorithms');

function dateKeyOffset(days) {
    const date = new Date(Date.now() + days * 86400000);
    return date.toISOString().slice(0, 10);
}

const NOW = new Date().toISOString();
const SUB_ID = 'e2100000-0000-4000-8000-000000000001';
const PERIOD_A_ID = 'e3100000-0000-4000-8000-000000000001';
const PERIOD_B_ID = 'e3100000-0000-4000-8000-000000000002';
const PAY_A_ID = 'e4100000-0000-4000-8000-000000000001';
const PAY_B_ID = 'e4100000-0000-4000-8000-000000000002';

/** 当前计费计划为年付（验证补录不落盘周期选择）。 */
function subscriptionAsset() {
    return newFormalV2Asset({
        id: SUB_ID, kind: 'virtualSubscription', name: 'Sub Backfill', status: 'active', currency: 'CNY',
        acquiredOn: dateKeyOffset(-40), statusChangedOn: dateKeyOffset(-40), tagIds: [], cover: { kind: 'none' }, notes: '',
        createdAt: NOW, updatedAt: NOW,
        details: { planName: 'Pro', accountLabel: null, billingPlan: { cycle: 'yearly' }, autoRenew: true },
    });
}

function payment(id, effectiveDate, amountMinor) {
    return normalizeFinancialRecord({
        id, assetId: SUB_ID, occurredAt: NOW, effectiveDate, createdAt: NOW, source: 'user',
        correlationId: null, note: '', metadata: {}, replacesEventId: null, voidedAt: null,
        direction: 'outflow', eventType: 'subscriptionPayment', currency: 'CNY', amountMinor,
    });
}

function period(id, startDate, endDate, paymentEventId) {
    return normalizeSubscriptionPeriodRecord({
        id, assetId: SUB_ID, occurredAt: NOW, effectiveDate: startDate, createdAt: NOW, source: 'user',
        correlationId: null, note: '', metadata: {}, replacesEventId: null, voidedAt: null,
        kind: 'billing', startDate, endDate, paymentEventId,
    }, { now: NOW });
}

/** 当期 [-40d, +5d] + 提前续订的下一期 [+6d, +36d]，各自带一笔付款。 */
function twoPeriodFixture() {
    const startA = dateKeyOffset(-40);
    const endA = dateKeyOffset(5);
    const startB = dateKeyOffset(6);
    const endB = dateKeyOffset(36);
    return {
        asset: subscriptionAsset(),
        payA: payment(PAY_A_ID, startA, 3000),
        payB: payment(PAY_B_ID, startB, 3000),
        periodA: period(PERIOD_A_ID, startA, endA, PAY_A_ID),
        periodB: period(PERIOD_B_ID, startB, endB, PAY_B_ID),
    };
}

/** 建带两期周期的 harness，并同步插件内存快照（UI 渲染依赖）。 */
async function harnessWithFixture(fixture) {
    const { plugin, state } = createHarness([fixture.asset]);
    await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: {
        financialEvents: [fixture.payA, fixture.payB],
        subscriptionPeriods: [fixture.periodA, fixture.periodB],
    } }));
    plugin._financialEvents = [fixture.payA, fixture.payB];
    plugin._subscriptionPeriods = [fixture.periodA, fixture.periodB];
    plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
    plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
    plugin._formalDomainStateSnapshot.assets = [fixture.asset];
    return { plugin, state };
}

const activePeriods = state => state['subscriptionPeriods.json'].records.filter(r => !r.voidedAt);
const livePayments = state => state['financialEvents.json'].events.filter(e => !e.voidedAt);
const domainFingerprint = state => JSON.stringify([
    state['assets.json'].assets, state['subscriptionPeriods.json'].records,
    state['financialEvents.json'].events, state['lifecycleEvents.json'].events,
    state['operationLogs.json'].logs,
]);

(async () => {
    // ---------- B-1 / B-2 / B-7 / B-8：补录成功 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        const historicalStart = dateKeyOffset(-400);
        const historicalEnd = dateKeyOffset(-100);

        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: historicalStart, endDate: historicalEnd, amountMinor: 12000 });

        const periods = activePeriods(state);
        assert.equal(periods.length, 3, 'backfill adds one active period');
        const backfilled = periods.find(r => r.startDate === historicalStart);
        assert.ok(backfilled, 'backfilled period persisted with the given start date');
        assert.equal(backfilled.endDate, historicalEnd, 'backfilled period persisted with the given end date');
        assert.equal(backfilled.kind, 'billing', 'backfilled period is a billing period');
        assert.ok(backfilled.paymentEventId, 'backfilled period links a payment');

        const paymentEvents = livePayments(state).filter(e => e.eventType === 'subscriptionPayment');
        assert.equal(paymentEvents.length, 3, 'backfill adds one live subscription payment');
        const backfillPay = paymentEvents.find(e => e.id === backfilled.paymentEventId);
        assert.ok(backfillPay, 'linked payment exists and is live');
        assert.equal(backfillPay.amountMinor, 12000, 'payment carries the backfilled amount');
        assert.equal(backfillPay.effectiveDate, historicalStart, 'payment effective date = period start');
        assert.equal(backfillPay.direction, 'outflow', 'payment is an outflow');
        assert.equal(backfillPay.currency, 'CNY', 'payment uses the asset currency');

        // 关键差异：不触碰资产主实体（计费计划周期 / autoRenew / status / acquiredOn）
        const storedAsset = state['assets.json'].assets.find(a => a.id === SUB_ID);
        assert.equal(storedAsset.details.billingPlan.cycle, 'yearly', 'backfill never rewrites the current billing cycle');
        assert.equal(storedAsset.details.autoRenew, true, 'backfill leaves autoRenew untouched');
        assert.equal(storedAsset.status, 'active', 'backfill leaves status untouched');
        assert.equal(storedAsset.acquiredOn, fixture.asset.acquiredOn,
            'a period earlier than acquiredOn is allowed and acquiredOn stays unchanged');

        const lifecycle = state['lifecycleEvents.json'].events
            .find(e => e.details && e.details.action === 'subscriptionPeriodBackfilled');
        assert.ok(lifecycle, 'backfill writes a subscriptionPeriodBackfilled lifecycle event');
        assert.equal(lifecycle.kind, 'statusChanged', 'backfill reuses the statusChanged kind with an action (no schema change)');
        assert.equal(lifecycle.details.periodId, backfilled.id, 'lifecycle references the new period');
        const opLog = state['operationLogs.json'].logs.find(l => l.type === 'subscription-backfill');
        assert.ok(opLog, 'backfill writes a subscription-backfill opLog');
        assert.equal(opLog.newValue.amountMinor, 12000, 'opLog records the backfilled amount');

        // 投影：当前期不变，补录期按日期落在历史区；财务净额含补录金额
        const projection = projectFormalSubscription(fixture.asset, periods, dateKeyOffset(0));
        assert.equal(projection.state, 'subscribed', 'subscription stays subscribed');
        assert.equal(projection.currentPeriod.id, PERIOD_A_ID, 'current period unchanged by the backfill');
        const financials = projectFormalFinancials(fixture.asset, state['financialEvents.json'].events);
        assert.equal(financials.netAmountMinor, 18000, 'net spend includes the backfilled payment');

        // 存储严格校验（opLog 白名单 / 周期不重叠 / 付款引用）
        const snapshot = await plugin.storage.readFormalV2DomainSnapshot();
        assert.equal(snapshot.subscriptionPeriods.records.filter(r => !r.voidedAt).length, 3,
            'post-backfill snapshot passes strict storage validation');
    }

    // ---------- B-3 / B-4 / B-5：拒绝路径（数据无变更） ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        const before = domainFingerprint(state);

        await assert.rejects(
            () => plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-10), endDate: dateKeyOffset(5), amountMinor: 1000 }),
            /must end on or before today/, 'a period ending after today is rejected (use renew for that)');
        await assert.rejects(
            () => plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-45), endDate: dateKeyOffset(-35), amountMinor: 1000 }),
            /overlaps/, 'a period overlapping an existing one is rejected');
        await assert.rejects(
            () => plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-10), endDate: dateKeyOffset(-20), amountMinor: 1000 }),
            /before its start date/, 'start after end is rejected');
        await assert.rejects(
            () => plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-30), endDate: dateKeyOffset(-20), amountMinor: 0 }),
            /invalid subscription payment amount/, 'non-positive amount is rejected');
        await assert.rejects(
            () => plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: '2026-13-40', endDate: dateKeyOffset(-20), amountMinor: 1000 }),
            /invalid subscription period/, 'malformed dates are rejected');
        assert.equal(domainFingerprint(state), before, 'rejected backfills leave the domain untouched');
    }

    // ---------- B-6：major 字符串金额 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-300), endDate: dateKeyOffset(-200), amount: '66.5' });
        const created = activePeriods(state).find(r => r.startDate === dateKeyOffset(-300));
        const pay = state['financialEvents.json'].events.find(e => e.id === created.paymentEventId);
        assert.equal(pay.amountMinor, 6650, 'major-unit string amounts are parsed to minor units');
    }

    // ---------- C-1：任意一期可删 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        await assert.rejects(() => plugin.deleteSubscriptionPeriod(SUB_ID, 'e3100000-0000-4000-8000-0000000000ff'),
            /no subscription period to delete/, 'deleting an unknown period is rejected');
        await plugin.deleteSubscriptionPeriod(SUB_ID, PERIOD_B_ID);
        assert.deepEqual(activePeriods(state).map(r => r.id), [PERIOD_A_ID], 'deleting the latest period keeps the earlier one');
        assert.ok(state['financialEvents.json'].events.find(e => e.id === PAY_B_ID).voidedAt, 'its payment is voided');
        await assert.rejects(() => plugin.deleteSubscriptionPeriod(SUB_ID, PERIOD_A_ID),
            /only subscription period/, 'the last remaining period cannot be deleted');
    }

    // ---------- C-2：金额更正按周期定向 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);

        // 定向更正历史期 A（原口径只能改最新一期）
        await plugin.correctSubscriptionPaymentAmount(SUB_ID, { periodId: PERIOD_A_ID, amountMinor: 4321 });
        let periodA = activePeriods(state).find(r => r.id === PERIOD_A_ID);
        const replacementA = state['financialEvents.json'].events.find(e => e.id === periodA.paymentEventId);
        assert.ok(replacementA, 'period A points at its replacement payment');
        assert.equal(replacementA.amountMinor, 4321, 'historical payment corrected to the new amount');
        assert.equal(replacementA.replacesEventId, PAY_A_ID, 'replacement references the original payment');
        assert.equal(replacementA.effectiveDate, fixture.payA.effectiveDate, 'replacement keeps the original effective date');
        assert.ok(state['financialEvents.json'].events.find(e => e.id === PAY_A_ID).voidedAt, 'original payment is voided');
        assert.equal(activePeriods(state).find(r => r.id === PERIOD_B_ID).paymentEventId, PAY_B_ID, 'the latest payment stays untouched');
        assert.equal(validateFinancialReplacementChain(state['financialEvents.json'].events).valid, true,
            'financial replacement chain stays valid');

        // 不传 periodId：保持「最新一期」原口径
        await plugin.correctSubscriptionPaymentAmount(SUB_ID, { amountMinor: 9999 });
        const periodB = activePeriods(state).find(r => r.id === PERIOD_B_ID);
        assert.notEqual(periodB.paymentEventId, PAY_B_ID, 'without periodId the latest payment is corrected (legacy behaviour)');
        assert.equal(state['financialEvents.json'].events.find(e => e.id === periodB.paymentEventId).amountMinor, 9999,
            'latest payment takes the new amount');
        periodA = activePeriods(state).find(r => r.id === PERIOD_A_ID);
        assert.equal(state['financialEvents.json'].events.find(e => e.id === periodA.paymentEventId).amountMinor, 4321,
            'the historical payment is not affected by the latest-payment correction');
    }

    // ---------- C-3：编辑周期时金额与日期同事务 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        const newStart = dateKeyOffset(-38);
        const newEnd = dateKeyOffset(3);

        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: PERIOD_A_ID, startDate: newStart, endDate: newEnd, amount: '50' });
        const periods = activePeriods(state);
        assert.equal(periods.length, 2, 'editing keeps two active periods (void-and-replace)');
        const edited = periods.find(r => r.startDate === newStart);
        assert.ok(edited, 'edited period persisted with the new dates');
        assert.equal(edited.endDate, newEnd, 'edited period persisted with the new end date');
        const newPay = state['financialEvents.json'].events.find(e => e.id === edited.paymentEventId);
        assert.equal(newPay.amountMinor, 5000, 'changed amount is written through a replacement payment');
        assert.equal(newPay.replacesEventId, PAY_A_ID, 'replacement payment references the original');
        const oldPay = state['financialEvents.json'].events.find(e => e.id === PAY_A_ID);
        assert.ok(oldPay.voidedAt, 'original payment is voided in the same transaction');
        assert.equal(oldPay.replacesEventId, null, 'voided payment drops replacesEventId for chain validity');
        const voidedPeriod = state['subscriptionPeriods.json'].records.find(r => r.id === PERIOD_A_ID);
        assert.ok(voidedPeriod.voidedAt, 'original period record is voided (audit trail)');
        assert.equal(voidedPeriod.paymentEventId, newPay.id,
            'voided period is repointed to the replacement payment (storage invariant: never reference a voided payment)');
        assert.equal(validateFinancialReplacementChain(state['financialEvents.json'].events).valid, true, 'replacement chain stays valid');
        assert.equal(state['financialEvents.json'].events.find(e => e.id === PAY_B_ID).voidedAt, null, 'other payments untouched');

        // 不传 / 传空金额：不动付款（原行为）
        const editedId = edited.id;
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: editedId, startDate: newStart, endDate: dateKeyOffset(2) });
        let current = activePeriods(state).find(r => r.startDate === newStart);
        assert.equal(current.paymentEventId, newPay.id, 'date-only edit keeps the payment link');
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: current.id, startDate: newStart, endDate: dateKeyOffset(1), amount: '' });
        current = activePeriods(state).find(r => r.startDate === newStart);
        assert.equal(current.paymentEventId, newPay.id, 'empty amount keeps the payment link');
        assert.equal(state['financialEvents.json'].events.find(e => e.id === newPay.id).amountMinor, 5000, 'payment amount unchanged');

        // 存储严格校验
        const snapshot = await plugin.storage.readFormalV2DomainSnapshot();
        assert.equal(snapshot.subscriptionPeriods.records.filter(r => !r.voidedAt).length, 2,
            'post-edit snapshot passes strict storage validation');
    }

    // ---------- U-1 / U-2：sheet 结构 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);

        const backfillMask = plugin.openSubscriptionBackfillSheet(SUB_ID);
        assert.ok(backfillMask, 'backfill sheet opens');
        const backfillForm = backfillMask.querySelector('form[data-backfill-form]');
        assert.ok(backfillForm, 'backfill sheet has its own form');
        for (const name of ['cycle', 'startDate', 'endDate', 'amount']) {
            assert.ok(backfillForm.querySelector(`[name="${name}"]`), 'backfill sheet renders control ' + name);
        }
        assert.equal(backfillForm.querySelector('[name="amount"]').value, minorToMajorString(3000, 'CNY'),
            'backfill amount defaults to the latest payment amount');
        assert.equal(backfillForm.querySelector('[name="startDate"]').value, '',
            'backfill start date is empty by default (user picks the historical start)');
        backfillMask.remove();

        const editMask = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_A_ID);
        assert.ok(editMask, 'period edit sheet opens');
        const amountInput = editMask.querySelector('form[data-period-form] input[name="amount"]');
        assert.ok(amountInput, 'period edit sheet renders an editable amount input (v3.0.0)');
        assert.equal(amountInput.value, minorToMajorString(3000, 'CNY'), 'amount input is prefilled with the period payment');
        editMask.remove();
    }

    console.log('[v300-subscription-backfill] passed');
})().catch(error => { console.error('[v300-subscription-backfill] failed:', error.stack || error.message); process.exit(1); });

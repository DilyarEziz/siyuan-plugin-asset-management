'use strict';

/**
 * v3.0.0 回归测试：订阅历程可补录 / 可修改（用户需求：订阅中断前或更早的订阅想把
 * 时间与金额记下来）。
 *
 * 覆盖：
 *   B. backfillSubscriptionPeriod（补录历史订阅周期）
 *     B-1 同事务写 subscriptionPayment + billing period + lifecycle + opLog；
 *         不改计费计划周期 / autoRenew / status / acquiredOn（与续订的关键差异）
 *     B-2 早于订阅开始日期的周期可补录；开始日期跟随到最早一期（见 S 组）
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
 *     C-4 编辑过的周期仍可删除（作废前身记录可引用已作废付款——存储校验回归）
 *   S. 开始日期跟随订阅历程（用户实测：补录后产品卡 / 编辑表单的开始日期停在最初那天）
 *     S-1 补录更早的一期 → acquiredOn = 该期开始日；补录非最早的一期 → 不变
 *     S-2 时间轴改最早一期的开始日 → 跟随（前移 / 后移）；改非最早一期 → 不变
 *     S-3 删除最早一期 → 跟随到剩下最早的一期；无周期 / 最早一期尚未开始时不处理
        （开始日期不能被带到未来——陪伴天数与报表日期窗口会倒挂）
 *     S-4 产品卡摘要条「陪伴」格（天数 + 自 开始日期，v3.1.0 起收进摘要条）与编辑表单（开始日期 + 多期摘要说明）随之同步，
 *        且存储 / 报表校验通过
 *   R. 加载后一次性对账（存量数据开始日期与订阅历程不一致 → 静默对齐并逐资产留审计；
 *      已一致 / 尚未开始 / 已卸载时不写）
 *   D. 一致性
 *     D-1 删除已编辑的周期后，面板报表仍可用（报表层与存储层的引用校验口径一致）
 *   U. UI / 工具
 *     U-0 subtractBillingCycle（周期逆运算 + 不重叠性质）
 *     U-1 补录 sheet 结构 + 智能默认值（最早一期之前的那一期，上限今天）
 *     U-2 编辑周期 sheet 边界规则：相连一侧锁定，无相邻一侧不限
 *     U-3 中间相连周期两侧锁定 / 空档内可调 / 空档标注 / 底部添加入口
 *     U-4 日期选择器可选范围（范围外置灰、越界翻页禁用）
 *     U-4b 日期选择器不可选区间（既有周期覆盖的日期置灰；范围现读）
 *     U-5 空档内补录：sheet 作用域限定在这段空档，默认 = 紧挨后一期之前的那一期；补进后时间轴变连续
 *     U-6 编辑周期 sheet：开始 / 结束互为约束
 *     U-7 「•••」菜单：编辑打开对应周期的 sheet；删除先确认再执行并原位重开卡片
 *     U-8 入口接线（空档 / 底部节点 → 限定作用域的补录；顶部未覆盖段 → 续订）
 *     U-9 连续补录：重开详情卡保留滚动位置
 *     U-10 友好报错映射
 *     U-11 保存后详情卡原位换新（同任务替换、无入场动画、笔记关联区保留、回退路径）
 *     U-12 dock 宿主：卡片被 renderDock 清掉后，靠提交前快照原位换新（滚动位置 / 笔记关联区 / 无动画）
 *     U-13 从详情卡续订：保存后卡片原位刷新（不再消失）
 *
 * 走 production 路径：*_commitAssetAuditMutation -> storage.mutateFormalAssetDomain
 * （含 assertFormalDomainSnapshot 严格校验）。
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness } = require('./formal-workflow-harness');
const {
    newFormalV2Asset, normalizeSubscriptionPeriodRecord, normalizeFinancialRecord,
    projectFormalSubscription, projectFormalFinancials, validateFinancialReplacementChain,
    getSubscriptionPeriodEnd, subtractBillingCycle, getSubscriptionBackfillDefaultDates,
} = require('../api/assets');
const { minorToMajorString } = require('../api/algorithms');

const source = fs.readFileSync(path.join(__dirname, '../src.template.js'), 'utf8');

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

const tailing = (timeline, row) => timeline.firstElementChild === row;
const addDays = (dateKey, days) => new Date(Date.UTC(Number(dateKey.slice(0, 4)), Number(dateKey.slice(5, 7)) - 1, Number(dateKey.slice(8, 10)) + days)).toISOString().slice(0, 10);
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
        assert.equal(storedAsset.acquiredOn, historicalStart,
            'the subscription start date follows the earliest backfilled period (v3.0.0 用户实测：开始日期应跟随订阅历程)');

        const lifecycle = state['lifecycleEvents.json'].events
            .find(e => e.details && e.details.action === 'subscriptionPeriodBackfilled');
        assert.ok(lifecycle, 'backfill writes a subscriptionPeriodBackfilled lifecycle event');
        assert.equal(lifecycle.kind, 'statusChanged', 'backfill reuses the statusChanged kind with an action (no schema change)');
        assert.equal(lifecycle.details.fromAcquiredOn, fixture.asset.acquiredOn, 'lifecycle records the previous start date');
        assert.equal(lifecycle.details.toAcquiredOn, historicalStart, 'lifecycle records the new start date');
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

    // ---------- C-4：编辑过的周期仍可删除（用户实测回归） ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        // 先只改 A 的日期（金额未变 → 不换付款）：作废的前身记录与现存记录共用 PAY_A。
        const newStart = dateKeyOffset(-39);
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: PERIOD_A_ID, startDate: newStart, endDate: dateKeyOffset(5) });
        const activeA = activePeriods(state).find(r => r.startDate === newStart);
        assert.equal(state['subscriptionPeriods.json'].records.find(r => r.id === PERIOD_A_ID).paymentEventId, PAY_A_ID,
            'the voided predecessor keeps the original payment reference');
        assert.equal(activeA.paymentEventId, PAY_A_ID, 'a date-only edit shares the payment with the voided predecessor');
        // 再删除 A：v3.0.0 首版在此抛
        // [formal-storage] subscriptionPeriods[i].paymentEventId references no compatible financial event
        await plugin.deleteSubscriptionPeriod(SUB_ID, activeA.id);
        assert.deepEqual(activePeriods(state).map(r => r.id), [PERIOD_B_ID], 'an edited period can still be deleted');
        assert.ok(state['financialEvents.json'].events.find(e => e.id === PAY_A_ID).voidedAt, 'its payment is voided');
        const snapshot = await plugin.storage.readFormalV2DomainSnapshot();
        assert.equal(snapshot.subscriptionPeriods.records.filter(r => !r.voidedAt).length, 1,
            'post-delete snapshot passes storage validation (voided predecessor may reference the voided payment)');
    }

    // ---------- S-1：补录 —— 更早则跟随，非最早则不变 ----------
    {
        const fixture = twoPeriodFixture();                      // A[-40,+5] B[+6,+36]，acquiredOn = -40
        const { plugin, state } = await harnessWithFixture(fixture);
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-200), endDate: dateKeyOffset(-100), amountMinor: 5000 });
        assert.equal(state['assets.json'].assets.find(a => a.id === SUB_ID).acquiredOn, dateKeyOffset(-200),
            'backfilling an earlier period moves the start date to it');
        // 最早一期没变时 helper 原样返回：
        const unchanged = plugin._syncSubscriptionStartDate(
            state['assets.json'].assets.find(a => a.id === SUB_ID), state['subscriptionPeriods.json'].records, NOW);
        assert.equal(unchanged.acquiredOn, dateKeyOffset(-200), 'no change when the earliest period is unchanged');
    }

    // ---------- S-1b：补录到靠后的空档 → 开始日期不变 ----------
    {
        const startA = dateKeyOffset(-200), endA = dateKeyOffset(-180);
        const startB = dateKeyOffset(-20), endB = dateKeyOffset(10);   // A 与 B 之间空档 -179 .. -21
        const asset = subscriptionAsset();                            // acquiredOn = -40（晚于 A：先对齐成 A 的开始日）
        const aligned = Object.assign({}, asset, { acquiredOn: startA });
        const payA = payment(PAY_A_ID, startA, 3000), payB = payment(PAY_B_ID, startB, 3000);
        const periodA = period(PERIOD_A_ID, startA, endA, PAY_A_ID), periodB = period(PERIOD_B_ID, startB, endB, PAY_B_ID);
        const { plugin, state } = createHarness([aligned]);
        await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: { financialEvents: [payA, payB], subscriptionPeriods: [periodA, periodB] } }));
        plugin._financialEvents = [payA, payB];
        plugin._subscriptionPeriods = [periodA, periodB];
        plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
        plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
        plugin._formalDomainStateSnapshot.assets = [aligned];
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-100), endDate: dateKeyOffset(-50), amountMinor: 4400 });
        assert.equal(state['assets.json'].assets.find(a => a.id === SUB_ID).acquiredOn, startA,
            'backfilling into a later gap leaves the start date alone');
    }

    // ---------- S-2：时间轴改最早一期 → 跟随；改非最早一期 → 不变 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        const acquired = () => state['assets.json'].assets.find(a => a.id === SUB_ID).acquiredOn;
        // 最新一期 B 的开始日后移 → 最早一期没变
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: PERIOD_B_ID, startDate: dateKeyOffset(10), endDate: dateKeyOffset(36) });
        assert.equal(acquired(), fixture.asset.acquiredOn, 'editing a non-earliest period leaves the start date alone');
        // 最早一期 A 的开始日前移
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: PERIOD_A_ID, startDate: dateKeyOffset(-45), endDate: dateKeyOffset(5) });
        assert.equal(acquired(), dateKeyOffset(-45), 'moving the earliest period earlier moves the start date too');
        const movedA = activePeriods(state).find(r => r.startDate === dateKeyOffset(-45));
        // 再后移
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: movedA.id, startDate: dateKeyOffset(-35), endDate: dateKeyOffset(5) });
        assert.equal(acquired(), dateKeyOffset(-35), 'moving the earliest period later moves the start date too');
    }

    // ---------- S-3：删除最早一期 → 跟随到剩下最早的一期；无周期 / 尚未开始时不处理 ----------
    {
        // 两期都已开始：A[-60,-40] B[-30,-10]，acquiredOn = A 的开始日。
        const startA = dateKeyOffset(-60), endA = dateKeyOffset(-40);
        const startB = dateKeyOffset(-30), endB = dateKeyOffset(-10);
        const asset = Object.assign({}, subscriptionAsset(), { acquiredOn: startA });
        const payA = payment(PAY_A_ID, startA, 3000), payB = payment(PAY_B_ID, startB, 3000);
        const periodA = period(PERIOD_A_ID, startA, endA, PAY_A_ID), periodB = period(PERIOD_B_ID, startB, endB, PAY_B_ID);
        const { plugin, state } = createHarness([asset]);
        await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: { financialEvents: [payA, payB], subscriptionPeriods: [periodA, periodB] } }));
        plugin._financialEvents = [payA, payB];
        plugin._subscriptionPeriods = [periodA, periodB];
        plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
        plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
        plugin._formalDomainStateSnapshot.assets = [asset];
        const acquired = () => state['assets.json'].assets.find(a => a.id === SUB_ID).acquiredOn;

        await plugin.deleteSubscriptionPeriod(SUB_ID, PERIOD_A_ID);
        assert.equal(acquired(), startB, 'deleting the earliest period moves the start date to the next one');
        // readFormalV2DomainSnapshot 内部跑完整断言；同步后的资产是合法的 formal-v2 资产。
        await plugin.storage.readFormalV2DomainSnapshot();

        // 只剩「尚未开始」的一期（删掉当前期后留下提前续订的下一期）→ 开始日期不被带到未来。
        const future = twoPeriodFixture();                        // A[-40,+5] 当前期，B[+6,+36] 提前续订
        const futureHarness = await harnessWithFixture(future);
        await futureHarness.plugin.deleteSubscriptionPeriod(SUB_ID, PERIOD_A_ID);
        assert.equal(futureHarness.state['assets.json'].assets.find(a => a.id === SUB_ID).acquiredOn, future.asset.acquiredOn,
            'a subscription whose earliest remaining period has not started keeps its recorded start date');
        assert.ok(future.periodB.startDate > dateKeyOffset(0), 'precondition: the remaining period starts in the future');
        let futureReport = null;
        try { futureReport = futureHarness.plugin._buildFullFormalReport(); } catch (error) { futureReport = error; }
        assert.ok(!(futureReport instanceof Error), 'the report stays available when only a future period remains');

        // helper：无周期 / 已一致 → 原样返回
        assert.equal(plugin._syncSubscriptionStartDate(asset, [], NOW), asset, 'no active periods → left as recorded (indeterminate)');
        assert.equal(plugin._syncSubscriptionStartDate(Object.assign({}, asset, { acquiredOn: startB }), [periodB], NOW).acquiredOn, startB,
            'already consistent → returned as is');
    }

    // ---------- S-4：产品卡「开始日期 / 陪伴」与编辑表单同步 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        const historicalStart = dateKeyOffset(-300);
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: historicalStart, endDate: dateKeyOffset(-250), amountMinor: 12000 });
        plugin._subscriptionPeriods = state['subscriptionPeriods.json'].records.slice();
        plugin._financialEvents = state['financialEvents.json'].events.slice();
        plugin.assets = state['assets.json'].assets.slice();
        plugin._formalDomainStateSnapshot.assets = plugin.assets;
        assert.equal(plugin.assets.find(a => a.id === SUB_ID).acquiredOn, historicalStart, 'in-memory asset is synced');

        // 产品卡
        await plugin.openFormalProductCard(SUB_ID);
        const card = plugin._productCardHost.querySelector('.am-product-card-mask .am-product-card');
        // v3.1.0 产品卡 2.0：开始日期 / 陪伴收进顶部摘要条的「陪伴」格（值 = 天数，注释 = 自 开始日期）
        const companionCell = card.querySelector('[data-metric="companion"]');
        assert.ok(companionCell, 'the companion cell of the summary strip is rendered');
        assert.equal(companionCell.querySelector('.am-metric-stat__sub').textContent, '自 ' + historicalStart,
            'the companion cell notes the synced start date (the earliest period start)');
        const companion = companionCell.querySelector('.am-metric-stat__value').textContent.match(/^(\d+)/);
        assert.ok(companion, 'the companion-days value is rendered');
        const todayKey = dateKeyOffset(0);
        const diffDays = Math.round((Date.UTC(Number(todayKey.slice(0, 4)), Number(todayKey.slice(5, 7)) - 1, Number(todayKey.slice(8, 10)))
            - Date.UTC(Number(historicalStart.slice(0, 4)), Number(historicalStart.slice(5, 7)) - 1, Number(historicalStart.slice(8, 10)))) / 86400000);
        assert.equal(Number(companion[1]), diffDays, 'companion days are counted from the synced start date');

        // 编辑表单：开始日期 = 最早一期；多于一期 → 摘要说明
        plugin.closeProductCard();
        plugin.openFormalAssetSheet('virtualSubscription', { asset: plugin.assets.find(a => a.id === SUB_ID), id: SUB_ID });
        const formMask = global.document.querySelector('.am-edit-sheet-mask');
        assert.ok(formMask, 'edit sheet opens');
        assert.equal(formMask.querySelector('input[name="acquiredOn"]').value, historicalStart,
            'the edit form start date equals the earliest period start (consistent with the product card)');
        assert.equal(formMask.querySelector('input[name="periodEnd"]').value, fixture.periodB.endDate,
            'the edit form expiry equals the latest period end');
        const hint = formMask.querySelector('.am-form-card__hint');
        assert.ok(hint, 'multi-period subscriptions show the summary hint');
        assert.match(hint.textContent, /共 3 期记录/, 'the hint states the number of periods');
        formMask.remove();

        // 单期订阅：不出说明
        const single = { asset: fixture.asset, payA: fixture.payA, periodA: fixture.periodA };
        const singleHarness = createHarness([Object.assign({}, single.asset, { acquiredOn: single.periodA.startDate })]);
        singleHarness.plugin.openFormalAssetSheet('virtualSubscription', { asset: singleHarness.plugin.assets[0], id: SUB_ID });
        const singleMask = global.document.querySelector('.am-edit-sheet-mask');
        assert.equal(singleMask.querySelector('.am-form-card__hint'), null, 'a single-period subscription shows no summary hint');
        singleMask.remove();

        // 报表可用
        let report = null;
        try { report = plugin._buildFullFormalReport(); } catch (error) { report = error; }
        assert.ok(!(report instanceof Error), 'the formal report stays available after the sync');
    }

    // ---------- R：加载后一次性对账（存量数据：开始日期与订阅历程不一致） ----------
    {
        const seed = async (plugin, state, asset, payments, periods) => {
            await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: { financialEvents: payments, subscriptionPeriods: periods } }));
            plugin._financialEvents = payments.slice();
            plugin._subscriptionPeriods = periods.slice();
            plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
            plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
            plugin._formalDomainStateSnapshot.assets = state['assets.json'].assets.slice();
            plugin.assets = state['assets.json'].assets.slice();
        };

        // R-1：存量不一致（用户实测形态：历程最早一期早于资产上记录的开始日期）→ 对齐并留审计
        {
            const startA = dateKeyOffset(-200), endA = dateKeyOffset(-170);
            const staleAsset = Object.assign({}, subscriptionAsset(), { acquiredOn: dateKeyOffset(-40) });
            const { plugin, state } = createHarness([staleAsset]);
            await seed(plugin, state, staleAsset, [payment(PAY_A_ID, startA, 3000)], [period(PERIOD_A_ID, startA, endA, PAY_A_ID)]);
            const opLogsBefore = state['operationLogs.json'].logs.length;
            const lifecycleBefore = state['lifecycleEvents.json'].events.length;
            const result = await plugin._reconcileSubscriptionStartDates();
            assert.equal(result.synced, 1, 'one asset was synced');
            assert.equal(state['assets.json'].assets.find(a => a.id === SUB_ID).acquiredOn, startA,
                'the stored start date now equals the earliest period start');
            assert.equal(plugin.assets.find(a => a.id === SUB_ID).acquiredOn, startA, 'the in-memory asset is synced too');
            const newLogs = state['operationLogs.json'].logs.slice(0, state['operationLogs.json'].logs.length - opLogsBefore);
            assert.equal(newLogs.length, 1, 'the reconciliation writes exactly one audit log');
            assert.equal(newLogs[0].type, 'update', 'audited as an update');
            assert.equal(newLogs[0].field, 'acquiredOn', 'the audit log names the changed field');
            assert.equal(newLogs[0].oldValue.acquiredOn, dateKeyOffset(-40), 'audit log keeps the previous start date');
            assert.equal(newLogs[0].newValue.acquiredOn, startA, 'audit log keeps the new start date');
            assert.equal(state['lifecycleEvents.json'].events.length, lifecycleBefore, 'reconciliation does not invent lifecycle events');
            await plugin.storage.readFormalV2DomainSnapshot();       // 严格校验通过
            // 再跑一次：已一致 → 不写
            const again = await plugin._reconcileSubscriptionStartDates();
            assert.equal(again.synced, 0, 'a second run finds nothing to do');
            assert.equal(state['operationLogs.json'].logs.length, opLogsBefore + 1, 'no extra audit log on the second run');
        }

        // R-2：混合——仅「最早一期已开始且不一致」的资产被同步
        {
            const idStale = 'e2100000-0000-4000-8000-0000000000d1';
            const idFuture = 'e2100000-0000-4000-8000-0000000000d2';
            const idOk = 'e2100000-0000-4000-8000-0000000000d3';
            const mk = id => Object.assign({}, subscriptionAsset(), { id: id, acquiredOn: dateKeyOffset(-40) });
            const pastStart = dateKeyOffset(-150), pastEnd = dateKeyOffset(-120);
            const futureStart = dateKeyOffset(10), futureEnd = dateKeyOffset(40);
            const okStart = dateKeyOffset(-40), okEnd = dateKeyOffset(-10);
            const payFor = (pid, aid, eff) => normalizeFinancialRecord({
                id: pid, assetId: aid, occurredAt: NOW, effectiveDate: eff, createdAt: NOW, source: 'user',
                correlationId: null, note: '', metadata: {}, replacesEventId: null, voidedAt: null,
                direction: 'outflow', eventType: 'subscriptionPayment', currency: 'CNY', amountMinor: 1,
            });
            const perFor = (pid, aid, st, en, pay) => normalizeSubscriptionPeriodRecord({
                id: pid, assetId: aid, occurredAt: NOW, effectiveDate: st, createdAt: NOW, source: 'user',
                correlationId: null, note: '', metadata: {}, replacesEventId: null, voidedAt: null,
                kind: 'billing', startDate: st, endDate: en, paymentEventId: pay,
            }, { now: NOW });
            const payments = [
                payFor('e4100000-0000-4000-8000-0000000000d1', idStale, pastStart), payFor('e4100000-0000-4000-8000-0000000000d2', idFuture, futureStart),
                payFor('e4100000-0000-4000-8000-0000000000d3', idOk, okStart),
            ];
            const periods = [
                perFor('e3100000-0000-4000-8000-0000000000d1', idStale, pastStart, pastEnd, 'e4100000-0000-4000-8000-0000000000d1'),
                perFor('e3100000-0000-4000-8000-0000000000d2', idFuture, futureStart, futureEnd, 'e4100000-0000-4000-8000-0000000000d2'),
                perFor('e3100000-0000-4000-8000-0000000000d3', idOk, okStart, okEnd, 'e4100000-0000-4000-8000-0000000000d3'),
            ];
            const { plugin, state } = createHarness([mk(idStale), mk(idFuture), mk(idOk)]);
            await seed(plugin, state, null, payments, periods);
            const result = await plugin._reconcileSubscriptionStartDates();
            assert.equal(result.checked, 3, 'all assets are checked');
            assert.equal(result.synced, 1, 'only the stale one is synced');
            const byId = id => state['assets.json'].assets.find(a => a.id === id).acquiredOn;
            assert.equal(byId(idStale), pastStart, 'stale asset follows its earliest period');
            assert.equal(byId(idFuture), dateKeyOffset(-40), 'a subscription that has not started keeps its recorded start date');
            assert.equal(byId(idOk), dateKeyOffset(-40), 'a consistent asset is untouched');
            await plugin.storage.readFormalV2DomainSnapshot();
        }

        // R-3：插件已卸载 → 直接返回，不碰数据
        {
            const fixture = twoPeriodFixture();
            const { plugin, state } = await harnessWithFixture(fixture);
            plugin._unloaded = true;
            const before = JSON.stringify(state['assets.json']);
            const result = await plugin._reconcileSubscriptionStartDates();
            assert.deepEqual(result, { checked: 0, synced: 0 }, 'no-op after unload');
            assert.equal(JSON.stringify(state['assets.json']), before, 'nothing is written');
            plugin._unloaded = false;
        }

        // R-4：加载挂钩确实存在（静态断言——loadAssets 不在 harness 的自动化路径里）
        assert.match(source, /void this\._reconcileSubscriptionStartDates\(\)\.catch\(/,
            'loadAssets kicks off the one-time reconciliation silently');
    }

    // ---------- D-1：删除已编辑的周期后，面板报表必须可用（用户实测回归） ----------
    //   v3.0.0 首版只放宽了存储层的引用校验，报表层（api/report.js）有一份重复校验没同步：
    //   删除后留下的 void 前身记录指向已 void 的付款 → 面板顶部「正式报表数据不可用
    //   subscriptionPeriods[i].paymentEventId has incompatible semantics」。
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        // 编辑 A 的日期（金额未变 → 前身记录与现存记录共用同一笔付款），再删除 A。
        const newStart = dateKeyOffset(-39);
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: PERIOD_A_ID, startDate: newStart, endDate: dateKeyOffset(5) });
        const editedA = activePeriods(state).find(r => r.startDate === newStart);
        await plugin.deleteSubscriptionPeriod(SUB_ID, editedA.id);
        const voidedPredecessor = state['subscriptionPeriods.json'].records.find(r => r.id === PERIOD_A_ID);
        assert.equal(voidedPredecessor.paymentEventId, PAY_A_ID, 'precondition: the voided predecessor still references its original payment');
        assert.ok(state['financialEvents.json'].events.find(e => e.id === PAY_A_ID).voidedAt, 'precondition: that payment is voided by the deletion');

        let report = null;
        try { report = plugin._buildFullFormalReport(); } catch (error) { report = error; }
        assert.ok(!(report instanceof Error), 'the formal report must stay available after deleting an edited period, got: ' + (report && report.message));
        assert.ok(report && typeof report === 'object', 'a report object is returned');

        // 面板整体渲染也不得落到「正式报表数据不可用」
        const doc = global.document;
        const dock = doc.createElement('div');
        doc.body.appendChild(dock);
        plugin.dockElement = dock;
        plugin.renderDock();
        assert.equal(dock.innerHTML.indexOf('正式报表数据不可用'), -1,
            'the dock must not show the formal-data-unavailable error');
        assert.equal(dock.innerHTML.indexOf('incompatible semantics'), -1, 'no raw validation message on the dock');
        plugin.dockElement = null;
        dock.remove();
    }

    // ---------- U-0：subtractBillingCycle（补录默认值的周期逆运算） ----------
    {
        assert.equal(subtractBillingCycle('2026-10-19', 'monthly'), '2026-09-19');
        assert.equal(subtractBillingCycle('2026-10-19', 'quarterly'), '2026-07-19');
        assert.equal(subtractBillingCycle('2026-10-19', 'halfYearly'), '2026-04-19');
        assert.equal(subtractBillingCycle('2026-10-19', 'yearly'), '2025-10-19');
        assert.equal(subtractBillingCycle('2026-01-15', 'monthly'), '2025-12-15', 'January crosses the year boundary');
        assert.equal(subtractBillingCycle('2026-03-31', 'monthly'), '2026-02-28', 'month end clamps to the shorter month');
        assert.equal(subtractBillingCycle('2024-03-31', 'yearly'), '2023-03-31');
        assert.equal(subtractBillingCycle('2025-03-31', 'yearly'), '2024-03-31', 'leap-year February keeps the 31st when the target month is long enough');
        const nonLeapMonthEnd = getSubscriptionBackfillDefaultDates('2026-03-29', 'monthly', '2026-02-01', '2026-03-28');
        assert.deepEqual(nonLeapMonthEnd, { startDate: '2026-02-28', endDate: '2026-03-28' },
            'non-leap month-end backfill ends immediately before the following period even when the start was clamped');
        assert.equal(addDays(nonLeapMonthEnd.endDate, 1), '2026-03-29',
            'the inclusive default end is contiguous with the following period start');
        const leapMonthEnd = getSubscriptionBackfillDefaultDates('2024-03-31', 'monthly', '2024-02-01', '2024-03-30');
        assert.deepEqual(leapMonthEnd, { startDate: '2024-02-29', endDate: '2024-03-30' },
            'leap-year month-end backfill retains February 29 and closes on March 30');
        assert.equal(addDays(leapMonthEnd.endDate, 1), '2024-03-31',
            'leap-year inclusive end meets the next period without a gap or overlap');
        const yearBoundary = getSubscriptionBackfillDefaultDates('2025-01-31', 'monthly', '2024-12-01', '2025-01-30');
        assert.deepEqual(yearBoundary, { startDate: '2024-12-31', endDate: '2025-01-30' },
            'month-end backfill crossing the year boundary preserves the following period boundary');
        assert.equal(addDays(yearBoundary.endDate, 1), '2025-01-31',
            'year-boundary inclusive end is exactly the previous day');
        assert.deepEqual(getSubscriptionBackfillDefaultDates('2024-02-29', 'yearly'),
            { startDate: '2023-02-28', endDate: '2024-02-28' }, 'a yearly period before leap day includes February 28');
        assert.deepEqual(getSubscriptionBackfillDefaultDates('2026-03-31', 'monthly', '2026-03-10', '2026-03-24'),
            { startDate: '2026-03-10', endDate: '2026-03-24' }, 'both the gap floor and today constrain the default');
        assert.deepEqual(getSubscriptionBackfillDefaultDates('2026-03-31', 'monthly', '2026-03-25', '2026-03-24'),
            { startDate: '', endDate: '' }, 'no historical day is available in a future gap');
        // 不重叠性质：往前推一周期后的整期，结束日严格早于原日期（任何月份 / 周期）。
        for (const cycle of ['monthly', 'quarterly', 'halfYearly', 'yearly']) {
            for (const day of ['2026-01-31', '2026-02-28', '2026-03-31', '2026-05-31', '2026-08-04', '2026-11-01', '2026-12-31']) {
                const previousStart = subtractBillingCycle(day, cycle);
                assert.ok(getSubscriptionPeriodEnd(previousStart, cycle) < day,
                    `previous ${cycle} period before ${day} never overlaps it`);
            }
        }
    }

    // ---------- U-1：补录 sheet 结构 + 智能默认值 ----------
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
        // 默认 = 最早一期（A）之前的那一期：资产当前为年付，往前推一年；结束日紧挨 A 开始日的前一天。
        const expectedStart = subtractBillingCycle(fixture.periodA.startDate, 'yearly');
        assert.equal(backfillForm.querySelector('[name="startDate"]').value, expectedStart,
            'backfill start date defaults to one cycle before the earliest period');
        const defaultEnd = backfillForm.querySelector('[name="endDate"]').value;
        assert.equal(defaultEnd, addDays(fixture.periodA.startDate, -1), 'the yearly backfill ends immediately before A, including leap-day boundaries');
        assert.ok(defaultEnd < fixture.periodA.startDate, 'default backfill period never overlaps the earliest period');
        assert.equal(backfillForm.querySelector('[name="amount"]').value, minorToMajorString(3000, 'CNY'),
            'backfill amount defaults to the earliest payment amount');
        const today = dateKeyOffset(0);
        const startCell = backfillForm.querySelector('[data-am-datepicker="startDate"]');
        const endCell = backfillForm.querySelector('[data-am-datepicker="endDate"]');
        // 不传 scope = 「最早一期之前」这一段：上界 = 最早一期开始日的前一天（与今天取小），下界不限。
        assert.equal(startCell.getAttribute('data-am-max'), dateKeyOffset(-41),
            'start date is capped by the scope ceiling (earliest period start - 1, earlier than today)');
        assert.equal(startCell.getAttribute('data-am-min'), null, 'the region before the earliest period has no lower bound');
        assert.equal(endCell.getAttribute('data-am-max'), dateKeyOffset(-41),
            'backfill end date is capped by the earliest period start - 1');
        assert.equal(endCell.getAttribute('data-am-min'), expectedStart, 'backfill end date cannot precede the start date');
        assert.match(backfillForm.querySelector('.am-product-hint').textContent, new RegExp(dateKeyOffset(-41)),
            'the hint states the scope ceiling');
        backfillMask.remove();
    }

    // ---------- U-2：编辑周期 sheet 按边界规则渲染（相连锁定 / 空档限定范围） ----------
    {
        const fixture = twoPeriodFixture();   // A [-40d, +5d] 与 B [+6d, +36d] 相连
        const { plugin } = await harnessWithFixture(fixture);

        // A：没有前一期 → 开始不限下界；与 B 相连 → 结束锁定
        const maskA = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_A_ID);
        const formA = maskA.querySelector('form[data-period-form]');
        const startCellA = formA.querySelector('[data-am-datepicker="startDate"]');
        assert.ok(startCellA, 'earliest period keeps an editable start date');
        assert.equal(startCellA.getAttribute('data-am-min'), null, 'earliest period start has no lower bound');
        assert.equal(startCellA.getAttribute('data-am-max'), fixture.periodA.endDate,
            'start date cannot pass the period end');
        assert.equal(formA.querySelector('[data-am-datepicker="endDate"]'), null,
            'end date connected to the next period is locked (no date picker)');
        assert.equal(formA.querySelector('input[name="endDate"]').value, fixture.periodA.endDate,
            'locked end date still carries its value for save');
        assert.match(formA.querySelector('.am-period-lock').textContent, /下一期/, 'locked boundary is labelled with the reason');
        assert.equal(formA.querySelector('input[name="amount"]').value, minorToMajorString(3000, 'CNY'), 'amount input is prefilled with the period payment');
        maskA.remove();

        // B：与 A 相连 → 开始锁定；没有后一期 → 结束不限上界
        const maskB = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_B_ID);
        const formB = maskB.querySelector('form[data-period-form]');
        assert.equal(formB.querySelector('[data-am-datepicker="startDate"]'), null,
            'start date connected to the previous period is locked (no date picker)');
        const endCellB = formB.querySelector('[data-am-datepicker="endDate"]');
        assert.ok(endCellB, 'latest period keeps an editable end date');
        assert.equal(endCellB.getAttribute('data-am-max'), null, 'latest period end has no upper bound');
        assert.equal(endCellB.getAttribute('data-am-min'), fixture.periodB.startDate, 'end date cannot precede the period start');
        maskB.remove();
    }

    // ---------- U-3：中间相连周期两侧锁定；空档一侧可在空档内调整；空档标注；底部添加入口 ----------
    {
        // A / B / C 三期相连，D 之前留空档：C 结束 -309，D 开始 -270 → 空档 38 天（-308 .. -271）。
        const startA = dateKeyOffset(-400), endA = dateKeyOffset(-371);
        const startB = dateKeyOffset(-370), endB = dateKeyOffset(-340);
        const startC = dateKeyOffset(-339), endC = dateKeyOffset(-309);
        const startD = dateKeyOffset(-270), endD = dateKeyOffset(-240);
        const PERIOD_C_ID = 'e3100000-0000-4000-8000-000000000003';
        const PERIOD_D_ID = 'e3100000-0000-4000-8000-000000000004';
        const PAY_C_ID = 'e4100000-0000-4000-8000-000000000003';
        const PAY_D_ID = 'e4100000-0000-4000-8000-000000000004';
        const asset = subscriptionAsset();
        const payments = [payment(PAY_A_ID, startA, 3000), payment(PAY_B_ID, startB, 3000), payment(PAY_C_ID, startC, 3000), payment(PAY_D_ID, startD, 3000)];
        const periods = [
            period(PERIOD_A_ID, startA, endA, PAY_A_ID), period(PERIOD_B_ID, startB, endB, PAY_B_ID),
            period(PERIOD_C_ID, startC, endC, PAY_C_ID), period(PERIOD_D_ID, startD, endD, PAY_D_ID),
        ];
        const { plugin } = createHarness([asset]);
        await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: {
            financialEvents: payments, subscriptionPeriods: periods,
        } }));
        plugin._financialEvents = payments.slice();
        plugin._subscriptionPeriods = periods.slice();
        plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
        plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
        plugin._formalDomainStateSnapshot.assets = [asset];

        // B：前后都相连 → 两侧锁定，只能改金额
        const maskB = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_B_ID);
        const formB = maskB.querySelector('form[data-period-form]');
        assert.equal(formB.querySelectorAll('[data-am-datepicker]').length, 0,
            'a period connected on both sides has no date pickers (dates locked)');
        assert.equal(formB.querySelectorAll('.am-period-lock').length, 2, 'both locked boundaries are labelled');
        assert.match(formB.querySelector('.am-product-hint').innerHTML, /前后两期相连/, 'hint explains both sides are connected');
        assert.ok(formB.querySelector('input[name="amount"]'), 'amount stays editable on a fully locked period');
        maskB.remove();

        // C：与 B 相连 → 开始锁定；后面是空档 → 结束可在空档内往后调，上界 = D 开始日 - 1
        const maskC = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_C_ID);
        const formC = maskC.querySelector('form[data-period-form]');
        assert.equal(formC.querySelector('[data-am-datepicker="startDate"]'), null,
            'start date connected to the previous period is locked');
        assert.equal(formC.querySelector('[data-am-datepicker="endDate"]').getAttribute('data-am-max'), dateKeyOffset(-271),
            'end date can only extend within the gap (next period start - 1 day)');
        maskC.remove();

        // D：前面是空档 → 开始可在空档内往前调，下界 = C 结束日 + 1；没有后一期 → 结束不限
        const maskD = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_D_ID);
        const formD = maskD.querySelector('form[data-period-form]');
        assert.equal(formD.querySelector('[data-am-datepicker="startDate"]').getAttribute('data-am-min'), dateKeyOffset(-308),
            'start date can only move within the gap (previous period end + 1 day)');
        assert.equal(formD.querySelector('[data-am-datepicker="endDate"]').getAttribute('data-am-max'), null,
            'latest period end has no upper bound');
        maskD.remove();

        // 用户实测场景：相连的中间周期不会再撞上重叠报错——两侧锁定，提交也不会改动日期。
        const before = JSON.stringify(plugin._subscriptionPeriods.map(r => [r.id, r.startDate, r.endDate]));
        await plugin.updateSubscriptionPeriod(SUB_ID, { periodId: PERIOD_B_ID, startDate: startB, endDate: endB, amount: '45' });
        const after = plugin._subscriptionPeriods.filter(r => !r.voidedAt).map(r => [r.startDate, r.endDate]);
        assert.ok(after.some(([s, e]) => s === startB && e === endB), 'locked-middle-period edit keeps its dates');

        // 时间轴：空档标注「停用 38 天」；底部「添加历史记录」；标题行无按钮
        await plugin.openFormalProductCard(asset.id);
        const card = plugin._productCardHost && plugin._productCardHost.querySelector('.am-product-card-mask .am-product-card');
        assert.ok(card, 'detail card rendered');
        assert.match(card.innerHTML, /停用 38 天/, 'the gap between C and D is labelled with its length');
        assert.equal(card.querySelectorAll('.am-product-timeline__gap:not(.am-product-timeline__gap--leading)').length, 1,
            'only the real gap between periods renders a gap row (connected periods do not)');
        // C 与 D 之间的空档本身就是补录入口，作用域 = 这段空档（更早一期 | 更晚一期）。
        const gapEntry = card.querySelector('[data-period-add="' + PERIOD_C_ID + '|' + PERIOD_D_ID + '"]');
        assert.ok(gapEntry, 'the C–D gap is a backfill entry scoped to that gap');
        assert.ok(gapEntry.closest('.am-product-timeline__gap'), 'the gap entry sits on the timeline line');
        assert.equal(gapEntry.textContent.replace(/\s+/g, ''), '停用38天·补录', 'the gap entry is labelled with its length and the action');
        // 底部延续节点：作用域 = 最早一期之前。
        const addButton = card.querySelector('[data-period-add="|' + PERIOD_A_ID + '"]');
        assert.ok(addButton, 'the bottom node is the entry for the region before the earliest period');
        const addRow = addButton.closest('.am-product-timeline__item--add');
        assert.ok(addRow, 'the bottom node is the continuation node of the timeline');
        const timeline = card.querySelector('.am-product-timeline');
        assert.equal(timeline.lastElementChild, addRow, 'the continuation node is the last element of the timeline');
        // 最新一期（D）结束在今天之前 → 顶部一行「待续订 N 天 · 续订」（该资产开着自动续费）。
        const trailing = card.querySelector('[data-trailing-renew]');
        assert.ok(trailing, 'a trailing uncovered stretch before today renders a renew entry');
        assert.equal(trailing.textContent.replace(/\s+/g, ''), '待续订240天·续订', 'the trailing row is labelled with its length and the renew action');
        assert.ok(tailing(timeline, trailing.closest('.am-product-timeline__gap')), 'the trailing row is the first element of the timeline');
        assert.equal(card.querySelectorAll('.am-subscription-history__header').length, 0, 'no header button');
        assert.equal(card.querySelectorAll('[data-period-menu]').length, 4, 'every period renders a ••• menu trigger');
        assert.equal(card.querySelectorAll('[data-period-edit], [data-period-delete]').length, 0, 'no inline edit / delete buttons');
        void before;
    }

    // ---------- U-4：日期选择器可选范围（范围外置灰 / 越界翻页禁用） ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);
        const doc = global.document;
        const root = doc.createElement('span');
        root.setAttribute('data-am-datepicker', 'd');
        root.setAttribute('data-am-shortcuts', 'today');
        root.setAttribute('data-am-min', '2026-06-10');
        root.setAttribute('data-am-max', '2026-06-20');
        root.innerHTML = '<input type="hidden" name="d" value="2026-06-15"><button type="button" data-am-date-trigger></button>';
        doc.body.appendChild(root);
        // linkedom 不把 element.onclick 赋值注册成监听：拦截 setter 取出生产代码绑定的开面板处理器。
        let clickHandler = null;
        Object.defineProperty(root.querySelector('[data-am-date-trigger]'), 'onclick', {
            set(fn) { clickHandler = fn; }, get() { return clickHandler; }, configurable: true,
        });
        plugin._bindAmDatepickers(root.parentNode);   // 生产传的是外层容器（querySelectorAll 只查后代）
        clickHandler({ preventDefault() {} });
        const panel = doc.querySelector('[data-datepicker-panel]');
        assert.ok(panel, 'date panel opens');
        const pickable = Array.from(panel.querySelectorAll('[data-dp-day]')).map(b => b.getAttribute('data-dp-day'));
        assert.equal(pickable.length, 11, 'only the 11 in-range days are pickable');
        assert.ok(pickable.every(iso => iso >= '2026-06-10' && iso <= '2026-06-20'), 'pickable days stay inside the range');
        assert.equal(panel.querySelectorAll('.am-datepicker__cell.is-disabled').length, 19, 'out-of-range days are rendered disabled');
        assert.ok(panel.querySelector('[data-dp-next]').hasAttribute('disabled'), 'navigating beyond the range month is disabled');
        assert.ok(panel.querySelector('[data-dp-prev]').hasAttribute('disabled'),
            'navigating before the range month is disabled too (the whole range sits in one month)');
        // 范围内「今天」快捷：面板年月固定为 2026-06，快捷是否可用取决于真实今天，仅断言存在。
        const shortcut = panel.querySelector('[data-dp-shortcut="today"]');
        assert.ok(shortcut, 'today shortcut is rendered');
        assert.ok(shortcut.hasAttribute('disabled'), 'the today shortcut is disabled when today is out of range');
        panel.remove();
        root.remove();

        // 跨月范围（5 月 10 日 ~ 6 月 20 日）：在 6 月可向前翻到 5 月，不可向后翻到 7 月。
        const root2 = doc.createElement('span');
        root2.setAttribute('data-am-datepicker', 'd');
        root2.setAttribute('data-am-min', '2026-05-10');
        root2.setAttribute('data-am-max', '2026-06-20');
        root2.innerHTML = '<input type="hidden" name="d" value="2026-06-15"><button type="button" data-am-date-trigger></button>';
        doc.body.appendChild(root2);
        let clickHandler2 = null;
        Object.defineProperty(root2.querySelector('[data-am-date-trigger]'), 'onclick', {
            set(fn) { clickHandler2 = fn; }, get() { return clickHandler2; }, configurable: true,
        });
        plugin._bindAmDatepickers(root2.parentNode);
        clickHandler2({ preventDefault() {} });
        const panel2 = doc.querySelector('[data-datepicker-panel]');
        assert.ok(!panel2.querySelector('[data-dp-prev]').hasAttribute('disabled'), 'a range starting in an earlier month allows navigating back');
        assert.ok(panel2.querySelector('[data-dp-next]').hasAttribute('disabled'), 'a range ending in the displayed month blocks navigating forward');
        panel2.remove();
        root2.remove();
    }

    // ---------- U-4b：日期选择器「不可选区间」——既有周期覆盖的日期置灰 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);
        const doc = global.document;
        const openPanel = (attrs, value) => {
            const leftover = doc.querySelector('[data-datepicker-panel]');
            if (leftover) leftover.remove();
            const root = doc.createElement('span');
            root.setAttribute('data-am-datepicker', 'd');
            Object.keys(attrs).forEach(key => root.setAttribute(key, attrs[key]));
            root.innerHTML = '<input type="hidden" name="d" value="' + value + '"><button type="button" data-am-date-trigger></button>';
            doc.body.appendChild(root);
            let clickHandler = null;
            Object.defineProperty(root.querySelector('[data-am-date-trigger]'), 'onclick', {
                set(fn) { clickHandler = fn; }, get() { return clickHandler; }, configurable: true,
            });
            plugin._bindAmDatepickers(root.parentNode);
            clickHandler({ preventDefault() {} });
            const panel = doc.querySelector('[data-datepicker-panel]');
            return { panel, root };
        };
        // 2026-06-10 ~ 06-20（含首尾 11 天）被既有周期占用 → 不可选，其余 19 天可选。
        const { panel, root } = openPanel({ 'data-am-block': '2026-06-10~2026-06-20' }, '2026-06-01');
        assert.equal(doc.querySelectorAll('[data-datepicker-panel]').length, 1, 'exactly one panel is open');
        const pickable = Array.from(panel.querySelectorAll('[data-dp-day]')).map(b => b.getAttribute('data-dp-day'));
        assert.equal(pickable.length, 19, 'days covered by an existing period (11 days) are not pickable');
        assert.ok(pickable.every(iso => iso < '2026-06-10' || iso > '2026-06-20'), 'pickable days avoid the blocked interval');
        assert.equal(panel.querySelectorAll('.am-datepicker__cell.is-disabled').length, 11, 'blocked days are rendered disabled');
        // 范围现读：改 data-am-block 后重新打开面板立即生效（无需重新绑定）。
        // 触发器是开关语义：先点一次收起，改属性后再点一次重开。
        root.setAttribute('data-am-block', '2026-06-01~2026-06-15');
        root.querySelector('[data-am-date-trigger]').onclick({ preventDefault() {} });
        assert.equal(doc.querySelector('[data-datepicker-panel]'), null, 'clicking the trigger again closes the panel');
        root.querySelector('[data-am-date-trigger]').onclick({ preventDefault() {} });
        const panel2 = doc.querySelector('[data-datepicker-panel]');
        const pickable2 = Array.from(panel2.querySelectorAll('[data-dp-day]')).map(b => b.getAttribute('data-dp-day'));
        assert.equal(pickable2.length, 15, 'the blocked interval is re-read on every open');
        assert.ok(pickable2.every(iso => iso > '2026-06-15'), 'after tightening the attribute only later days remain');
        panel2.remove();
        root.remove();
    }

    // ---------- U-5：空档内补录——sheet 作用域限定在这段空档，默认 = 紧挨后一期之前的那一期 ----------
    {
        const startA = dateKeyOffset(-400), endA = dateKeyOffset(-371);
        const startB = dateKeyOffset(-370), endB = dateKeyOffset(-340);
        const startC = dateKeyOffset(-339), endC = dateKeyOffset(-309);
        const startD = dateKeyOffset(-270), endD = dateKeyOffset(-240);   // C 与 D 之间空档 -308 .. -271
        const PERIOD_C_ID = 'e3100000-0000-4000-8000-000000000003';
        const PERIOD_D_ID = 'e3100000-0000-4000-8000-000000000004';
        const PAY_C_ID = 'e4100000-0000-4000-8000-000000000003';
        const PAY_D_ID = 'e4100000-0000-4000-8000-000000000004';
        const asset = subscriptionAsset();
        const payments = [payment(PAY_A_ID, startA, 3000), payment(PAY_B_ID, startB, 3000), payment(PAY_C_ID, startC, 3000), payment(PAY_D_ID, startD, 3000)];
        const periods = [
            period(PERIOD_A_ID, startA, endA, PAY_A_ID), period(PERIOD_B_ID, startB, endB, PAY_B_ID),
            period(PERIOD_C_ID, startC, endC, PAY_C_ID), period(PERIOD_D_ID, startD, endD, PAY_D_ID),
        ];
        const { plugin, state } = createHarness([asset]);
        await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: { financialEvents: payments, subscriptionPeriods: periods } }));
        plugin._financialEvents = payments.slice();
        plugin._subscriptionPeriods = periods.slice();
        plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
        plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
        plugin._formalDomainStateSnapshot.assets = [asset];
        const gapFloor = dateKeyOffset(-308), gapCeiling = dateKeyOffset(-271);

        // 时间轴上的空档徽标 → 以「这段空档」为作用域打开补录 sheet。
        const mask = plugin.openSubscriptionBackfillSheet(SUB_ID, null, { earlierId: PERIOD_C_ID, laterId: PERIOD_D_ID });
        const form = mask.querySelector('form[data-backfill-form]');
        const startInput = form.querySelector('input[name="startDate"]');
        const endInput = form.querySelector('input[name="endDate"]');
        const startCell = form.querySelector('[data-am-datepicker="startDate"]');
        const endCell = form.querySelector('[data-am-datepicker="endDate"]');
        const cycleInput = form.querySelector('input[name="cycle"]');
        const pick = (input, value) => { input.value = value; input.dispatchEvent(new global.window.Event('change', { bubbles: true })); };

        // 资产当前是年付：往前推一年放不进空档 → 钳制为整段空档。
        assert.equal(startInput.value, gapFloor, 'a default longer than the gap is clamped to the gap floor');
        assert.equal(endInput.value, gapCeiling, 'the end is clamped to the gap ceiling');
        // 两个选择器都只能落在空档内。
        assert.equal(startCell.getAttribute('data-am-min'), gapFloor, 'start date cannot leave the gap (floor)');
        assert.equal(startCell.getAttribute('data-am-max'), gapCeiling, 'start date cannot leave the gap (ceiling)');
        assert.equal(endCell.getAttribute('data-am-min'), gapFloor, 'end date cannot precede the gap floor');
        assert.equal(endCell.getAttribute('data-am-max'), gapCeiling, 'end date cannot exceed the gap ceiling');
        assert.match(form.querySelector('.am-product-hint').textContent, new RegExp(gapFloor + ' ~ ' + gapCeiling),
            'the hint states the gap bounds');

        // 换成月付（没动过日期）→ 默认变成紧挨 D 之前的那一个月。
        cycleInput.value = 'monthly';
        pick(cycleInput, 'monthly');
        const monthBeforeD = subtractBillingCycle(startD, 'monthly');
        assert.equal(startInput.value, monthBeforeD, 'default start = one cycle before the following period');
        assert.equal(endInput.value, gapCeiling, 'default end = the day before the following period');
        assert.equal(endCell.getAttribute('data-am-min'), monthBeforeD, 'end picker floor follows the start date');

        // 在空档里往前调开始日：一整月放得下 → 按周期推算；放不下（跨过后一期）→ 钳制在后一期开始日的前一天。
        pick(startInput, dateKeyOffset(-302));
        assert.equal(endInput.value, getSubscriptionPeriodEnd(dateKeyOffset(-302), 'monthly'), 'a full monthly period from the new start is kept');
        pick(startInput, dateKeyOffset(-300));
        const monthEnd = getSubscriptionPeriodEnd(dateKeyOffset(-300), 'monthly');
        assert.equal(endInput.value, monthEnd > gapCeiling ? gapCeiling : monthEnd, 'a 30-day window clips only months that would overrun it');
        assert.ok(endInput.value <= gapCeiling, 'the end stays inside the gap');
        pick(startInput, dateKeyOffset(-280));
        assert.equal(endInput.value, gapCeiling, 'the end is clamped to the gap ceiling when the period would cross it');
        // 手动改结束日 → 保留；再把开始日调到它之后 → 回到自动推算（不会出现结束早于开始）。
        pick(endInput, dateKeyOffset(-275));
        assert.equal(endInput.value, dateKeyOffset(-275), 'a manual end date inside the gap is kept');
        pick(startInput, dateKeyOffset(-272));
        assert.ok(endInput.value >= dateKeyOffset(-272), 'the end is never earlier than the start after moving the start');
        assert.equal(endCell.getAttribute('data-am-min'), dateKeyOffset(-272), 'end picker floor follows the new start');
        mask.remove();

        // 真正补进空档：引擎接受，时间轴上该空档消失。
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: gapFloor, endDate: gapCeiling, amountMinor: 1234 });
        const gaps = plugin._subscriptionPeriods.filter(r => r.assetId === SUB_ID && !r.voidedAt);
        const covered = gaps.slice().sort((l, r) => l.startDate.localeCompare(r.startDate));
        for (let i = 1; i < covered.length; i++) {
            assert.ok(addDays(covered[i - 1].endDate, 1) === covered[i].startDate, 'periods are contiguous after filling the gap: ' + covered[i].id);
        }
        assert.equal(state['financialEvents.json'].events.filter(e => e.amountMinor === 1234 && !e.voidedAt).length, 1, 'the gap payment is recorded');
    }

    // ---------- U-6：编辑周期 sheet——开始 / 结束互为约束 ----------
    {
        const fixture = twoPeriodFixture();
        const only = { asset: fixture.asset, payA: fixture.payA, periodA: fixture.periodA };
        const { plugin } = createHarness([only.asset]);
        await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: { financialEvents: [only.payA], subscriptionPeriods: [only.periodA] } }));
        plugin._financialEvents = [only.payA];
        plugin._subscriptionPeriods = [only.periodA];
        plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
        plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
        plugin._formalDomainStateSnapshot.assets = [only.asset];

        const mask = plugin.openSubscriptionPeriodSheet(SUB_ID, PERIOD_A_ID);
        const form = mask.querySelector('form[data-period-form]');
        const startCell = form.querySelector('[data-am-datepicker="startDate"]');
        const endCell = form.querySelector('[data-am-datepicker="endDate"]');
        assert.ok(startCell && endCell, 'the only period has both dates adjustable');
        assert.equal(startCell.getAttribute('data-am-max'), fixture.periodA.endDate, 'start is capped by the current end date');
        assert.equal(endCell.getAttribute('data-am-min'), fixture.periodA.startDate, 'end is floored by the current start date');
        const pick = (name, value) => {
            const input = form.querySelector('input[name="' + name + '"]');
            input.value = value;
            input.dispatchEvent(new global.window.Event('change', { bubbles: true }));
        };
        pick('endDate', dateKeyOffset(-30));
        assert.equal(startCell.getAttribute('data-am-max'), dateKeyOffset(-30), 'moving the end earlier tightens the start cap');
        pick('startDate', dateKeyOffset(-35));
        assert.equal(endCell.getAttribute('data-am-min'), dateKeyOffset(-35), 'moving the start later raises the end floor');
        mask.remove();
    }

    // ---------- U-7：「•••」菜单——编辑 / 删除流程 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin, state } = await harnessWithFixture(fixture);
        const calls = [];
        plugin.showToast = message => calls.push('toast ' + message);
        plugin._reopenProductCardKeepingScroll = id => calls.push('reopen ' + id);
        let confirmOptions = null;
        plugin._openScopedConfirm = (_host, options) => { confirmOptions = options; };

        const items = plugin._subscriptionPeriodMenuItems(fixture.asset, fixture.periodB, null);
        assert.deepEqual(items.map(item => item.key), ['edit', 'delete'], 'two periods → edit and delete');
        assert.equal(items[1].danger, true, 'delete is the dangerous item');

        items[0].click();
        const sheet = global.document.querySelector('form[data-period-form]');
        assert.ok(sheet, 'the edit item opens the period edit sheet');
        assert.equal(sheet.querySelector('input[name="startDate"]').value, fixture.periodB.startDate, 'the sheet is bound to the chosen period');
        sheet.closest('.am-edit-sheet-mask').remove();

        items[1].click();
        assert.ok(confirmOptions, 'the delete item asks for confirmation first');
        assert.match(confirmOptions.title, /删除/, 'confirmation title names the action');
        assert.deepEqual(activePeriods(state).map(r => r.id), [PERIOD_A_ID, PERIOD_B_ID], 'nothing is deleted before confirming');
        await confirmOptions.onConfirm();
        assert.deepEqual(activePeriods(state).map(r => r.id), [PERIOD_A_ID], 'confirming deletes the chosen period');
        assert.ok(state['financialEvents.json'].events.find(e => e.id === PAY_B_ID).voidedAt, 'its payment is voided');
        assert.deepEqual(calls, ['toast ✓ 订阅周期已删除', 'reopen ' + SUB_ID], 'success toast then the card is reopened in place');
    }

    // ---------- U-8：入口接线（静态源码断言——linkedom 不注册 element.onclick，无法真实点击） ----------
    {
        assert.match(source, /node\.querySelectorAll\('\[data-period-add\]'\)\.forEach\(button => \{[\s\S]{0,500}?openSubscriptionBackfillSheet\(asset\.id, host, \{ earlierId: pair\[0\] \|\| '', laterId: pair\[1\] \|\| '' \}\)/,
            'timeline entries open the backfill sheet scoped to their own uncovered stretch');
        assert.match(source, /workflow\('\[data-trailing-renew\]', \(\) => this\.openRenewSheet\(asset\.id, host\)\);/,
            'the trailing stretch opens the renew sheet (its period may end after today)');
    }

    // ---------- U-9：连续补录——重开详情卡保留滚动位置 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);
        await plugin.openFormalProductCard(SUB_ID);
        const host = plugin._productCardHost;
        const bodyBefore = host.querySelector('.am-product-card__body');
        assert.ok(bodyBefore, 'product card body exists');
        let stored = 320;                       // linkedom 没有布局，用存取器模拟滚动位置
        Object.defineProperty(bodyBefore, 'scrollTop', { get: () => stored, set: value => { stored = value; }, configurable: true });
        await plugin._reopenProductCardKeepingScroll(SUB_ID, host);
        const bodyAfter = host.querySelector('.am-product-card__body');
        assert.ok(bodyAfter && bodyAfter !== bodyBefore, 'the card was rebuilt');
        assert.equal(bodyAfter.scrollTop, 320, 'the scroll position survives the reopen');
    }

    // ---------- U-10：友好报错映射 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);
        const map = message => plugin._friendlyPeriodError(new Error(message), 'fallback');
        assert.equal(map('subscription period overlaps an existing billing period: records[9] overlaps records[3] for assetId x'),
            '订阅周期不能与已有周期重叠', 'raw overlap details are replaced by a localized message');
        assert.equal(map('invalid subscription payment amount'), '请填写这一期的金额（需大于 0）');
        assert.equal(map('a backfilled subscription period must end on or before today'), '结束日期不能晚于今天');
        assert.equal(map('subscription period end date must not be before its start date'), '结束日期不能早于开始日期');
        assert.equal(map('something unexpected'), 'something unexpected', 'unknown errors pass through for diagnosis');
        assert.equal(plugin._friendlyPeriodError(null, 'fallback'), 'fallback');
    }

    // ---------- U-11：保存后详情卡原位换新（不闪一下） ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);
        await plugin.openFormalProductCard(SUB_ID);
        const host = plugin._productCardHost;
        const maskBefore = host.querySelector(':scope > .am-product-card-mask');
        assert.ok(maskBefore, 'product card is open');
        const relatedBefore = maskBefore.querySelector('.am-related-notes');
        assert.ok(relatedBefore, 'the related-notes section is mounted on first open');
        assert.equal(maskBefore.classList.contains('am-product-card-mask--noanim'), false,
            'a normal open keeps its entry animation');

        // 补录后原位换新
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-300), endDate: dateKeyOffset(-200), amountMinor: 7700 });
        await plugin._reopenProductCardKeepingScroll(SUB_ID, host);
        const maskAfter = host.querySelector(':scope > .am-product-card-mask');
        assert.ok(maskAfter && maskAfter !== maskBefore, 'the card node is replaced with a fresh one');
        assert.equal(maskBefore.isConnected, false, 'the old card node is detached');
        assert.equal(host.querySelectorAll(':scope > .am-product-card-mask').length, 1, 'exactly one card is open');
        assert.ok(maskAfter.classList.contains('am-product-card-mask--noanim'),
            'the replaced card does not replay the entry animation');
        assert.equal(maskAfter.querySelector('.am-related-notes'), relatedBefore,
            'the already rendered related-notes section is carried over (no loading flash)');
        assert.equal(maskAfter.querySelectorAll('.am-related-notes__loading').length, 0, 'no loading placeholder reappears');
        assert.equal(plugin._productCardHost, host, 'the product card host is still tracked');
        assert.match(maskAfter.innerHTML, new RegExp(dateKeyOffset(-300)), 'the refreshed card shows the backfilled period');

        // 普通打开不受影响：保留入场动画，笔记关联区重新挂载
        await plugin.openFormalProductCard(SUB_ID, host);
        const maskPlain = host.querySelector(':scope > .am-product-card-mask');
        assert.equal(maskPlain.classList.contains('am-product-card-mask--noanim'), false, 'a plain open keeps its entry animation');
        assert.notEqual(maskPlain.querySelector('.am-related-notes'), relatedBefore, 'a plain open remounts the related-notes section');

        // 就地模式但当前开的是别的资产 → 退化为普通重开
        const OTHER_ID = 'e2100000-0000-4000-8000-000000000009';
        const other = newFormalV2Asset({
            id: OTHER_ID, kind: 'physical', name: 'Other', status: 'active', currency: 'CNY',
            acquiredOn: dateKeyOffset(-10), statusChangedOn: dateKeyOffset(-10), tagIds: [], cover: { kind: 'none' }, notes: '',
            createdAt: NOW, updatedAt: NOW, details: { warrantyEndsOn: null, costGoal: null },
        });
        plugin.assets = [fixture.asset, other];
        await plugin.openFormalProductCard(OTHER_ID, host);
        await plugin.openFormalProductCard(SUB_ID, host, { inPlace: true });
        const masks = host.querySelectorAll(':scope > .am-product-card-mask');
        assert.equal(masks.length, 1, 'the other asset card is closed');
        assert.ok(masks[0].querySelector('[data-product-id="' + SUB_ID + '"]'), 'the requested card is open');
        assert.equal(masks[0].classList.contains('am-product-card-mask--noanim'), false,
            'falls back to a normal open when the open card is another asset');
    }

    // ---------- U-12：dock 宿主——保存末尾 renderDock 会清掉卡片，靠提交前快照原位换新 ----------
    {
        const fixture = twoPeriodFixture();
        const { plugin } = await harnessWithFixture(fixture);
        await plugin.openFormalProductCard(SUB_ID);
        const host = plugin._productCardHost;
        const maskBefore = host.querySelector(':scope > .am-product-card-mask');
        const relatedBefore = maskBefore.querySelector('.am-related-notes');
        let stored = 480;
        Object.defineProperty(maskBefore.querySelector('.am-product-card__body'), 'scrollTop',
            { get: () => stored, set: value => { stored = value; }, configurable: true });

        // 提交前快照 → 域方法保存 → renderDock 重置宿主（卡片连同 sheet 一起被清掉）→ 提交后原位换新。
        assert.ok(plugin._captureProductCardForRefresh(SUB_ID, host), 'the open card is captured before the mutation');
        await plugin.backfillSubscriptionPeriod(SUB_ID, { startDate: dateKeyOffset(-300), endDate: dateKeyOffset(-200), amountMinor: 7700 });
        maskBefore.remove();                                     // 模拟 this.dockElement.innerHTML = ...
        assert.equal(host.querySelector('.am-product-card-mask'), null, 'the card is gone after the dock re-render');
        stored = 0;                                               // 旧节点已不在 DOM，读不到滚动位置
        await plugin._reopenProductCardKeepingScroll(SUB_ID, host);
        const maskAfter = host.querySelector(':scope > .am-product-card-mask');
        assert.ok(maskAfter, 'the card is back');
        assert.equal(host.querySelectorAll(':scope > .am-product-card-mask').length, 1, 'exactly one card is open');
        assert.ok(maskAfter.classList.contains('am-product-card-mask--noanim'),
            'the restored card does not replay the entry animation (this was the visible flash)');
        assert.equal(maskAfter.querySelector('.am-product-card__body').scrollTop, 480, 'the scroll position comes from the pre-submit snapshot');
        assert.equal(maskAfter.querySelector('.am-related-notes'), relatedBefore,
            'the related-notes section node is carried over from the snapshot');
        assert.equal(maskAfter.querySelectorAll('.am-related-notes__loading').length, 0, 'no loading flash');
        assert.match(maskAfter.innerHTML, new RegExp(dateKeyOffset(-300)), 'the refreshed card shows the backfilled period');
        assert.equal(plugin._productCardRefreshState, null, 'the snapshot is consumed');

        // 没开详情卡时：快照为空，不影响任何流程。
        plugin.closeProductCard();
        assert.equal(plugin._captureProductCardForRefresh(SUB_ID, host), null, 'no open card → nothing to capture');
    }

    // ---------- U-13：从详情卡续订——保存后卡片原位刷新（此前卡片被清掉且不重开，直接消失） ----------
    {
        // 仅当期一期（未提前续订）：续订默认起始日 = 当期结束日 + 1，不会与既有周期重叠。
        const fixture = twoPeriodFixture();
        const { plugin } = createHarness([fixture.asset]);
        await plugin.storage.mutateFormalV2AssetDomain(() => ({ change: { financialEvents: [fixture.payA], subscriptionPeriods: [fixture.periodA] } }));
        plugin._financialEvents = [fixture.payA];
        plugin._subscriptionPeriods = [fixture.periodA];
        plugin._formalDomainStateSnapshot.financialEvents = plugin._financialEvents;
        plugin._formalDomainStateSnapshot.subscriptionPeriods = plugin._subscriptionPeriods;
        plugin._formalDomainStateSnapshot.assets = [fixture.asset];
        await plugin.openFormalProductCard(SUB_ID);
        const host = plugin._productCardHost;
        const relatedBefore = host.querySelector('.am-related-notes');
        plugin._validateFormBeforeSave = () => true;              // :invalid 伪类选择器 linkedom 编译不了
        const mask = plugin.openRenewSheet(SUB_ID, host);
        const form = mask.querySelector('form[data-renew-form]');
        const elements = new Proxy({}, { get: (_t, name) => form.querySelector(`[name="${String(name)}"]`) || undefined });
        Object.defineProperty(form, 'elements', { value: elements, configurable: true });
        await form.onsubmit({ preventDefault() {} });
        assert.equal(mask.isConnected, false, 'the renew sheet closes after saving');
        const card = host.querySelector(':scope > .am-product-card-mask');
        assert.ok(card, 'the product card is still open after renewing from it');
        assert.ok(card.classList.contains('am-product-card-mask--noanim'), 'refreshed in place without the entry animation');
        assert.equal(card.querySelector('.am-related-notes'), relatedBefore, 'related-notes section carried over');
        const latest = plugin._subscriptionPeriods.filter(r => r.assetId === SUB_ID && !r.voidedAt)
            .sort((l, r) => l.startDate.localeCompare(r.startDate)).pop();
        assert.ok(card.innerHTML.indexOf(latest.endDate) >= 0, 'the refreshed card shows the renewed expiry date');
        assert.ok(form.elements.cycle, 'sanity: the form controls were readable');
    }

    console.log('[v300-subscription-backfill] passed');
})().catch(error => { console.error('[v300-subscription-backfill] failed:', error.stack || error.message); process.exit(1); });

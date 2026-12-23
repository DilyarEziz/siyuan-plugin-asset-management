'use strict';

/**
 * v3.1.0 回归测试：产品卡 2.0（统一骨架 + 摘要条 + 进度条）+ 退役信息 + 首页卡片 + 矩阵 / 两列列表。
 *
 * 覆盖：
 *   R. 退役信息口径（_formalRetireInfo / _formatServiceDuration）
 *     R-1 在役 / 种草 → null（没退役不展示）；退役 → 退役日期 / 服役天数（含两端，最小 1）/ 最终日均
 *     R-2 退役日期非法 → 全部回落 null，不抛错；退役日早于开始日期按 1 天计
 *     R-3 服役时长格式：天 / 个月 / 年 / 年 + 月
 *   M. 摘要条 / 进度条 组件与比例计算（纯函数）
 *     M-1 _renderMetricStripHtml：三格、data-metric、单位、注释转义、variant、空值回落
 *     M-2 _renderProgressBarHtml：ratio 钳制 0~1、非法按 0、aria
 *     M-3 _warrantyProgressRatio / _periodProgressRatio / _prepaidUsage
 *     M-4 _formatSignedMinor：负数补符号、null 回落
 *   C. 产品卡（实物 / 订阅 / 买断 / 预付金额 / 预付次数 / 种草）
 *     C-1 在役卡：顶部摘要条（主题色变体），每类三格的 key 与数值；无退役入口
 *     C-2 退役卡：灰色摘要条（退役日期 / 服役时长 / 最终日均）；徽章「已退役」；「重新启用」在底部操作区
 *     C-3 订阅：在役 = 状态块 + 自动续费；过期 = 已过期；退役 = 到期日 + 自动续费记录 + 提醒，无「续订」入口
 *     C-4 买断：在役 = 「授权期限：永久买断」；退役后不出现「永久·无到期」
 *     C-5 预付：使用进度块；退役后收起快捷操作、保留「预付流水」、有效期不倒计时、剩余提示
 *     C-6 实物：目标日均价块（当前 / 目标 / 进度条）；保修块无图标 + 保修进度；退役后隐藏目标日均价，
 *         显示转让价格 / 退役备注；成本仅在净成本 ≠ 购买价格时单列
 *     C-7 骨架：头部不再有价格块（名称拿到整行宽度），名称带 title；每个数字只出现一次
 *     C-8 种草卡：绿色摘要条（期望价 / 心动值 / 已种草），无成本 / 保修 / 流水分区
 *   H. 首页卡片（列表 / 矩阵）
 *     H-1 退役资产徽章固定「已退役」，不再显示倒计时 / 待续订 / 已续订，也不再给续订入口
 *     H-2 退役资产日均冻结在退役日（最终日均），不随今天稀释
 *     H-3 矩阵卡固定槽位顺序；类型 chip 在封面行；可选操作行在分隔线之上；日均线在底部
 *     H-4 底部统一「标签 + 数值」；不含 am-card-daily-icon
 *     H-5 列表卡保持 top → 分隔线 → 底部 顺序（两列列表等高的结构前提）
 *   A. 卡片内操作
 *     A-1 「重新启用」：确认后 setStatus(active) + 提示 + 详情卡原位换新（摘要条回到在役态）
 *     A-2 退役订阅「自动续费」记录开关：切换后详情卡原位换新，提醒行随之消失
 *   I. i18n / 样式静态契约（含两列列表等高）
 *
 * 走 production 路径：addAsset / setStatus / recordPhysicalSaleAsset / toggleSubscriptionAutoRenew
 * -> _commitAssetAuditMutation -> storage.mutateFormalAssetDomain（含 assertFormalDomainSnapshot 严格校验）。
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness } = require('./formal-workflow-harness');
const { formatAmountMinor, daysBetween, todayISO } = require('../api/algorithms');
const { getSubscriptionPeriodEnd, newFormalV2Asset } = require('../api/assets');
const { describeWishlistHeartbeat } = require('../api/report');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src.template.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'index.css'), 'utf8');
const zh = require('../i18n/zh_CN.json');
const en = require('../i18n/en_US.json');

function dateKeyOffset(days) {
    const date = new Date(Date.now() + days * 86400000);
    return date.toISOString().slice(0, 10);
}

function dto(kind, name, extra) {
    return Object.assign({
        kind, name, status: 'active', currency: 'CNY', acquiredOn: '2025-01-10', statusChangedOn: '2025-01-10',
        tagIds: [], cover: { kind: 'none' }, notes: '',
    }, extra || {});
}

async function openCard(plugin, id) {
    await plugin.openFormalProductCard(id);
    return plugin._productCardHost.querySelector('.am-product-card');
}

const cell = (card, key) => card.querySelector('[data-metric="' + key + '"]');
const cellText = (card, key) => {
    const node = cell(card, key);
    return node ? {
        label: node.querySelector('.am-metric-stat__label').textContent,
        value: node.querySelector('.am-metric-stat__value').textContent,
        sub: node.querySelector('.am-metric-stat__sub').textContent,
    } : null;
};
// 卡片 HTML 里按「完整 class 标记」定位（am-asset-item__bottom 与 am-asset-item__bottom-right 只差后缀，裸 indexOf 会认错）
const classPos = (html, name) => html.indexOf('class="' + name + '"');
const sectionTitles = card => Array.from(card.querySelectorAll('.am-product-section > .am-product-section__title')).map(el => el.textContent);
const sectionByTitle = (card, title) => Array.from(card.querySelectorAll('.am-product-section'))
    .find(section => section.querySelector(':scope > .am-product-section__title') && section.querySelector(':scope > .am-product-section__title').textContent === title) || null;
const rowValues = section => Array.from(section.querySelectorAll('.am-product-detail-row')).map(row => ({
    label: row.querySelector('span').textContent,
    value: row.querySelector('strong').textContent,
}));

/** 一套覆盖三类五种 kind 的在役 + 退役 + 种草资产，全部走域方法产生 sidecar。 */
async function buildWorld() {
    const h = createHarness([]);
    const p = h.plugin;
    p._i18nMap = zh;
    p._runGuardedUiEffects = () => true;
    const made = {};

    const add = async (key, data, options) => {
        p.toasts.length = 0;
        const created = await p.addAsset(data, options);
        assert.equal(p.toasts.length, 0, 'addAsset must not toast an error: ' + p.toasts.join(' | '));
        made[key] = created;
        return created;
    };
    const retire = async (key, changedOn) => {
        await p.setStatus(made[key].id, 'retired', { changedOn });
        p.toasts.length = 0;
    };

    // —— 实物 ——
    await add('phyActive', dto('physical', '相机', { details: { warrantyEndsOn: dateKeyOffset(200), costGoal: { targetDailyAmountMinor: 1000, targetEndsOn: null } } }), { purchaseAmountMinor: 1499900 });
    await add('phyGoalDone', dto('physical', '已达标', { details: { warrantyEndsOn: null, costGoal: { targetDailyAmountMinor: 30000, targetEndsOn: null } } }), { purchaseAmountMinor: 1499900 });
    await add('phyPlain', dto('physical', 'plain physical', { details: { warrantyEndsOn: null, costGoal: null } }), { purchaseAmountMinor: 289900 });
    await add('phySold', dto('physical', '旧阅读器', { details: { warrantyEndsOn: '2025-06-01', costGoal: null } }), { purchaseAmountMinor: 99800 });
    await p.recordPhysicalSaleAsset(made.phySold.id, { priceMinor: 26000, soldOn: '2026-03-10', note: '同城面交' });

    // —— 虚拟 · 订阅 ——
    const subDetails = autoRenew => ({ planName: 'Pro', accountLabel: 'user@mail.com', billingPlan: { cycle: 'monthly' }, autoRenew });
    await add('subActive', dto('virtualSubscription', '在役订阅', { acquiredOn: dateKeyOffset(-10), statusChangedOn: dateKeyOffset(-10), details: subDetails(false) }),
        { purchaseAmountMinor: 3000, subscriptionPeriodEnd: dateKeyOffset(19) });
    await add('subMid', dto('virtualSubscription', '期内退役订阅', { acquiredOn: dateKeyOffset(-400), statusChangedOn: dateKeyOffset(-400), details: subDetails(false) }),
        { purchaseAmountMinor: 3000, subscriptionPeriodEnd: dateKeyOffset(-371) });
    await p._formalRenewSubscription(made.subMid.id, { startDate: dateKeyOffset(-35), cycle: 'monthly', amountMinor: 3000 });
    await p.toggleSubscriptionAutoRenew(made.subMid.id, true);
    await retire('subMid', dateKeyOffset(-20));
    await add('subEnded', dto('virtualSubscription', '到期后退役订阅', { acquiredOn: dateKeyOffset(-400), statusChangedOn: dateKeyOffset(-400), details: subDetails(false) }),
        { purchaseAmountMinor: 3000, subscriptionPeriodEnd: dateKeyOffset(-371) });
    await retire('subEnded', dateKeyOffset(-20));
    await add('subExpired', dto('virtualSubscription', '过期订阅', { acquiredOn: dateKeyOffset(-40), statusChangedOn: dateKeyOffset(-40), details: subDetails(false) }),
        { purchaseAmountMinor: 6000, subscriptionPeriodEnd: dateKeyOffset(-10) });

    // —— 虚拟 · 买断 ——
    await add('perpActive', dto('virtualPerpetual', '在役买断', { details: { licenseAccountLabel: 'dilyar' } }), { purchaseAmountMinor: 149900 });
    await add('perpRetired', dto('virtualPerpetual', '退役买断', { details: { licenseAccountLabel: null } }), { purchaseAmountMinor: 149900 });
    await retire('perpRetired', '2026-09-01');

    // —— 预付 ——
    await add('amtActive', dto('prepaidAmount', '在役储值卡', { details: { provider: 'Store', expiresOn: dateKeyOffset(60) } }), { purchaseAmountMinor: 50000 });
    await p.addPrepaidTransaction(made.amtActive.id, { type: 'outflow', date: '2026-01-15', amountMinor: 20000, note: '' });
    await add('amtRetired', dto('prepaidAmount', '退役储值卡', { details: { provider: 'Store', expiresOn: dateKeyOffset(60) } }), { purchaseAmountMinor: 50000 });
    await p.addPrepaidTransaction(made.amtRetired.id, { type: 'outflow', date: '2026-01-15', amountMinor: 12000, note: '' });
    await retire('amtRetired', dateKeyOffset(-100));
    await add('cntActive', dto('prepaidCount', '在役次卡', { details: { provider: 'Gym', expiresOn: null } }), { purchaseAmountMinor: 128000, prepaidOpeningCount: 10 });
    await add('cntRetired', dto('prepaidCount', '退役次卡', { details: { provider: 'Gym', expiresOn: null } }), { purchaseAmountMinor: 128000, prepaidOpeningCount: 10 });
    for (const day of ['2026-02-01', '2026-03-01', '2026-04-01']) await p.recordPrepaidConsumption(made.cntRetired.id, { count: 1, effectiveDate: day });
    await retire('cntRetired', dateKeyOffset(-100));
    // 余额已用完的退役卡（剩余提示不应出现）
    await add('amtEmpty', dto('prepaidAmount', '余额用尽储值卡', { details: { provider: 'Store', expiresOn: null } }), { purchaseAmountMinor: 20000 });
    await p.addPrepaidTransaction(made.amtEmpty.id, { type: 'outflow', date: '2026-01-15', amountMinor: 20000, note: '' });
    await retire('amtEmpty', dateKeyOffset(-30));

    // —— 种草（直接构造归一化资产 + 愿望事件，与种草池测试同款） ——
    const NOW = new Date().toISOString();
    const wishId = '9b100000-0000-4000-8000-000000000001';
    made.ipadWish = newFormalV2Asset({ id: wishId, kind: 'physical', name: 'iPad Pro', status: 'wishlist', currency: 'CNY', cover: { kind: 'none' },
        wishlist: { expectedAmountMinor: 829900, reason: '', targetGroup: 'physical' } }, { now: NOW, today: NOW.slice(0, 10) });
    made.ipadWish.wishlist.heartbeatTarget = 5;
    p.assets.push(made.ipadWish);
    p.wishlistEvents = [
        { id: '9c100000-0000-4000-8000-000000000001', eventType: 'expectedPriceChanged', sourceWishlistId: wishId, targetAssetId: null, targetKind: 'physical',
            sourceTargetGroup: 'physical', occurredAt: NOW, financialEventId: null, abandonReason: null, currency: 'CNY', previousAmountMinor: 900000, expectedAmountMinor: 829900, sourceSnapshot: null },
        { id: '9c100000-0000-4000-8000-000000000002', eventType: 'heartbeat', sourceWishlistId: wishId, targetAssetId: null, targetKind: 'physical',
            sourceTargetGroup: 'physical', occurredAt: NOW, financialEventId: null, abandonReason: null, currency: 'CNY', expectedAmountMinor: null, previousAmountMinor: null, sourceSnapshot: null },
    ];
    p._wishlistEventsLoaded = true;

    p.toasts.length = 0;
    // 域方法提交后资产对象会被替换（patch 产生新对象），这里统一换成当前对象，供断言直接使用。
    const current = key => p.assets.find(item => item.id === made[key].id);
    return { h, p, made: Object.fromEntries(Object.keys(made).map(key => [key, current(key)])) };
}

(async () => {
    const { p, made } = await buildWorld();
    const subMidEnd = getSubscriptionPeriodEnd(dateKeyOffset(-35), 'monthly');

    // ---------- R-1 / R-2 / R-3：退役信息口径 ----------
    {
        assert.equal(p._formalRetireInfo(made.perpActive, p._formalVm(made.perpActive)), null, 'R-1 active asset has no retire info');
        assert.equal(p._formalRetireInfo({ id: 'w1', kind: 'virtualPerpetual', status: 'wishlist' }, {}), null, 'R-1 wishlist has no retire info');
        assert.equal(made.subMid.status, 'retired', 'fixture: subscription is really retired');

        const retired = made.perpRetired;
        const vm = p._formalVm(retired);
        const info = p._formalRetireInfo(retired, vm);
        assert.equal(info.retiredOn, '2026-09-01', 'R-1 retiredOn = statusChangedOn');
        assert.equal(info.serviceDays, daysBetween(retired.acquiredOn, '2026-09-01') + 1, 'R-1 service days inclusive of both ends');
        assert.equal(info.netAmountMinor, vm.projection.financials.netAmountMinor, 'R-1 net cost comes from the projection');
        assert.equal(info.finalDailyMinor, Math.ceil(info.netAmountMinor / info.serviceDays), 'R-1 final daily = ceil(net / service days)');
        assert.equal(p._formalRetireInfo(retired, { projection: { financials: null } }).finalDailyMinor, null, 'R-2 projection without financials degrades to null');

        const broken = Object.assign({}, retired, { statusChangedOn: 'not-a-date' });
        const info3 = p._formalRetireInfo(broken, vm);
        assert.deepEqual([info3.retiredOn, info3.serviceDays, info3.finalDailyMinor], [null, null, null], 'R-2 invalid retire date degrades without throwing');
        // 退役日早于开始日期（脏数据）→ 服役天数按最小 1 天计，不出现 0 / 负数
        const inverted = Object.assign({}, retired, { statusChangedOn: '2024-01-01' });
        assert.equal(p._formalRetireInfo(inverted, vm).serviceDays, 1, 'R-2 retire date before acquiredOn clamps to one day');

        assert.equal(p._formatServiceDuration(0), '0 天', 'R-3 duration days (zero)');
        assert.equal(p._formatServiceDuration(5), '5 天', 'R-3 duration days');
        assert.equal(p._formatServiceDuration(45), '1 个月', 'R-3 duration months');
        assert.equal(p._formatServiceDuration(200), '7 个月', 'R-3 duration months (200 days)');
        assert.equal(p._formatServiceDuration(355), '1 年', 'R-3 355 days rounds up to one year');
        assert.equal(p._formatServiceDuration(365), '1 年', 'R-3 duration years');
        assert.equal(p._formatServiceDuration(487), '1 年 4 个月', 'R-3 duration years + months');
        assert.equal(p._formatServiceDuration(1257), '3 年 5 个月', 'R-3 duration years + months (1257)');
    }

    // ---------- M：摘要条 / 进度条 组件与比例计算 ----------
    {
        const html = p._renderMetricStripHtml([
            { key: 'price', label: '购买价格', value: '¥1.00', hero: true, sub: '<b>净</b>' },
            { key: 'daily', label: '日均', value: '¥0.10', unit: '/天', sub: null },
            { key: 'companion', label: '陪伴', value: '10', unit: '天' },
        ], 'retired');
        assert.match(html, /^<div class="am-metric-strip am-metric-strip--retired">/, 'M-1 strip root carries the variant class');
        assert.equal((html.match(/<div class="am-metric-stat/g) || []).length, 3, 'M-1 exactly three cells');
        assert.match(html, /<div class="am-metric-stat am-metric-stat--hero" data-metric="price"><span class="am-metric-stat__label">购买价格<\/span><span class="am-metric-stat__value">¥1\.00<\/span>/, 'M-1 hero cell, key and value');
        assert.match(html, /<span class="am-metric-stat__value">¥0\.10<span class="am-metric-stat__unit">\/天<\/span><\/span>/, 'M-1 unit span follows the value');
        assert.match(html, /<span class="am-metric-stat__sub">&lt;b&gt;净&lt;\/b&gt;<\/span>/, 'M-1 sub text is escaped');
        assert.match(html, /<span class="am-metric-stat__value">10<span class="am-metric-stat__unit">天<\/span><\/span><span class="am-metric-stat__sub"><\/span>/, 'M-1 missing sub still renders an empty slot');
        assert.match(p._renderMetricStripHtml([{ key: 'x', label: 'X' }], ''), /^<div class="am-metric-strip"><div class="am-metric-stat" data-metric="x"><span class="am-metric-stat__label">X<\/span><span class="am-metric-stat__value">—<\/span>/, 'M-1 active variant has no modifier; missing value falls back to an em dash');

        assert.match(p._renderProgressBarHtml(0.456, 'warning', '保修进度'),
            /^<div class="am-progress am-progress--warning" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="46" aria-label="保修进度"><span class="am-progress__fill" style="width:46%"><\/span><\/div>$/, 'M-2 progress bar markup');
        assert.match(p._renderProgressBarHtml(1.5, 'theme'), /aria-valuenow="100"/, 'M-2 ratio above 1 clamps to 100');
        assert.match(p._renderProgressBarHtml(-1, 'theme'), /aria-valuenow="0"/, 'M-2 ratio below 0 clamps to 0');
        assert.match(p._renderProgressBarHtml(null, 'theme'), /aria-valuenow="0"/, 'M-2 null ratio renders as 0');
        assert.match(p._renderProgressBarHtml(NaN, 'theme'), /aria-valuenow="0"/, 'M-2 NaN ratio renders as 0');
        assert.match(p._renderProgressBarHtml(0.5, 'theme'), /^<div class="am-progress am-progress--theme" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><span/, 'M-2 no aria-label when none is given');

        assert.equal(p._warrantyProgressRatio('2026-01-01', '2025-12-31'), null, 'M-3 non-positive warranty span → null');
        assert.equal(p._warrantyProgressRatio(null, '2027-01-01'), null, 'M-3 missing acquired date → null');
        assert.equal(p._warrantyProgressRatio('bad', '2027-01-01'), null, 'M-3 invalid acquired date → null');
        assert.equal(p._warrantyProgressRatio('2026-01-01', 'bad'), null, 'M-3 invalid warranty date → null');
        const today = todayISO();
        assert.equal(p._warrantyProgressRatio(today, today), null, 'M-3 same-day warranty span → null');
        assert.equal(p._warrantyProgressRatio(dateKeyOffset(-10), dateKeyOffset(10)), 0.5, 'M-3 warranty halfway');
        assert.equal(p._warrantyProgressRatio(dateKeyOffset(-30), dateKeyOffset(-10)), 1, 'M-3 expired warranty clamps to 1');
        assert.equal(p._warrantyProgressRatio(dateKeyOffset(10), dateKeyOffset(40)), 0, 'M-3 warranty not started clamps to 0');

        assert.equal(p._periodProgressRatio(null), null, 'M-3 missing period → null');
        assert.equal(p._periodProgressRatio({ startDate: today, endDate: today }), null, 'M-3 single-day period → null');
        assert.equal(p._periodProgressRatio({ startDate: 'bad', endDate: today }), null, 'M-3 invalid period dates → null');
        assert.equal(p._periodProgressRatio({ startDate: dateKeyOffset(10), endDate: dateKeyOffset(40) }), 0, 'M-3 period not started → 0');
        assert.equal(p._periodProgressRatio({ startDate: dateKeyOffset(-40), endDate: dateKeyOffset(-10) }), 1, 'M-3 period ended → 1');
        assert.equal(p._periodProgressRatio({ startDate: dateKeyOffset(-9), endDate: dateKeyOffset(10) }), 0.5, 'M-3 period halfway (inclusive endpoints)');

        const usage = p._prepaidUsage({ dimension: 'count', openingCount: 10, inflowCount: 0, outflowCount: 3, adjustCount: -1 });
        assert.deepEqual([usage.isAmount, usage.used, usage.total, usage.ratio], [false, 3, 10, 0.3], 'M-3 count usage leaves negative adjustment out of the total');
        assert.equal(p._prepaidUsage({ dimension: 'amount', openingAmountMinor: 100, inflowAmountMinor: 50, outflowAmountMinor: 30, adjustAmountMinor: 20 }).total, 170, 'M-3 amount usage adds a positive adjustment');
        assert.equal(p._prepaidUsage({ dimension: 'count', openingCount: 0, inflowCount: 0, outflowCount: 0, adjustCount: 0 }).ratio, null, 'M-3 no quota → null ratio');
        assert.equal(p._prepaidUsage(null), null, 'M-3 no projection → null');

        assert.equal(p._formatSignedMinor(-500, 'CNY'), '-¥5.00', 'M-4 negative amount gets a minus sign');
        assert.equal(p._formatSignedMinor(500, 'CNY'), formatAmountMinor(500, 'CNY'), 'M-4 non-negative amount unchanged');
        assert.equal(p._formatSignedMinor(null, 'CNY'), '—', 'M-4 null → dash');
        assert.throws(() => formatAmountMinor(-500, 'CNY'), RangeError, 'M-4 (why the helper exists) formatAmountMinor rejects negatives');
    }

    // ---------- C-1 / C-2 / C-7：在役 / 退役 的摘要条与骨架 ----------
    {
        for (const key of ['phyActive', 'phyGoalDone', 'subActive', 'perpActive', 'amtActive', 'cntActive']) {
            const card = await openCard(p, made[key].id);
            const body = card.querySelector('.am-product-card__body');
            const stripNode = card.querySelector('.am-metric-strip');
            assert.ok(stripNode, 'C-1 active card has a summary strip: ' + key);
            assert.equal(stripNode.classList.contains('am-metric-strip--retired'), false, 'C-1 active strip is not the retired variant: ' + key);
            assert.equal(card.querySelector('.am-metric-strip--retired'), null, 'C-1 active card has no retired strip: ' + key);
            assert.equal(stripNode.parentElement, body, 'C-1 strip lives at the top level of the card body: ' + key);
            assert.equal(body.firstElementChild, stripNode, 'C-1 strip is the first block of the body: ' + key);
            assert.equal(stripNode.querySelectorAll('.am-metric-stat').length, 3, 'C-1 strip has three cells: ' + key);
            assert.equal(card.querySelector('.am-product-card__costs'), null, 'C-7 header no longer carries a price block: ' + key);
            assert.equal(card.querySelector('.am-product-card__header .am-product-card__price'), null, 'C-7 header has no price element: ' + key);
            assert.equal(card.querySelector('.am-product-card__daily'), null, 'C-7 header has no daily pill: ' + key);
            assert.equal(card.querySelector('.am-product-card__name').getAttribute('title'), made[key].name, 'C-7 name carries the full name as its title: ' + key);
            assert.equal(card.querySelector('[data-formal-reactivate]'), null, 'C-1 active card has no reactivate entry: ' + key);
            assert.equal(card.querySelector('[data-retire-section]'), null, 'C-1 active card has no retire section: ' + key);
            assert.ok(card.querySelector('.am-product-card__actions [data-formal-edit]'), 'C-7 edit entry lives in the footer actions: ' + key);
            p.closeProductCard();
        }
        for (const key of ['phySold', 'subMid', 'subEnded', 'perpRetired', 'amtRetired', 'cntRetired', 'amtEmpty']) {
            const card = await openCard(p, made[key].id);
            const body = card.querySelector('.am-product-card__body');
            const stripNode = card.querySelector('.am-metric-strip--retired');
            assert.ok(stripNode, 'C-2 retired card renders the grey strip: ' + key);
            assert.equal(stripNode.parentElement, body, 'C-2 strip lives at the top level of the card body: ' + key);
            assert.equal(body.firstElementChild, stripNode, 'C-2 strip is the first block of the body: ' + key);
            assert.equal(stripNode.querySelectorAll('.am-metric-stat').length, 3, 'C-2 strip has three stats: ' + key);
            const info = p._formalRetireInfo(made[key], p._formalVm(made[key]));
            assert.equal(cellText(card, 'retired-on').label, '退役日期', 'C-2 first stat label: ' + key);
            assert.equal(cellText(card, 'retired-on').value, made[key].statusChangedOn, 'C-2 strip shows retire date: ' + key);
            assert.equal(cellText(card, 'service').label, '服役时长', 'C-2 second stat label: ' + key);
            assert.equal(cellText(card, 'service').value, p._formatServiceDuration(info.serviceDays), 'C-2 strip duration matches service days: ' + key);
            assert.equal(cellText(card, 'service').sub, '共 ' + info.serviceDays + ' 天', 'C-2 duration sub = total days: ' + key);
            assert.equal(cellText(card, 'final-daily').value, formatAmountMinor(info.finalDailyMinor, 'CNY') + '/天', 'C-2 strip final daily with per-day unit: ' + key);
            assert.equal(cellText(card, 'final-daily').sub, '服役期均摊', 'C-2 final daily sub: ' + key);
            assert.equal(card.querySelector('.am-product-card__status').textContent.trim(), '已退役', 'C-2 status badge reads 已退役: ' + key);
            const reactivate = card.querySelector('[data-formal-reactivate]');
            assert.ok(reactivate, 'C-2 retired card has a reactivate entry: ' + key);
            assert.ok(reactivate.closest('.am-product-card__actions'), 'C-2 reactivate entry lives in the footer actions: ' + key);
            assert.equal(reactivate.textContent.trim(), '重新启用', 'C-2 reactivate label: ' + key);
            assert.equal(card.querySelectorAll('[data-formal-reactivate]').length, 1, 'C-2 exactly one reactivate entry: ' + key);
            assert.equal(cell(card, 'companion'), null, 'C-2 retired card has no 陪伴 cell: ' + key);
            assert.doesNotMatch(body.textContent, /陪伴/, 'C-2 retired card has no 陪伴 text: ' + key);
            assert.ok(card.querySelector('.am-product-card__actions [data-formal-edit]'), 'C-2 retired card keeps the edit entry: ' + key);
            p.closeProductCard();
        }
    }

    // ---------- C-1：各类在役摘要条的三格内容 ----------
    {
        let card = await openCard(p, made.phyActive.id);
        assert.deepEqual(['price', 'daily', 'companion'].map(key => cellText(card, key).label), ['购买价格', '日均', '陪伴'], 'C-1 physical strip labels');
        assert.equal(cellText(card, 'price').value, '¥14,999.00', 'C-1 physical strip price = acquisition');
        assert.equal(cellText(card, 'price').sub, '', 'C-1 no sub when net equals price and no FX hint');
        assert.match(cellText(card, 'daily').value, /^¥[\d,.]+\/天$/, 'C-1 daily value carries /天');
        assert.equal(cellText(card, 'daily').sub, '自然摊销', 'C-1 physical daily source');
        assert.equal(cellText(card, 'companion').value, daysBetween(made.phyActive.acquiredOn, todayISO()) + '天', 'C-1 companion days counted from acquiredOn');
        assert.equal(cellText(card, 'companion').sub, '自 ' + made.phyActive.acquiredOn, 'C-1 companion sub is the start date');
        assert.equal(sectionTitles(card).includes('成本'), false, 'C-6 no cost section when net equals price');
        assert.doesNotMatch(card.textContent, /开始日期|日均来源/, 'C-6 start date / daily source are no longer duplicated as rows');
        assert.ok(card.querySelector('.am-metric-stat--hero'), 'C-1 first cell is the hero figure');
        p.closeProductCard();

        card = await openCard(p, made.subActive.id);
        assert.equal(cellText(card, 'price').label, '累计付费', 'C-1 subscription first cell = total paid');
        assert.equal(cellText(card, 'price').value, '¥30.00', 'C-1 subscription total paid');
        assert.equal(cellText(card, 'price').sub, '共 1 期', 'C-1 subscription sub = period count');
        assert.equal(cellText(card, 'daily').sub, '本期 30 天', 'C-1 subscription daily sub = current period length');
        const titles = sectionTitles(card).join('|');
        assert.ok(titles.indexOf('基础') >= 0 && titles.indexOf('基础') < titles.indexOf('到期') && titles.indexOf('到期') < titles.indexOf('订阅历程'), 'C-3 subscription sections: basics → expiry → history');
        assert.equal(sectionTitles(card).includes('成本'), false, 'C-3 subscription has no cost section (figures live in the strip)');
        const basics = rowValues(sectionByTitle(card, '基础'));
        assert.deepEqual(basics.map(item => item.label), ['类型', '套餐', '计费周期', '账号'], 'C-3 subscription basics rows');
        assert.equal(basics[2].value, '月度', 'C-3 billing cycle row uses the shared cycle label');
        p.closeProductCard();

        card = await openCard(p, made.perpActive.id);
        assert.equal(cellText(card, 'price').label, '购买价格', 'C-4 perpetual first cell = purchase price');
        assert.deepEqual(rowValues(sectionByTitle(card, '基础')).map(item => [item.label, item.value]), [['类型', '虚拟·买断'], ['授权期限', '永久买断'], ['账号', 'dilyar']], 'C-4 perpetual basics rows');
        assert.doesNotMatch(card.textContent, /永久·无到期/, 'C-4 the old empty-state bar is gone');
        assert.equal(sectionTitles(card).includes('到期'), false, 'C-4 perpetual has no expiry section');
        assert.equal(sectionTitles(card).includes('成本'), false, 'C-4 perpetual has no cost section');
        p.closeProductCard();

        card = await openCard(p, made.amtActive.id);
        assert.equal(cellText(card, 'balance').label, '余额', 'C-5 amount first cell = balance');
        assert.equal(cellText(card, 'balance').value, '¥300.00', 'C-5 balance comes from the projection');
        assert.equal(cellText(card, 'balance').sub, '已用 40%', 'C-5 balance sub = used share');
        const usageBlock = card.querySelector('[data-prepaid-usage]');
        assert.ok(usageBlock, 'C-5 amount card has a usage block');
        assert.match(usageBlock.textContent, /^已用¥200\.00共 ¥500\.00剩余 60%$/, 'C-5 usage block names used, total and remaining share');
        assert.equal(usageBlock.querySelector('.am-progress').getAttribute('aria-valuenow'), '40', 'C-5 usage bar = 40%');
        assert.ok(card.querySelector('[data-prepaid-quick="charge"]'), 'C-5 active prepaid keeps quick actions');
        assert.equal(sectionTitles(card).includes('成本'), false, 'C-5 no cost section on prepaid cards');
        assert.match(sectionByTitle(card, '预付权益').textContent, /^预付权益已用/, 'C-5 usage block opens the prepaid section');
        assert.match(card.textContent, new RegExp(made.amtActive.details.expiresOn + ' \\d+ 天后到期'), 'C-5 active prepaid keeps the countdown badge on 有效期');
        p.closeProductCard();

        card = await openCard(p, made.cntActive.id);
        assert.deepEqual(['remaining', 'per-use', 'companion'].map(key => cellText(card, key).label), ['剩余次数', '单次成本', '陪伴'], 'C-5 count strip labels');
        assert.equal(cellText(card, 'remaining').value, '10次', 'C-5 count first cell = remaining uses + unit');
        assert.equal(cellText(card, 'per-use').value, '¥128.00', 'C-5 per-use cost = price / acquired count');
        assert.equal(cellText(card, 'per-use').sub, '购入 ¥1,280.00', 'C-5 per-use sub = purchase price');
        assert.match(card.querySelector('[data-prepaid-usage]').textContent, /^已用0 次共 10 次剩余 100%$/, 'C-5 count usage block');
        p.closeProductCard();
    }

    // ---------- C-3：订阅的三种状态 ----------
    {
        let card = await openCard(p, made.subActive.id);
        let block = card.querySelector('.am-period-block');
        assert.ok(block, 'C-3 active subscription has a period block');
        assert.match(block.querySelector('.am-period-block__main').textContent, /^订阅至 20\d\d-/, 'C-3 active main line reads 订阅至…');
        assert.match(block.querySelector('.am-period-block__sub').textContent, /^本期 ¥30\.00 · /, 'C-3 active sub line = this period cost and range');
        assert.ok(block.querySelector('.am-progress'), 'C-3 active period block has a progress bar');
        assert.doesNotMatch(card.textContent, /到期状态|订阅中/, 'C-3 the old 到期状态 row is gone');
        const expiryRows = rowValues(sectionByTitle(card, '到期'));
        assert.deepEqual(expiryRows.map(item => item.label), ['自动续费'], 'C-3 expiry section rows = auto-renew only (state moved into the block)');
        assert.ok(sectionByTitle(card, '到期').querySelector('[data-formal-auto-renew-link]'), 'C-3 active subscription keeps the auto-renew toggle');
        p.closeProductCard();

        card = await openCard(p, made.subExpired.id);
        block = card.querySelector('.am-period-block');
        assert.ok(block.className.includes('am-period-block--expired'), 'C-3 expired subscription block is the expired variant');
        assert.match(block.querySelector('.am-period-block__main').textContent, /^已于 20\d\d-.*到期$/, 'C-3 expired main line');
        assert.equal(block.querySelector('.am-period-block__badge').textContent.trim(), '已过期', 'C-3 expired badge');
        assert.equal(block.querySelector('.am-progress'), null, 'C-3 expired block has no progress bar');
        p.closeProductCard();

        card = await openCard(p, made.subMid.id);
        assert.doesNotMatch(card.textContent, /服役中|订阅中|待续订|到期状态/, 'C-3 retired subscription no longer reads 服役中 / 订阅中 / 待续订');
        assert.equal(card.querySelector('.am-period-block'), null, 'C-3 retired subscription has no live period block');
        const retiredExpiry = sectionByTitle(card, '到期');
        assert.ok(retiredExpiry, 'C-3 retired subscription keeps an expiry section');
        const retiredRows = rowValues(retiredExpiry);
        assert.equal(retiredRows.length, 2, 'C-3 retired subscription rows = 到期日 + 自动续费');
        assert.equal(retiredRows[0].label, '到期日');
        assert.ok(retiredRows[0].value.startsWith(subMidEnd), 'C-3 expiry row shows the latest period end');
        assert.ok(retiredRows[0].value.includes('期内退役'), 'C-3 retiring before the period ends shows 期内退役');
        assert.equal(retiredRows[1].label, '自动续费');
        assert.ok(retiredRows[1].value.includes('仍开启'), 'C-3 auto-renew record reads 仍开启');
        const autoRenewButton = retiredExpiry.querySelector('[data-retire-auto-renew]');
        assert.ok(autoRenewButton, 'C-3 auto-renew record is a toggle');
        assert.ok(autoRenewButton.className.includes('am-retire-autorenew--on'), 'C-3 still-on auto-renew carries the warning modifier');
        assert.match(retiredExpiry.querySelector('.am-retire-hint--warning').textContent, /自动续费仍为开启/, 'C-3 hint warns about auto-renew still on');
        assert.equal(card.querySelector('[data-trailing-renew]'), null, 'C-3 retired subscription timeline has no 续订 entry');
        assert.ok(card.querySelectorAll('[data-period-menu]').length >= 1, 'C-3 retired subscription keeps its period history');
        assert.match(cellText(card, 'final-daily').sub, /服役期均摊/, 'C-3 retired strip names the lifetime-average basis');
        p.closeProductCard();

        card = await openCard(p, made.subEnded.id);
        assert.match(sectionByTitle(card, '到期').textContent, /已到期/, 'C-3 retiring after the last period shows 已到期');
        assert.equal(card.querySelector('.am-retire-hint--warning'), null, 'C-3 no warning when auto-renew is off');
        assert.ok(sectionByTitle(card, '到期').querySelector('[data-retire-auto-renew]').textContent.includes('已关闭'), 'C-3 off state reads 已关闭');
        p.closeProductCard();
    }

    // ---------- C-4：买断退役 ----------
    {
        const card = await openCard(p, made.perpRetired.id);
        assert.doesNotMatch(card.textContent, /永久·无到期|服役中/, 'C-4 retired perpetual shows neither the empty-state bar nor 服役中');
        assert.deepEqual(rowValues(sectionByTitle(card, '基础')).map(item => item.label), ['类型', '授权期限'], 'C-4 retired perpetual basics rows');
        assert.equal(sectionTitles(card).includes('成本'), false, 'C-4 retired perpetual has no cost section');
        p.closeProductCard();
    }

    // ---------- C-5：预付退役 ----------
    {
        let card = await openCard(p, made.amtRetired.id);
        const hint = card.querySelector('.am-retire-hint--warning');
        assert.ok(hint, 'C-5 retired prepaid with a balance has a hint');
        assert.match(hint.textContent, /剩余 ¥380\.00 未用完/, 'C-5 hint names the remaining balance');
        assert.equal(card.querySelector('[data-prepaid-quick]'), null, 'C-5 retired prepaid hides quick actions');
        const ledger = card.querySelector('[data-formal-prepaid]');
        assert.ok(ledger, 'C-5 retired prepaid keeps 预付流水 entry');
        assert.equal(ledger.textContent.trim(), '预付流水', 'C-7 预付流水 entry has no icon');
        const usageBlock = card.querySelector('[data-prepaid-usage]');
        assert.ok(usageBlock, 'C-5 retired prepaid keeps its usage block');
        assert.equal(usageBlock.querySelector('.am-progress').getAttribute('aria-valuenow'), '24', 'C-5 usage bar = 24%');
        assert.equal(card.querySelector('.am-fpc-badge'), null, 'C-5 retired prepaid no longer counts down 有效期');
        assert.ok(sectionByTitle(card, '基础').textContent.includes(made.amtRetired.details.expiresOn), 'C-5 retired prepaid still shows the expiry date');
        assert.equal(sectionTitles(card).includes('预付权益'), true, 'C-5 retired prepaid keeps the prepaid section');
        p.closeProductCard();

        card = await openCard(p, made.cntRetired.id);
        assert.match(card.querySelector('.am-retire-hint--warning').textContent, /剩余 7 次未使用/, 'C-5 retired count card hints remaining uses');
        assert.equal(card.querySelector('[data-prepaid-quick]'), null, 'C-5 retired count card hides quick actions');
        assert.match(card.querySelector('[data-prepaid-usage]').textContent, /^已用3 次共 10 次剩余 70%$/, 'C-5 retired count usage block');
        p.closeProductCard();

        card = await openCard(p, made.amtEmpty.id);
        assert.equal(card.querySelector('.am-retire-hint'), null, 'C-5 exhausted balance has no hint');
        assert.match(card.querySelector('[data-prepaid-usage]').textContent, /已全部用完/, 'C-5 exhausted usage block reads 已全部用完');
        p.closeProductCard();
    }

    // ---------- C-6 / C-7：实物（目标日均价 / 保修 / 退役） ----------
    {
        let card = await openCard(p, made.phySold.id);
        const retireSection = card.querySelector('[data-retire-section]');
        assert.ok(retireSection, 'C-6 sold asset has a retire section for its extra rows');
        assert.equal(retireSection.querySelector('.am-product-section__title').textContent, '退役', 'C-6 retire section title');
        assert.deepEqual(rowValues(retireSection).map(item => [item.label, item.value]), [['现金盈亏', '-¥738.00'], ['转让价格', '¥260.00'], ['退役备注', '同城面交']], 'C-6 sold asset shows cash profit/loss, sale price and retire note');
        assert.equal(retireSection.querySelector('.am-metric-strip'), null, 'C-6 the strip is not inside the retire section');
        const costRows = rowValues(sectionByTitle(card, '成本'));
        assert.deepEqual(costRows.map(item => [item.label, item.value]), [['购买价格', '¥998.00'], ['净成本', '¥738.00']], 'C-6 cost section lists price and net when they differ');
        assert.equal(card.querySelector('[data-cost-goal]'), null, 'C-6 retired physical hides the cost goal block');
        const warranty = card.querySelector('.am-warranty-block');
        assert.ok(warranty, 'C-7 retired physical keeps the warranty block');
        assert.equal(warranty.querySelector('.am-warranty-block__icon'), null, 'C-7 warranty block has no icon disc');
        assert.ok(warranty.querySelector('.am-progress'), 'C-7 warranty block has a progress bar');
        assert.ok(card.querySelector('[data-formal-maintenance]'), 'C-6 physical keeps the maintenance entry');
        p.closeProductCard();

        card = await openCard(p, made.phyActive.id);
        const goal = card.querySelector('[data-cost-goal]');
        assert.ok(goal, 'C-6 active physical with a goal renders the goal block');
        assert.equal(goal.className, 'am-goal am-goal--theme', 'C-6 goal block tone');
        assert.match(goal.querySelector('.am-goal__now').textContent, /^¥[\d,.]+\/天$/, 'C-6 goal block shows the current daily cost');
        assert.match(goal.querySelector('.am-goal__target').textContent, /^目标 ¥10\.00\/天$/, 'C-6 goal block shows the target daily cost');
        const projection = p._formalVm(made.phyActive).projection;
        const expectedPct = Math.round(Math.max(0, Math.min(1, 1000 / projection.costGoal.currentDailyAmountMinor)) * 100);
        assert.ok(projection.costGoal.achieved === false, 'C-6 fixture: this goal is still pending');
        assert.equal(goal.querySelector('.am-progress').getAttribute('aria-valuenow'), String(expectedPct), 'C-6 goal progress = target / current');
        assert.match(goal.querySelector('.am-goal__status').textContent, /^预计 20\d\d-.* 达到 · 还需 \d+ 天$/, 'C-6 pending goal status line = ETA + days to go');
        assert.equal(card.querySelector('.am-costgoal-compare'), null, 'C-7 the old compare block is gone');
        const warrantyBlock = card.querySelector('.am-warranty-block');
        assert.equal(warrantyBlock.querySelector('.am-warranty-block__icon'), null, 'C-7 warranty block has no icon disc');
        assert.equal(warrantyBlock.querySelector('.am-warranty-block__sub'), null, 'C-7 warranty block has no duplicated sub line');
        assert.match(warrantyBlock.querySelector('.am-warranty-block__main').textContent, /^保修至 /, 'C-7 warranty main line kept');
        assert.equal(warrantyBlock.querySelector('.am-warranty-block__badge').textContent.trim(), p._warrantyTier(made.phyActive.details.warrantyEndsOn).label, 'C-7 warranty tier badge kept');
        assert.ok(warrantyBlock.querySelector('.am-progress'), 'C-7 warranty block has a progress bar');
        assert.equal(warrantyBlock.querySelector('.am-progress').getAttribute('aria-valuenow'), String(Math.round(p._warrantyProgressRatio(made.phyActive.acquiredOn, made.phyActive.details.warrantyEndsOn) * 100)), 'C-7 warranty progress bar value');
        p.closeProductCard();

        card = await openCard(p, made.phyGoalDone.id);
        const done = card.querySelector('[data-cost-goal]');
        assert.equal(done.className, 'am-goal am-goal--success', 'C-6 achieved goal switches to the success tone');
        assert.equal(done.querySelector('.am-progress').getAttribute('aria-valuenow'), '100', 'C-6 achieved goal fills the bar');
        assert.equal(done.querySelector('.am-goal__status').textContent, '已达到目标日均价', 'C-6 achieved goal status line');
        p.closeProductCard();

        card = await openCard(p, made.phyPlain.id);
        assert.equal(card.querySelector('[data-cost-goal]'), null, 'C-6 physical without a goal has no goal block');
        assert.ok(sectionByTitle(card, '到期').querySelector('.am-product-empty-bar'), 'C-6 physical without warranty shows the empty state');
        p.closeProductCard();
    }

    // ---------- C-8：种草卡 ----------
    {
        const card = await openCard(p, made.ipadWish.id);
        const stripNode = card.querySelector('.am-metric-strip');
        assert.ok(stripNode && stripNode.className.includes('am-metric-strip--wishlist'), 'C-8 wishlist strip uses the green variant');
        assert.equal(cellText(card, 'expected-price').value, '¥8,299.00', 'C-8 expected price');
        assert.equal(cellText(card, 'expected-price').sub, '较上次降 ¥701.00', 'C-8 expected price sub = change since the last update');
        const desc = describeWishlistHeartbeat(1, 5);
        assert.equal(cellText(card, 'heartbeat').value, '1/5', 'C-8 heartbeat n/target');
        assert.equal(cellText(card, 'wished-days').value, daysBetween(made.ipadWish.createdAt.slice(0, 10), todayISO()) + '天', 'C-8 wished days counted from createdAt');
        assert.equal(cellText(card, 'wished-days').sub, '自 ' + made.ipadWish.createdAt.slice(0, 10), 'C-8 wished days sub = wishlisted date');
        assert.equal(cell(card, 'companion'), null, 'C-8 wishlist strip has no 陪伴 cell');
        const titles = sectionTitles(card);
        ['成本', '到期', '保养与维修', '预付权益', '订阅历程'].forEach(title => assert.equal(titles.includes(title), false, 'C-8 wishlist card hides section: ' + title));
        assert.equal(card.querySelector('[data-formal-reactivate]'), null, 'C-8 wishlist card has no reactivate entry');
        assert.ok(card.querySelector('[data-wishlist-update-price]'), 'C-8 wishlist card keeps update-price');
        p.closeProductCard();
    }

    // ---------- H-1 / H-2 / H-3 / H-4 / H-5：首页卡片 ----------
    {
        // H-1：退役资产徽章固定「已退役」
        for (const key of ['subMid', 'subEnded', 'perpRetired', 'amtRetired', 'cntRetired', 'phySold']) {
            for (const html of [p.renderFormalAssetListCard(made[key]), p.renderFormalAssetMatrixCard(made[key])]) {
                assert.match(html, /am-card-badge--expired[^>]*>已退役</, 'H-1 retired card badge is 已退役: ' + key);
                assert.doesNotMatch(html, /天后到期|天后过保|待续订|已续订|已过期|已过保|class="am-card-badge--(?!expired)/, 'H-1 retired card has no countdown / renewal badge: ' + key);
                assert.equal((html.match(/class="am-card-badge /g) || []).length, 1, 'H-1 exactly one badge on retired card: ' + key);
                assert.doesNotMatch(html, /data-action="card-renew"/, 'H-1 retired card has no renew entry: ' + key);
                assert.doesNotMatch(html, /am-card-costgoal/, 'H-1 retired card has no cost goal line: ' + key);
            }
        }
        // H-1 回归：在役卡的徽章 / 续订入口不受影响
        assert.match(p.renderFormalAssetListCard(made.subActive), /天后到期/, 'H-1 active subscription keeps countdown badge');
        assert.match(p.renderFormalAssetListCard(made.phyActive), /天后过保/, 'H-1 active physical keeps warranty wording');
        assert.match(p.renderFormalAssetListCard(made.amtActive), /天后到期/, 'H-1 active prepaid keeps countdown badge');
        assert.equal(p._formalCardData(made.perpActive).isRetired, false, 'H-1 active card data flags isRetired=false');

        // H-2：退役资产日均 = 最终日均（净成本 / 服役天数），与产品卡同一口径
        const info = p._formalRetireInfo(made.perpRetired, p._formalVm(made.perpRetired));
        const expected = formatAmountMinor(info.finalDailyMinor, 'CNY') + '/天';
        for (const html of [p.renderFormalAssetListCard(made.perpRetired), p.renderFormalAssetMatrixCard(made.perpRetired)]) {
            assert.ok(html.includes(expected), 'H-2 retired card daily cost is the frozen final daily (' + expected + ')');
            assert.doesNotMatch(html, /am-card-daily-icon/, 'H-4 no decorative icon in card bottom');
        }
        const data = p._formalCardData(made.perpRetired);
        assert.equal(data.dailyMinor, info.finalDailyMinor, 'H-2 _formalCardData daily equals final daily');
        assert.equal(data.dailyBasis, 'service', 'H-2 daily basis is service');

        // H-3 / H-4 / H-5：矩阵卡固定槽位 + 底部「标签 + 数值」
        const tag = await p.createTag({ label: '摄影' });
        await p.updateAsset(made.phyActive.id, { tagIds: [tag.id] });
        p.toasts.length = 0;
        const tagged = p.assets.find(item => item.id === made.phyActive.id);
        const matrix = p.renderFormalAssetMatrixCard(tagged);
        const order = ['am-asset-item__coverwrap', 'am-asset-item__headline', 'am-asset-item__chips', 'am-asset-item__price',
            'am-asset-item__actions', 'am-asset-item__divider', 'am-asset-item__bottom'];
        const positions = order.map(name => classPos(matrix, name));
        assert.ok(positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1])), 'H-3 matrix card slots are in fixed order: ' + positions);
        assert.match(matrix, /am-asset-item__coverwrap"><div class="am-asset-item__cover">[\s\S]*?<\/div><span class="am-card-typechip /, 'H-3 type chip sits in the cover row');
        assert.match(matrix, /am-asset-item__chips">[\s\S]*?am-asset-item__chips-tags"><span class="am-asset-tag"/, 'H-3 tags live in the single chips line');
        assert.equal((matrix.match(/class="am-card-typechip /g) || []).length, 1, 'H-3 exactly one type chip');
        assert.match(matrix, /am-asset-item__bottom"><div class="am-asset-item__daily"><span class="am-asset-item__daily-label">日均<\/span><span class="am-asset-item__daily-text">[^<]*<\/span><\/div><\/div><\/div>$/, 'H-4 matrix bottom is the single label + value stat row');
        assert.doesNotMatch(matrix, /📈|🎯/, 'H-4 no trend / target icons');
        assert.match(matrix, /am-card-costgoal|am-asset-item__actions"><\/div>/, 'H-3 actions slot always present');
        assert.match(p.renderFormalAssetMatrixCard(made.phySold), /am-asset-item__actions"><\/div><div class="am-asset-item__divider">/, 'H-3 empty actions slot sits right above the divider');

        // H-4：三种底部统一「标签 + 数值」
        const amountHtml = p.renderFormalAssetListCard(made.amtActive);
        assert.match(amountHtml, /am-asset-item__daily-label">剩余<\/span><span class="am-asset-item__daily-text">¥300\.00<\/span>/, 'H-4 amount card: 剩余 + amount');
        const countHtml = p.renderFormalAssetListCard(made.cntActive);
        assert.match(countHtml, /am-asset-item__daily-label">剩余<\/span><span class="am-asset-item__daily-text">10 次<span class="am-asset-item__daily-sub"> · ¥128\.00\/次<\/span><\/span>/, 'H-4 count card: 剩余 + count + per-use suffix');
        assert.doesNotMatch(countHtml, /am-asset-item__daily-text--muted/, 'H-4 count card uses the shared label + value structure');
        assert.match(p.renderFormalAssetListCard(made.perpActive), /am-asset-item__daily-label">日均<\/span><span class="am-asset-item__daily-text">[^<]*\/天<\/span>/, 'H-4 perpetual card: 日均 + value');
        assert.match(p.renderFormalAssetListCard(made.subActive), /am-asset-item__bottom">[\s\S]*am-card-renew/, 'H-3 list view keeps renew entry in the bottom row');

        // H-5：列表卡保持 top → 分隔线 → 底部 的直接子元素顺序（两列列表靠它做等高 + 贴底）
        const list = p.renderFormalAssetListCard(tagged);
        const listOrder = ['am-asset-item__top', 'am-asset-item__divider', 'am-asset-item__bottom'].map(name => classPos(list, name));
        assert.ok(listOrder.every((position, index) => position >= 0 && (index === 0 || position > listOrder[index - 1])), 'H-5 list card keeps top → divider → bottom: ' + listOrder);
        assert.match(list, /^<div class="am-asset-item am-formal-card /, 'H-5 list card root class unchanged');
    }

    // ---------- A-1：卡片内「重新启用」 ----------
    {
        const world = await buildWorld();
        const p2 = world.p;
        const m2 = world.made;
        const card = await openCard(p2, m2.perpRetired.id);
        const button = card.querySelector('.am-product-card__actions [data-formal-reactivate]');
        button.onclick();
        const mask = world.h.document.body.querySelector('.am-plugin-confirm-mask');
        assert.ok(mask, 'A-1 reactivate opens scoped confirm');
        assert.match(mask.textContent, /重新启用/);
        await mask.querySelector('[data-scoped-confirm-ok]').onclick();
        await Promise.resolve();
        const after = p2.assets.find(item => item.id === m2.perpRetired.id);
        assert.equal(after.status, 'active', 'A-1 reactivate sets status active');
        assert.ok(p2.toasts.some(text => text.includes('已恢复在役')), 'A-1 reactivate toasts');
        const lifecycle = (p2._lifecycleEvents || []).filter(event => event.assetId === m2.perpRetired.id);
        assert.ok(lifecycle.some(event => event.kind === 'restored'), 'A-1 reactivate records restored lifecycle');
        const reopened = p2._productCardHost.querySelector('.am-product-card');
        assert.ok(reopened, 'A-1 product card is reopened in place');
        assert.equal(reopened.querySelector('.am-metric-strip--retired'), null, 'A-1 reopened card has no retired strip');
        assert.ok(reopened.querySelector('.am-metric-strip [data-metric="price"]'), 'A-1 reopened card shows the active strip again');
        assert.equal(reopened.querySelector('[data-formal-reactivate]'), null, 'A-1 reopened card has no reactivate entry');
        assert.equal(reopened.querySelector('.am-product-card__status').textContent.trim(), '服役中', 'A-1 reopened card badge is back to 服役中');
        assert.equal(p2._productCardHost.querySelectorAll('.am-product-card-mask').length, 1, 'A-1 exactly one card after in-place refresh');
        p2.closeProductCard();

        // 守卫：在役资产没有入口；直接调用也是 no-op
        const activeCard = await openCard(p2, m2.perpActive.id);
        assert.equal(activeCard.querySelector('[data-formal-reactivate]'), null, 'A-1 active card has no reactivate entry');
        p2._reactivateFromCard(m2.perpActive.id, p2._productCardHost);
        assert.equal(world.h.document.body.querySelector('.am-plugin-confirm-mask'), null, 'A-1 guard: non-retired asset is a no-op');
        p2.closeProductCard();
    }

    // ---------- A-2：退役订阅切换自动续费记录 ----------
    {
        const world = await buildWorld();
        const p2 = world.p;
        const m2 = world.made;
        await openCard(p2, m2.subMid.id);
        await p2._productCardHost.querySelector('[data-retire-auto-renew]').onclick();
        assert.equal(p2.assets.find(item => item.id === m2.subMid.id).details.autoRenew, false, 'A-2 toggling the record turns auto-renew off');
        assert.ok(p2.toasts.some(text => text.includes('已关闭自动续费')), 'A-2 toggle toasts');
        const reopened = p2._productCardHost.querySelector('.am-product-card');
        const toggle = reopened.querySelector('[data-retire-auto-renew]');
        assert.ok(toggle.textContent.includes('已关闭'), 'A-2 card refreshed in place and reads 已关闭');
        assert.ok(toggle.className.includes('am-retire-autorenew--off'), 'A-2 off state carries the neutral modifier');
        assert.equal(reopened.querySelector('.am-retire-hint--warning'), null, 'A-2 warning hint disappears once auto-renew is off');
        assert.equal(p2.assets.find(item => item.id === m2.subMid.id).status, 'retired', 'A-2 toggling the record does not change status');
        p2.closeProductCard();
    }

    // ---------- I：i18n / 样式静态契约 ----------
    {
        const keys = ['productSectionRetired', 'retireStatDate', 'retireStatDuration', 'retireStatDaily', 'retireDailyBasis', 'retireDaysTotal',
            'retireDurationDays', 'retireDurationMonths', 'retireDurationYears', 'retireDurationYearsMonths',
            'productDailySourceService', 'retireExpiryMidPeriod', 'retireExpiryEnded', 'retireAutoRenewOn', 'retireAutoRenewOff',
            'retireAutoRenewHint', 'retirePrepaidAmountLeft', 'retirePrepaidCountLeft', 'retireNoteLabel',
            'reactivateConfirmText', 'cardStatRemaining',
            // 产品卡 2.0
            'metricPrice', 'metricTotalPaid', 'metricPeriodCount', 'metricPeriodDays', 'metricNetCost', 'metricSince', 'metricWishedDays',
            'metricPriceDrop', 'metricPriceRise', 'metricPlanName', 'metricBillingCycle', 'metricBoughtFor', 'metricLicenseTerm',
            'metricLicensePerpetual', 'costGoalEta', 'perDayUnit', 'subscriptionCoverUntil', 'subscriptionCurrentPeriod',
            'subscriptionLastUntil', 'subscriptionEndedOn', 'subscriptionLastPeriod', 'subscriptionFinalPeriod', 'usageUsed', 'usageUsedPct',
            'usageOfTotal', 'usageOfTotalCount', 'usageRemainingPct', 'usageAllUsed', 'warrantyProgressAria', 'periodProgressAria', 'usageProgressAria'];
        keys.forEach(key => {
            assert.ok(Object.hasOwn(zh, key) && Object.hasOwn(en, key), 'I i18n key exists in both locales: ' + key);
        });
        assert.equal(Object.hasOwn(zh, 'retireServicePill'), false, 'I the retired header-pill key is gone together with the pill');
        assert.equal(zh.menuPrepaidTx, '预付流水', 'I 预付流水 label has no emoji');
        assert.equal(en.menuPrepaidTx, 'Prepaid Ledger', 'I en 预付流水 label has no emoji');
        assert.match(source, /_formalRetireInfo\(asset, vm\)/, 'I source keeps retire info view-model');
        assert.doesNotMatch(source, /🛡|📈|🎯|💳/, 'I no decorative icons left in the plugin source');
        assert.match(source, /this\._formatSignedMinor\(/, 'I signed amount helper is used');
        assert.match(css, /\.am-metric-strip \{/, 'I metric strip styles exist');
        assert.match(css, /\.am-metric-strip--retired \{ --ms-tint: var\(--am-gray\); \}/, 'I retired strip variant');
        assert.match(css, /\.am-metric-strip--wishlist \{ --ms-tint: var\(--am-green\); \}/, 'I wishlist strip variant');
        assert.match(css, /\.am-progress \{/, 'I progress bar styles exist');
        assert.match(css, /\.am-metric-strip \+ \.am-product-section \{ border-top: 0; padding-top: 8px; \}/, 'I no divider between the strip and the first section');
        assert.match(css, /\.am-formal-product-card \.am-product-card__name \{[\s\S]{0,160}-webkit-line-clamp: 2;/, 'I card name is clamped to two lines');
        assert.match(css, /\.am-formal-product-card \.am-product-card__cover \{ margin-right: 0; \}/, 'I cover no longer adds its legacy right margin');
        assert.doesNotMatch(css, /\.am-retire-strip|\.am-retire-stat|\.am-retire-section__/, 'I the pre-2.0 retire strip classes are gone');
        assert.doesNotMatch(css, /\.(?:am-warranty-block__icon|am-warranty-block__sub|am-card-daily-icon)\s*\{/, 'I icon disc / daily icon style rules removed');
        // I：两列列表等高（纯 CSS 契约）
        assert.match(css, /\n\.am-asset-list\[data-cols="2"\] \{\n    --am-list-footer-h: 28px;\n    align-items: stretch;\n\}/, 'I two-column list stretches cards to equal height');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] > \.am-asset-item \{ display: flex; flex-direction: column; \}/, 'I two-column list cards are vertical flex containers');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] > \.am-asset-item \.am-asset-item__top \{ flex: 1 1 auto; \}/, 'I two-column list: content block absorbs spare height');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] > \.am-asset-item \.am-asset-item__bottom \{ min-height: var\(--am-list-footer-h\); align-items: center; \}/, 'I two-column list: footer shares one minimum height');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] \.am-card-renew \{ box-sizing: border-box; height: var\(--am-list-footer-h\);/, 'I two-column list: renew button matches the footer height');
        assert.ok(css.lastIndexOf('.am-asset-list[data-cols="2"] {\n    --am-list-footer-h') > css.indexOf('.am-asset-list[data-cols="2"] { display: grid;'), 'I equal-height rule comes after the legacy align-items:start rule');
    }

    console.log('[v310-card-refine] passed');
    process.exit(0);
})().catch(error => {
    console.error('[v310-card-refine] failed:', error);
    process.exit(1);
});

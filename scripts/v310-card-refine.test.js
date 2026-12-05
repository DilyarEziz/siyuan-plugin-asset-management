'use strict';

/**
 * v3.1.0 回归测试：产品卡退役信息 + 矩阵视图模块位置统一 + 卡内图标清理。
 *
 * 覆盖：
 *   R. 退役信息口径（_formalRetireInfo / _formatServiceDuration）
 *     R-1 在役 / 种草 → null（没退役不展示）；退役 → 退役日期 / 服役天数（含两端，最小 1）/ 最终日均
 *     R-2 退役日期非法 → 退役日期 / 服役天数 / 最终日均均为 null，不抛错
 *     R-3 服役时长格式：天 / 个月 / 年 / 年 + 月
 *   C. 产品卡（实物 / 虚拟订阅 / 买断 / 预付金额 / 预付次数）
 *     C-1 三类卡片退役后都渲染「退役」区块；在役一律不渲染
 *     C-2 虚拟卡退役后徽章「已退役」（此前订阅 / 买断退役后仍显示「服役中」）
 *     C-3 退役后头部胶囊为「服役 N 天」、不再有「陪伴」行、日均来源为「服役期均摊」
 *     C-4 买断退役后不再显示「永久·无到期」；订阅退役后不再显示「到期状态」行，
 *         改为 到期日（期内退役 / 已到期）+ 自动续费记录开关；自动续费仍开启时有提醒行；
 *         退役订阅的订阅历程不再出现「续订」入口
 *     C-5 预付退役后：剩余 > 0 有提示行；快捷操作（充值 / 消费 / 退款 / 校正）隐藏；
 *         hero 转中性并注明已保留；有效期不再倒计时；「预付流水」入口保留
 *     C-6 实物退役后：转让价格 + 退役备注；目标日均价区块不再显示
 *     C-7 卡内图标清理：保修块无 🛡 图标、无 💳 / 📈 / 🎯 装饰图标
 *   H. 首页卡片（列表 / 矩阵）
 *     H-1 退役资产徽章固定「已退役」，不再显示倒计时 / 待续订 / 已续订，也不再给续订入口
 *     H-2 退役资产日均冻结在退役日（最终日均），不随今天稀释
 *     H-3 矩阵卡固定槽位顺序；类型 chip 在封面行；可选操作行在分隔线之上；日均线在底部
 *     H-4 底部统一「标签 + 数值」；不含 am-card-daily-icon
 *     H-5 列表卡保持 top → 分隔线 → 底部 顺序（两列列表等高的结构前提）
 *   A. 卡片内操作
 *     A-1 「重新启用」：确认后 setStatus(active) + 提示 + 详情卡原位换新（退役区块消失）
 *     A-2 退役订阅「自动续费」记录开关：切换后详情卡原位换新，提醒行随之消失
 *   I. i18n / 样式静态契约（含两列列表等高：同行拉伸、内容区吸收空白、底部行统一最小高度）
 *
 * 走 production 路径：addAsset / setStatus / recordPhysicalSaleAsset / toggleSubscriptionAutoRenew
 * -> _commitAssetAuditMutation -> storage.mutateFormalAssetDomain（含 assertFormalDomainSnapshot 严格校验）。
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness } = require('./formal-workflow-harness');
const { formatAmountMinor, daysBetween } = require('../api/algorithms');
const { getSubscriptionPeriodEnd } = require('../api/assets');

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

/** 一套覆盖三类五种 kind 的在役 + 退役资产，全部走域方法产生 sidecar。 */
async function buildWorld() {
    const h = createHarness([]);
    const p = h.plugin;
    p._i18nMap = zh;
    const uiEffects = [];
    p._runGuardedUiEffects = options => { uiEffects.push(options); return true; };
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
    await add('phyActive', dto('physical', '相机', { details: { warrantyEndsOn: dateKeyOffset(200), costGoal: null } }), { purchaseAmountMinor: 1499900 });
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

    // —— 虚拟 · 买断 ——
    await add('perpActive', dto('virtualPerpetual', '在役买断', { details: { licenseAccountLabel: 'dilyar' } }), { purchaseAmountMinor: 149900 });
    await add('perpRetired', dto('virtualPerpetual', '退役买断', { details: { licenseAccountLabel: null } }), { purchaseAmountMinor: 149900 });
    await retire('perpRetired', '2026-09-01');

    // —— 预付 ——
    await add('amtActive', dto('prepaidAmount', '在役储值卡', { details: { provider: 'Store', expiresOn: dateKeyOffset(60) } }), { purchaseAmountMinor: 50000 });
    await add('amtRetired', dto('prepaidAmount', '退役储值卡', { details: { provider: 'Store', expiresOn: dateKeyOffset(60) } }), { purchaseAmountMinor: 50000 });
    await p.addPrepaidTransaction(made.amtRetired.id, { type: 'outflow', date: '2026-01-15', amountMinor: 12000, note: '' });
    await retire('amtRetired', dateKeyOffset(-100));
    await add('cntActive', dto('prepaidCount', '在役次卡', { details: { provider: 'Gym', expiresOn: null } }), { purchaseAmountMinor: 128000, prepaidOpeningCount: 10 });
    await add('cntRetired', dto('prepaidCount', '退役次卡', { details: { provider: 'Gym', expiresOn: null } }), { purchaseAmountMinor: 128000, prepaidOpeningCount: 10 });
    for (const day of ['2026-02-01', '2026-03-01', '2026-04-01']) await p.recordPrepaidConsumption(made.cntRetired.id, { count: 1, effectiveDate: day });
    await retire('cntRetired', dateKeyOffset(-100));

    // —— 预付余额已用完的退役卡（提示行不应出现） ——
    await add('amtEmpty', dto('prepaidAmount', '余额用尽储值卡', { details: { provider: 'Store', expiresOn: null } }), { purchaseAmountMinor: 20000 });
    await p.addPrepaidTransaction(made.amtEmpty.id, { type: 'outflow', date: '2026-01-15', amountMinor: 20000, note: '' });
    await retire('amtEmpty', dateKeyOffset(-30));

    p.toasts.length = 0;
    // 域方法提交后资产对象会被替换（patch 产生新对象），这里统一换成当前对象，供断言直接使用。
    const current = key => p.assets.find(item => item.id === made[key].id);
    return { h, p, made: Object.fromEntries(Object.keys(made).map(key => [key, current(key)])), current };
}

(async () => {
    const { h, p, made } = await buildWorld();
    const subMidEnd = getSubscriptionPeriodEnd(dateKeyOffset(-35), 'monthly');

    // ---------- R-1 / R-2 / R-3：退役信息口径 ----------
    {
        assert.equal(p._formalRetireInfo(made.perpActive, p._formalVm(made.perpActive)), null, 'R-1 active asset has no retire info');
        assert.equal(p._formalRetireInfo({ id: 'w1', kind: 'virtualPerpetual', status: 'wishlist' }, {}), null, 'R-1 wishlist has no retire info');
        // 「过期订阅视同退役」只是首页归组口径，实体仍在役 → 不算退役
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

    // ---------- C-1：三类卡片退役后都有区块，在役一律没有 ----------
    {
        for (const key of ['phyActive', 'subActive', 'perpActive', 'amtActive', 'cntActive']) {
            const card = await openCard(p, made[key].id);
            assert.equal(card.querySelector('[data-retire-section]'), null, 'C-1 active card has no retire section: ' + key);
            assert.equal(card.querySelector('[data-formal-reactivate]'), null, 'C-1 active card has no reactivate entry: ' + key);
            p.closeProductCard();
        }
        for (const key of ['phySold', 'subMid', 'subEnded', 'perpRetired', 'amtRetired', 'cntRetired']) {
            const card = await openCard(p, made[key].id);
            const section = card.querySelector('[data-retire-section]');
            assert.ok(section, 'C-1 retired card renders retire section: ' + key);
            assert.equal(section.querySelectorAll('.am-retire-stat').length, 3, 'C-1 strip has three stats: ' + key);
            assert.equal(section.querySelectorAll('.am-retire-stat__value')[1].textContent, p._formatServiceDuration(p._formalRetireInfo(made[key], p._formalVm(made[key])).serviceDays), 'C-1 strip duration matches service days: ' + key);
            assert.equal(section.querySelector('.am-retire-stat__value').textContent, made[key].statusChangedOn, 'C-1 strip shows retire date: ' + key);
            assert.ok(section.querySelector('[data-formal-reactivate]'), 'C-1 retired card has reactivate entry: ' + key);
            assert.equal(card.querySelector('.am-product-card__status').textContent.trim(), '已退役', 'C-2 status badge reads 已退役: ' + key);
            assert.match(card.querySelector('.am-product-card__daily').textContent, /^服役 \d+ 天$/, 'C-3 header pill reads 服役 N 天: ' + key);
            assert.doesNotMatch(card.querySelector('.am-product-card__body').textContent, /陪伴/, 'C-3 retired card has no 陪伴 row: ' + key);
            p.closeProductCard();
        }
    }

    // ---------- C-2 / C-4：订阅退役 ----------
    {
        const mid = await openCard(p, made.subMid.id);
        assert.doesNotMatch(mid.textContent, /服役中|订阅中|待续订|到期状态/, 'C-2/C-4 retired subscription no longer reads 服役中 / 订阅中 / 待续订');
        const rows = Array.from(mid.querySelectorAll('[data-retire-section] .am-product-detail-row'));
        assert.equal(rows.length, 2, 'C-4 retired subscription adds exactly two kind rows (expiry + auto-renew)');
        assert.match(rows[0].textContent, /到期日/);
        assert.equal(rows[0].querySelector('strong').textContent.trim().slice(0, 10), subMidEnd, 'C-4 expiry row shows latest period end');
        assert.match(rows[0].textContent, /期内退役/, 'C-4 retiring before the period ends shows 期内退役');
        assert.match(rows[1].textContent, /自动续费/);
        const autoRenewButton = mid.querySelector('[data-retire-auto-renew]');
        assert.ok(autoRenewButton, 'C-4 auto-renew record is a toggle');
        assert.match(autoRenewButton.textContent, /仍开启/);
        assert.ok(autoRenewButton.className.includes('am-retire-autorenew--on'), 'C-4 still-on auto-renew carries warning modifier');
        assert.match(mid.querySelector('.am-retire-hint--warning').textContent, /自动续费仍为开启/, 'C-4 hint warns about auto-renew still on');
        assert.equal(mid.querySelector('[data-trailing-renew]'), null, 'C-4 retired subscription timeline has no 续订 entry');
        assert.ok(mid.querySelectorAll('[data-period-menu]').length >= 1, 'C-4 retired subscription keeps its period history');
        assert.match(mid.textContent, /服役期均摊/, 'C-3 daily source reads 服役期均摊');
        p.closeProductCard();

        const ended = await openCard(p, made.subEnded.id);
        assert.match(ended.querySelector('[data-retire-section]').textContent, /已到期/, 'C-4 retiring after the last period shows 已到期');
        assert.equal(ended.querySelector('.am-retire-hint--warning'), null, 'C-4 no warning when auto-renew is off');
        assert.match(ended.querySelector('[data-retire-auto-renew]').textContent, /已关闭/);
        p.closeProductCard();
    }

    // ---------- C-4：买断退役 ----------
    {
        const card = await openCard(p, made.perpRetired.id);
        assert.doesNotMatch(card.textContent, /永久·无到期/, 'C-4 retired perpetual no longer shows 永久·无到期');
        assert.doesNotMatch(card.textContent, /服役中/, 'C-2 retired perpetual badge is not 服役中');
        assert.equal(card.querySelectorAll('[data-retire-section] .am-product-detail-row').length, 0, 'C-4 perpetual has no kind-specific rows');
        const daily = card.querySelector('.am-product-card__daily').textContent;
        assert.match(daily, /^服役 \d+ 天$/, 'C-3 retired perpetual header pill is service days');
        p.closeProductCard();
    }

    // ---------- C-5：预付退役 ----------
    {
        const amount = await openCard(p, made.amtRetired.id);
        const hint = amount.querySelector('.am-retire-hint--warning');
        assert.ok(hint, 'C-5 retired prepaid with balance has a hint');
        assert.match(hint.textContent, /剩余 ¥380\.00 未用完/, 'C-5 hint names the remaining balance');
        assert.match(amount.querySelector('[data-retire-section]').textContent, /未用完/, 'C-5 hint sits inside retire section');
        assert.equal(amount.querySelector('[data-prepaid-quick]'), null, 'C-5 retired prepaid hides quick actions');
        assert.ok(amount.querySelector('[data-formal-prepaid]'), 'C-5 retired prepaid keeps 预付流水 entry');
        assert.doesNotMatch(amount.querySelector('[data-formal-prepaid]').textContent, /\u{1F4B3}/u, 'C-7 预付流水 entry has no emoji icon');
        const hero = amount.querySelector('.am-prepaid-hero');
        assert.ok(hero.className.includes('am-prepaid-hero--retired'), 'C-5 retired hero is neutral');
        assert.match(hero.textContent, /已随退役保留/, 'C-5 retired hero states it is kept');
        assert.equal(amount.querySelector('.am-fpc-badge'), null, 'C-5 retired prepaid no longer counts down 有效期');
        assert.match(amount.textContent, new RegExp(made.amtRetired.details.expiresOn), 'C-5 retired prepaid still shows the expiry date');
        p.closeProductCard();

        const count = await openCard(p, made.cntRetired.id);
        assert.match(count.querySelector('.am-retire-hint--warning').textContent, /剩余 7 次未使用/, 'C-5 retired count card hints remaining uses');
        assert.equal(count.querySelector('[data-prepaid-quick]'), null, 'C-5 retired count card hides quick actions');
        p.closeProductCard();

        const empty = await openCard(p, made.amtEmpty.id);
        assert.equal(empty.querySelector('.am-retire-hint'), null, 'C-5 exhausted balance has no hint');
        p.closeProductCard();

        const activeAmount = await openCard(p, made.amtActive.id);
        assert.ok(activeAmount.querySelector('[data-prepaid-quick="charge"]'), 'C-5 active prepaid keeps quick actions');
        p.closeProductCard();
    }

    // ---------- C-6 / C-7：实物退役 + 图标清理 ----------
    {
        const sold = await openCard(p, made.phySold.id);
        const section = sold.querySelector('[data-retire-section]');
        assert.match(section.textContent, /转让价格/);
        assert.match(section.textContent, /¥260\.00/, 'C-6 sold asset shows sale price');
        assert.match(section.textContent, /退役备注[\s\S]*同城面交/, 'C-6 sold asset shows retire note');
        assert.match(sold.textContent, /¥738\.00/, 'C-6 net cost reflects the sale');
        assert.equal(sold.querySelector('.am-costgoal-compare'), null, 'C-6 retired physical hides cost goal block');
        assert.ok(sold.querySelector('.am-warranty-block'), 'C-7 retired physical keeps warranty block');
        assert.equal(sold.querySelector('.am-warranty-block__icon'), null, 'C-7 warranty block has no icon disc');
        p.closeProductCard();

        const active = await openCard(p, made.phyActive.id);
        assert.equal(active.querySelector('.am-warranty-block__icon'), null, 'C-7 warranty block has no icon disc');
        assert.equal(active.querySelector('.am-warranty-block__sub'), null, 'C-7 warranty block has no duplicated sub line');
        assert.match(active.querySelector('.am-warranty-block__main').textContent, /^保修至 /, 'C-7 warranty main line kept');
        assert.equal(active.querySelector('.am-warranty-block__badge').textContent.trim(), p._warrantyTier(made.phyActive.details.warrantyEndsOn).label, 'C-7 warranty tier badge kept');
        assert.match(active.querySelector('.am-product-card__daily').textContent, /^¥[\d,.]+ \/ 天$/, 'C-3 active physical header pill stays daily cost');
        p.closeProductCard();
    }

    // ---------- H-1 / H-2 / H-3 / H-4：首页卡片 ----------
    {
        const slice = (html, id) => {
            const start = html.indexOf('data-asset-card-id="' + id + '"');
            return html.slice(start, html.indexOf('data-asset-card-id="', start + 1) > 0 ? html.indexOf('data-asset-card-id="', start + 1) : undefined);
        };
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

        // H-3 / H-4：矩阵卡固定槽位 + 底部「标签 + 数值」
        const tag = await p.createTag({ label: '摄影' });
        await p.updateAsset(made.phyActive.id, { tagIds: [tag.id] });
        p.toasts.length = 0;
        const tagged = p.assets.find(item => item.id === made.phyActive.id);
        const matrix = p.renderFormalAssetMatrixCard(tagged);
        const order = ['am-asset-item__coverwrap', 'am-asset-item__headline', 'am-asset-item__chips', 'am-asset-item__price',
            'am-asset-item__actions', 'am-asset-item__divider', 'am-asset-item__bottom'];
        const positions = order.map(name => matrix.indexOf(name));
        assert.ok(positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1])), 'H-3 matrix card slots are in fixed order: ' + positions);
        assert.match(matrix, /am-asset-item__coverwrap"><div class="am-asset-item__cover">[\s\S]*?<\/div><span class="am-card-typechip /, 'H-3 type chip sits in the cover row');
        assert.match(matrix, /am-asset-item__chips">[\s\S]*?am-asset-item__chips-tags"><span class="am-asset-tag"/, 'H-3 tags live in the single chips line');
        assert.equal((matrix.match(/class="am-card-typechip /g) || []).length, 1, 'H-3 exactly one type chip');
        assert.match(matrix, /am-asset-item__bottom"><div class="am-asset-item__daily"><span class="am-asset-item__daily-label">日均<\/span><span class="am-asset-item__daily-text">[^<]*<\/span><\/div><\/div><\/div>$/, 'H-4 matrix bottom is the single label + value stat row');
        assert.doesNotMatch(matrix, /📈|🎯/, 'H-4 no trend / target icons');
        assert.match(matrix, /am-card-costgoal|am-asset-item__actions"><\/div>/, 'H-3 actions slot always present');

        // H-4：三种底部统一「标签 + 数值」
        const amountHtml = p.renderFormalAssetListCard(made.amtActive);
        assert.match(amountHtml, /am-asset-item__daily-label">剩余<\/span><span class="am-asset-item__daily-text">¥500\.00<\/span>/, 'H-4 amount card: 剩余 + amount');
        const countHtml = p.renderFormalAssetListCard(made.cntActive);
        assert.match(countHtml, /am-asset-item__daily-label">剩余<\/span><span class="am-asset-item__daily-text">10 次<span class="am-asset-item__daily-sub"> · ¥128\.00\/次<\/span><\/span>/, 'H-4 count card: 剩余 + count + per-use suffix');
        assert.doesNotMatch(countHtml, /am-asset-item__daily-text--muted/, 'H-4 count card uses the shared label + value structure');
        assert.match(p.renderFormalAssetListCard(made.perpActive), /am-asset-item__daily-label">日均<\/span><span class="am-asset-item__daily-text">[^<]*\/天<\/span>/, 'H-4 perpetual card: 日均 + value');

        // H-3：目标日均 / 续订在矩阵卡里位于分隔线之上（可选操作行），列表视图仍在底部队列
        const goalHtml = p.renderFormalAssetMatrixCard(made.phySold);
        assert.match(goalHtml, /am-asset-item__actions"><\/div><div class="am-asset-item__divider">/, 'H-3 empty actions slot sits right above the divider');
        assert.match(p.renderFormalAssetListCard(made.subActive), /am-asset-item__bottom">[\s\S]*am-card-renew/, 'H-3 list view keeps renew entry in the bottom row');

        // H-5：列表卡保持 top → 分隔线 → 底部 的直接子元素顺序（两列列表靠它做等高 + 贴底）
        const list = p.renderFormalAssetListCard(tagged);
        const listOrder = ['am-asset-item__top', 'am-asset-item__divider', 'am-asset-item__bottom'].map(name => list.indexOf(name));
        assert.ok(listOrder.every((position, index) => position >= 0 && (index === 0 || position > listOrder[index - 1])), 'H-5 list card keeps top → divider → bottom: ' + listOrder);
        assert.match(list, /^<div class="am-asset-item am-formal-card /, 'H-5 list card root class unchanged');
    }

    // ---------- A-1：卡片内「重新启用」 ----------
    {
        const { h: h2, p: p2, made: m2 } = await buildWorld();
        const card = await openCard(p2, m2.perpRetired.id);
        const button = card.querySelector('[data-formal-reactivate]');
        button.onclick();
        const mask = h2.document.body.querySelector('.am-plugin-confirm-mask');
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
        assert.equal(reopened.querySelector('[data-retire-section]'), null, 'A-1 reopened card has no retire section');
        assert.match(reopened.querySelector('.am-product-card__daily').textContent, /天$/, 'A-1 reopened card header pill is daily cost again');
        assert.equal(p2._productCardHost.querySelectorAll('.am-product-card-mask').length, 1, 'A-1 exactly one card after in-place refresh');
        p2.closeProductCard();

        // 守卫：在役资产点不到入口（按钮不存在），直接调用也是 no-op
        const activeCard = await openCard(p2, m2.perpActive.id);
        assert.equal(activeCard.querySelector('[data-formal-reactivate]'), null, 'A-1 active card has no reactivate entry');
        p2._reactivateFromCard(m2.perpActive.id, p2._productCardHost);
        assert.equal(h2.document.body.querySelector('.am-plugin-confirm-mask'), null, 'A-1 guard: non-retired asset is a no-op');
        p2.closeProductCard();
    }

    // ---------- A-2：退役订阅切换自动续费记录 ----------
    {
        const { p: p2, made: m2 } = await buildWorld();
        await openCard(p2, m2.subMid.id);
        const button = p2._productCardHost.querySelector('[data-retire-auto-renew]');
        await button.onclick();
        const after = p2.assets.find(item => item.id === m2.subMid.id);
        assert.equal(after.details.autoRenew, false, 'A-2 toggling the record turns auto-renew off');
        assert.ok(p2.toasts.some(text => text.includes('已关闭自动续费')), 'A-2 toggle toasts');
        const reopened = p2._productCardHost.querySelector('.am-product-card');
        assert.match(reopened.querySelector('[data-retire-auto-renew]').textContent, /已关闭/, 'A-2 card refreshed in place and reads 已关闭');
        assert.ok(reopened.querySelector('[data-retire-auto-renew]').className.includes('am-retire-autorenew--off'), 'A-2 off state carries neutral modifier');
        assert.equal(reopened.querySelector('.am-retire-hint--warning'), null, 'A-2 warning hint disappears once auto-renew is off');
        assert.equal(p2.assets.find(item => item.id === m2.subMid.id).status, 'retired', 'A-2 toggling the record does not change status');
        p2.closeProductCard();
    }

    // ---------- I：i18n / 样式静态契约 ----------
    {
        const keys = ['productSectionRetired', 'retireStatDate', 'retireStatDuration', 'retireStatDaily', 'retireDailyBasis', 'retireDaysTotal',
            'retireDurationDays', 'retireDurationMonths', 'retireDurationYears', 'retireDurationYearsMonths', 'retireServicePill',
            'productDailySourceService', 'retireExpiryMidPeriod', 'retireExpiryEnded', 'retireAutoRenewOn', 'retireAutoRenewOff',
            'retireAutoRenewHint', 'retirePrepaidAmountLeft', 'retirePrepaidCountLeft', 'prepaidRetiredKept', 'retireNoteLabel',
            'reactivateConfirmText', 'cardStatRemaining'];
        keys.forEach(key => {
            assert.ok(Object.hasOwn(zh, key) && Object.hasOwn(en, key), 'I i18n key exists in both locales: ' + key);
        });
        assert.equal(zh.menuPrepaidTx, '预付流水', 'I 预付流水 label has no emoji');
        assert.equal(en.menuPrepaidTx, 'Prepaid Ledger', 'I en 预付流水 label has no emoji');
        assert.match(source, /_formalRetireInfo\(asset, vm\)/, 'I source keeps retire info view-model');
        assert.doesNotMatch(source, /🛡|📈|🎯|💳/, 'I no decorative icons left in the plugin source');
        assert.match(css, /\.am-retire-strip \{/, 'I retire strip styles exist');
        assert.match(css, /\.am-asset-item__chips \{/, 'I matrix chips line styles exist');
        assert.doesNotMatch(css, /\.(?:am-warranty-block__icon|am-warranty-block__sub|am-card-daily-icon)\s*\{/, 'I icon disc / daily icon style rules removed');
        // I：两列列表等高（纯 CSS 契约）
        assert.match(css, /\n\.am-asset-list\[data-cols="2"\] \{\n    --am-list-footer-h: 28px;\n    align-items: stretch;\n\}/, 'I two-column list stretches cards to equal height');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] > \.am-asset-item \{ display: flex; flex-direction: column; \}/, 'I two-column list cards are vertical flex containers');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] > \.am-asset-item \.am-asset-item__top \{ flex: 1 1 auto; \}/, 'I two-column list: content block absorbs spare height');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] > \.am-asset-item \.am-asset-item__bottom \{ min-height: var\(--am-list-footer-h\); align-items: center; \}/, 'I two-column list: footer shares one minimum height');
        assert.match(css, /\.am-asset-list\[data-cols="2"\] \.am-card-renew \{ box-sizing: border-box; height: var\(--am-list-footer-h\);/, 'I two-column list: renew button matches the footer height');
        // 规则顺序：等高规则位于历史 align-items:start 规则之后（同特异性，靠后生效）
        assert.ok(css.lastIndexOf('.am-asset-list[data-cols="2"] {\n    --am-list-footer-h') > css.indexOf('.am-asset-list[data-cols="2"] { display: grid;'), 'I equal-height rule comes after the legacy align-items:start rule');
    }

    console.log('[v310-card-refine] passed');
    process.exit(0);
})().catch(error => {
    console.error('[v310-card-refine] failed:', error);
    process.exit(1);
});

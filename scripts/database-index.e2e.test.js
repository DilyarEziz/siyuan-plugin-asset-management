/* engine-integration-test: database-index 引擎端到端（真实内核 6806）
 * 覆盖：建库（命名 / 日期格式 / 布局）→ 绑行 → 写格 → 幂等 →
 *       废列迁移（v3.0.0 迭代2：日均/剩余列自动移除）→ 锚块级联 → 自清理
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { createDatabaseIndexEngine } = require('../api/database-index.js');
const { normalizeFormalV2Asset } = require('../api/assets.js');
const { todayISO } = require('../api/algorithms.js');

const KERNEL = 'http://127.0.0.1:6806';
async function fetcher(p, options) {
    return fetch(KERNEL + p, options);
}
async function api(p, body) {
    const r = await fetcher(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json();
    if (j.code !== 0) throw new Error(p + ' -> ' + j.code + ' ' + j.msg);
    return j.data;
}

const i18n = JSON.parse(fs.readFileSync(path.join(__dirname, '../i18n/zh_CN.json'), 'utf8'));
const t = (key, fallback) => (i18n[key] != null ? i18n[key] : fallback);

const settings = {
    indexEnabled: true,
    indexDatabaseEnabled: true,
    indexAutoSync: true,
    indexDocId: '',
    indexAvId: '',
    indexCarrierBlockId: '',
    indexDbKeys: null,
};

const A1 = 'a1ee6f50-1111-4abc-9d11-aabbccdd0001';
const A2 = 'a1ee6f50-2222-4abc-9d11-aabbccdd0002';
const A3 = 'a1ee6f50-3333-4abc-9d11-aabbccdd0003';

const rawAssets = [
    {
        id: A1, kind: 'physical', name: '引擎测试实物A', status: 'active', currency: 'CNY',
        acquiredOn: '2026-01-15', tagIds: ['b1ee6f50-4444-4abc-9d11-aabbccdd0044'],
        brandId: 'b1ee6f50-5555-4abc-9d11-aabbccdd0055', channelId: 'b1ee6f50-6666-4abc-9d11-aabbccdd0066',
        cover: null, createdAt: '2026-01-15T00:00:00.000Z', updatedAt: '2026-01-15T00:00:00.000Z',
        details: {}, indexBlockId: null,
    },
    {
        id: A2, kind: 'prepaidCount', name: '引擎测试次卡B', status: 'active', currency: 'CNY',
        acquiredOn: '2026-02-01', tagIds: [], brandId: null, channelId: null,
        cover: null, createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z',
        details: { provider: '测试', expiresOn: '2027-02-01' }, indexBlockId: null,
    },
    {
        // 种草走极简 schema（无 tagIds / brandId / channelId / details / acquiredOn）。
        id: A3, kind: 'virtualSubscription', name: '引擎测试种草C', status: 'wishlist', currency: 'USD',
        cover: null, createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z',
        wishlist: { targetGroup: 'virtual', reason: '想订', expectedAmountMinor: 990 },
    },
];

const assets = rawAssets.map(raw => normalizeFormalV2Asset(raw, { today: todayISO() }));
// 锚点 ID 独立存放：canonical 资产对象不允许挂非白名单键（_anchorId 会让
// assertCanonicalFormalAsset 拒判 → 投影静默跳过，v3.0.0 E2E 实测教训）。
const anchorByAssetId = new Map();

const domain = {
    financialEvents: [],
    subscriptionPeriods: [],
    prepaidTransactions: [
        { id: 'b1ee6f50-7777-4abc-9d11-aabbccdd0077', assetId: A2, type: 'opening', dimension: 'count', direction: 'inflow', count: 10, effectiveDate: '2026-02-01', occurredAt: '2026-02-01T00:00:00.000Z', createdAt: '2026-02-01T00:00:00.000Z', note: '', financialEventId: null },
        { id: 'b1ee6f50-8888-4abc-9d11-aabbccdd0088', assetId: A2, type: 'outflow', dimension: 'count', direction: 'outflow', count: 3, effectiveDate: '2026-03-05', occurredAt: '2026-03-05T00:00:00.000Z', createdAt: '2026-03-05T00:00:00.000Z', note: '', financialEventId: null },
    ],
    tags: [{ id: 'b1ee6f50-4444-4abc-9d11-aabbccdd0044', label: '生产力' }],
    dimensions: { brands: [{ id: 'b1ee6f50-5555-4abc-9d11-aabbccdd0055', label: '罗技' }], channels: [{ id: 'b1ee6f50-6666-4abc-9d11-aabbccdd0066', label: '京东' }] },
};

let savedPatches = [];
const engine = createDatabaseIndexEngine({
    getSettings: () => settings,
    saveSettings: async (patch) => { Object.assign(settings, patch); savedPatches.push(patch); return true; },
    getAssets: () => assets,
    getDomain: () => domain,
    getAssetAnchorBlockId: async (asset) => anchorByAssetId.get(asset.id) || null,
    fetcher: fetcher,
    t: t,
    log: (...a) => console.warn('[engine]', ...a),
});

const assert = (label, cond) => { if (!cond) throw new Error('ASSERT FAILED: ' + label); console.log('assert ok:', label); };

async function main() {
    // 1) 建测试文档 + 头提示块（custom-am-header，验证布局移动）+ 3 个锚点块
    const docId = await api('/api/filetree/createDocWithMd', {
        notebook: '20260918113525-eun9n7t', path: '/引擎E2E-做完即删', markdown: '',
    });
    console.log('docId:', docId);
    settings.indexDocId = docId;
    const headerData = await api('/api/block/appendBlock', {
        dataType: 'markdown', data: '> 索引文档提示（最后同步）', parentID: docId,
    });
    const headerId = headerData[0].doOperations[0].id;
    await api('/api/attr/setBlockAttrs', { id: headerId, attrs: { 'custom-am-header': 'v1' } });
    for (const asset of assets) {
        const data = await api('/api/block/appendBlock', {
            dataType: 'markdown', data: '**' + asset.name + '**', parentID: docId,
        });
        const anchorId = data[0].doOperations[0].id;
        anchorByAssetId.set(asset.id, anchorId);
        if (asset.status !== 'wishlist') asset.indexBlockId = anchorId;
        await api('/api/attr/setBlockAttrs', { id: anchorId, attrs: { 'custom-asset-id': asset.id } });
    }
    console.log('anchors:', Array.from(anchorByAssetId.values()).join(', '));
    // 内核文档索引就绪等待（生产路径由防抖覆盖；E2E 显式等待）
    await new Promise(resolve => setTimeout(resolve, 1600));

    // 2) 首轮同步（force：建库 + 绑行 + 写格 + 命名 + 日期格式 + 布局）
    const r1 = await engine.syncNow({ manual: true, force: true });
    console.log('sync#1:', JSON.stringify(r1));
    if (!r1.ok) throw new Error('sync#1 failed');

    // 3) 结构断言：命名 / 迭代1-2 废列全部不存在 / 日期格式（含 isNotTime）/ 布局
    const av = await api('/api/av/getAttributeView', { id: settings.indexAvId });
    assert('database named', av.av.name === t('dbIndexName', '资产管理索引'));
    const colNames = av.av.keyValues.map(kv => kv.key.name);
    const removedNames = ['日均', '剩余', '期望价', '封面', '详情'];
    assert('removed legacy columns absent', removedNames.every(n => colNames.indexOf(n) < 0));
    assert('column count = 10 (主键 + 9)', av.av.keyValues.length === 10);
    const dateKeys = av.av.keyValues.filter(kv => kv.key.type === 'date');
    assert('date columns pure-date format', dateKeys.length === 3
        && dateKeys.every(kv => kv.key.dateFormat === 'year-month-day'));
    const children = await api('/api/block/getChildBlocks', { id: docId });
    const childIds = children.map(node => String(node.id));
    const headerIndex = childIds.indexOf(String(headerId));
    const carrierIndex = childIds.indexOf(String(settings.indexCarrierBlockId));
    assert('carrier right after header block', headerIndex >= 0 && carrierIndex === headerIndex + 1);

    // 4) render 数据断言
    const render = await api('/api/av/renderAttributeView', { id: settings.indexAvId, pageSize: 200 });
    const view = render.view;
    console.log('columns:', view.columns.map(c => c.name + ':' + c.type).join(' | '));
    assert('rowCount 3', view.rowCount === 3);
    const byNameRow = {};
    view.rows.forEach(row => {
        const blockCell = row.cells.find(c => c.value && c.value.type === 'block');
        const name = blockCell && blockCell.value.block ? blockCell.value.block.content : '';
        const cells = {};
        row.cells.forEach(cell => {
            const col = view.columns.find(c => c.id === cell.value.keyID);
            if (!col) return;
            let v = '';
            if (cell.value.type === 'select' || cell.value.type === 'mSelect') v = (cell.value.mSelect || []).map(o => o.content).join(',');
            else if (cell.value.type === 'date') v = (cell.value.date || {}).formattedContent || '';
            else if (cell.value.type === 'number') v = String((cell.value.number || {}).content);
            else if (cell.value.type === 'url') v = (cell.value.url || {}).content || '';
            cells[col.name] = v;
        });
        byNameRow[name] = cells;
    });
    assert('prepaid remaining NOT in db (column removed)', !('剩余' in (byNameRow['引擎测试次卡B'] || {})));

    // 5) 幂等断言
    const r2 = await engine.syncNow({ manual: true });
    console.log('sync#2:', JSON.stringify(r2));
    assert('sync#2 same avId (no duplicate database)', r2.avId === r1.avId);
    assert('sync#2 wrote 0 cells (idempotent)', r2.stats.writtenCells === 0);
    assert('sync#2 added 0 rows', r2.stats.addedRows === 0);

    // 6) 废列迁移：手工补一个日均 number 列并登记进 indexDbKeys（模拟 v3.0.0 迭代1 遗留），
    //    下一轮同步引擎应按记录的 keyID 自动移除该列并清理记录。
    await api('/api/av/addAttributeViewKey', {
        avID: settings.indexAvId, keyID: '20261121000000-daily01', keyName: '日均', keyType: 'number', keyIcon: '', previousKeyID: '',
    });
    const avAfterStale = await api('/api/av/getAttributeView', { id: settings.indexAvId });
    const staleKey = avAfterStale.av.keyValues.map(kv => kv.key).find(key => key.name === '日均');
    if (!staleKey || !staleKey.id) throw new Error('stale column setup failed');
    settings.indexDbKeys.dailyCost = staleKey.id;
    const r3 = await engine.syncNow({ manual: true, force: true });
    console.log('sync#3 (migration):', JSON.stringify(r3));
    const avAfterMigrate = await api('/api/av/getAttributeView', { id: settings.indexAvId });
    assert('stale 日均 column removed by migration', avAfterMigrate.av.keyValues.every(kv => kv.key.name !== '日均'));
    assert('indexDbKeys cleaned', !settings.indexDbKeys.dailyCost);

    // 7) 锚块删除 → 内核级联删行；SQL 收敛后稳定为 2 行
    await api('/api/block/deleteBlock', { id: anchorByAssetId.get(assets[2].id) });
    const r4 = await engine.syncNow({ manual: true, force: true });
    await new Promise(resolve => setTimeout(resolve, 1600));
    const r5 = await engine.syncNow({ manual: true, force: true });
    console.log('sync#5 (settled):', JSON.stringify(r5));
    const finalInspect = await engine.inspect();
    assert('settled to 2 assets (kernel cascade removed row)', r5.stats.assets === 2);
    assert('inspect ready with 2 rows', finalInspect.ready === true && finalInspect.rowCount === 2);
    assert('settings stable across syncs', settings.indexDatabaseEnabled === true && !!settings.indexAvId);

    // 8) 自清理：删测试文档 + 按 avId 精确清理本测试创建的未挂载数据库
    await api('/api/filetree/removeDocByID', { id: docId });
    const testAvIds = savedPatches.map(p => p.indexAvId).filter(Boolean);
    let cleaned = 0;
    for (const avId of testAvIds) {
        try { await api('/api/av/removeUnusedAttributeView', { id: avId }); cleaned += 1; }
        catch (e) { console.warn('cleanup av failed (可用 MCP database clean 兜底):', avId, e.message); }
    }
    console.log('cleanup:', 'doc deleted, av cleaned =', cleaned);
}

main().then(() => console.log('E2E DONE')).catch(error => { console.error('E2E FAILED:', error); process.exit(1); });

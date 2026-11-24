/* engine-integration-test: database-index 引擎端到端（真实内核 6806）
 * 覆盖（v3.0.0 迭代4/5 独立行语义）：
 *   建库（命名 / 日期格式 / 布局）→ 独立行（主键 = 资产名短文本，无块绑定）→
 *   详情深链列（文本行「打开详情」同款 siyuan:// 链接）→ 写格 → 幂等 →
 *   动态更新（资产改名 / 品牌变更逐格跟随）→ 废列迁移 →
 *   历史绑定行迁移（移除绑行且锚块不受损——安全性关键断言）→
 *   行随资产走（删锚块行不消失；删资产行移除）→ 自清理
 * 清理保障：预清理历史泄漏的同名测试文档（含孤儿 av）；本运行清理放
 * finally（断言失败也必清场），删除后 SQL 回读验证。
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
    indexAutoSync: true,
    indexDocId: '',
    indexAvId: '',
    indexCarrierBlockId: '',
    indexDbKeys: null,
    indexRowIds: null,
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
// 锚点块仅为「历史绑定行迁移」安全断言准备（引擎不再读锚点——独立行与文本行解耦）。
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
    fetcher: fetcher,
    t: t,
    log: (...a) => console.warn('[engine]', ...a),
});

const assert = (label, cond) => { if (!cond) throw new Error('ASSERT FAILED: ' + label); console.log('assert ok:', label); };

/** 独立行判定：主键格 block.id 为空，或仅回填行自身 ID（内核行为兜底）；绑行则指向源块。 */
function rowBoundBlockId(row) {
    const blockCell = row.cells.find(c => c.value && c.value.type === 'block');
    const id = blockCell && blockCell.value.block ? String(blockCell.value.block.id || '') : '';
    return id && id !== String(row.id) ? id : null;
}

async function renderRows() {
    const render = await api('/api/av/renderAttributeView', { id: settings.indexAvId, pageSize: 200 });
    return render.view;
}

/** 预清理：删除历史运行泄漏的同名测试文档（失败提前退出时代残留），并顺带
 * 清理其孤儿属性视图。删除后回读验证，清不干净直接报错（宁炸不瞒）。 */
async function purgeStaleTestArtifacts() {
    const stmt = "SELECT id FROM blocks WHERE type='d' AND content = '引擎E2E-做完即删'";
    const found = await api('/api/query/sql', { stmt });
    const docIds = (Array.isArray(found) ? found : []).map(row => String(row.id || '')).filter(Boolean);
    if (!docIds.length) return;
    console.log('pre-clean stale test docs:', docIds.join(', '));
    const orphanAvIds = [];
    for (const staleDocId of docIds) {
        try {
            const children = await api('/api/block/getChildBlocks', { id: staleDocId });
            for (const node of Array.isArray(children) ? children : []) {
                if (String(node.type) !== 'av') continue;
                try {
                    const kramdown = await api('/api/block/getBlockKramdown', { id: node.id });
                    const match = /data-av-id="([0-9]{14}-[a-z0-9]{7})"/.exec(String((kramdown || {}).kramdown || ''));
                    if (match) orphanAvIds.push(match[1]);
                } catch (e) { /* av 块读不到就跳过，文档删除是主目标 */ }
            }
        } catch (e) { console.warn('pre-clean scan failed:', staleDocId, e.message); }
    }
    for (const staleDocId of docIds) {
        try { await api('/api/filetree/removeDocByID', { id: staleDocId }); }
        catch (e) { console.warn('pre-clean removeDoc failed:', staleDocId, e.message); }
    }
    await new Promise(resolve => setTimeout(resolve, 1200));
    try { await api('/api/sqlite/flushTransaction', {}); } catch (e) { /* 尽力刷新 */ }
    const check = await api('/api/query/sql', { stmt });
    const stillThere = (Array.isArray(check) ? check : []).map(row => String(row.id || ''));
    if (stillThere.length) throw new Error('stale test docs failed to delete: ' + stillThere.join(', '));
    for (const avId of Array.from(new Set(orphanAvIds))) {
        try { await api('/api/av/removeUnusedAttributeView', { id: avId }); console.log('pre-clean orphan av:', avId); }
        catch (e) { console.warn('pre-clean av failed (可能已被清理):', avId, e.message); }
    }
}

/** 清理本运行的测试文档 + av。放进 finally：断言失败也必须清理，杜绝泄漏。 */
async function cleanupTestArtifacts(docId) {
    let docDeleted = false;
    if (docId) {
        try { await api('/api/filetree/removeDocByID', { id: docId }); }
        catch (e) { console.warn('cleanup removeDoc failed:', docId, e.message); }
        await new Promise(resolve => setTimeout(resolve, 1200));
        try { await api('/api/sqlite/flushTransaction', {}); } catch (e) { /* 尽力刷新 */ }
        try {
            const check = await api('/api/query/sql', { stmt: "SELECT id FROM blocks WHERE id = '" + docId + "'" });
            docDeleted = !(Array.isArray(check) && check.length);
        } catch (e) { docDeleted = false; }
        if (!docDeleted) console.warn('cleanup VERIFY FAILED: test doc still present:', docId);
    }
    const testAvIds = savedPatches.map(p => p.indexAvId).filter(Boolean);
    let cleaned = 0;
    for (const avId of testAvIds) {
        try { await api('/api/av/removeUnusedAttributeView', { id: avId }); cleaned += 1; }
        catch (e) { console.warn('cleanup av failed (可用 MCP database clean 兜底):', avId, e.message); }
    }
    console.log('cleanup:', 'doc deleted =', docDeleted, ', av cleaned =', cleaned);
}

async function main() {
    await purgeStaleTestArtifacts();
    let docId = null;
    try {
        // 1) 建测试文档 + 头提示块（custom-am-header，验证布局移动）+ 3 个锚点块
        docId = await api('/api/filetree/createDocWithMd', {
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
            anchorByAssetId.set(asset.id, data[0].doOperations[0].id);
        }
        // 内核文档索引就绪等待（生产路径由防抖覆盖；E2E 显式等待）
        await new Promise(resolve => setTimeout(resolve, 1600));

        // 2) 首轮同步（force：建库 + 独立行 + 写格 + 命名 + 日期格式 + 布局）
        const r1 = await engine.syncNow({ manual: true, force: true });
        console.log('sync#1:', JSON.stringify(r1));
        if (!r1.ok) throw new Error('sync#1 failed');
        assert('sync#1 created 3 detached rows', r1.stats.addedRows === 3 && r1.stats.migratedBoundRows === 0);

        // 3) 行映射持久化断言：3 条合法映射且行真实存在
        const rowIdsMap = settings.indexRowIds || {};
        const view1 = await renderRows();
        const rowIdSet1 = new Set(view1.rows.map(row => String(row.id)));
        assert('indexRowIds persisted with 3 entries', Object.keys(rowIdsMap).length === 3);
        assert('indexRowIds all valid row ids', Object.values(rowIdsMap).every(id => rowIdSet1.has(id)));
        assert('mapping keyed by assetId', !!(rowIdsMap[A1] && rowIdsMap[A2] && rowIdsMap[A3]));

        // 4) 结构断言：命名 / 迭代1-3 废列全部不存在 / 日期格式 / 布局
        const av = await api('/api/av/getAttributeView', { id: settings.indexAvId });
        assert('database named', av.av.name === t('dbIndexName', '资产管理索引'));
        const colNames = av.av.keyValues.map(kv => kv.key.name);
        const removedNames = ['日均', '剩余', '期望价', '封面'];
        assert('removed legacy columns absent', removedNames.every(n => colNames.indexOf(n) < 0));
        assert('column count = 11 (主键 + 10)', av.av.keyValues.length === 11);
        const dateKeys = av.av.keyValues.filter(kv => kv.key.type === 'date');
        assert('date columns pure-date format', dateKeys.length === 3
            && dateKeys.every(kv => kv.key.dateFormat === 'year-month-day'));
        const viewStruct = await renderRows();
        const primaryIdx1 = viewStruct.columns.findIndex(c => c.type === 'block');
        const detailIdx1 = viewStruct.columns.findIndex(c => c.name === '详情');
        assert('detail column right after primary (position 2)', primaryIdx1 === 0 && detailIdx1 === 1);
        const children = await api('/api/block/getChildBlocks', { id: docId });
        const childIds = children.map(node => String(node.id));
        const headerIndex = childIds.indexOf(String(headerId));
        const carrierIndex = childIds.indexOf(String(settings.indexCarrierBlockId));
        assert('carrier right after header block', headerIndex >= 0 && carrierIndex === headerIndex + 1);

        // 5) render 数据断言：独立行（无块绑定）+ 主键 = 资产名 + 列值正确
        const view = await renderRows();
        console.log('columns:', view.columns.map(c => c.name + ':' + c.type).join(' | '));
        assert('rowCount 3', view.rowCount === 3);
        assert('all rows detached (no block binding)', view.rows.every(row => !rowBoundBlockId(row)));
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
        assert('primary key = short asset name (all 3)', !!(byNameRow['引擎测试实物A'] && byNameRow['引擎测试次卡B'] && byNameRow['引擎测试种草C']));
        assert('brand cell written', (byNameRow['引擎测试实物A'] || {})['品牌'] === '罗技');
        assert('prepaid remaining NOT in db (column removed)', !('剩余' in (byNameRow['引擎测试次卡B'] || {})));
        assert('detail column = siyuan deep link (same as text-line 打开详情)',
            (byNameRow['引擎测试实物A'] || {})['详情']
            === 'siyuan://plugins/siyuan-plugin-asset-management/asset?id=' + encodeURIComponent(A1));

        // 6) 幂等断言
        const r2 = await engine.syncNow({ manual: true });
        console.log('sync#2:', JSON.stringify(r2));
        assert('sync#2 same avId (no duplicate database)', r2.avId === r1.avId);
        assert('sync#2 wrote 0 cells (idempotent)', r2.stats.writtenCells === 0);
        assert('sync#2 added 0 rows', r2.stats.addedRows === 0);

        // 7) 动态更新：插件侧改名 + 品牌目录改名 → 下一轮同步主键格与品牌格跟随
        assets[0].name = '引擎测试实物A·改名';
        domain.dimensions.brands[0].label = '苹果';
        const r2b = await engine.syncNow({ manual: true });
        console.log('sync#2b (rename):', JSON.stringify(r2b));
        assert('rename sync wrote >= 2 cells (primary + brand)', r2b.stats.writtenCells >= 2);
        assert('rename sync kept row (no re-create)', r2b.stats.addedRows === 0 && r2b.stats.removedOrphanRows === 0);
        const view2b = await renderRows();
        const rows2b = view2b.rows.map(row => {
            const blockCell = row.cells.find(c => c.value && c.value.type === 'block');
            return {
                name: blockCell && blockCell.value.block ? blockCell.value.block.content : '',
                cells: {},
                raw: row,
            };
        });
        const renamedRow = rows2b.find(item => item.name === '引擎测试实物A·改名');
        const oldNameGone = rows2b.every(item => item.name !== '引擎测试实物A');
        assert('primary key followed rename', !!renamedRow && oldNameGone);
        const brandCol = view2b.columns.find(c => c.name === '品牌');
        const brandValue = renamedRow.raw.cells.map(c => c.value)
            .find(v => v && String(v.keyID) === String(brandCol && brandCol.id)) || {};
        const brandText = (brandValue.mSelect || []).map(o => o.content).join(',');
        assert('brand cell followed directory rename (罗技 → 苹果)', brandText === '苹果');
        const r2c = await engine.syncNow({ manual: true });
        assert('sync after rename idempotent again', r2c.stats.writtenCells === 0 && r2c.stats.addedRows === 0);

        // 8) 废列迁移：手工补一个日均 number 列并登记进 indexDbKeys（模拟 v3.0.0 迭代1 遗留），
        //    下一轮同步引擎应按记录的 keyID 自动移除该列并清理记录。
        await api('/api/av/addAttributeViewKey', {
            avID: settings.indexAvId, keyID: '20261121000000-daily01', keyName: '日均', keyType: 'number', keyIcon: '', previousKeyID: '',
        });
        const avAfterStale = await api('/api/av/getAttributeView', { id: settings.indexAvId });
        const staleKey = avAfterStale.av.keyValues.map(kv => kv.key).find(key => key.name === '日均');
        if (!staleKey || !staleKey.id) throw new Error('stale column setup failed');
        settings.indexDbKeys.dailyCost = staleKey.id;
        const r3 = await engine.syncNow({ manual: true, force: true });
        console.log('sync#3 (stale column migration):', JSON.stringify(r3));
        const avAfterMigrate = await api('/api/av/getAttributeView', { id: settings.indexAvId });
        assert('stale 日均 column removed by migration', avAfterMigrate.av.keyValues.every(kv => kv.key.name !== '日均'));
        assert('indexDbKeys cleaned', !settings.indexDbKeys.dailyCost);

        // 8b) 详情列位移迁移（迭代5 用户定稿：详情固定第 2 列）。模拟旧库详情在末位：
        //     手工把详情列移到末列（换 keyID）并登记，下一轮同步引擎应自动位移回
        //     主键后，回写新 keyID 并重写格值。
        {
            const viewDisp = await renderRows();
            const primaryColDisp = viewDisp.columns.find(c => c.type === 'block');
            const detailColDisp = viewDisp.columns.find(c => c.name === '详情');
            const lastColDisp = viewDisp.columns[viewDisp.columns.length - 1];
            const newDispKeyId = '20261124000000-detai01';
            await api('/api/av/removeAttributeViewKey', { avID: settings.indexAvId, keyID: detailColDisp.id });
            await api('/api/av/addAttributeViewKey', {
                avID: settings.indexAvId, keyID: newDispKeyId, keyName: '详情', keyType: 'url',
                keyIcon: '', previousKeyID: String(lastColDisp.id),
            });
            settings.indexDbKeys.detail = newDispKeyId;
            const rDisp = await engine.syncNow({ manual: true, force: true });
            console.log('sync#3b (detail reposition):', JSON.stringify(rDisp));
            const viewReloc = await renderRows();
            const primaryIdx = viewReloc.columns.findIndex(c => c.type === 'block');
            const detailIdx = viewReloc.columns.findIndex(c => c.name === '详情');
            assert('detail column relocated right after primary', primaryIdx === 0 && detailIdx === 1);
            assert('detail new keyID persisted', settings.indexDbKeys.detail
                && settings.indexDbKeys.detail !== newDispKeyId);
            const viewRelocRows = viewReloc.rows.map(row => {
                const cell = row.cells.map(c => c.value).find(v => v && String(v.keyID) === String(settings.indexDbKeys.detail));
                return cell ? ((cell.url || {}).content || '') : '';
            });
            assert('detail cells rewritten after reposition', viewRelocRows.every(content =>
                content.indexOf('siyuan://plugins/siyuan-plugin-asset-management/asset?id=') === 0));
        }

        // 9) 历史绑定行迁移（v3.0.0 迭代1-3 遗留形态）：手工给 A1 锚块绑一行，
        //    引擎应按行 ID 移除该绑行且【锚块文本行毫发无损】——迁移安全性关键断言。
        //    内核实测：绑定后极短窗口内两次 render 对绑行可见性可能不一致
        //    （内核渲染层 timing），故迁移断言带重试收敛（最多 3 轮，引擎
        //    本身有下轮防抖自愈性，这里只是让测试确定性通过）。
        await api('/api/av/addAttributeViewBlocks', {
            avID: settings.indexAvId,
            srcs: [{ id: anchorByAssetId.get(A1), isDetached: false }],
        });
        await new Promise(resolve => setTimeout(resolve, 1000));
        const view3 = await renderRows();
        const boundRow = view3.rows.map(row => ({ id: String(row.id), bound: rowBoundBlockId(row) }))
            .find(item => item.bound);
        assert('legacy bound row setup (bound to A1 anchor)', !!boundRow && boundRow.bound === anchorByAssetId.get(A1));
        assert('bound row made rowCount 4', view3.rowCount === 4);
        const mappingBeforeMigrate = JSON.stringify(settings.indexRowIds);
        let r4 = await engine.syncNow({ manual: true, force: true });
        let view4 = await renderRows();
        let migrateAttempts = 1;
        while (view4.rows.some(row => rowBoundBlockId(row)) && migrateAttempts < 3) {
            migrateAttempts += 1;
            await new Promise(resolve => setTimeout(resolve, 900));
            r4 = await engine.syncNow({ manual: true, force: true });
            view4 = await renderRows();
        }
        console.log('sync#4 (bound-row migration, attempts=' + migrateAttempts + '):', JSON.stringify(r4));
        assert('legacy bound row migrated (removed)', r4.stats.migratedBoundRows >= 1);
        assert('migration created no extra rows', r4.stats.addedRows === 0);
        assert('settled back to 3 rows, all detached', view4.rowCount === 3 && view4.rows.every(row => !rowBoundBlockId(row)));
        const anchorKramdown = await api('/api/block/getBlockKramdown', { id: anchorByAssetId.get(A1) });
        assert('A1 anchor block UNTOUCHED after migration', String(anchorKramdown.kramdown || '').indexOf('引擎测试实物A') >= 0);
        assert('A1 mapping unchanged (same detached row kept)', JSON.stringify(settings.indexRowIds) === mappingBeforeMigrate);

        // 10) 行随资产走：删锚块行不受影响（独立行不再内核级联）；删资产行才移除。
        await api('/api/block/deleteBlock', { id: anchorByAssetId.get(A3) });
        await new Promise(resolve => setTimeout(resolve, 1600));
        const r5 = await engine.syncNow({ manual: true, force: true });
        console.log('sync#5 (anchor deleted):', JSON.stringify(r5));
        assert('row survives anchor deletion (row follows asset)', r5.stats.removedOrphanRows === 0);
        const view5 = await renderRows();
        assert('rowCount still 3 after anchor deletion', view5.rowCount === 3);
        assets.splice(2, 1); // 删除 A3 资产
        const r6 = await engine.syncNow({ manual: true, force: true });
        console.log('sync#6 (asset deleted):', JSON.stringify(r6));
        assert('asset deletion removed its row', r6.stats.removedOrphanRows === 1);
        assert('settled to 2 rows', r6.stats.assets === 2);
        const finalInspect = await engine.inspect();
        assert('inspect ready with 2 rows', finalInspect.ready === true && finalInspect.rowCount === 2);
        assert('mapping pruned to 2 entries', Object.keys(settings.indexRowIds || {}).length === 2);
        assert('settings stable across syncs', !!settings.indexAvId && !('indexDatabaseEnabled' in settings));

    } finally {
        // 清理放 finally：任何断言失败都必须清场，杜绝测试残留（迭代5 教训）。
        await cleanupTestArtifacts(docId);
    }
}

main().then(() => console.log('E2E DONE')).catch(error => { console.error('E2E FAILED:', error); process.exit(1); });

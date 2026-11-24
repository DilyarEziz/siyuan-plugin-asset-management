/* eslint-disable no-undef */
/**
 * v3.0.0 索引数据库化 —— 资产索引文档数据库投影引擎（database-index engine）。
 *
 * 职责：索引启用期间常驻维护（v3.0.0 迭代4 起无任何展示开关），在索引文档内
 * 维护一个思源数据库（属性视图）作为纯展示投影：表格 + 画廊双视图，每个
 * 资产一行（独立行），只写固定稳定属性列（状态 / 类型 / 购入 / 到期 / 退役
 * / 币种 / 标签 / 品牌 / 途径）。日均 / 剩余这类随时间与流水漂移的计算列，
 * 以及期望价 / 封面 / 详情（文本行与产品卡已承载）均不入库
 * （v3.0.0 迭代2/3 用户决策）。文本行由 note-link 引擎永远保持经典长格式
 * （双链锚点层），本引擎只是叠加的展示层，两者常开并存。
 *
 * 架构铁律（内核实测结论，kernel 3.8.10）：
 *   1. 独立行（迭代4 定稿，替代早期绑定行方案）：行通过
 *      /api/av/addAttributeViewBlocks srcs [{isDetached: true, content: 资产名}]
 *      创建——主键格只存资产名短文本。绑定行方案已弃用：内核强制「绑定行主键格
 *      = 绑定块内容」，完整长文本行与短主键显示不可兼得。行 ↔ 资产映射持久化
 *      在 settings.indexRowIds（assetId → rowId，新建键），资产改名不换行、
 *      主键格随 diff 重写（动态更新）；引擎行只认映射，用户自加的悬浮行
 *      （不在映射）永不触碰；历史绑定行首轮同步自动迁移为独立行（按行 ID
 *      移除 + 重建，E2E 断言保护锚块不被误删）。
 *   2. 主数据不变：插件主数据仍是 petal 独立 JSON；本引擎只写投影，可随时
 *      全量重建。不触碰 FORMAL_SCHEMA，不触碰用户自加的列 / 视图 / 筛选。
 *   3. 路由事实：kernel 3.8.x 只有 /api/av/* 族（/api/attributeView/* 不存在）；
 *      批量写格 = /api/av/batchSetAttributeViewBlockAttrs {avID, values:
 *      [{itemID, keyID, value}]}（rowID 字段已废弃，必须用 itemID）；
 *      未知事务 action 会静默 no-op —— 所有写入必须 render 回读验证。
 *   4. 列 ID 策略：addAttributeViewKey 的 keyID 内核按传入值原样收列（传空串
 *      会产生空 ID 坏列），因此建列必须显式生成合法 ID；每轮同步以 settings
 *      里持久化的 indexDbKeys 优先解析 keyID，缺失时按列名匹配兜底。
 *   5. 主键列名：思源无 HTTP 改列名通道（MCP key_update 走进程内调用），
 *      默认主键列名「主键」保留，用户可自行改名，本引擎永不覆写列名。
 *      主键格只写 content，永不写 block.id——内核对带 id 的块格会强制同步
 *      所引块全文，短名显示会被冲掉。
 *   6. 防递归：syncNow 全程持有 syncing 标志（与 note-link 引擎同款守卫）。
 *      saveSettings 回写 avId/carrierId 时宿主 _onDataCommitted 触发的
 *      scheduleSync 会被 syncing 守卫 no-op。
 *   7. 资源引用保护：封面列已随列精简移除，资源清理保护由资源引用索引块
 *      （resource-index.js）独立承担，机制不受影响。
 *   8. 列精简迁移：列规格收缩（迭代2 去日均/剩余，迭代3 去期望价/封面/详情）
 *      后，旧 settings.indexDbKeys 里的历史 keyID 由 ensureDatabase 废列
 *      清理按记录精确移除对应列，用户自加的列一概不碰。
 */

'use strict';

const { todayISO } = require('./algorithms');
const {
    projectFormalAsset,
    ASSET_STATUS,
} = require('./assets');

// =====
// 常量
// =====

const DB_INDEX_DEBOUNCE_MS = 2500;
const DB_INDEX_OWNER_ATTR = 'custom-am-db-owner';
const DB_INDEX_VERSION_ATTR = 'custom-am-db-version';
const DB_INDEX_OWNER = 'siyuan-plugin-asset-management';
const DB_INDEX_PLUGIN_NAME = 'siyuan-plugin-asset-management';
const DB_INDEX_VERSION = '1';
const DB_INDEX_SQL_CHUNK = 200;
const DB_INDEX_CELL_CHUNK = 100;
const DB_INDEX_RENDER_PAGE_SIZE = 200;
const DB_INDEX_AV_ID_PATTERN = /^[0-9]{14}-[a-z0-9]{7}$/;

/**
 * 列规格（顺序即建列顺序，主键恒为内核首列）。nameKey/fallback 走 i18n；
 * key 存进 settings.indexDbKeys 持久化内核 keyID，列名匹配仅作兜底。
 * v3.0.0 迭代2/3（用户决策）：日均 / 剩余这类随时间与流水漂移的计算列，
 * 以及期望价 / 封面（文本行与产品卡已承载）不入库。
 * v3.0.0 迭代5（用户定稿）：「详情」列恢复且固定紧跟主键（第 2 列）——
 * 数据库 → 产品卡的主入口（文本行「打开详情」同款 siyuan:// 深链，
 * 内核原生可点击，桌面 / 移动 / 画廊通用）。新库按本规格顺序天然就位；
 * 旧库由 ensureDetailColumnPosition 自动位移。
 * 注意：日均 / 剩余 / 期望价 / 封面的 keyID 仍可能存在于旧版
 * settings.indexDbKeys，ensureDatabase 的废列清理会按记录精确移除。
 */
const DB_INDEX_COLUMNS = Object.freeze([
    { key: 'detail', nameKey: 'dbColDetail', fallback: '详情', type: 'url' },
    { key: 'status', nameKey: 'dbColStatus', fallback: '状态', type: 'select' },
    { key: 'kind', nameKey: 'dbColKind', fallback: '类型', type: 'select' },
    { key: 'acquiredOn', nameKey: 'dbColAcquired', fallback: '购入日期', type: 'date' },
    { key: 'expiryOn', nameKey: 'dbColExpiry', fallback: '到期日期', type: 'date' },
    { key: 'retiredOn', nameKey: 'dbColRetired', fallback: '退役日期', type: 'date' },
    { key: 'currency', nameKey: 'dbColCurrency', fallback: '币种', type: 'select' },
    { key: 'tags', nameKey: 'dbColTags', fallback: '标签', type: 'mSelect' },
    { key: 'brand', nameKey: 'dbColBrand', fallback: '品牌', type: 'select' },
    { key: 'channel', nameKey: 'dbColChannel', fallback: '途径', type: 'select' },
]);

const DB_INDEX_COLUMN_KEYS = Object.freeze(DB_INDEX_COLUMNS.map(spec => spec.key));

// =====
// 纯工具
// =====

function normalizeSiYuanId(value) {
    const id = String(value == null ? '' : value).trim();
    return DB_INDEX_AV_ID_PATTERN.test(id) ? id : null;
}

/** 生成思源风格块 ID（yyyymmddHHMMSS-7 位小写随机），用于 addAttributeViewKey keyID。 */
function generateSiYuanStyleId() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate())
        + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
    const alphabet = 'abcdefghijklmnopqrstuvwxyz';
    let rand = '';
    for (let i = 0; i < 7; i++) rand += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    return stamp + '-' + rand;
}

/** SQLite 字符串字面量转义；动态 SQL 的文本值统一经此函数处理。 */
function quoteSqlString(value) {
    return "'" + String(value == null ? '' : value).replace(/'/g, "''") + "'";
}

function quoteIdList(ids) {
    // ids 已全部通过 normalizeSiYuanId 校验（仅数字/小写字母/连字符），可安全内插 SQL。
    return ids.map(id => "'" + id + "'").join(',');
}

/** YYYY-MM-DD → 本地零点毫秒（思源 date 列 content）；非法输入返回 null。 */
function ymdToLocalMidnightMs(value) {
    const text = String(value == null ? '' : value).trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return null;
    const ms = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
    return Number.isFinite(ms) ? ms : null;
}

function chunkArray(list, size) {
    const source = Array.isArray(list) ? list : [];
    const chunks = [];
    for (let start = 0; start < source.length; start += size) {
        chunks.push(source.slice(start, start + size));
    }
    return chunks;
}

/** 名称等用户文本净化（select 选项 / mAsset 备注不允许换行）。 */
function sanitizeCellText(value) {
    return String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').trim();
}

// =====
// 内核 API 形态适配（v3.8.10 实测）
// =====

// 引擎级 fetcher（工厂创建时注入；WebView 传同源 fetch 包装 / 测试传前缀化 fetcher）。
// 插件运行时仅创建一个引擎实例，模块级单槽安全。
let engineFetcher = null;

function getFetch(options) {
    if (options && typeof options.fetch === 'function') return options.fetch;
    // v3.0.0：默认走引擎 deps.fetcher（WebView 同源 fetch / 测试可注入前缀化 fetcher），
    // 未注入时回落全局 fetch。
    if (typeof engineFetcher === 'function') return engineFetcher;
    if (typeof fetch === 'function') return fetch;
    throw new Error('Fetch is unavailable');
}

async function callApi(path, body, options) {
    let response;
    try {
        response = await getFetch(options)(path, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
        });
    } catch (cause) {
        const error = new Error((cause && cause.message) || 'SiYuan API network request failed');
        error.kind = 'network';
        throw error;
    }
    if (!response || !response.ok) {
        const error = new Error('SiYuan API HTTP ' + ((response && response.status) || 0));
        error.kind = 'http';
        error.httpStatus = (response && response.status) || 0;
        throw error;
    }
    let payload;
    try { payload = await response.json(); }
    catch (cause) {
        const error = new Error('SiYuan API returned invalid JSON');
        error.kind = 'response';
        throw error;
    }
    if (!payload || payload.code !== 0) {
        const error = new Error((payload && payload.msg) || 'SiYuan API request failed');
        error.kind = 'api';
        error.apiCode = payload && payload.code;
        error.apiMessage = String((payload && payload.msg) || '');
        throw error;
    }
    return payload.data;
}

async function sqlQuery(stmt, options) {
    const data = await callApi('/api/query/sql', { stmt: stmt }, options);
    if (!Array.isArray(data)) {
        const error = new Error('SiYuan SQL API returned an invalid response');
        error.kind = 'response';
        throw error;
    }
    return data;
}

/** 从载体块 kramdown 提取 data-av-id（建库链第二步）。 */
function extractAvIdFromKramdown(kramdown) {
    const marker = 'data-av-id="';
    const text = String(kramdown || '');
    const start = text.indexOf(marker);
    if (start < 0) return null;
    const rest = text.slice(start + marker.length);
    const end = rest.indexOf('"');
    return end > 0 ? normalizeSiYuanId(rest.slice(0, end)) : null;
}

/**
 * render 分页聚合：思源 renderAttributeView 按 pageSize 分页，rowCount 给总数。
 * 返回 { columns, rows, views, viewID, name }；rows 元素 = { id, cells: [...] }。
 */
async function renderAllRows(avId, options) {
    const rows = [];
    let columns = [];
    let views = [];
    let viewID = null;
    let name = '';
    let rowCount = 0;
    for (let page = 1; page <= 50; page++) {
        const data = await callApi('/api/av/renderAttributeView', {
            id: avId, page: page, pageSize: DB_INDEX_RENDER_PAGE_SIZE,
        }, options);
        const payload = data && typeof data === 'object' ? data : {};
        const view = payload.view && typeof payload.view === 'object' ? payload.view : {};
        if (Array.isArray(view.columns)) columns = view.columns;
        views = Array.isArray(payload.views) ? payload.views : views;
        viewID = payload.viewID || viewID;
        name = typeof payload.name === 'string' && payload.name ? payload.name : name;
        const pageRows = Array.isArray(view.rows) ? view.rows : [];
        rowCount = Number(view.rowCount) || 0;
        rows.push.apply(rows, pageRows);
        if (rows.length >= rowCount || pageRows.length === 0) break;
    }
    return { columns: columns, rows: rows, views: views, viewID: viewID, name: name, rowCount: rowCount };
}

/**
 * settings.indexRowIds 装载：{assetId → rowId} 白名单归一（迭代4 独立行映射）。
 * assetId 为插件资产 id（uuid 形态），rowId 必须是合法思源 ID；脏条目直接丢弃。
 */
function persistedRowIds(settings) {
    const source = settings && typeof settings.indexRowIds === 'object' && settings.indexRowIds
        ? settings.indexRowIds : {};
    const resolved = {};
    Object.keys(source).forEach(assetId => {
        if (!/^[0-9a-z-]+$/.test(String(assetId))) return;
        const rowId = normalizeSiYuanId(source[assetId]);
        if (rowId) resolved[String(assetId)] = rowId;
    });
    return resolved;
}

/** 识别绑定行：块格带 block.id 即绑行（独立行主键永不写 id）。返回绑定块 ID 或 null。 */
function boundRowBlockId(row) {
    const cell = (Array.isArray(row && row.cells) ? row.cells : [])
        .map(item => item && item.value)
        .find(value => value && value.type === 'block' && value.block && value.block.id);
    return cell ? normalizeSiYuanId(cell.block.id) : null;
}

/** 单元格当前值 → 可比较字符串（按列类型归一）。 */
function comparableCellValue(cellValue, type) {
    const value = cellValue && typeof cellValue === 'object' ? cellValue : {};
    if (type === 'select' || type === 'mSelect') {
        const list = Array.isArray(value.mSelect) ? value.mSelect : [];
        return list.map(option => sanitizeCellText(option && option.content)).filter(Boolean).sort().join('\u0001');
    }
    if (type === 'mAsset') {
        const list = Array.isArray(value.mAsset) ? value.mAsset : [];
        return list.map(item => String((item && item.content) || '').trim()).filter(Boolean).sort().join('\u0001');
    }
    if (type === 'date') {
        const date = value.date && typeof value.date === 'object' ? value.date : {};
        // isNotTime 参与比较：v3.0.0 迭代2 写入的历史格缺该标记（渲染带 00:00），
        // 迭代3 补写 isNotTime: true 时靠它驱动 diff 重写。
        return date.isNotEmpty === true && Number(date.content) > 0
            ? String(Number(date.content)) + (date.isNotTime === false ? '' : '|D')
            : '';
    }
    if (type === 'number') {
        const number = value.number && typeof value.number === 'object' ? value.number : {};
        return number.isNotEmpty === true && Number.isFinite(Number(number.content))
            ? String(Number(number.content)) : '';
    }
    if (type === 'url') {
        const url = value.url && typeof value.url === 'object' ? value.url : {};
        return String(url.content || '').trim();
    }
    if (type === 'block') {
        // 独立行主键：只比 content（引擎从不写 block.id，绑行防御由 runSync 行过滤保证）。
        const block = value.block && typeof value.block === 'object' ? value.block : {};
        return String(block.content || '').trim();
    }
    return '';
}

/** 期望值 → 思源 value 载荷（buildDesiredCells 产物直接可写）。 */
function buildTypedValue(type, desired) {
    if (type === 'select' || type === 'mSelect') {
        const list = Array.isArray(desired) ? desired.filter(Boolean) : [];
        return { type: type, mSelect: list.map(label => ({ content: sanitizeCellText(label) })) };
    }
    if (type === 'mAsset') {
        const list = Array.isArray(desired) ? desired.filter(Boolean) : [];
        return { type: 'mAsset', mAsset: list.map(item => ({ content: String(item.path || ''), name: sanitizeCellText(item.name || '') })) };
    }
    if (type === 'date') {
        const ms = Number(desired);
        return Number.isFinite(ms) && ms > 0
            ? { type: 'date', date: { content: ms, isNotEmpty: true, isNotTime: true } }
            : { type: 'date', date: { content: 0, isNotEmpty: false, isNotTime: true } };
    }
    if (type === 'number') {
        const num = Number(desired);
        return Number.isFinite(num) && num > 0
            ? { type: 'number', number: { content: num, isNotEmpty: true } }
            : { type: 'number', number: { content: 0, isNotEmpty: false } };
    }
    if (type === 'url') {
        return { type: 'url', url: { content: sanitizeCellText(desired) } };
    }
    return null;
}

// =====
// 期望单元格构建（资产 + 领域 → 结构化列值）
// =====

function tagLabelMap(tags) {
    return new Map((Array.isArray(tags) ? tags : []).map(tag => [tag && tag.id, String(tag && tag.label || '').trim()]));
}

/** 品牌 / 途径目录标签反查（id 命名空间与 resource-index 相同约定）。 */
function dimensionLabelMap(dimensions) {
    const wrapper = dimensions && typeof dimensions === 'object' ? dimensions : {};
    const entries = (Array.isArray(wrapper.brands) ? wrapper.brands : [])
        .concat(Array.isArray(wrapper.channels) ? wrapper.channels : []);
    return new Map(entries.map(entry => [entry && entry.id, String(entry && entry.label || '').trim()]));
}

function directoryRefLabel(map, id) {
    if (id == null) return null;
    const key = String(id);
    const label = map.get(key);
    return label ? sanitizeCellText(label) : null;
}

/**
 * 构建单资产全部期望单元格。
 * 返回 [{ key, type, value }]；value 已是思源 value 载荷。
 * ctx.primaryKeyId 提供时首格为主键（block 列，独立行语义只存资产名短文本，
 * 资产改名随 diff 自动跟随——动态更新保障之一）。
 */
function buildDesiredCells(asset, ctx) {
    const context = ctx || {};
    const t = typeof context.t === 'function' ? context.t : (key, fallback) => (fallback != null ? fallback : key);
    const domain = context.domain || {};
    const today = context.today || todayISO();
    const keyIds = context.keyIds || {};
    const primaryKeyId = context.primaryKeyId;
    const cells = [];

    const primaryName = sanitizeCellText(asset && asset.name);
    if (primaryKeyId && primaryName) {
        cells.push({
            key: '__primary__', keyId: String(primaryKeyId), type: 'block',
            value: { type: 'block', block: { content: primaryName } },
        });
    }

    const specByKey = new Map(DB_INDEX_COLUMNS.map(spec => [spec.key, spec]));
    function push(key, desired) {
        const spec = specByKey.get(key);
        const keyId = keyIds[key];
        if (!spec || !keyId || desired === undefined) return;
        const value = buildTypedValue(spec.type, desired);
        if (value) cells.push({ key: key, keyId: keyId, type: spec.type, value: value });
    }

    const status = asset && asset.status;
    const statusLabel = status === ASSET_STATUS.WISHLIST ? t('statusWishlist', '种草')
        : (status === ASSET_STATUS.RETIRED ? t('statusRetired', '退役') : t('statusActive', '在役'));
    push('status', [statusLabel]);
    push('kind', [t('formalKind' + String(asset && asset.kind), String(asset && asset.kind))]);

    const isWishlist = status === ASSET_STATUS.WISHLIST;
    if (!isWishlist && asset.acquiredOn) {
        const acquiredMs = ymdToLocalMidnightMs(asset.acquiredOn);
        if (acquiredMs != null) push('acquiredOn', acquiredMs);
    }

    // 投影要求 sidecar 严格按 assetId 过滤（与 note-link 同款裁剪）。
    // wishlist 极简 schema 不走投影（note-link 同款约定：wishlist 分支提前返回）。
    const allFinancialEvents = Array.isArray(domain.financialEvents) ? domain.financialEvents : [];
    const allPeriods = Array.isArray(domain.subscriptionPeriods) ? domain.subscriptionPeriods : [];
    const allPrepaidTransactions = Array.isArray(domain.prepaidTransactions) ? domain.prepaidTransactions : [];
    let projection = null;
    if (!isWishlist) {
        const assetFinancialEvents = allFinancialEvents.filter(event => event && event.assetId === asset.id);
        try {
            projection = projectFormalAsset(asset, {
                financialEvents: assetFinancialEvents,
                subscriptionPeriods: allPeriods.filter(period => period && period.assetId === asset.id),
                prepaidTransactions: allPrepaidTransactions.filter(record => record && record.assetId === asset.id),
            }, today);
        } catch (error) {
            // 模块级纯函数无 safeLog；投影失败必须留痕（v3.0.0 E2E 曾借此定位）。
            try { console.warn('[AssetManagement][databaseIndex] projection failed for asset', asset && asset.id, ':', error && error.message); } catch (e) {}
            projection = null;
        }
    }

    if (!isWishlist && projection && projection.expiryOn) {
        const expiryMs = ymdToLocalMidnightMs(projection.expiryOn);
        if (expiryMs != null) push('expiryOn', expiryMs);
    }
    if (status === ASSET_STATUS.RETIRED && typeof asset.statusChangedOn === 'string') {
        const retiredMs = ymdToLocalMidnightMs(asset.statusChangedOn);
        if (retiredMs != null) push('retiredOn', retiredMs);
    }
    // v3.0.0 迭代2：日均 / 剩余计算列已随列精简移除（原 daily 分支曾因
    // assetFinancialEvents 作用域断裂静默抛 ReferenceError，连带删除）。
    push('currency', [sanitizeCellText(asset.currency || 'CNY')]);

    const labels = tagLabelMap(domain.tags);
    const tagLabels = (Array.isArray(asset.tagIds) ? asset.tagIds : [])
        .map(id => sanitizeCellText(labels.get(id)))
        .filter(Boolean);
    if (tagLabels.length) push('tags', tagLabels);

    const directoryLabels = dimensionLabelMap(domain.dimensions);
    if (asset.brandId != null) {
        const brandLabel = directoryRefLabel(directoryLabels, asset.brandId);
        if (brandLabel) push('brand', [brandLabel]);
    }
    if (asset.channelId != null) {
        const channelLabel = directoryRefLabel(directoryLabels, asset.channelId);
        if (channelLabel) push('channel', [channelLabel]);
    }

    // v3.0.0 迭代5（用户定稿）：恢复「详情」列——文本行「打开详情」同款
    // siyuan:// 深链，内核原生渲染为可点击链接（桌面 / 移动 / 画廊通用），
    // 与主键名称点击（宿主渲染层委托）互为双入口。
    if (asset && asset.id) {
        push('detail', 'siyuan://plugins/' + DB_INDEX_PLUGIN_NAME + '/asset?id='
            + encodeURIComponent(String(asset.id)));
    }
    // v3.0.0 迭代3：期望价 / 封面列已移除（封面资源保护由资源引用索引块承担）。
    return cells;
}

// =====
// 引擎
// =====

/**
 * 创建数据库索引引擎。
 *
 * @param {object} deps
 * @param {function} deps.getSettings              () => settings 对象
 * @param {function} deps.saveSettings             (patch) => Promise<boolean>，宿主 Object.assign 合并保存
 * @param {function} deps.getAssets                () => formal-v2 资产数组
 * @param {function} deps.getDomain                () => {financialEvents, subscriptionPeriods, prepaidTransactions, tags, dimensions}
 * @param {function} [deps.fetcher]                (path, options) => Promise<Response>
 * @param {function} [deps.t]                      i18n (key, fallback) => string
 * @param {function} [deps.log]                    日志输出（默认 console.warn）
 * @param {number}   [deps.debounceMs]             scheduleSync 防抖毫秒（默认 2500）
 */
function createDatabaseIndexEngine(deps) {
    const d = deps || {};
    const getSettings = typeof d.getSettings === 'function' ? d.getSettings : () => ({});
    const saveSettings = typeof d.saveSettings === 'function' ? d.saveSettings : () => Promise.resolve(false);
    const getAssets = typeof d.getAssets === 'function' ? d.getAssets : () => [];
    const getDomain = typeof d.getDomain === 'function' ? d.getDomain : () => ({});
    if (typeof d.fetcher === 'function') engineFetcher = d.fetcher;
    const t = typeof d.t === 'function' ? d.t : (key, fallback) => (fallback != null ? fallback : key);
    const log = typeof d.log === 'function' ? d.log : function () {
        try { console.warn.apply(console, ['[AssetManagement][databaseIndex]'].concat([].slice.call(arguments))); } catch (e) {}
    };
    const debounceMs = Number.isFinite(d.debounceMs) && d.debounceMs >= 0 ? d.debounceMs : DB_INDEX_DEBOUNCE_MS;

    const state = {
        timer: null, syncing: false, disposed: false,
        lastSyncAt: null, lastError: null, lastCellSyncDate: null, rowCount: 0,
        primaryKeyId: null, // 主键列 ID（宿主主键点击委托判定用；runSync 刷新）
    };

    function safeLog() {
        try { log.apply(null, [].slice.call(arguments)); } catch (e) {}
    }

    // ---- 设置辅助 ----

    function persistedKeyIds(settings) {
        const source = settings && typeof settings.indexDbKeys === 'object' && settings.indexDbKeys
            ? settings.indexDbKeys : {};
        const resolved = {};
        DB_INDEX_COLUMN_KEYS.forEach(key => {
            const id = normalizeSiYuanId(source[key]);
            if (id) resolved[key] = id;
        });
        return resolved;
    }

    /**
     * 列解析：持久化 keyID 优先（校验确实存在于当前 columns），列名匹配兜底。
     * 返回 { keyIds: {key: columnId}, missingKeys: [key] }。
     */
    function resolveColumnKeys(columns, settings) {
        const byId = new Map((Array.isArray(columns) ? columns : [])
            .filter(column => column && column.id).map(column => [String(column.id), column]));
        const byName = new Map((Array.isArray(columns) ? columns : [])
            .filter(column => column && column.name).map(column => [String(column.name), column]));
        const keyIds = {};
        const missingKeys = [];
        const persisted = persistedKeyIds(settings);
        DB_INDEX_COLUMNS.forEach(spec => {
            let column = byId.get(String(persisted[spec.key] || ''));
            if (!column) column = byName.get(t(spec.nameKey, spec.fallback));
            if (column && column.id) keyIds[spec.key] = String(column.id);
            else missingKeys.push(spec.key);
        });
        return { keyIds: keyIds, missingKeys: missingKeys };
    }

    // ---- 建库链 ----

    /**
     * 发现文档内本引擎拥有的载体块（owner 属性 SQL）。
     * 返回 carrierBlockId 或 null。
     */
    async function findOwnedCarrierBlock(docId, options) {
        const rows = await sqlQuery('SELECT block_id FROM attributes WHERE name = '
            + quoteSqlString(DB_INDEX_OWNER_ATTR) + ' AND value = ' + quoteSqlString(DB_INDEX_OWNER)
            + ' AND root_id = ' + quoteSqlString(docId), options);
        for (let i = 0; i < rows.length; i++) {
            const blockId = normalizeSiYuanId(rows[i] && rows[i].block_id);
            if (!blockId) continue;
            const blockRows = await sqlQuery('SELECT id, type, root_id FROM blocks WHERE id = '
                + quoteSqlString(blockId), options);
            const row = blockRows[0];
            if (row && String(row.type || '') === 'av' && normalizeSiYuanId(row.root_id) === docId) return blockId;
        }
        return null;
    }

    /**
     * 载体块验活：kramdown 读取（树直读、零 SQL 索引延迟）确认
     * data-type="NodeAttributeView" 且 data-av-id 与预期一致。
     * 刚建库后 SQL blocks 表尚未入索引，SQL 验活会把新库误判为不存在而重复建库，
     * 因此这里必须走 kramdown（v3.0.0 E2E 实测教训）。
     */
    async function verifyCarrierBlock(carrierBlockId, avId, options) {
        const id = normalizeSiYuanId(carrierBlockId);
        const expectedAvId = normalizeSiYuanId(avId);
        if (!id || !expectedAvId) return false;
        try {
            const data = await callApi('/api/block/getBlockKramdown', { id: id }, options);
            const kramdown = String((data && data.kramdown) || '');
            if (kramdown.indexOf('data-type="NodeAttributeView"') < 0) return false;
            return extractAvIdFromKramdown(kramdown) === expectedAvId;
        } catch (error) {
            safeLog('verifyCarrierBlock failed:', error && error.message);
            return false;
        }
    }

    /**
     * 完整建库链：appendBlock dom → kramdown 提取 avId → render 初始化 →
     * 清默认列 → 建业务列（读回 keyID）→ 打所有权属性 → 画廊视图。
     * 返回 { avId, carrierBlockId, keyIds }。
     */
    async function createDatabase(docId, options) {
        const append = await callApi('/api/block/appendBlock', {
            dataType: 'dom',
            data: '<div data-type="NodeAttributeView" data-av-type="table"></div>',
            parentID: docId,
        }, options);
        const transactions = Array.isArray(append) ? append : [];
        let carrierBlockId = null;
        transactions.forEach(transaction => {
            const operations = transaction && Array.isArray(transaction.doOperations) ? transaction.doOperations : [];
            operations.forEach(operation => {
                const id = normalizeSiYuanId(operation && operation.id);
                if (!carrierBlockId && id) carrierBlockId = id;
            });
        });
        if (!carrierBlockId) throw new Error('appendBlock returned no carrier block id');

        const kramdownData = await callApi('/api/block/getBlockKramdown', { id: carrierBlockId }, options);
        const avId = extractAvIdFromKramdown(kramdownData && kramdownData.kramdown);
        if (!avId) throw new Error('carrier block kramdown has no av id');

        // render 初始化（生成默认视图与默认列：主键 + 单选）。
        await callApi('/api/av/renderAttributeView', { id: avId }, options);

        // 默认列清理：主键（block）保留为主列，其余内核默认列全部移除。
        const avData = await callApi('/api/av/getAttributeView', { id: avId }, options);
        const defaultKeys = (((avData || {}).av || {}).keyValues || [])
            .map(wrapper => wrapper && wrapper.key)
            .filter(key => key && key.id && key.type !== 'block');
        for (let i = 0; i < defaultKeys.length; i++) {
            try {
                await callApi('/api/av/removeAttributeViewKey', { avID: avId, keyID: defaultKeys[i].id }, options);
            } catch (error) {
                safeLog('remove default key failed:', defaultKeys[i].name, error && error.message);
            }
        }

        // 业务列：显式生成 keyID（空串会产生空 ID 坏列），previousKeyID 串行接在主键后。
        const keyIds = {};
        let previousKeyID = '';
        const avAfterDefaults = await callApi('/api/av/getAttributeView', { id: avId }, options);
        const primaryKey = ((((avAfterDefaults || {}).av || {}).keyValues || [])
            .map(wrapper => wrapper && wrapper.key)
            .find(key => key && key.type === 'block')) || null;
        previousKeyID = primaryKey && primaryKey.id ? String(primaryKey.id) : '';
        for (let i = 0; i < DB_INDEX_COLUMNS.length; i++) {
            const spec = DB_INDEX_COLUMNS[i];
            const keyID = generateSiYuanStyleId();
            try {
                await callApi('/api/av/addAttributeViewKey', {
                    avID: avId, keyID: keyID, keyName: t(spec.nameKey, spec.fallback),
                    keyType: spec.type, keyIcon: '', previousKeyID: previousKeyID,
                }, options);
            } catch (error) {
                safeLog('add column failed:', spec.key, error && error.message);
                continue;
            }
            // 读回真实 keyID（内核可能改发 ID；按列名回查，查不到用请求 ID 兜底）。
            const avAfterAdd = await callApi('/api/av/getAttributeView', { id: avId }, options);
            const addedKey = ((((avAfterAdd || {}).av || {}).keyValues || [])
                .map(wrapper => wrapper && wrapper.key)
                .find(key => key && key.name === t(spec.nameKey, spec.fallback))) || null;
            const actualId = addedKey && addedKey.id ? String(addedKey.id) : keyID;
            keyIds[spec.key] = actualId;
            previousKeyID = actualId;
        }

        // 所有权属性（载体块 IAL 合并写入，不破坏内核 custom-sy-av-* 属性）。
        const attrs = {};
        attrs[DB_INDEX_OWNER_ATTR] = DB_INDEX_OWNER;
        attrs[DB_INDEX_VERSION_ATTR] = DB_INDEX_VERSION;
        try { await callApi('/api/attr/setBlockAttrs', { id: carrierBlockId, attrs: attrs }, options); }
        catch (error) { safeLog('carrier ownership attrs failed:', error && error.message); }

        // 画廊视图（封面浏览）。事务 action 需 render 回读验证（未知 action 会静默 no-op）。
        try {
            const rendered = await renderAllRows(avId, options);
            const hasGallery = (rendered.views || []).some(view => view && view.type === 'gallery');
            if (!hasGallery && rendered.viewID) {
                await callApi('/api/transactions', {
                    transactions: [{ doOperations: [{
                        action: 'addAttrViewView', avID: avId, blockID: carrierBlockId,
                        viewID: rendered.viewID, name: t('dbViewGallery', '画廊'), layout: 'gallery',
                    }] }],
                    reqId: Date.now(),
                }, options);
            }
        } catch (error) {
            safeLog('gallery view creation failed (non-fatal):', error && error.message);
        }

        return { avId: avId, carrierBlockId: carrierBlockId, keyIds: keyIds };
    }

    // ---- 结构维护（命名 / 日期格式 / 废列清理 / 布局） ----

    const DB_INDEX_DATE_FORMAT = 'year-month-day';

    /**
     * 数据库命名：仅在库名为空时补名（用户改过名则永不覆盖）。
     * 载荷形态取自前端产物实测：{action, id: avID, data: 库名}。
     */
    async function ensureDatabaseName(avId, rendered, options) {
        if (rendered.name) return false;
        const name = sanitizeCellText(t('dbIndexName', '资产管理索引'));
        if (!name) return false;
        try {
            await callApi('/api/transactions', {
                transactions: [{ doOperations: [{ action: 'setAttrViewName', id: avId, data: name }] }],
                reqId: Date.now(),
            }, options);
        } catch (error) {
            safeLog('database naming failed:', error && error.message);
            return false;
        }
        try {
            const av = await callApi('/api/av/getAttributeView', { id: avId }, options);
            return !!(((av || {}).av || {}).name);
        } catch (error) { return false; }
    }

    /**
     * 日期列格式：插件自己的 date 列统一为纯日期（去掉 00:00 时间尾巴）。
     * 只处理 keyIds 命中的列，用户自建日期列不动。
     */
    async function ensureDateColumnFormat(avId, keyIds, options) {
        const dateKeys = DB_INDEX_COLUMNS.filter(spec => spec.type === 'date' && keyIds[spec.key])
            .map(spec => ({ key: spec.key, keyId: keyIds[spec.key] }));
        if (!dateKeys.length) return false;
        let av = null;
        try { av = await callApi('/api/av/getAttributeView', { id: avId }, options); }
        catch (error) { return false; }
        const keysById = new Map(((((av || {}).av || {}).keyValues || [])
            .map(wrapper => wrapper && wrapper.key).filter(Boolean))
            .map(key => [String(key.id), key]));
        const pending = dateKeys.filter(entry => {
            const key = keysById.get(entry.keyId);
            return key && key.type === 'date' && key.dateFormat !== DB_INDEX_DATE_FORMAT;
        });
        if (!pending.length) return false;
        for (let i = 0; i < pending.length; i++) {
            try {
                await callApi('/api/transactions', {
                    transactions: [{ doOperations: [{
                        // 载荷形态取自前端产物实测：{action, id: keyID, avID, format, type}
                        action: 'setAttrViewColDateFormat', id: pending[i].keyId,
                        avID: avId, format: DB_INDEX_DATE_FORMAT, type: 'date',
                    }] }],
                    reqId: Date.now(),
                }, options);
            } catch (error) {
                safeLog('date format update failed:', pending[i].key, error && error.message);
            }
        }
        try {
            const after = await callApi('/api/av/getAttributeView', { id: avId }, options);
            const afterById = new Map(((((after || {}).av || {}).keyValues || [])
                .map(wrapper => wrapper && wrapper.key).filter(Boolean))
                .map(key => [String(key.id), key]));
            return pending.every(entry => {
                const key = afterById.get(entry.keyId);
                return key && key.dateFormat === DB_INDEX_DATE_FORMAT;
            });
        } catch (error) { return false; }
    }

    /**
     * 详情列定位（v3.0.0 迭代5 用户定稿）：详情深链是数据库 → 产品卡的主入口，
     * 固定紧跟主键（第 2 列）。内核无 HTTP 列排序通道，位移采用「移除 + 紧贴
     * 主键重加」实现（列 keyID 更换，回写 indexDbKeys；格值由当轮 cell diff
     * 重写，投影语义无损）。仅当详情列已存在但位置不对时执行——新库按列规格
     * 顺序天然就位；用户自加的列整体右移一位，数据与定义不动。
     */
    async function ensureDetailColumnPosition(avId, settings, rendered, keyIds, options) {
        const detailKeyId = keyIds && keyIds.detail ? String(keyIds.detail) : '';
        if (!detailKeyId) return null;
        const cols = Array.isArray(rendered.columns) ? rendered.columns : [];
        const primaryCol = cols.find(column => column && column.type === 'block');
        const detailCol = cols.find(column => column && String(column.id) === detailKeyId);
        if (!primaryCol || !detailCol) return null;
        if (cols.indexOf(detailCol) === cols.indexOf(primaryCol) + 1) return null;
        await callApi('/api/av/removeAttributeViewKey', { avID: avId, keyID: detailCol.id }, options);
        const newKeyID = generateSiYuanStyleId();
        await callApi('/api/av/addAttributeViewKey', {
            avID: avId, keyID: newKeyID, keyName: t('dbColDetail', '详情'), keyType: 'url',
            keyIcon: '', previousKeyID: String(primaryCol.id),
        }, options);
        // 回读验证（内核事务可能静默 no-op，必须回读确认位置与列存在）。
        const after = await callApi('/api/av/renderAttributeView', {
            id: avId, page: 1, pageSize: DB_INDEX_RENDER_PAGE_SIZE,
        }, options);
        const afterCols = Array.isArray(((after || {}).view || {}).columns) ? after.view.columns : [];
        const afterPrimary = afterCols.find(column => column && column.type === 'block');
        const afterDetail = afterCols.find(column => column && String(column.id) === newKeyID);
        const ok = !!(afterPrimary && afterDetail
            && afterCols.indexOf(afterDetail) === afterCols.indexOf(afterPrimary) + 1);
        if (!ok) {
            safeLog('detail column reposition verify failed, will retry next sync');
            return null;
        }
        return newKeyID;
    }

    /**
     * 废列清理：indexDbKeys 里已不在当前列规格的 key（历史版本遗留列），
     * 按引擎自己记录的 keyID 精确移除；keyID 对不上的仅清记录不动列。
     * 只触发一次——清理后 indexDbKeys 不再含规格外 key。
     */
    async function cleanupRemovedColumns(avId, settings, rendered, options) {
        const persisted = settings && typeof settings.indexDbKeys === 'object' && settings.indexDbKeys
            ? settings.indexDbKeys : {};
        const specKeys = new Set(DB_INDEX_COLUMN_KEYS);
        const staleKeys = Object.keys(persisted)
            .filter(key => !specKeys.has(key) && normalizeSiYuanId(persisted[key]));
        if (!staleKeys.length) return false;
        const columnsById = new Map((Array.isArray(rendered.columns) ? rendered.columns : [])
            .filter(column => column && column.id).map(column => [String(column.id), column]));
        const next = Object.assign({}, persisted);
        for (let i = 0; i < staleKeys.length; i++) {
            const key = staleKeys[i];
            const keyId = normalizeSiYuanId(persisted[key]);
            delete next[key];
            if (!columnsById.has(keyId)) continue; // 列已不存在，仅清记录
            try {
                await callApi('/api/av/removeAttributeViewKey', { avID: avId, keyID: keyId }, options);
            } catch (error) {
                safeLog('remove stale column failed:', key, error && error.message);
            }
        }
        await saveSettings({ indexDbKeys: next });
        settings.indexDbKeys = next;
        const staleIds = new Set(staleKeys.map(key => normalizeSiYuanId(persisted[key])));
        rendered.columns = rendered.columns.filter(column => column && !staleIds.has(String(column.id)));
        return true;
    }

    /**
     * 布局：数据库块移到文档头提示块（custom-am-header）之后，
     * 让文档呈现「提示 → 数据库 → 锚点行」。仅建库 / 迁移当轮执行，
     * 尊重用户后续手动调整；移动后回读验证位置。
     * 头块定位优先走子块树直读（首块属性即时可见），SQL 属性兜底——
     * 刚写入的头块属性在 SQL 索引里有滞后，纯 SQL 会漏检（E2E 实测）。
     */
    async function moveCarrierAfterHeader(docId, carrierBlockId, options) {
        let headerId = null;
        try {
            // 顺序扫描子块属性定位头块（首块可能是建文档残留的空段落，不能只看第一个）。
            const children = await callApi('/api/block/getChildBlocks', { id: docId }, options);
            const childIds = (Array.isArray(children) ? children : []).map(node => String((node && node.id) || ''));
            for (let i = 0; i < childIds.length && i < 40; i++) {
                let attrs = null;
                try { attrs = await callApi('/api/attr/getBlockAttrs', { id: childIds[i] }, options); }
                catch (error) { continue; }
                if (attrs && attrs['custom-am-header'] != null) { headerId = childIds[i]; break; }
            }
            if (!headerId) {
                const rows = await sqlQuery('SELECT block_id FROM attributes WHERE name = \'custom-am-header\''
                    + ' AND root_id = ' + quoteSqlString(docId), options);
                for (let i = 0; i < rows.length; i++) {
                    const id = normalizeSiYuanId(rows[i] && rows[i].block_id);
                    if (id) { headerId = id; break; }
                }
            }
        } catch (error) {
            safeLog('header lookup failed:', error && error.message);
            return false;
        }
        if (!headerId) return false;
        const readOrder = async () => {
            const children = await callApi('/api/block/getChildBlocks', { id: docId }, options);
            return (Array.isArray(children) ? children : []).map(node => String((node && node.id) || ''));
        };
        try {
            const ids = await readOrder();
            const carrierIndex = ids.indexOf(String(carrierBlockId));
            if (carrierIndex > 0 && ids[carrierIndex - 1] === headerId) return false;
        } catch (error) {
            safeLog('child blocks lookup failed:', error && error.message);
        }
        try {
            await callApi('/api/block/moveBlock', {
                id: carrierBlockId, parentID: docId, previousID: headerId,
            }, options);
        } catch (error) {
            safeLog('carrier move failed:', error && error.message);
            return false;
        }
        try {
            const ids = await readOrder();
            const carrierIndex = ids.indexOf(String(carrierBlockId));
            return carrierIndex > 0 && ids[carrierIndex - 1] === headerId;
        } catch (error) { return false; }
    }

    /**
     * 确保数据库存在且结构完整。返回 { avId, carrierBlockId, keyIds, rendered }。
     * 列缺失时仅在 created / force 路径补列（常规同步尊重用户删列）。
     */
    async function ensureDatabase(docId, options, force) {
        const settings = getSettings() || {};
        let avId = normalizeSiYuanId(settings.indexAvId);
        let carrierBlockId = normalizeSiYuanId(settings.indexCarrierBlockId);
        let created = false;

        let rendered = null;
        if (avId && carrierBlockId
            && await verifyCarrierBlock(carrierBlockId, avId, options)) {
            try { rendered = await renderAllRows(avId, options); }
            catch (error) { rendered = null; }
        }
        if (!rendered) {
            // 悬挂配置 → 尝试按所有权属性找回；再不行才重建。
            const adopted = await findOwnedCarrierBlock(docId, options).catch(() => null);
            if (adopted) {
                carrierBlockId = adopted;
                const kramdownData = await callApi('/api/block/getBlockKramdown', { id: adopted }, options);
                avId = extractAvIdFromKramdown(kramdownData && kramdownData.kramdown);
                if (avId) {
                    try { rendered = await renderAllRows(avId, options); }
                    catch (error) { rendered = null; }
                }
            }
            if (!rendered) {
                const built = await createDatabase(docId, options);
                avId = built.avId;
                carrierBlockId = built.carrierBlockId;
                created = true;
                rendered = await renderAllRows(avId, options);
                await saveSettings({
                    indexAvId: avId,
                    indexCarrierBlockId: carrierBlockId,
                    indexDbKeys: built.keyIds,
                });
                settings.indexAvId = avId;
                settings.indexCarrierBlockId = carrierBlockId;
                settings.indexDbKeys = built.keyIds;
            }
        }

        const resolved = resolveColumnKeys(rendered.columns, settings);
        if (resolved.missingKeys.length && (created || force)) {
            // 补列：previousKeyID 取当前末列或主键；补完重读 + 回写 indexDbKeys。
            const avData = await callApi('/api/av/getAttributeView', { id: avId }, options);
            const allKeys = (((avData || {}).av || {}).keyValues || []).map(wrapper => wrapper && wrapper.key).filter(Boolean);
            const blockKey = allKeys.find(key => key.type === 'block') || null;
            let previousKeyID = allKeys.length && allKeys[allKeys.length - 1] && allKeys[allKeys.length - 1].id
                ? String(allKeys[allKeys.length - 1].id) : (blockKey ? String(blockKey.id) : '');
            const specByKey = new Map(DB_INDEX_COLUMNS.map(spec => [spec.key, spec]));
            for (let i = 0; i < resolved.missingKeys.length; i++) {
                const spec = specByKey.get(resolved.missingKeys[i]);
                if (!spec) continue;
                const keyID = generateSiYuanStyleId();
                // 迭代5：详情列固定紧跟主键（第 2 列）；其余列仍串行接在末列。
                const prevForSpec = spec.key === 'detail' && blockKey
                    ? String(blockKey.id) : previousKeyID;
                try {
                    await callApi('/api/av/addAttributeViewKey', {
                        avID: avId, keyID: keyID, keyName: t(spec.nameKey, spec.fallback),
                        keyType: spec.type, keyIcon: '', previousKeyID: prevForSpec,
                    }, options);
                } catch (error) {
                    safeLog('re-add column failed:', spec.key, error && error.message);
                    continue;
                }
                const avAfterAdd = await callApi('/api/av/getAttributeView', { id: avId }, options);
                const addedKey = ((((avAfterAdd || {}).av || {}).keyValues || [])
                    .map(wrapper => wrapper && wrapper.key)
                    .find(key => key && key.name === t(spec.nameKey, spec.fallback))) || null;
                const actualId = addedKey && addedKey.id ? String(addedKey.id) : keyID;
                resolved.keyIds[spec.key] = actualId;
                previousKeyID = actualId;
            }
            const nextPersisted = persistedKeyIds(settings);
            DB_INDEX_COLUMN_KEYS.forEach(key => {
                if (resolved.keyIds[key]) nextPersisted[key] = resolved.keyIds[key];
            });
            await saveSettings({ indexDbKeys: nextPersisted });
            settings.indexDbKeys = nextPersisted;
            rendered = await renderAllRows(avId, options);
            resolved.keyIds = resolveColumnKeys(rendered.columns, { indexDbKeys: nextPersisted }).keyIds;
        }

        // 结构维护：废列清理（历史版本遗留列）→ 命名 → 日期列格式 → 布局。
        // 命名 / 日期格式自限（达标后不再写）；布局仅建库 / 废列迁移当轮执行，
        // 尊重用户后续手动调整。
        let cleanupRan = false;
        try { cleanupRan = await cleanupRemovedColumns(avId, settings, rendered, options); }
        catch (error) { safeLog('column cleanup failed:', error && error.message); }
        if (cleanupRan) {
            rendered = await renderAllRows(avId, options);
            resolved.keyIds = resolveColumnKeys(rendered.columns, { indexDbKeys: settings.indexDbKeys }).keyIds;
        }
        try { await ensureDatabaseName(avId, rendered, options); }
        catch (error) { safeLog('database naming maintenance failed:', error && error.message); }
        try { await ensureDateColumnFormat(avId, resolved.keyIds, options); }
        catch (error) { safeLog('date format maintenance failed:', error && error.message); }
        // 详情列位移（迭代5）：详情不在主键后 → 移除 + 紧贴主键重加 + 回写 keyID。
        try {
            const movedDetailKeyId = await ensureDetailColumnPosition(avId, settings, rendered, resolved.keyIds, options);
            if (movedDetailKeyId) {
                const nextPersisted = persistedKeyIds(settings);
                nextPersisted.detail = movedDetailKeyId;
                await saveSettings({ indexDbKeys: nextPersisted });
                settings.indexDbKeys = nextPersisted;
                rendered = await renderAllRows(avId, options);
                resolved.keyIds = resolveColumnKeys(rendered.columns, { indexDbKeys: nextPersisted }).keyIds;
            }
        } catch (error) { safeLog('detail column position failed:', error && error.message); }
        if (created || cleanupRan) {
            try { await moveCarrierAfterHeader(docId, carrierBlockId, options); }
            catch (error) { safeLog('carrier layout failed:', error && error.message); }
        }
        // 主键列 ID（block 类型列）：独立行主键格 diff 需要；找不到则主键不参与 diff（安全降级）。
        const primaryColumn = (Array.isArray(rendered.columns) ? rendered.columns : [])
            .find(column => column && column.type === 'block');
        return {
            avId: avId, carrierBlockId: carrierBlockId, keyIds: resolved.keyIds,
            primaryKeyId: primaryColumn && primaryColumn.id ? String(primaryColumn.id) : null,
            rendered: rendered, created: created,
        };
    }

    // ---- 行与迁移 ----

    /** 文档内批量验存块 ID（分块 SQL）。返回 Set。 */
    async function queryLiveBlockIds(ids, docId, options) {
        const live = new Set();
        const chunks = chunkArray(ids, DB_INDEX_SQL_CHUNK);
        for (let i = 0; i < chunks.length; i++) {
            const rows = await sqlQuery('SELECT id FROM blocks WHERE root_id = ' + quoteSqlString(docId)
                + ' AND id IN (' + quoteIdList(chunks[i]) + ')', options);
            rows.forEach(row => { if (row && row.id) live.add(String(row.id)); });
        }
        return live;
    }

    /** 独立行创建（批量 srcs；失败降级为逐行）。content 直接落主键（资产名短文本）。 */
    async function addDetachedRows(avId, names, options) {
        const srcs = names.map(name => ({ isDetached: true, content: String(name || '') }));
        try {
            await callApi('/api/av/addAttributeViewBlocks', { avID: avId, srcs: srcs }, options);
            return srcs.length;
        } catch (error) {
            safeLog('batch addDetachedRows failed, fallback to per-row:', error && error.message);
        }
        let added = 0;
        for (let i = 0; i < srcs.length; i++) {
            try {
                await callApi('/api/av/addAttributeViewBlocks', { avID: avId, srcs: [srcs[i]] }, options);
                added += 1;
            } catch (rowError) {
                safeLog('addDetachedRows failed:', srcs[i] && srcs[i].content, rowError && rowError.message);
            }
        }
        return added;
    }

    /** 按行 ID 批量移除（历史绑行迁移 / 资产孤行清理），分块。返回成功提交数。 */
    async function removeRows(avId, rowIds, options) {
        let removed = 0;
        const chunks = chunkArray(rowIds, DB_INDEX_SQL_CHUNK);
        for (let i = 0; i < chunks.length; i++) {
            try {
                await callApi('/api/av/removeAttributeViewBlocks', {
                    avID: avId, srcIDs: chunks[i],
                }, options);
                removed += chunks[i].length;
            } catch (error) {
                safeLog('removeRows failed:', error && error.message);
            }
        }
        return removed;
    }

    // ---- 单元格 diff 写入 ----

    function rowCellMap(row) {
        const map = new Map();
        (Array.isArray(row && row.cells) ? row.cells : []).forEach(cell => {
            if (cell && cell.value && cell.value.keyID) map.set(String(cell.value.keyID), cell.value);
        });
        return map;
    }

    async function writeCellUpdates(avId, updates, options) {
        let written = 0;
        const chunks = chunkArray(updates, DB_INDEX_CELL_CHUNK);
        for (let i = 0; i < chunks.length; i++) {
            try {
                await callApi('/api/av/batchSetAttributeViewBlockAttrs', {
                    avID: avId, values: chunks[i].map(update => ({
                        itemID: update.itemID, keyID: update.keyId, value: update.value,
                    })),
                }, options);
                written += chunks[i].length;
            } catch (error) {
                safeLog('batch cell write failed:', error && error.message);
            }
        }
        return written;
    }

    // ---- 主同步 ----

    async function runSync(options) {
        const opts = options || {};
        const settings = getSettings() || {};
        if (settings.indexEnabled !== true) return { ok: true, skipped: 'disabled' };
        if (!opts.manual && settings.indexAutoSync === false) return { ok: true, skipped: 'autoSyncDisabled' };
        const docId = normalizeSiYuanId(settings.indexDocId);
        if (!docId) return { ok: true, skipped: 'unconfigured' };

        // 文档探活（轻量；完整 inspect/missing 态 UX 由 note-link 引擎负责）。
        // 刚创建 / 内核索引中的瞬时态容忍重试（code 3 = 索引中；一次失败再等 900ms 重试）。
        let docLive = false;
        let docProbeError = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                await callApi('/api/block/getBlockInfo', { id: docId });
                docLive = true;
                break;
            } catch (error) {
                docProbeError = error;
                if (error && error.kind === 'api' && error.apiCode === 3) {
                    await new Promise(resolve => setTimeout(resolve, 900));
                    continue;
                }
                if (attempt === 0) {
                    await new Promise(resolve => setTimeout(resolve, 900));
                    continue;
                }
            }
        }
        if (!docLive) {
            const error = docProbeError;
            safeLog('index document probe failed:', String((error && error.message) || error),
                'kind:', error && error.kind, 'apiCode:', error && error.apiCode);
            if (error && error.kind === 'api' && error.apiCode === 3) {
                return { ok: false, state: 'indexing', error: 'kernel is still indexing' };
            }
            return { ok: false, state: 'missing', error: 'index document is missing' };
        }

        // 跨天强制刷新（日均 / 剩余随日期漂移；插件每次加载首 sync 亦强制）。
        const today = todayISO();
        const force = opts.force === true || state.lastCellSyncDate !== today;

        const ensured = await ensureDatabase(docId, null, force);
        const avId = ensured.avId;
        state.rowCount = ensured.rendered.rowCount || 0;
        state.primaryKeyId = ensured.primaryKeyId || null;

        // 1) 资产集合。独立行架构（迭代4）：不再解析锚点块——行 ↔ 资产映射
        //    按 settings.indexRowIds 持久化对账，与文本行层彻底解耦。
        const assets = (Array.isArray(getAssets()) ? getAssets() : [])
            .filter(asset => asset && asset.id && /^[0-9a-z-]+$/.test(String(asset.id)));
        const domain = getDomain() || {};
        const assetIds = new Set(assets.map(asset => String(asset.id)));

        // 2) 行映射装载 + 历史绑定行迁移。
        const rowMapping = persistedRowIds(settings);
        let rendered = ensured.rendered;
        const removedRowIds = new Set();

        const boundRows = (rendered.rows || [])
            .map(row => ({ rowId: String(row.id), boundBlockId: boundRowBlockId(row) }))
            .filter(item => item.boundBlockId);
        let migratedBoundRows = 0;
        if (boundRows.length) {
            // 只迁移绑定到本文档块的行（引擎旧绑行）；绑定文档外块的视为用户自绑，不动。
            const liveInDoc = await queryLiveBlockIds(
                boundRows.map(item => item.boundBlockId), docId, null);
            const removable = boundRows
                .filter(item => liveInDoc.has(item.boundBlockId))
                .map(item => item.rowId);
            if (removable.length) {
                migratedBoundRows = await removeRows(avId, removable, null);
                removable.forEach(rowId => removedRowIds.add(rowId));
            }
        }

        // 3) 映射对账：行已消失的条目剔除；资产已删的条目 → 删行 + 清映射
        //    （行随资产走：数据库投影始终如实反映插件主数据）。
        const validMapping = {};
        Object.keys(rowMapping).forEach(assetId => {
            const rowId = rowMapping[assetId];
            if (!removedRowIds.has(rowId) && (rendered.rows || []).some(row => String(row.id) === rowId)) {
                validMapping[assetId] = rowId;
            }
        });
        let removedOrphanRows = 0;
        const orphanAssetIds = Object.keys(validMapping).filter(assetId => !assetIds.has(assetId));
        if (orphanAssetIds.length) {
            removedOrphanRows = await removeRows(
                avId, orphanAssetIds.map(assetId => validMapping[assetId]), null);
            orphanAssetIds.forEach(assetId => {
                removedRowIds.add(validMapping[assetId]);
                delete validMapping[assetId];
            });
        }

        // 4) 缺行创建：独立行 content 直接落主键（资产名短文本）。
        const survivingRows = (rendered.rows || []).filter(row => !removedRowIds.has(String(row.id)));
        const knownRowIds = new Set(survivingRows.map(row => String(row.id)));
        let addedRows = 0;
        const unmappedAssets = assets.filter(asset => !validMapping[String(asset.id)]);
        if (unmappedAssets.length) {
            addedRows = await addDetachedRows(
                avId, unmappedAssets.map(asset => sanitizeCellText(asset && asset.name)), null);
            rendered = await renderAllRows(avId, null);
            // 新出现且未被映射占用的行 → 按资产顺序分配；行身份由映射与逐格写死
            // 承载，名称重复不影响正确性（主键格随后 diff 归一）。
            const freshRows = (rendered.rows || []).filter(row => !knownRowIds.has(String(row.id)));
            let cursor = 0;
            for (let i = 0; i < unmappedAssets.length && cursor < freshRows.length; i++) {
                validMapping[String(unmappedAssets[i].id)] = String(freshRows[cursor++].id);
            }
        }

        // 5) 映射持久化（有变化才写，避免无谓的设置落盘）。
        if (JSON.stringify(rowMapping) !== JSON.stringify(validMapping)) {
            await saveSettings({ indexRowIds: validMapping });
            settings.indexRowIds = validMapping;
        }

        // 6) 单元格 diff（含主键改名跟随）。
        //    绑行防御：永不写带 block.id 的绑定行——万一迁移移除失败，残留绑行的
        //    主键写入会被内核同步进锚块文本，破坏用户长文本行。
        const rowById = new Map(survivingRows.concat(
            addedRows ? (rendered.rows || []) : []
        ).map(row => [String(row.id), row]));
        const updates = [];
        let compared = 0;
        assets.forEach(asset => {
            const rowId = validMapping[String(asset.id)];
            const row = rowById.get(rowId);
            if (!row || boundRowBlockId(row)) return;
            const desired = buildDesiredCells(asset, {
                today: today, domain: domain, t: t, keyIds: ensured.keyIds,
                primaryKeyId: ensured.primaryKeyId,
            });
            const currentCells = rowCellMap(row);
            desired.forEach(cell => {
                compared += 1;
                const currentValue = comparableCellValue(currentCells.get(cell.keyId), cell.type);
                const desiredValue = comparableCellValue(
                    Object.assign({ keyID: cell.keyId }, cell.value), cell.type);
                if (force || currentValue !== desiredValue) {
                    updates.push({ itemID: rowId, keyId: cell.keyId, value: cell.value });
                }
            });
        });
        const written = await writeCellUpdates(avId, updates, null);
        state.lastCellSyncDate = today;
        state.rowCount = rendered.rowCount || 0;

        return {
            ok: true, state: 'ready', docId: docId, avId: avId,
            stats: {
                assets: assets.length,
                addedRows: addedRows,
                migratedBoundRows: migratedBoundRows,
                removedOrphanRows: removedOrphanRows,
                comparedCells: compared,
                writtenCells: written,
                forced: force,
            },
        };
    }

    async function syncNow(options) {
        if (state.disposed) return { ok: false, skipped: 'disposed' };
        if (state.syncing) return { ok: false, skipped: 'reentrant' };
        state.syncing = true;
        try {
            const result = await runSync(options || {});
            if (result && result.ok && !result.skipped) {
                state.lastSyncAt = new Date().toISOString();
                state.lastError = null;
            } else if (result && result.error) {
                state.lastError = String(result.error);
            }
            return result;
        } catch (error) {
            state.lastError = String((error && error.message) || error);
            safeLog('sync failed:', state.lastError);
            return { ok: false, error: state.lastError };
        } finally {
            state.syncing = false;
        }
    }

    /** 强制全量重建（设置页「修复索引」入口）：忽略 diff 全量写格 + 补列。 */
    async function rebuildNow() {
        return syncNow({ manual: true, force: true });
    }

    function scheduleSync() {
        try {
            if (state.disposed || state.syncing || state.timer) return;
            const settings = getSettings() || {};
            // 迭代4：数据库常驻（无展示开关），索引启用 + 自动同步开即调度。
            if (settings.indexEnabled !== true || settings.indexAutoSync === false
                || !normalizeSiYuanId(settings.indexDocId)) return;
            state.timer = setTimeout(function () {
                state.timer = null;
                if (state.disposed) return;
                Promise.resolve()
                    .then(function () { return syncNow(); })
                    .catch(function (error) { safeLog('scheduled sync failed:', error && error.message); });
            }, debounceMs);
            if (state.timer && typeof state.timer.unref === 'function') state.timer.unref();
        } catch (error) {
            safeLog('scheduleSync failed:', error && error.message);
        }
    }

    /** 设置页状态快照（动态探测请用 inspect）。 */
    function getStatus() {
        const settings = getSettings() || {};
        return {
            configured: !!normalizeSiYuanId(settings.indexAvId),
            avId: normalizeSiYuanId(settings.indexAvId),
            carrierBlockId: normalizeSiYuanId(settings.indexCarrierBlockId),
            rowCount: state.rowCount,
            lastSyncAt: state.lastSyncAt,
            lastError: state.lastError,
        };
    }

    /** 同步态内存快照（与 noteLink.getState 对齐）。 */
    function getState() {
        return {
            syncing: state.syncing,
            lastSyncAt: state.lastSyncAt,
            lastError: state.lastError,
            rowCount: state.rowCount,
            primaryKeyId: state.primaryKeyId,
        };
    }

    function cancelScheduled() {
        try { if (state.timer) clearTimeout(state.timer); } catch (e) {}
        state.timer = null;
    }

    function dispose() {
        cancelScheduled();
        state.disposed = true;
    }

    /**
     * 设置页探测：数据库是否就绪（载体块 + av render 双验证）。
     * 不创建、不修复——创建只发生在 syncNow 内，保证单一写入路径。
     */
    async function inspect() {
        const settings = getSettings() || {};
        const base = {
            enabled: settings.indexEnabled === true,
            docId: normalizeSiYuanId(settings.indexDocId),
            avId: normalizeSiYuanId(settings.indexAvId),
            carrierBlockId: normalizeSiYuanId(settings.indexCarrierBlockId),
            ready: false, rowCount: 0, lastSyncAt: state.lastSyncAt, lastError: state.lastError,
        };
        if (!base.enabled || !base.docId) return base;
        try {
            const live = base.carrierBlockId && base.avId
                && await verifyCarrierBlock(base.carrierBlockId, base.avId, null);
            if (!live) return Object.assign(base, { state: 'notCreated' });
            const rendered = await renderAllRows(base.avId, null);
            return Object.assign(base, {
                state: 'ready', ready: true,
                rowCount: rendered.rowCount || 0,
                columns: (rendered.columns || []).length,
            });
        } catch (error) {
            return Object.assign(base, { state: 'error', lastError: String((error && error.message) || error) });
        }
    }

    return {
        scheduleSync: scheduleSync,
        syncNow: syncNow,
        rebuildNow: rebuildNow,
        inspect: inspect,
        getStatus: getStatus,
        getState: getState,
        cancelScheduled: cancelScheduled,
        dispose: dispose,
    };
}

// =====
// 模块导出
// =====

module.exports = {
    DB_INDEX_DEBOUNCE_MS: DB_INDEX_DEBOUNCE_MS,
    DB_INDEX_OWNER_ATTR: DB_INDEX_OWNER_ATTR,
    DB_INDEX_VERSION_ATTR: DB_INDEX_VERSION_ATTR,
    DB_INDEX_OWNER: DB_INDEX_OWNER,
    DB_INDEX_COLUMNS: DB_INDEX_COLUMNS,
    DB_INDEX_COLUMN_KEYS: DB_INDEX_COLUMN_KEYS,
    createDatabaseIndexEngine: createDatabaseIndexEngine,
    buildDesiredCells: buildDesiredCells,
    comparableCellValue: comparableCellValue,
    buildTypedValue: buildTypedValue,
    extractAvIdFromKramdown: extractAvIdFromKramdown,
    generateSiYuanStyleId: generateSiYuanStyleId,
    normalizeSiYuanId: normalizeSiYuanId,
    persistedRowIds: persistedRowIds,
    boundRowBlockId: boundRowBlockId,
    quoteSqlString: quoteSqlString,
    ymdToLocalMidnightMs: ymdToLocalMidnightMs,
};

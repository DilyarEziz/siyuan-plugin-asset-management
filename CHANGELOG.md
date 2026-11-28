# 更新日志 / Changelog

> 完整版本记录。对外 README 仅保留最新三个版本，完整历史见本文件。

## 中文

### v3.0.0

**索引文档升级为思源数据库（排序 / 筛选 / 分组 / 画廊一步到位）**

- 新增：索引数据库常驻展示（无任何开关）——索引文档顶部常驻思源原生数据库「资产管理索引」（表格 + 画廊双视图），每个资产一行（独立行），只写固定稳定属性列：状态、类型、购入日期、到期日期、退役日期、币种、标签、品牌、途径、详情深链，排序、筛选、分组、自定义视图全部交给思源原生能力。日均 / 剩余这类随时间与流水漂移的计算列，以及期望价 / 封面 / 详情（文本行与产品卡已承载）均不入库——数据库定位为纯展示投影。
- 主键即资产名，「详情」列直达产品卡：主键列只显示资产名称短文本（绑定行内核强制「主键格 = 绑定块内容」，完整长文本行与短主键不可兼得，故为独立行）。「详情」列 = 文本行「打开详情」同款 siyuan:// 深链，内核原生可点击（桌面 / 移动 / 画廊通用），固定紧跟主键（第 2 列）——浏览表格时点一下就进插件看全量信息；旧库详情列在别处的自动位移到位，格值同步重写。双链 / 块引用 / 点击直达全链路零破坏。
- 文本行不变：经典长格式文本行（名称 ｜ 状态·类型 ｜ 日均 ｜ 日期 ｜ #标签 ｜ 打开详情）永远保持 v2.7 语义，承担笔记块引用 / 点击直达 / 相关笔记的双链锚点层；与数据库常开并存，跨设备新旧版本写出的锚点格式一致，不会互相改写。
- 动态更新：插件内改任何字段（改名、品牌 A→B、日期、状态……）都经防抖投影同步逐格 diff 写入数据库——改名不换行（行 ↔ 资产映射持久化，按 assetId 对账），主键格与结构化列自动跟随；第二轮同步零写入（幂等）。
- 文档布局与观感：数据库块自动置于文档头提示之下（提示 → 数据库 → 文本行）；升级同步会按引擎记录的 keyID 自动移除历史版本的日均 / 剩余 / 期望价 / 封面 / 详情遗留列（不碰用户自加的列）；日期列统一为纯日期格式（含单元格标记，彻底去掉 00:00 尾巴）。
- 架构：独立行投影，行随资产走——数据库如实反映插件主数据（删锚点文本行不影响数据库行，删资产才移除行；修复索引可重建一切）。数据库只是投影：插件主数据仍为独立 JSON（事件溯源），可随时全量重建；用户自加的列、视图、筛选、排序一概不碰，主键列名可自行改名（插件永不覆写列名）。
- 无缝迁移：首轮同步自动把历史版本的绑定行迁移为独立行（按行 ID 移除 + 重建，E2E 断言保证锚块文本行毫发无损），你的 19 行现有库升级后自动变成「主键 = 资产名」的干净形态。
- 数据安全：资源清理保护由现有资源引用索引块（resource-index.js）独立承担，机制不变。零迁移零重置：升级后设置自动归一，新增 `indexAvId / indexCarrierBlockId / indexDbKeys / indexRowIds` 键随备份 / 导入往返（历史键 indexFormat / indexDatabaseEnabled 自动剥除）。
- 同步时机：打开插件（强制刷新，顺带补写日期格标记）、数据变更防抖、跨天自动刷新、设置页手动「立即同步 / 修复索引」。
- 内核适配（3.8.10 逐项实测）：建库走「插入数据库块 → 提取 av-id → 渲染初始化」链，独立行 `srcs [{isDetached: true, content: 资产名}]`，批量写格 `batchSetAttributeViewBlockAttrs`（itemID 新契约），载体块验活走 kramdown 直读规避 SQL 索引滞后（防重复建库）。新增 E2E 回归脚本 `scripts/database-index.e2e.test.js`：建库 / 独立行 / 写格 / 幂等 / 改名与品牌跟随 / 废列迁移 / 绑行迁移（锚块不受损）/ 行随资产走 / 自清理，真内核可重跑。

**订阅历程可补录、可修改**

- 新增：订阅历程支持补录历史订阅——订阅中断前或更早的订阅，现在可以把时间和金额记下来。时间轴上每一段没有周期覆盖的时间都有自己的入口（不再只在临期 / 过期时才有续订入口）：两期之间的空档徽标「停用 N 天 · 补录」直接在这段空档里补，时间轴底部的「添加历史记录」补更早的一期。默认预填紧挨后一期之前的那一期与相邻一期的金额，核对后保存即可；日期只能在所选区间内挑选。补录的结束日期不能晚于今天，不会改动当前计费计划与自动续费。
- 一致性：订阅的开始日期跟随订阅历程——补录了更早的一期、在时间轴改了最早一期或删除了最早一期之后，开始日期同步为最早一期的开始日，产品卡的「开始日期 / 陪伴」、编辑表单、列表与报表保持一致（此前开始日期停在最初建资产时填的那天，与订阅历程对不上）。订阅尚未开始（最早一期在今天之后）或没有周期记录时不动。升级后首次加载会自动对账一次：存量订阅的开始日期若与订阅历程不一致，静默对齐到最早一期并逐资产记入操作日志。编辑表单对多期订阅给出摘要说明：开始日期对应最早一期、到期日对应最新一期，逐期编辑在产品卡的订阅历程中进行。
- 补全：最新一期结束之后到现在的那段时间此前没有任何入口——订阅显示已停订 / 待续订时，时间轴顶部增加「停用 / 待续订 N 天 · 续订」，直接续订补上（当前这一期的结束日可以在今天之后）。
- 体验：周期日期按「边界」管理，冲突在界面上不可能发生——与相邻周期相连的一侧锁定并标注原因；一侧有空档时只能在空档范围内调整（日期选择器自动置灰不可选的日期，开始与结束互为约束）；最早一期的开始、最晚一期的结束总是可调；金额任何一期都可改。补录只能落在所选区间内（日期选择器的范围就是该区间），选好才提示「周期重叠」的情况不再出现；金额未填或填 0、结束日期晚于今天等校验失败都提示友好文案，不再出现原始记录下标。连续补录 / 编辑多期后，详情卡保留滚动位置重开。
- 视觉：订阅历程时间轴重做——每期的编辑 / 删除收进「•••」菜单，行内只留日期区间与「类型 · 金额」；相邻周期之间的空档以虚线胶囊标注「停用 N 天」，中断一目了然；「添加历史记录」是时间轴底部的延续节点。
- 修复：编辑过的周期无法删除（提示 paymentEventId references no compatible financial event）——删除会作废该期付款，而编辑留下的作废前身记录仍引用这笔付款，触发了过严的存储校验（v2.6.8 起的潜在缺陷，放开任意期删除后暴露）。现在已作废的周期记录可引用已作废的付款；报表模块里的同一份重复校验同步放宽，否则删除后面板顶部会报「正式报表数据不可用」。
- 数据一致：补录的金额记为订阅付款流水，报表与累计支出如实反映历史花费；同资产周期允许空档、不允许重叠，保存时自动校验。
- 完善：历程管理补全——任意一期订阅周期都可以删除（保留至少一期）与修改金额（此前只能删 / 改最新一期），编辑周期时日期与金额一次保存。所有改动走审计留痕（void-and-replace），记入操作日志与生命周期事件。
- 修复：表单里的下拉（标签 / 品牌 / 购买渠道）点开后再点同一个位置无法收起。触发器改为点击切换开合；外部点击收起统一为同一条判定——点在面板内或触发器上不处理，其余位置一律收起（此前标签面板的判定会被其它下拉拦掉，点品牌 / 渠道的触发器时两个面板会同时打开）。同类浮层（「•••」菜单、首页到期气泡、标签颜色选择器）一并统一为再点同一位置即收起。
- 体验：订阅历程里补录 / 编辑 / 删除 / 续订保存后，详情卡原位换新，不再闪一下。此前保存会重建面板内容把卡片清掉，再带着入场动画重开，卡内「笔记关联」区还会先闪一下「正在查找」；现在保留滚动位置与已渲染的笔记关联区。从详情卡发起的续订，保存后卡片也保持打开（此前会直接消失）。

### v2.7.0

**备注支持笔记链接、买断/预付快速退役**

- 新增：备注支持插入笔记链接——在备注输入框里输入 `[[` 或 `【【`（中英文输入法都支持）即弹出笔记搜索列表，输入关键词搜索思源文档，点选（或回车）后以 `[标题](siyuan://blocks/块ID)` 形式插入备注；详情卡与编辑表单预览里链接可点击，直达对应笔记并高亮位置。链接只接受思源块 ID 协议，其他 URL 按普通文字展示，无脚本注入风险；表单预览里点击链接跳转不会丢失未保存内容。资产表单备注、种草理由、拔草原因、退役 / 转让 / 维保备注全部支持。手机端优化：搜索浮层自动滚入可视区（软键盘顶起后无需手动滑动）；点击备注光标直接落到末尾，不会点进双链中间把链接拆坏；进入编辑与键盘弹起后光标行自动保持在可视区内，不再跳回表单顶部「鬼打墙」。备注编辑光标与浮层描边跟随主题色更醒目。
- 新增：买断、预付权益快速退役——此前只有订阅到期会「看起来退役」（显示口径），永久资产、预付没有任何可见的退役入口，只能进编辑表单切状态。现在买断与预付（金额 / 次数）的卡片「•••」菜单新增「标记退役」：
  - 轻量确认弹窗，操作居中、确认按钮跟随主题色，退役日期为今天；预付余额大于 0 时会提示「余额连同流水一起保留，不会清零」；
  - 已退役的买断 / 预付在同菜单显示「重新启用」，随时恢复在役（生命周期记录 restored 事件）；
  - 买断 / 预付编辑表单同步补「物品状态」在役 / 退役 pill（通用样式对齐实物表单）：在役编辑态不显示退役日期，标记退役后打开表单即可查看并修改退役日期，保存走正式生命周期记录；
  - 退役 / 恢复后首页列表即刻刷新归入退役分组，无需手动切换视图；
  - 实物维持编辑表单内的退役入口（可选退役日期与备注、补转让价的正式路径不变），订阅由到期投影与续订管理，均不新增退役按钮，低频操作不占主要位置。
- 改进：预付快捷记账（充值 / 消费 / 退款 / 记次数 / 校正次数）从思源原生弹窗收编为插件内液态玻璃 sheet——与维保 / 预付流水工作流同款展示，浮在详情卡之上、随插件主题渲染，不再以裸白底弹窗浮在插件 UI 之外；Esc / 遮罩点击 / 关闭按钮均可关闭，字段与保存逻辑完全不变。
- 改进：数据契约放宽——`retired` 状态不再限于实物资产，全部 owned 类型均可退役；旧数据从未存在非实物退役记录（此前写入被拒），放宽为纯增量约束，存量文件校验行为不变，无迁移无重置（见 `FORMAL_SCHEMA.md`）。
- 数据安全：退役为可逆状态切换（status + statusChangedOn + lifecycle 事件 + 操作日志全程记录），记录、流水、报表历史全部保留；退役资产移入退役列表、不再计入日均成本。
- 构建：版本号升至 `2.7.0`，同步更新双语 README、构建产物和发布包；数据契约变更同步 `FORMAL_SCHEMA.md`。

### v2.6.8

**续订周期可编辑可删除、续订后到期日展示修正、手机端下拉修复**

- 新增：订阅历程支持逐期编辑——产品详情卡的「订阅历程」里每一期都有「编辑」按钮，开始日期、到期日写错了直接改；保存时自动校验与相邻周期不重叠，原始记录作废留档、全程可追溯。
- 新增：误续订可以删除——最新一期会显示「删除」按钮（至少有两期时才提供），撤销不小心记下的续订：这一期的付款金额一并作废，净成本、日均成本与订阅报表随之回退；操作记入操作日志，随时可查。
- 修复：明明续订了，产品卡上的到期日仍按原来的结束日展示——现在只要续出下一期，卡片到期日、详情卡、首页到期提醒和排序都改按最新一期的结束日计算，与「已续订」徽章一起正确反映续订后的状态。
- 修复：手机端下拉选项无效——表单里的计费周期 / 币种下拉和日期选择器在手机上可能整个弹到屏幕外，看起来就是点了没反应；现在弹层自动钳制在屏幕内、下方放不下时改为向上弹出，点外部收起改用触摸更可靠的指针事件，软键盘弹出 / 收起时跟随重新定位。
- 改进：首页四个筛选下拉（状态 / 类型 / 排序 / 筛选）样式统一——选中高亮都用「全部状态」的填充效果，圆角统一为「实物 / 虚拟」下拉的 8px 圆角矩形，不再一个胶囊一个方框两种观感；明暗主题同步。
- 修复：删除预付流水会一直失败——操作日志类型未登记导致保存被拒（v2.6.3 起的潜在缺陷），已补录白名单，预付流水的逐条删除恢复正常。
- 构建：版本号升至 `2.6.8`，同步更新双语 README、构建产物和发布包；修复打包脚本把旧 package.zip 嵌进新包导致体积滚雪球的问题。

### v2.6.7

**过保措辞收口、备注支持加粗、详情卡文字可选中**

- 新增：备注支持行内 Markdown——加粗 `**文字**`、斜体 `*文字*`、下划线 `++文字++`、删除线 `~~文字~~`、行内代码，产品详情卡与编辑表单预览同步渲染；保存的原文不变，HTML 会被安全转义，放心粘贴。
- 新增：备注编辑支持思源同款快捷键——⌘/Ctrl+B 加粗、⌘/Ctrl+I 斜体、⌘/Ctrl+U 下划线、⌘/Ctrl+Shift+S 删除线、⌘/Ctrl+Shift+K 行内代码：选中文字一键包裹标记，再按一次取消；无选中则插入空标记直接续写。
- 新增：备注预览点击定位——点击渲染后的备注任意位置，光标即落到该处，直接从这里开始编辑。
- 修复：备注编辑时光标移到表单底部会被悬浮的保存按钮遮挡——现在光标行会自动保持在按钮上方的可视区域。
- 改进：产品详情卡里的备注等文字现在可以拖动选中复制了——思源面板默认禁止选中文字，详情卡已显式放开；拖选时手一滑松开到卡片外也不会再误关详情卡。
- 改进：保修与订阅的到期提醒彻底分开——实物保修临期显示「即将过保」（订阅仍显示日期 / 「N 天内到期」），首页到期提醒和报表「即将到期」同步生效；保修当天显示「今日过保」，详情卡保修块同步改用这组措辞。
- 改进：实物产品保修到期后显示「已过保」，不再误显订阅口径的「已过期」；列表与矩阵卡片同步。
- 改进：过保的产品在产品列表里不再变成灰色圆点——灰色只表示退役（含到期未续的订阅），过保产品保持原有彩色圆点，是否过保看卡片上的「已过保」徽章即可。
- 改进：次数权益卡片底部「剩余 N 次 · ¥X/次」数字改用浅色次要色调，与其它卡片底部信息一致。
- 改进：产品卡片底部「日均成本」标签简化为「日均」，列表 / 矩阵卡与详情卡口径一致，信息更紧凑。
- 改进：首页「已退役」分割线延伸到两端，与卡片左右边缘完全对齐。
- 构建：版本号升至 `2.6.7`，同步更新双语 README、构建产物和发布包。

### v2.6.6

**删除更顺手、界面更稳定、过期订阅自动归入退役**

- 新增：AI 助手支持品牌与购买渠道——可以按名称新建品牌、渠道条目，并在创建或修改资产时直接设置品牌与渠道。
- 新增：首页产品列表中，所有退役产品统一排到最后，与前面的产品之间以一条「已退役」分隔线区分，列表一目了然；卡片视图同样生效。
- 改进：品牌、渠道、标签随时可以删除——即使还有资产在用，删除时插件会把这些资产的品牌 / 渠道自动设为「未设置」、从标签列表自动移除该标签，并提前告知会影响几项资产，不再需要先逐个改资产才能删。每一步都会记录在操作日志里，随时可查。
- 改进：删除品牌、渠道、标签前都会先二次确认——点「删除」后确认才会真正删除，防止误删。
- 改进：设置窗口高度固定不变——以插件主界面高度为基准，切换各个设置页时窗口不再忽高忽低；内容较多时在窗口内上下滚动查看。
- 改进：订阅到期后自动归入退役——不再停留在「在役」；首页筛选「在役」不再包含过期订阅，「已退役」则包含它们，首页与报表的在役 / 退役数字同步更新，在役金额与日均成本也不再计入已过期订阅。过期订阅卡片会显示灰色「已过期」标记，开通了自动续费的订阅仍按原样显示「待续订」。
- 改进：报表里的标签、品牌、渠道排行默认全部显示——去掉设置页的「报表显示」开关区，不再需要手动开启，设置更简洁。
- 修复：直接新建的产品不再显示「种草历程」——只有真正经历过种草的产品（正在种草中，或从种草池购买而来）才展示种草时间和心动记录。
- 构建：版本号升至 `2.6.6`，同步更新双语 README、构建产物和发布包。

### v2.6.5

**品牌与入手途径、筛选升级与报表维度分析**

- 新增：资产可标注品牌和入手途径——品牌如小米、华为，途径如京东、淘宝、线下；编辑资产时在「品牌」「入手途径」栏选择或新建，条目名称和颜色都支持自定义。
- 新增：首页「筛选」升级为标签、品牌、途径三组可切换的多选筛选，三组之间可自由交叉组合——例如同时勾选「小米」和「京东」，只看从京东买的小米产品。
- 新增：报表新增「维度分析」——按品牌、按入手途径的花费排行，点击条目即可查看对应资产的明细；可在设置里选择显示哪些排行板块。
- 改进：标签数量限制取消，想加几个加几个。
- 改进：表单必填项带红点标识，选填项无需填写，哪些必须填一眼便知。
- 构建：版本号升至 `2.6.5`，同步更新双语 README、构建产物和发布包。

### v2.6.4

**筛选记忆、订阅月度支出修正与思源 3.8.3 AI 适配**

- 改进：资产页会记住你上次选择的筛选——状态、类型、排序、标签，重新打开插件时自动恢复；例如选了「在役」，下次打开仍停在「在役」。
- 修复：报表「订阅分析」中月度支出与日均不一致的问题——月度支出现在按当前订阅周期的实际长度换算，与日均口径一致；例如日均 0.55 元/天的订阅，月度约 16.7 元/月，不再出现翻倍数字。
- 改进：适配思源笔记 3.8.3——AI 助手在最新版内核上可正常调用资产管理的各项工具；新版内核调整了插件工具的接入方式，插件已自动兼容，无需任何手动操作。
- 改进：AI 修改资产（改名、调整状态、更新备注等）的响应更快——操作结果一经保存立即生效返回，无需等待固定间隔；在不支持该机制的环境中自动沿用原有方式，稳定性不受影响。
- 构建：版本号升至 `2.6.4`，同步更新双语 README、构建产物和发布包。

### v2.6.3

**报表分析卡片 + 汇率自动更新**

- 新增：报表新增「订阅分析」——订阅中 / 试用 / 已停订数量、月度支出（按账单周期折算）、累计支出，以及未来 30 天内续费的订阅清单与金额。
- 新增：报表新增「预付分析」——总余额与剩余次数、累计充值与消费、使用率，以及未来 30 天内到期的预付清单。
- 新增：次数类预付资产的花费计入「预付分析」——购买与充值实付计入累计充值，已用次数按比例摊销为累计消费，余额与剩余次数保持一致。
- 新增：「订阅分析」的订阅中 / 试用 / 已停订数字可点击，弹窗列出对应状态的全部订阅产品，点进即可查看详情。
- 改进：「订阅分析」「预付分析」「种草转化」合并为报表页的一张分析卡片，通过卡片顶部的「订阅 / 预付 / 种草」按钮切换查看，报表更紧凑；三个视图排版统一。
- 改进：仅有对应资产时才出现对应按钮——有订阅资产才显示「订阅」，有预付资产才显示「预付」；「种草」始终显示，不影响现有报表内容。
- 新增：设置中的汇率支持自动更新——打开应用时，若距上次更新超过 24 小时，自动获取美元、欧元、英镑兑人民币的最新汇率；可在设置中随时关闭自动更新。
- 新增：汇率区域展示当前汇率、更新来源（自动更新 / 手动设置）与最近刷新时间，并提供「立即刷新」。
- 新增：手动修正汇率支持美元、欧元、英镑三种货币；手动修正后自动更新不会覆盖，想改回自动可使用「恢复自动汇率」。
- 修复：图标选择器「数字服务」分类下的 5 张预设图标此前无法显示，现已正常展示。
- 构建：版本号升至 `2.6.3`（合并原 2.6.3 与 2.6.4 两个批次），同步更新双语 README、构建产物和发布包。

### v2.6.2

**总额只算在役、回收金额内联展示与索引文档退役日期**

- 改进：首页「我的资产」总金额与日均消费只统计在役物品，退役物品不再占用总额；有转卖收入时，总金额旁内联显示「已回收:」金额。
- 改进：报表「资产概览」的总金额与退役回收均压缩为单行展示，并附资产数量。
- 新增：笔记索引文档中，退役资产条目新增退役日期，与在役资产的到期日期列对齐。
- 修复：新建资产时直接选择退役，转让价格此前会被静默丢弃，现在会正确记录为回收收入。
- 修复：编辑退役资产时转让价格现在会自动回填；修改转让价格会保存为新的回收记录。
- 改进：资产列表卡片去掉多余的上下边距，列表上下边缘不再过宽。
- 构建：版本号升至 `2.6.2`，同步更新双语 README、构建产物和发布包。

### v2.6.1

**种草历程、笔记引用方向与表单体验优化**

- 新增：产品卡显示种草日期；已购买资产在有数据时显示种草日期、心动次数和购买日期。
- 新增：报表增加种草转化投影，统计种草总数、种草中、购买、拔草、购买率和拔草率，且不混入正式资产总数。
- 新增：笔记关联区区分「资产引用的笔记」与「引用资产的笔记」。
- 改进：种草转化区改为左右双列布局，适配窄屏展示。
- 改进：表单保存时禁用浏览器原生校验气泡，改用字段化内联提示，例如「请填写名称」，并在输入有效后自动清除。
- 构建：版本保持 `2.6.1`，同步更新双语 README、构建产物和发布包。

### v2.6.0

**内核 Agent 工具（registerCapability）**

- 新增：内核插件 `kernel.js`（Goja 沙箱）在 `siyuan.plugin.lifecycle.onload` 时优先通过 `siyuan.mcp.registerTool`、并回退 `siyuan.agent.registerCapability` 注册 9 个工具，内置 Agent 与 MCP 均可调用；`plugin.json` 新增 `"kernels": ["all"]`。
- 新增：专用 `asset_price_update` 工具。它根据资产类型自动路由到购买事件或最新订阅付款的正式替换事务，避免 AI 误用 `maintenance` 或 `renewSubscription`；旧 `asset_record` 价格操作继续兼容。
- 新增：`asset_tag_update` / `asset_tag_create` 标签工具，支持精确名称匹配、创建与绑定的 formal 原子事务，以及查询结果的本地化 display 投影。
- 安全：Agent 写入在支持 Web Locks 时使用单协调者；不支持安全协调时 fail-closed，避免跨实例重复执行财务或生命周期操作。
- 写桥：查询类工具实时读共享 storage 目录并返回脱敏投影；新写入使用 `pending/processing/completed` 独立请求文件，前端在 Web Locks 协调下认领并委托正式业务方法执行；不支持安全协调时拒绝写入，内核 I/O 超时（30s）返回 `WRITE_TIMEOUT`。旧 `agent-write-queue.json / agent-write-results.json` 仅用于兼容收尾。
- 权限：新增总开关和查询、创建、修改、生命周期、记录、删除六个独立权限；总开关默认关闭、查询权限默认开启，其余写权限默认关闭。内核侧每次调用实时读取 settings，前端派发前按 method→权限映射二次校验（出售/续费需 Lifecycle+Records 双权限）；权限错误双语提示开启位置。
- 实时性：每个 handler 调用时读取最新 settings，关闭总开关或任一权限后立即拒绝对应工具；内核侧 onunload 逐个 `unregisterCapability` 并更新注册心跳 `agent-kernel-status.json`。
- 写入边界：action helper 只做参数校验、受控投影和方法委托；创建、修改、状态、出售、续费、维保、预付交易与删除均复用插件现有业务方法，未知方法显式报错。
- 安全：查询使用完整 formal-v2 内存快照；分页默认 50、最大 200，写入始终要求精确 UUID。汇总报表字段异常时退回稳定计数，不向 Agent 返回异常堆栈或本地路径。
- 设置迁移：移除旧顾问的隐私范围、财务/备注、资产数量和语言字段，只保留 Agent 总开关与六个权限字段；settings 写入继续使用 merge，备份/恢复保持往返。
- 清理：删除旧 `/api/ai/chatGPT` 直连、上下文清空、连接检查、提示词、回答和复制 UI；前端不再使用 `addAgentAction`（思源 3.8.0 前端无此 API）。

### v2.5.0

**思源索引文档 + 资产块引用双向关联**

- 新增：可选的思源资产索引文档。索引由插件自动维护，每个资产对应一个带 `custom-asset-id` 与内容哈希的真实段落块；`indexDocId` 是同步唯一依据，文档移动、重命名或跨笔记本后仍可继续同步。
- 新增：索引设置提供 `unconfigured / ready / closed / missing / error` 安全状态引导；关闭笔记本时暂停，索引文档删除后不自动新建，只有用户显式确认才创建或重建，支持立即同步与原地修复。
- 新增：原生资产块引用支持复制与斜杠命令插入；相关笔记聚合块引反链、`custom-asset-id` 块打标与手动关联，并在 owned / wishlist 产品卡统一展示来源、文档标题和内容预览。
- 新增：块图标菜单可将当前块关联到资产、在资产管理中查看或取消关联；产品卡可登记笔记文档并跳转到关联块。
- 交互：普通点击资产块引用直接打开产品卡；Ctrl / Meta / Shift / Alt 等修饰键保持思源原生跳转。右键和移动端长按同时提供「打开产品卡」与「在索引文档中定位」，移动端使用原生文件跳转能力。
- 修复：索引提示 header 重复；`updateBlock` 后 custom attrs 丢失；关闭笔记本、索引文档删除及 API code 3 响应被误判为普通可用或异常状态。
- 数据：formal-v2 owned 实体新增可选 `indexBlockId` 与 `relatedNotes`；≤2.4.2 数据缺键按 `null / []` 读取，无迁移无重置。settings 新增六个索引配置键，仍使用 `schemaVersion=1`。
- 兼容性：最低思源版本提升至 3.8.0。

### v2.4.2

**心动值——种草养成式决策**

- 新增：种草「心动值」——种草时可填可选「目标心动值」（1–999 整数，留空 = 无目标纯计数）；每次想买点一下「心动」，草长高一档：有目标六档 种子🌰→发芽🌱→小草🌿→茂盛☘️→含苞🌷→开花🌸，无目标纯计数 + 五档里程碑。
- 新增：种草池卡片新增心动 pill（阶段 emoji + 计数），卡上直点 +1，不用打开详情卡；达标后 pill 与购买按钮高亮、名称行出现「可以买了」徽章（购买不阻止）。
- 新增：种草详情卡新增「心动值」section——阶段大图标 + 进度条（仅有目标）+「心动」大按钮 +「撤销最近一次心动」（仅 count>0 显示）；仅达标当次点击 toast「🌸 心动值满了，可以买啦！」。
- 新增：添加/编辑种草表单新增「目标心动值」可选输入行（空 = 无目标纯计数；1–999 整数校验）。
- 新增：已购买/已拔草历史卡显示「心动 N 次」小字（N>0 显示）。
- 数据：wishlist 子对象白名单新增 heartbeatTarget（null 或 1–999）；wishlistEvents sidecar 新增 heartbeat 事件类型（复用 13 键信封，心动计数严格派生自事件流、不落主表）；report.js 新增 deriveWishlistHeartbeat / describeWishlistHeartbeat 只读投影；≤2.4.1 存量数据缺键读取容忍为 null，无迁移无重置。
- 修复：wishlist 资产硬删除因 'delete' 操作日志与 wishlist-exclusion 契约冲突必然事务失败的问题（wishlist 分支改透传操作日志、不写日志）。
- 不动：formal-v2 主实体契约键集结构（仅增一个可选子字段）、sidecar 13 键结构。

### v2.4.1

**表单打磨 + 币种下拉统一 + 种草价格跟踪 + 种草池重设计**

- 改进：种草表单优化——去掉「购买时根据目标组别自动打开对应表单」提示；「期望价格」输入不再带写死货币标志；「目标组别」改名「类型」；种草理由去掉单独标题，改灰色占位文案。
- 改进：币种下拉统一——实物资产价格行去除 (¥) 标识、新增币种下拉；实物 / 虚拟 / 预付币种下拉统一为液态玻璃风格（编辑态锁定，与订阅周期下拉质感一致）。
- 新增：种草详情卡新增「更新价格」与「价格趋势」曲线图（样式与报表曲线同源）；价格变化以 expectedPriceChanged 事件记录在 wishlistEvents sidecar。
- 改进：种草池卡片布局与首页列表视图同步——左侧封面 + 名称（状态点 + 类型 chip）+ 期望价，横线分隔；横线下左侧迷你价格曲线（报表同源平滑曲线样式）+「更新价格」pill 卡上直接可点，右侧 拔草/购买 pill 收到右下角，按钮文字更小。
- 改进：列表视图图标 48→52px、矩阵视图图标 52→56px（窄屏 46→50px），间距微调，卡片外框尺寸不变。
- 改进：种草详情卡清理——wishlist 状态不再渲染 到期（保修）/ 保养与维修 / 订阅历程 / 预付流水等记录区与对应入口，基础区仅保留类型行。
- 新增：详情卡价格趋势区「更新记录」列表（日期 + 旧→新价格），每条记录可删除以更正误输入；删除中间记录自动重接事件链，删除最新记录回退当前期望价。
- 改进：更新期望价格 sheet 输入行去框（与添加种草表单价格行同款无边框样式），去掉小字提示。
- 修复：产品卡内打开「更新价格」sheet 被详情卡遮挡的问题（sheet 层级提到详情卡之上，与维保/预付流水 sheet 同方案）。
- 改进：更新期望价格 sheet 的价格行与添加资产表单同款——期望价格 label + 币种玻璃下拉（锁定态）+ 右对齐输入 + 行下横线，更直观。
- 改进：删除价格更新记录前增加插件范围内二次确认（确认弹窗只覆盖插件面板，不越出插件区域）。
- 改进：拔草 sheet 与添加种草表单同款——顶部 × 关闭（替换原文字「取消」）、右上确认按钮去掉、底部「拔草」保存；拔草理由放进 am-form-textarea 灰字占位（placeholder「拔草原因」），名称移出卡片居中展示。
- 改进：种草产品卡去掉「成本」section（未购入无实际成本）——价格趋势 section 紧跟基础区出现，详情卡更清爽。
- 改进：预设封面图标去除边框与投影，仅保留圆角矩形图案（底色保留作透明 PNG 基底），与上传图的无边框裁切视觉统一。
- 修复：编辑种草资产报错（「种草不支持自定义图片」）——通用资产表单保存的字段与 wishlist patch 白名单冲突；编辑种草改走专属种草表单（支持改名 / 换封面 / 改期望价 / 理由 / 类型），新增 updateWishlistAsset 白名单域方法。
- 修复：种草资产详情卡因投影异常无法打开的问题（wishlist 投影适配）；矩阵视图投影错误卡根类错误；若干 headless 测试环境兼容修复。
- 不动：api/*.js formal-v2 主实体契约白名单、storage schema（wishlistEvents sidecar 仅新增 expectedPriceChanged 事件类型）。

### v2.4.0

**封面 1:1 裁切 + 自动压缩（微信头像风格）**

- 新增：上传封面后强制进入 1:1 裁切 sheet（无"使用原图"快捷入口）。采用 cropper.js 双层模型：图片 contain 完整显示 + 可拖动 1:1 裁切框（四角等比缩放手柄），空白区域可拖动移动图片，双指捏合或 Ctrl+滚轮缩放图片。
- 新增：初始裁切框贴合图片短边（横版图贴高、竖版图贴宽），更直觉；裁切 sheet 显示在插件面板范围内，不再全屏。
- 新增：落盘前自动压缩：统一 1280×1280 输出、≤1MB（JPEG 质量阶梯 0.92→0.82→0.75；PNG 仅尺寸缩放不降质）。
- 修复：裁切后文件名扩展名跟随实际输出 MIME（解决 "Image MIME type does not match its filename"）。
- 修复：大图裁切不再因合成层溢出视口（移除 transform scale，改 CSS 直接布局）；图片缩放上限不超过原始像素尺寸。
- 不动：formal-v2 数据契约与存储结构；封面仍落盘 data/public/。

### v2.3.0

**订阅周期玻璃下拉 + 标签颜色系统 + 首页细节打磨**

- 新增：订阅表单「计费周期」改为液态玻璃下拉（hidden input + trigger + popover，替换原生 select），Esc/外点关闭与主面板联动，与首页下拉质感一致。
- 新增：标签颜色系统——标签可带颜色：马卡龙 30 预设色（10 色相 × 3 档深度）+「无颜色」+ 自定义颜色行（≤10 个，原生取色器，存 settings.customTagColors）；标签管理两处（设置 Dialog / 编辑 sheet）行首色块就地换色。
- 新增：标签颜色全界面同步呈色（am-tag-chip--colored）——首页标签筛选下拉、列表/矩阵卡、产品详情卡、编辑 sheet 已选 chip、种草池卡，亮暗两套。
- 改进：首页筛选下拉收敛在插件侧栏区域内（dockElement rect clamp，modal 内回退 modal 容器，均无则视口 clamp），不再延伸出 dock；标签下拉右对齐触发按钮右边缘。
- 改进：标签筛选下拉「全选/取消全选」合并为单个随状态切换的按钮（已全选→取消全选，否则→全选）。
- 改进：首页间距协调——四个筛选下拉间距收窄（桌面 8→6px / 移动端同步收窄）、筛选栏与列表间的多余间距收敛（margin-bottom 14→2px + padding-bottom 8→3px）、列表卡间距重新平衡（卡内上下 padding 12→10px + 卡间 gap 6→8px，卡间总留白 30→28px）。
- 改进：移除标签筛选按钮右侧冗余的 × 清除按钮（下拉内「清除筛选」/全选切换已覆盖）；标签筛选下拉整体收窄（minWidth 196→164）、标题与「清除筛选」文字缩小。
- 修复：取色器细节——预设色板正常显色（预设格曾漏 inline background 呈灰圆）；行内色块改 CSS 变量只染圈内 18px 圆点；自定义颜色支持 × 徽标删除，删除后该色回填输入框、调整重存即「修改」；落色后主视图即时刷新（取色器 pick 出口挂 refreshMainContent）。
- 不动：api/*.js formal-v2 数据契约白名单、storage schema（tags 仅增可选 color 字段、settings 仅增 customTagColors）。

### v2.2.0

**添加面板重做 + 拔草记录可删 + 磨砂底/液态玻璃按钮**

- 新增：添加面板（加号弹层）重做——去掉顶部横杠，标题改「添加资产」居中缩小；2×2 布局（左列 实物 2/3 + 种草 1/3，右列 虚拟 / 预付 各 1/2），取消更矮，整块抬升到底部 TabBar 之上不再被遮挡。
- 新增：添加面板底层为磨砂模糊（高不透明 + 强模糊），四个选项与取消为液态玻璃，四种低饱和配色（雾蓝 / 雾紫 / 雾绿 / 雾琥珀，随主题色适配），悬停变亮上浮。
- 新增：添加面板不再因连点加号叠加；表单左右间距对齐底部 bar；种草副标题改「心愿单」。
- 新增：已拔草记录支持永久删除（插件内二次确认，仅删除该条拔草记录，不影响任何资产）。
- 改进：报表分类 / 标签明细弹窗名称左对齐、价格右对齐。
- 修复：补齐 v2.1 遗漏的两个 i18n 键（点击查看明细 / 暂无资产）。

### v2.1.0

**首页对齐 + 产品卡紧凑 + 报表可互动**

- 改进：「我的资产」卡与固定头部底边对齐、去掉多余底色，新增同底部 Bar 的轻阴影，高度再收紧，筛选胶囊更贴近。
- 改进：三个页面标题（资产管理 / 资产看板 / 种草）共用同一顶栏，大小与位置完全一致。
- 改进：有目标日均价的卡片同时显示「日均成本」与「目标 · 还需 N 天」；矩阵视图目标行左对齐。
- 改进：产品详情卡日均口径统一（含两端），总价下显示日均小标签；头部去掉分类 chip、名称/价格缩一号、左对齐可换行；手机更紧凑、大屏自动放大。
- 新增：报表互动——点击分类 / 标签排行弹出该分组下的产品明细小窗（按金额排序），行内可点开产品卡；弹窗限定在插件范围内，全部弹层背景统一淡虚化。

### v2.0.0

**液态玻璃 2.0 · 全面 UI 升级**

- 新增：全站引入液态玻璃设计语言——底部 TabBar、加号按钮、保存按钮、表单选择控件（在役/退役药丸槽、标签槽、计费周期下拉）、顶部筛选栏统一为半透玻璃 + 折射 + 高光质感，暗色模式全面适配。
- 新增：顶部筛选栏改为 sticky 悬浮玻璃层，四个筛选胶囊独立悬浮，资产列表从其下滚过，与底部 Bar 同感。
- 新增：下拉弹层（首页筛选、标签下拉）统一玻璃质感；类型 / 标签下拉选项升级为玻璃胶囊。
- 改进：「我的资产」卡更紧凑；三个页面标题（资产管理 / 资产看板 / 种草池）统一字号与位置；顶部搜索 / 视图切换降低高度并去掉占位文字。
- 修复：去掉表单底部 footer 占高造成的白色遮挡带；保存按钮改悬浮玻璃，表单内容延伸到抽屉底、折射成立。

### v1.7.0

**到期口径修正 + 列数自适应 + 日均价联动重做 + UI 打磨**

- 修复：到期口径——资产在到期日当天保持「在役 / 今日到期」，从第二天起才显示「已过期」。剩余天数统一为纯日期差（杜绝时刻陷阱），报表复用同一口径，并修复北京时间 0:00–8:00 报表基准日偏早一天的问题。
- 新增：矩阵视图列数随面板宽度自适应（拖动侧栏 2–6 列）。列数偏好（自动 / 2 / 3 / 4）从工具栏按钮移入「设置 → 常规」，默认自动。
- 新增：列表视图也会自适应——侧栏足够宽时裂变为两列，拖窄自动收回单列。
- 重做：目标日均价联动。「用价格算日期 / 用日期算价格」两种模式各保留一个可编辑项 + 一个只读实时结果，且都随购买价格实时联动——新建资产未保存即可估算，改购买价结果即时更新。切换模式不再闪烁，所选模式在下次编辑时保留。「用日期算价格」结果文案改为「预计日均 ¥x」。
- 改进：矩阵产品图圆角与卡片边框协调（容器 10px / 图 8px），不再过圆。
- 改进：添加 / 编辑表单在任意侧栏高度下正确滚动——标题栏固定在距顶几像素处、主体滚动；保存按钮保持满宽悬浮药丸，去除下方遮挡矩形。
- 改进：设置 → 关于的版本号实时读取插件清单，始终与安装版本一致。
- 修复：目标日均成本输入框键入小数点时不再卡住预览或模式切换——金额解析现在容忍 "2." 等输入中的暂态值。

### v1.6.0

**到期提醒重做 + 视觉细节打磨**

- 重做：首页新增顶部「即将到期」提醒条（🔔 标题 + 数量 + 关闭按钮），点击展开清单弹窗、逐条点开资产详情；没有到期资产时不显示，点 × 可暂时收起（新一批到期会自动重现）。
- 改进：报表「即将到期」移到资产概览正下方，标题去掉「（7 天内）」；底色与文字改为与其它卡片一致的中性外观，每行名称在左、到期日右对齐。
- 改进：首页「我的资产」卡、列表卡、矩阵卡圆角统一为 8px，与报表卡片曲率一致。
- 改进：筛选栏左右边界与「我的资产」卡对齐；矩阵视图两列的左右边距与列表视图对齐。
- 改进：右上角「⋯」菜单改为贴身的横向小圆角矩形，鼠标移上去亮起淡主题色、点击后不留残影。
- 改进：在役状态小圆点增加一圈极淡的边界衬托，在低对比主题下更清晰、高对比主题下不再发飘。
- 新增：预设封面图标从 19 个扩充到 33 个，新增「数字服务」分组（AI / 云 / 数据 / 报表 / 图表），并补充黄金 / 代币 / 钻石 / 书籍 / 地图等图标。

### v1.5.0

**报表重设计 + 矩阵视图优化**

- 重设计：报表页改为自上而下布局——资产概览 → 分类排行 → 标签排行 → 到期提示 → 金额趋势 → 价格排行；移除旧的 30天/6月/12月 时间切换与在役圆环图。
- 新增：概览「总金额」按币种分列，多币种资产各显示一行。
- 新增：「即将到期」提示列出 7 天内到期的资产，点击可打开完整产品卡。
- 新增：金额趋势改为近 12 个月购入金额（折合 ¥）的平滑曲线，每月金额直接标注在曲线上（如 120K），无支出的月份留白。
- 新增：标签排行按标签聚合购入金额（折合 ¥）从高到低排序，未被任何资产使用的标签自动隐藏。
- 改进：分类排行拆为「按数量 / 按金额」两列，数量列已修复为从多到少排序。
- 改进：价格排行每一行改为可点击的产品卡。
- 改进：矩阵视图徽章移到封面右侧空白区、标签另起一行置于其下，长名称不再被挤压成省略号。

### v1.4.0

**种草 & Markdown 优化**

- 新增：种草表单增加「种草理由」备注字段（支持 Markdown），记录为什么想买。
- 改进：种草表单切换目标类型（实物/虚拟/预付）时不再重建整个弹窗——pill 就地切换，已填内容不丢失。
- 改进：Markdown 备注正确渲染嵌套（缩进）列表，有序和无序均支持。
- 改进：Markdown 编辑器去掉实时预览面板（原先占据半个表单），保存后在产品详情卡中查看渲染结果。
- 改进：macOS 上 Markdown 标题快捷键（Cmd+Option+1~6）修复非美式键盘布局下的按键检测问题。
- 改进：备注输入框随内容自动撑高，不再裁切。
- 修复：数字输入框不再显示浏览器上下箭头。
- 修复：实物资产设置目标日均价后，列表卡片不再同时显示当前日均价（右下角目标进度已足够）。
- 改进：Tab / Shift+Tab 改为整行缩进 / 反缩进，可逐级构建嵌套子列表；列表项回车在同缩进层续行，空项回车反缩进一级（连按可逐级退回）。
- 改进：有序列表在缩进 / 反缩进后自动按同层重排序号，源码数字始终与渲染一致（子项退回顶级后接上一级编号，不再残留旧数字）。
- 改进：空列表项渲染为真正的空项，不再漏成普通文本。
- 改进：备注改为干净的单层卡片——点进去编辑原始 Markdown、点外面看渲染结果，去掉嵌套内框，编辑态与渲染态共用同一外框。
- 改进：备注内容很长时不再被保存按钮遮挡——表单主体滚动，顶部标题与保存按钮固定。
- 修复：标签行左缘与价格等其它字段标签对齐。

### v1.3.1

**Markdown 快捷键 + Bug 修复**

- 改进：Markdown 编辑快捷键支持 macOS（Cmd+Option+1~6 标题、Cmd+Shift+7/8 列表），与原有 Windows/Linux 快捷键并存。
- 修复：首页标签筛选不生效的问题——内部缺失的函数导致筛选静默失败，并可能冻结整个 dock 界面。
- 修复：第二次编辑资产价格时不再报 "replacement must be active" 错误——替换链现在会自动愈合历史数据并防止该非法状态再次产生。
- 修复：筛选下拉（状态、类型、排序、标签）反复开关后不再失去响应。

### v1.3.0

**备注 Markdown + 逻辑优化**

- 新增：资产备注支持 Markdown 输入（多级标题、有序列表、无序列表），编辑时上方实时预览渲染效果；支持快捷键（Ctrl+Alt+1~6 标题、Ctrl+Shift+7/8 列表）和列表自动续行。维保记录、退役、转让、拔草理由等所有备注输入处均支持。
- 修复：保修日历「一年 / 两年 / 三年」快捷选项与默认建议改为以购买日为准，购买日期变更时保修截止日同步联动（含闰日安全）。
- 修复：从产品详情卡点击维修 / 预付流水时，记录填写弹窗不再被详情卡遮挡，完整显示在最上层。
- 修复：虚拟订阅新建时，开始日期或账单周期变更后到期日显示同步更新。
- 修复：实物编辑表单中备注输入框被隐藏的问题。

### v1.2.0

**优化 UI**

- 日历优化：插件内所有日期输入（保修、购买日期、有效期、续费、维保、预付流水等）统一为现代化自定义日历，支持年月切换与「今天」快捷选项，弹窗跟随滚动定位，点击外部关闭。
- 产品卡内容优化：关闭按钮移至右上角；价格与日均成本与下方详情行右对齐；虚拟订阅过期时状态徽章显示灰色（与列表卡状态点一致）。
- 其他细节打磨：预设封面图标改为裁切填满圆角边框；矩阵视图去掉日均 / 目标 emoji 并改为上下排列；标签选择器触发按钮改为矩形圆角、选项竖排、新建输入置顶；添加类型弹窗点击空白处可关闭。

### v1.1.0

**修复**

- 实物、预付权益和买断资产现在可以编辑价格与购买日期。价格修改走购买事件替换链（void + replace）落库，日期修改保存到购入日期。
- 虚拟资产编辑时币种锁定，防止改币种导致投影与换算崩溃。
- 修复预付权益（储值卡）编辑「购买成本」后余额被拉回原值的问题（原校正逻辑写入幻影流水）；现在余额正确跟随新购买成本，仅改价格不产生幻影流水。
- 修复列表视图卡片底部多余空白：旧版残留的固定最小高度会把卡片撑得比内容高，使日均 / 剩余行下方出现一大块空白；现卡片高度随内容自适应，配合上下留白对齐，底部不再留空。

**改进**

- 订阅日均价改按当前订阅周期（开始 → 结束，含两端）计算，卡片、顶部汇总、报表三处口径一致（更准确）。
- 次数权益卡片底部显示「剩余次数 · 每次价格」，不再显示日均成本。
- 列表卡片紧凑化：类型移入标题行、标签居右、已过期不再显示徽章且状态点变灰（虚拟过期同样处理）、底部按资产类型定制内容、卡片间距缩短。
- 实物保修截止日在详情卡内美观显示（档位配色 + 剩余天数 / 已过保）。
- 顶部「我的资产」卡跟随思源主题色与明暗模式实时刷新（去除写死蓝色）。
- 移除预付卡片右下角冗余的「N 天后到期」（标题行徽章已显示到期信息）。
- 矩阵视图卡片间距恢复（避免拥挤），列表视图卡片间距进一步缩短。
- 列表视图卡片上下留白对齐（日均成本到底边距离 == 标题到顶边距离）。
- 列表视图多标签改为横向一排展开（原为竖排）。
- 维保 / 维修管理界面内置为插件（液态玻璃卡片样式、历史记录语义徽章、不关闭面板连续记录），替代原思源原生对话框。

**行为变化**

- 订阅日均价计算口径变化，顶部汇总与报表的订阅日均数字会相应更新（更准确）。
- 编辑预付权益时，价格字段预填首笔购买金额。

## English

### v3.0.0

**The index document becomes a real SiYuan database (sort / filter / group / gallery)**

- New: permanent index database (no toggles) — the native SiYuan database "Asset Management Index" lives at the top of the document (table + gallery views) with one row per asset (detached rows) and stable attribute columns only: status, type, acquired / expiry / retired dates, currency, tags, brand, channel, and a detail deep-link. Volatile computed columns (daily cost, remaining) as well as expected price, cover and detail links (already carried by the text lines and the product card) stay out of the database — it is a pure display projection.
- Primary key = the asset name, "Details" leads to the product card: the primary-key column shows only the short asset name (bound rows force the primary cell to mirror the full block content, so a complete text line and a short primary key cannot coexist — hence detached rows). The "Details" column carries the same siyuan:// deep link as the text line's "open detail" — a native clickable link on every platform and view, pinned as the second column right after the primary key so a single click takes you from browsing the table into the plugin's full view; misplaced Details columns in existing databases are relocated automatically with cells rewritten. Note block references, click-through and related-notes aggregation keep working untouched.
- Text lines unchanged: the classic long-format lines (name ｜ status · type ｜ daily cost ｜ dates ｜ #tags ｜ open detail) keep their v2.7 semantics forever and act as the backlink anchor layer. They run side by side with the database, so anchors written by old and new devices stay consistent.
- Dynamic updates: any field you change in the plugin (rename, brand A→B, dates, status…) flows into the database via debounced projection sync with per-cell diff — renames never swap rows (the row ↔ asset mapping is persisted and reconciled by asset ID), the primary key and structured cells follow automatically, and a second sync writes zero cells (idempotent).
- Layout & polish: the database block is placed right below the document header (header → database → text lines); the upgrade sync removes legacy daily-cost / remaining / expected-price / cover / detail columns by their recorded key IDs (never touching your own columns); date columns use a pure date format down to the cell flag, fully removing the 00:00 suffix.
- Architecture: detached-row projection, rows follow assets — the database faithfully mirrors the plugin's data (deleting an anchor text line does not remove its row; deleting the asset does; Repair Index can rebuild everything). The database is a projection only: the plugin's source of truth remains the independent JSON storage (event-sourced). Columns, views, filters and sorts you add yourself are never touched, and the primary-key column name stays yours to rename (the plugin never rewrites column names).
- Seamless migration: the first sync converts legacy bound rows into detached rows automatically (removed and recreated by row ID; the E2E suite asserts anchor text blocks survive untouched), so an existing database turns into the clean "primary key = asset name" form right after upgrade.
- Data safety: resource cleanup protection is carried by the existing resource-reference index block (resource-index.js), unchanged. Zero migration, zero reset: settings normalize automatically on upgrade and the `indexAvId / indexCarrierBlockId / indexDbKeys / indexRowIds` keys round-trip through backups and imports (historical keys indexFormat / indexDatabaseEnabled are stripped automatically).
- Sync timing: on plugin open (forced refresh, also backfilling date cell flags), debounced after data changes, automatic date-rollover refresh, and the manual "Sync now / Repair index" buttons in settings.
- Kernel adaptation (verified item by item on 3.8.10): database creation via "insert database block → extract av-id → render init", detached rows via `srcs [{isDetached: true, content: name}]`, batch cell writes via `batchSetAttributeViewBlockAttrs` (new itemID contract), and carrier-block verification via kramdown direct read to dodge SQL indexing lag (prevents duplicate databases). A new E2E regression script `scripts/database-index.e2e.test.js` covers the full chain against a live kernel — creation / detached rows / cell writes / idempotency / rename & brand follow / legacy-column migration / bound-row migration (anchors untouched) / rows-follow-assets / self-cleanup.

**Subscription history can be backfilled and edited**

- New: backfill past subscriptions — subscriptions that were interrupted or started earlier can now be recorded with their dates and amounts. Every stretch of uncovered time on the timeline has its own entry (previously the renew entry only showed up near expiry or after expiry): the "Inactive for N days · Backfill" badge in a gap between two periods backfills right there, and "Add past period" at the bottom of the timeline adds an earlier one. The period right before the following one is pre-filled together with the adjacent payment amount, so you usually just confirm; dates can only be picked inside the chosen stretch. A backfilled period cannot end after today, and the current billing plan and auto-renew setting are never changed.
- Consistency: the subscription start date follows the subscription history — after backfilling an earlier period, editing the earliest period on the timeline or deleting it, the start date is synced to the earliest period's start, so the "Start date / Days together" rows on the product card, the edit form, lists and reports all agree (it used to stay on the date entered when the asset was first created and no longer matched the history). It is left alone while the subscription has not started yet (earliest period after today) or has no recorded periods. On the first load after upgrading, existing subscriptions whose start date no longer matches their history are aligned silently in one pass, each recorded in the operation log. The edit form shows a summary note for multi-period subscriptions: the start date is the earliest period and the expiry date is the latest one; edit individual periods from the subscription history on the product card.
- Completed: the stretch after the latest period up to today had no entry at all — when a subscription shows as stopped / renewal pending, a "Inactive / pending for N days · Renew" row now sits at the top of the timeline to renew straight away (that period may end after today).
- Experience: period dates are managed as boundaries, so conflicts cannot happen in the UI — a side connected to an adjacent period is locked with the reason shown; a side next to a gap can only move within the gap (the date picker greys out unpickable days and the two dates constrain each other); the earliest period's start and the latest period's end are always adjustable; the amount is editable on every period. Backfilling is held inside the chosen stretch (the date pickers' range is that stretch), so the "overlaps an existing period" message no longer appears after picking; a missing or zero amount, an end date after today and other validation failures all show friendly messages instead of raw record indexes. After backfilling or editing several periods in a row, the product card reopens at its previous scroll position.
- Visual: the subscription timeline was redesigned — edit / delete for each period live in a "•••" menu, leaving only the date range and "type · amount" on the row; gaps between periods are labelled with a dashed "Inactive for N days" pill; "Add past period" is the continuation node at the bottom of the timeline.
- Fixed: an edited period could not be deleted ("paymentEventId references no compatible financial event") — deleting voids the period's payment while the voided predecessor left by the edit still references it, which tripped an over-strict storage check (a latent defect since v2.6.8, exposed once any period became deletable). Voided period records may now reference a voided payment; the duplicate check in the report module was relaxed the same way, otherwise the dashboard showed "formal data unavailable" after a deletion.
- Data consistency: backfilled amounts are recorded as subscription payments, so reports and cumulative spend reflect the historical cost; periods of the same asset may have gaps but never overlap — validated on save.
- Improved: history management — any period can now be deleted (at least one must remain) and have its amount corrected (previously only the latest period could), and editing a period saves dates and amount together. Every change is audited (void-and-replace) in the operation log and lifecycle events.
- Fixed: dropdowns in the asset form (tags / brand / channel) could not be collapsed by tapping the same trigger again. Triggers now toggle; outside-click dismissal is a single shared check — taps inside a panel or on a trigger are left alone, anything else closes every open panel (the tag panel's check used to be swallowed by other dropdowns, so tapping the brand / channel trigger left two panels open). The same tap-again-to-collapse behaviour is applied to the "•••" menu, the home expiry popover and the tag colour picker.
- Polish: after saving a backfill, an edit, a deletion or a renewal from the subscription timeline, the product card refreshes in place instead of flashing. Saving used to rebuild the panel content (wiping the card) and reopen it with its entry animation while the "Related notes" section briefly showed its loading state; the scroll position and the already rendered related-notes section are now kept. A renewal started from the product card now leaves the card open (it used to disappear).

### v2.7.0

**Note links in remarks, quick retire for perpetual / prepaid assets**

- New: note links in remarks — typing `[[` or `【【` (both English and Chinese input methods) in any remark editor pops up a note search panel; type a keyword to search SiYuan documents, click (or press Enter) and the link is inserted as `[Title](siyuan://blocks/<blockID>)`. Links are clickable in the product detail card and the edit-form preview, jumping straight to the note with the block highlighted. Only SiYuan block-ID URLs are accepted — any other URL renders as plain text, so there is no script-injection surface; clicking a link inside the edit-form preview never discards unsaved input. Supported in the asset form remarks, wishlist reasons, abandon reasons, and the retire / sale / maintenance note fields. On mobile the search panel auto-scrolls into view once the soft keyboard rises (no more manual swiping); tapping a remark places the caret at the very end (a stray tap can no longer split a `siyuan://` link in half); the caret line is kept in view on entering edit mode and whenever the keyboard height changes, instead of jumping back to the top of the form. The editor caret plus panel border follow the theme color for better visibility.
- New: quick retire for perpetual and prepaid assets — until now only expired subscriptions *looked* retired (a display-layer projection); perpetual licenses and prepaid cards had no visible retire entry at all, short of digging into the edit form. The card "•••" menu gains "Mark Retired" for perpetual and prepaid (amount / count):
  - a lightweight confirm with centered actions and a theme-colored confirm button sets the retired date to today; prepaid cards with a positive balance show "the balance stays with its transaction history and will not be cleared";
  - retired perpetual / prepaid assets show "Reactivate" in the same menu, restoring service anytime (a restored lifecycle event is recorded);
  - the perpetual / prepaid edit forms gain the same Status pills as the physical form — the retired date appears only once retired (viewable and editable there, saved through the proper lifecycle path), keeping active editing uncluttered;
  - the home list refreshes immediately after retiring / reactivating — no manual view switching;
  - physical assets keep their edit-form retire entry (optional retired date and note, with the proper sale-price path unchanged) and subscriptions stay managed by the expiry projection and renewals — no extra retire buttons on low-frequency paths.
- Improved: prepaid quick entries (charge / consume / refund / count consume / adjust) now open as the plugin's in-app liquid-glass sheet — the same presentation as the maintenance & prepaid-ledger workflow sheets, floating above the detail card and following the plugin theme — instead of a bare native dialog outside the plugin UI. Esc / mask click / close button all close it; fields and save behavior are unchanged.
- Improved: data contract relaxed — the `retired` status is no longer exclusive to physical assets; every owned kind can retire. Old data never contained non-physical retired records (writes were rejected before), so the relaxation is purely additive: existing files validate exactly as before, with no migration or reset (see `FORMAL_SCHEMA.md`).
- Data safety: retiring is a reversible status change (status + statusChangedOn + lifecycle event + operation log, fully audited). Records, transactions and report history are all kept; retired assets move to the retired list and stop counting toward daily cost.
- Build: version bumped to `2.7.0`, with bilingual READMEs, build artifacts and the release package updated; the data-contract change is documented in `FORMAL_SCHEMA.md`.

### v2.6.8

**Editable & deletable renewal periods, renewed-expiry display fix, mobile dropdown fix**

- New: per-period editing — every entry in the product detail card's subscription history now has an Edit button, so mis-typed start / end dates can be fixed directly. Saving validates against overlapping adjacent periods, and the original record is voided for a fully traceable audit trail.
- New: delete a mistaken renewal — the latest period shows a Delete button (offered once there are at least two periods). It removes the renewal you did not actually make: its payment is voided in the same transaction, so net cost, daily cost and the subscription reports roll back. The change is recorded in the operation log.
- Fixed: after renewing, product cards kept showing the original end date — once a next period exists, the card expiry, the detail card, home reminders and sorting all use the latest period's end date, matching the existing "Renewed" badge.
- Fixed: mobile dropdowns not responding — the billing-cycle / currency dropdowns and the date picker could pop entirely off-screen on phones, which looks like tapping does nothing. Panels now clamp to the viewport, flip above the trigger when there is no room below, close on more touch-reliable pointer events, and follow soft-keyboard show / hide.
- Improved: the four home filter dropdowns (status / type / sort / filter) now share one look — the filled highlight from the status menu with the 8px rounded corners from the type menu, in light and dark themes.
- Fixed: deleting a prepaid transaction always failed — its operation-log type was missing from the storage whitelist (latent since v2.6.3); the type is whitelisted again and per-row deletion works.
- Build: version bumped to `2.6.8` with bilingual README, build artifacts and the release package updated; the packaging script no longer nests the previous package.zip inside the new one.

### v2.6.7

**Consistent out-of-warranty wording, bold notes, and selectable detail-card text**

- New: asset notes now support inline Markdown — bold `**text**`, italic `*text*`, underline `++text++`, strikethrough `~~text~~`, and inline code render in both the product detail card and the edit-form preview; the saved source text is untouched and HTML is safely escaped.
- New: notes editing now supports SiYuan's familiar shortcuts — ⌘/Ctrl+B bold, ⌘/Ctrl+I italic, ⌘/Ctrl+U underline, ⌘/Ctrl+Shift+S strikethrough, ⌘/Ctrl+Shift+K inline code. Select text and press once to wrap it, press again to unwrap; with no selection an empty pair is inserted for typing.
- New: click-to-edit positioning — click anywhere on the rendered notes preview and the caret lands right at that spot, ready to type.
- Fixed: while typing notes the caret line could hide behind the floating save button — the editor now keeps the caret line visible above it.
- Improved: text in the product detail card (including notes) can now be drag-selected and copied — SiYuan panels disable text selection by default, and the detail card now opts back in; releasing a selection drag over the backdrop no longer closes the card by accident.
- Improved: warranty and subscription reminders are now clearly separated — physical products nearing warranty end show "Warranty expiring soon" (subscriptions keep the date / "ends in N days" wording), consistently on the home expiry reminder and the report's expiring list; warranty due today shows "Warranty ends today", and the detail card's warranty block uses the same wording.
- Improved: physical products past their warranty now show "Out of warranty" instead of the subscription-flavored "Expired" on list and matrix cards.
- Improved: out-of-warranty products no longer turn the status dot grey in the product list — grey now only means retired (including expired subscriptions); warranty state is conveyed by the "Out of warranty" badge.
- Improved: the "N uses left · ¥X/use" figures on count-based prepaid cards now use the same muted secondary color as other cards' footer info.
- Improved: the per-day cost label on product cards is shortened from "Daily cost" to "Daily" — consistent across list / matrix cards and the detail card, for a tighter layout.
- Improved: the home "Retired" divider now stretches edge to edge, aligning flush with the card margins.
- Build: version bumped to `2.6.7`, with bilingual README, build artifacts, and release package updated.

### v2.6.6

**Smoother deletions, a steadier settings window, and expired subscriptions now count as retired**

- New: the AI assistant now understands brands and purchase channels — it can create brand / channel entries by name and set them on assets when creating or editing them.
- New: on the home page, all retired products are grouped at the bottom of the list, separated from the rest by a "Retired" divider line for a clear overview; the card view behaves the same.
- Improved: brands, purchase channels, and tags can now be deleted at any time — even when assets still reference them. On deletion, the plugin clears the brand / channel from those assets (shown as "not set") and removes the tag from their tag lists, and tells you upfront how many assets are affected, so there is no need to edit each asset first. Every step is recorded in the operation log for later review.
- Improved: deleting a brand, channel, or tag now asks for confirmation first — so a stray click no longer removes anything.
- Improved: the settings window now keeps a fixed height — based on the plugin's main panel, it no longer grows and shrinks as you switch between settings pages; longer pages scroll inside the window.
- Improved: expired subscriptions now count as retired — they no longer sit in the "Active" list; the "Active" filter excludes them while "Retired" includes them, and the active / retired numbers on the home page and in reports stay in sync. Expired subscriptions no longer count toward the active net total or daily average. Expired subscription cards show a grey "Expired" badge, while subscriptions with auto-renew on keep their "Pending renewal" badge as before.
- Improved: the tag, brand, and channel rankings in reports now always show — the "Report Sections" switches are gone from Settings, so there is nothing to enable manually.
- Fixed: directly created products no longer show a "wishlist journey" — only products that truly went through the wishlist (still wished, or purchased from the wishlist pool) show their wish date and heartbeat records.
- Build: version bumped to `2.6.6`, with both READMEs, build output, and the release package updated accordingly.

### v2.6.5

**Brands & purchase channels, upgraded filters, and report dimension analysis**

- New: tag each asset with a brand (e.g. Xiaomi, Huawei) and a purchase channel (e.g. Amazon, a local store). Pick an existing entry or create your own right in the asset editor, with custom names and colors.
- New: the home filter now offers three switchable groups — tags, brands, and purchase channels — each with multi-select, and they combine freely. For example, select "Xiaomi" AND "Amazon" to see only Xiaomi items bought there.
- New: reports gain "Dimension analysis" — spending rankings by brand and by purchase channel. Tap an entry to view the underlying assets, and choose which rankings to show in Settings.
- Improved: the tag limit is gone — add as many tags as you like.
- Improved: required form fields are now marked with a red dot, so you can see at a glance what must be filled in; optional fields can be left empty.
- Build: version bumped to `2.6.5`; bilingual READMEs, build artifacts, and the release package are synchronized.

### v2.6.4

**Filter memory, subscription monthly spending fix, SiYuan 3.8.3 compatibility, and faster AI actions**

- Improved: the asset page now remembers the filters you last chose — status, type, sort, and tags — and restores them the next time you open the plugin; for example, if you filtered by "Active", it stays on "Active" next time.
- Fixed: monthly spending in the report's "Subscription analysis" no longer disagrees with the daily average — it is now converted by the actual length of the current subscription period, matching the daily average; a subscription costing about 0.55 yuan per day now shows roughly 16.7 yuan per month instead of a doubled figure.
- Improved: compatibility with SiYuan Notes 3.8.3 — the AI assistant can call the asset management tools normally on the latest kernel; the new kernel changed how plugin tools are registered, and the plugin handles this automatically with no action needed.
- Improved: AI edits to your assets (renaming, changing status, updating notes, and so on) now respond faster — results take effect as soon as they are saved, with no fixed waiting period; on environments that don't support this, the plugin automatically falls back to the previous behavior with no loss of stability.
- Build: version bumped to `2.6.4`; bilingual READMEs, build artifacts, and the release package are synchronized.

### v2.6.3

**Report analysis card + automatic exchange rate updates**

- New: the report gains a "Subscription analysis" view — the number of subscribed, trial, and stopped subscriptions, monthly spending (normalized by billing cycle), total spent so far, and the subscriptions renewing within the next 30 days with their amounts.
- New: the report gains a "Prepaid analysis" view — total balance and remaining uses, total topped up and consumed, usage rate, and the prepaid assets expiring within the next 30 days.
- New: spending on count-based prepaid assets now flows into "Prepaid analysis" — purchases and paid top-ups count toward the total topped up, used portions are amortized into consumption, and the balance stays consistent with the remaining uses.
- New: the subscribed / trial / stopped numbers in "Subscription analysis" are now clickable — a popup lists all subscriptions in that state, and tapping one opens its details.
- Improved: "Subscription analysis", "Prepaid analysis", and "Wishlist conversion" are now combined into a single analysis card on the report page — switch between them with the "Subscriptions / Prepaid / Wishlist" buttons at the top of the card, keeping the report more compact, with all three views sharing a unified layout.
- Improved: each button appears only when you have the matching assets — "Subscriptions" requires subscription assets and "Prepaid" requires prepaid assets — while "Wishlist" is always shown, leaving the rest of the report untouched.
- New: exchange rates in Settings can now update automatically — when the app opens and more than 24 hours have passed since the last update, it automatically fetches the latest US dollar, euro, and British pound to Chinese yuan rates. Automatic updates can be switched off at any time in Settings.
- New: the exchange-rate area shows the current rates, their source (automatic update or manual setting), and the last refresh time, together with a "Refresh now" button.
- New: manual rate adjustments cover the US dollar, euro, and British pound; after a manual adjustment, automatic updates will not overwrite it — use "Restore automatic rates" to switch back at any time.
- Fixed: the 5 preset icons in the "Service" category of the icon picker were not showing; they now display correctly.
- Build: version bumped to `2.6.3` (merging the former 2.6.3 and 2.6.4 batches); bilingual READMEs, build artifacts, and the release package are synchronized.

### v2.6.2

**Active-only totals, inline recovered amount, and retirement dates in the note index**

- Improved: the home summary now counts only assets in service — the total value and daily average cost no longer include retired items, and when there is resale income, a `Recovered:` amount is shown inline right beside the total value.
- Improved: in the report's asset overview, both the total value and retired recovery are compressed into single lines, each with an asset count.
- New: in the note index document, retired asset entries show their retirement date, aligned with the expiry-date column of active assets.
- Fixed: when a new asset was set to retired right at creation, its sale price was silently discarded; it is now recorded correctly as recovery income.
- Fixed: when editing a retired asset, the sale price is now filled in automatically, and changing it is saved as a new recovery record.
- Improved: asset list cards drop the extra padding above and below, so the list's top and bottom edges are no longer too wide.
- Build: version bumped to `2.6.2`; bilingual READMEs, build artifacts, and the release package are synchronized.

### v2.6.1

**Wishlist journey, note link directions, and form polish**

- New: product cards show the wishlist date; purchased assets show the wishlist date, heartbeat count, and purchase date when available.
- New: reports expose wishlist conversion metrics for total wishes, active wishes, purchases, abandons, purchase rate, and abandon rate without changing owned-asset totals.
- New: note links distinguish notes referenced by an asset from notes that reference an asset.
- Improved: wishlist conversion metrics use a compact two-column layout that also works on narrow panels.
- Improved: browser validation bubbles are disabled in favor of field-specific inline messages such as `Please enter a name`, cleared automatically once the field is valid.
- Build: version remains `2.6.1`; bilingual READMEs, build artifacts, and the release package are synchronized.

### v2.6.0

**Kernel Agent tools (registerCapability)**

- New: the plugin's kernel side (`kernel.js`, Goja sandbox) registers nine tools through `siyuan.mcp.registerTool` on 3.8.1, with `siyuan.agent.registerCapability` fallback, callable by both the built-in Agent and MCP; `plugin.json` adds `"kernels": ["all"]`.
- New: the dedicated `asset_price_update` tool automatically routes to a purchase-event or latest-subscription-payment replacement transaction by asset kind, preventing accidental maintenance or renewal calls; legacy `asset_record` price operations remain compatible.
- New: `asset_tag_update` / `asset_tag_create` provide exact label matching, atomic creation and binding, and localized display projections in query results.
- Safety: Agent writes use a single Web Locks coordinator when available and fail closed when safe coordination is unavailable, preventing duplicate financial or lifecycle mutations.
- Write bridge: query tools read the shared storage directory live and return redacted projections; new writes use independent `pending/processing/completed` request files, and the frontend claims them under Web Locks before delegating to formal business methods. Environments without safe coordination reject writes; kernel I/O uses a 30s `WRITE_TIMEOUT`. Legacy queue/results files are retained only for in-flight compatibility.
- Permissions: one master switch plus independent query, create, modify, lifecycle, records, and delete permissions. The master switch is off by default, query permission is on by default, and all write permissions are off by default. The kernel reads live settings on every call, and the frontend re-checks a method-to-permission map before dispatch (sale/renewal need Lifecycle+Records); permission errors hint the settings location in both languages.
- Live enforcement: every handler reads the latest settings, so disabling the master switch or a permission rejects the matching tool immediately; kernel `onunload` unregisters each capability and updates the `agent-kernel-status.json` heartbeat.
- Write boundary: the action helper only validates arguments, creates controlled projections, and delegates to existing plugin business methods. Create, update, status, sale, renewal, maintenance, prepaid transactions, and delete reuse those methods, while unknown methods fail explicitly.
- Safety: queries require one complete formal-v2 in-memory snapshot; search pagination defaults to 50 and is capped at 200, and writes require exact UUIDs. If derived report fields fail, summary falls back to stable counts without exposing exception stacks or local paths.
- Settings migration: legacy advisor scope, financial/notes, asset-limit, and language fields are removed. Only the Agent master switch and six permissions remain, with merged settings writes and backup/restore round trips.
- Cleanup: the old direct `/api/ai/chatGPT` calls, context clearing, connection check, prompts, answers, and copy UI are removed; the frontend no longer uses `addAgentAction` (unavailable in SiYuan 3.8.0's frontend).

### v2.5.0

**SiYuan index document + two-way asset block references**

- New: an opt-in SiYuan asset index maintained by the plugin. Each asset is represented by a real paragraph block tagged with `custom-asset-id` and a content hash; `indexDocId` is the sole sync identity, so moving, renaming, or transferring the document between notebooks does not break synchronization.
- New: index settings expose guided `unconfigured / ready / closed / missing / error` states. Sync pauses while the notebook is closed; deleting the index never creates a replacement implicitly, and creation or rebuild happens only after an explicit user action. Manual sync and in-place repair are also available.
- New: native asset block references can be copied or inserted from a slash command. Related notes merge block-reference backlinks, `custom-asset-id` block tags, and manual links, with source, document title, and content preview shown on owned and wishlist product cards.
- New: the block-icon menu can link the current block to an asset, open it in Asset Management, or remove the link; product cards can register note documents and jump to related blocks.
- Interaction: a normal click on an asset reference opens the product card directly, while Ctrl / Meta / Shift / Alt preserve SiYuan's native navigation. Right-click and mobile long-press both offer “Open product card” and “Locate in index”; mobile uses SiYuan's native file navigation.
- Fixed: duplicate index hint headers; custom attributes stripped by `updateBlock`; incorrect state handling for closed notebooks, deleted index documents, and API code 3 responses.
- Data: formal-v2 owned assets gain optional `indexBlockId` and `relatedNotes`; data written by ≤2.4.2 that lacks them loads as `null / []`, with no migration or reset. Six index settings are added while `schemaVersion` remains 1.
- Compatibility: minimum SiYuan version is now 3.8.0.

### v2.4.2

**Heartbeat value — grow your wishlist before you buy**

- New: wishlist items gain an optional "target heartbeat" goal (1–999; leave empty for a plain counter) — every time the urge to buy strikes, tap "Want it" and the plant grows one stage: with a target, seed🌰→sprout🌱→growing🌿→thriving☘️→budding🌷→bloom🌸; without a target, a plain count with five milestone stages.
- New: wishlist pool cards gain a heartbeat pill (stage emoji + count) that records a tap right on the card without opening the detail card; when the target is reached the pill and the Buy button highlight and a "Ready to buy" badge appears next to the name (buying is never blocked).
- New: the wishlist detail card gains a "Heartbeat" section — a large stage icon, a progress bar (only when a target is set), a big "Want it" button, and "Undo last heartbeat" (shown only when count>0); a toast ("🌸 Heartbeat goal reached — go for it!") fires only on the tap that reaches the target.
- New: the add/edit wishlist form gains an optional "Target heartbeats" input row (empty = no target, plain count; validated as an integer between 1 and 999).
- New: purchased / abandoned history cards show a small "N heartbeats" note (only when N>0).
- Data: the wishlist sub-object whitelist gains heartbeatTarget (null or 1–999); the wishlistEvents sidecar gains a heartbeat event type (reusing the 13-key envelope; the heartbeat count is derived strictly from the event stream and never cached on the asset); report.js gains deriveWishlistHeartbeat / describeWishlistHeartbeat read-only projections; data written by ≤2.4.1 that lacks the key loads as null — no migration, no reset.
- Fixed: hard-deleting a wishlist asset always failed the transaction because the 'delete' operation log conflicted with the wishlist-exclusion contract (the wishlist branch now passes operation logs through without writing one).
- Unchanged: the formal-v2 main-entity contract key structure (one optional sub-field added) and the sidecar 13-key envelope.

### v2.4.1

**Form polish + unified currency dropdowns + wishlist price tracking + wishlist pool redesign**

- Improved: wishlist form polish — removed the "automatically opens the matching form by target group when purchased" hint; the "expected price" input no longer carries a hardcoded currency symbol; "target group" is renamed to "type"; the standalone wishlist-reason heading is replaced by gray placeholder text.
- Improved: currency dropdowns unified — the (¥) marker is removed from the physical-asset price row in favor of a currency dropdown; the physical / virtual / prepaid currency dropdowns share the liquid-glass style (locked while editing, matching the subscription-cycle dropdown texture).
- New: the wishlist detail card gains "Update Price" and a "Price Trend" chart (same curve style as the report); price changes are recorded as expectedPriceChanged events in the wishlistEvents sidecar.
- Improved: the wishlist pool card layout now mirrors the home list view — cover + name (status dot + type chip) + expected price on the left, a divider line, then below the divider a mini price-trend sparkline (same smooth-curve style as the report) plus an "Update Price" pill clickable right on the card, with the Buy / Abandon pills anchored to the bottom-right in smaller text.
- Improved: list-view icons enlarged 48→52px and matrix-view icons 52→56px (46→50px on narrow screens), with spacing retuned; card frame size unchanged.
- Improved: wishlist detail card cleanup — in wishlist status the warranty/expiry, maintenance, subscription-history and prepaid-ledger sections (and their entry buttons) are no longer rendered; the base section keeps only the type row.
- New: the price-trend section of the detail card lists "update records" (date + old→new price); each record can be deleted to correct a mistaken entry — deleting a middle record restitches the event chain, deleting the newest record reverts the current expected price.
- Improved: the update-expected-price sheet input row is now frameless (same borderless style as the wishlist form's price row); the small hint text is removed.
- Fixed: the "Update Price" sheet opened from the product card was hidden behind the detail card — the sheet now floats above the detail card (same layering approach as the maintenance / prepaid-ledger sheets).
- Improved: the update-expected-price sheet's price row now matches the add-asset form — expected-price label + locked currency glass dropdown + right-aligned input + divider line under the row.
- Improved: deleting a price update record now asks for a scoped confirmation that stays inside the plugin panel (no native dialogs, never outside the plugin area).
- Improved: the abandon sheet now shares the same layout as the add-wishlist form — a top-left × close button (replacing the text "Cancel"), the top-right confirm button is gone, and a bottom "Abandon" save button. The reason field sits in an `am-form-textarea` with a gray "Reason" placeholder, and the asset name is centered above the card instead of inside it.
- Improved: the wishlist detail card drops the empty "Cost" section (no purchase yet, no real cost) — the price-trend section now follows the base section directly, leaving the card leaner.
- Improved: preset cover icons lose their border and shadow — just a rounded-rectangle artwork (the opaque base remains for transparent PNGs), matching the borderless crop of uploaded images.
- Fixed: editing a wishlist asset errored out ("wishlist does not support custom images") — the generic asset form's fields collided with the wishlist patch whitelist; editing a wishlist item now opens the dedicated wishlist form (rename / change cover / expected price / reason / type), backed by a new updateWishlistAsset whitelist domain method.
- Fixed: the wishlist asset detail card could fail to open due to a projection error (wishlist projection adapted); the matrix view's projection error card root-class error; several headless test-environment compatibility fixes.
- Unchanged: api/*.js formal-v2 asset-entity contract and storage layout (the wishlistEvents sidecar only gains the expectedPriceChanged event type).

### v2.4.0

**Cover 1:1 crop + auto-compression (WeChat-avatar style)**

- New: uploading a cover now always opens a 1:1 crop sheet (no "use original" shortcut). Built on the cropper.js two-layer model: the image is fully visible (contain) with a draggable 1:1 crop box (proportional corner handles); drag the empty area to move the image; pinch or Ctrl+wheel to zoom.
- New: the initial crop box hugs the image's short side (height for landscape, width for portrait); the crop sheet renders inside the plugin panel instead of fullscreen.
- New: auto-compression before saving: uniform 1280×1280 output, ≤1MB (JPEG quality ladder 0.92→0.82→0.75; PNG is resized only, never quality-reduced).
- Fixed: the cropped file's extension now follows its actual output MIME (fixes "Image MIME type does not match its filename").
- Fixed: large images no longer overflow the viewport while cropping (transform scale removed in favor of direct CSS layout); image zoom is capped at the original pixel size.
- Unchanged: formal-v2 data contract and storage layout; covers still land in data/public/.

### v2.3.0

**Subscription-cycle glass dropdown + tag color system + home spacing polish**

- New: the subscription form's billing cycle now uses a liquid-glass dropdown (hidden input + trigger + popover, replacing the native select); Esc/outside-click closing coordinates with the main panel, matching the home dropdown texture.
- New: tag color system — tags can now carry a color: 30 macaron presets (10 hues × 3 depths) plus "no color" and a custom-color row (up to 10, via a native color picker, stored in settings.customTagColors); both tag-management surfaces (settings dialog and edit sheet) recolor in place from a row swatch.
- New: tag colors render in sync across the whole UI (am-tag-chip--colored) — home tag-filter dropdown, list/matrix cards, product detail card, selected chips in the edit sheet, and wishlist-pool cards, in light and dark.
- Improved: home filter dropdowns now stay inside the plugin sidebar area (clamped to the dockElement rect, falling back to the modal container inside the modal, then to the viewport) instead of spilling out of the dock; the tag dropdown right-aligns with its trigger button.
- Improved: the tag-filter dropdown's "Select All / Deselect All" is merged into a single state-aware toggle button (all selected → Deselect All, otherwise → Select All).
- Improved: home spacing harmony — the four filter triggers sit closer together (desktop 8→6px, mobile narrowed in sync), the leftover gap between the filter bar and the list is collapsed (margin-bottom 14→2px + padding-bottom 8→3px), and list card spacing is re-balanced (card top/bottom padding 12→10px + inter-card gap 6→8px, total inter-card whitespace 30→28px).
- Improved: removed the redundant × clear button next to the tag filter trigger (the dropdown's "Clear filter" / select-all toggle already covers it); the tag dropdown is narrower overall (minWidth 196→164) with a smaller title and "Clear filter" text.
- Fixed: color-picker details — preset swatches now show their colors (preset cells were missing the inline background and rendered as gray circles); row swatches color only the inner 18px dot via a CSS variable; custom colors can be removed via an × badge, with the removed color re-loaded into the input so tweak-and-resave acts as "modify"; the main view refreshes immediately after picking a color (refreshMainContent hooked into the picker's pick exit).
- Unchanged: api/*.js formal-v2 data contract and storage layout (tags gain an optional color field; settings gain customTagColors).

### v2.2.0

**Add panel rework + delete abandoned records + frosted base with liquid-glass buttons**

- New: the add panel (plus button) is reworked — the grabber bar is removed and the title becomes a centered, smaller "Add Asset"; a 2×2 layout (left column Physical 2/3 + Wishlist 1/3, right column Virtual / Prepaid 1/2 each), a shorter cancel, and the whole panel floats above the bottom TabBar so it is never obscured.
- New: the add panel base is a frosted matte blur (high opacity + strong blur) while the four options and the cancel are liquid glass in four low-saturation tints (blue / violet / green / amber, adapting to the theme color), brightening and lifting on hover.
- New: the add panel no longer stacks on repeated plus taps; the form's left/right gutters match the bottom bar; the Wishlist subtitle now reads "Wishlist".
- New: abandoned records can be permanently deleted (in-plugin confirmation; only the abandoned record is removed, no asset is affected).
- Improved: in the report's category / tag breakdown popover, names are left-aligned and prices right-aligned.
- Fixed: two i18n keys missing since v2.1 (tap-to-view hint / empty breakdown) are now provided.

### v2.1.0

**Home alignment + compact product card + interactive report**

- Improved: the "My Assets" card now aligns its bottom edge with the fixed header (no leftover background band), gains the same soft shadow as the bottom bar, is tightened further, and the filter capsules sit closer beneath it.
- Improved: the three page titles (Asset Management / Dashboard / Wishlist) share one top bar, so their size and position are identical.
- Improved: cards with a target daily price now show both "daily cost" and "target · N days left"; the matrix view left-aligns the target line.
- Improved: the product detail card uses a unified daily-cost caliber (inclusive of both ends) and shows a small daily label under the total price; the header drops the category chip, shrinks name/price one size, left-aligns and wraps the name; compact on phones, enlarged on big screens.
- New: interactive report — tapping a category / tag ranking opens a small in-plugin popover listing that group's products sorted by amount, each row opening its product card; all overlay backdrops share the same light blur.

### v2.0.0

**Liquid Glass 2.0 · Full UI upgrade**

- New: app-wide liquid-glass design language — the bottom TabBar, add button, save button, form select controls (status pill row, tag slot, billing-cycle dropdown) and the top filter bar all share the same translucent glass + refraction + highlight treatment, in light and dark.
- New: the home filter bar is now a sticky floating glass layer; the four filter capsules float independently while the asset list scrolls beneath them, matching the bottom bar's feel.
- New: dropdown panels (home filters, tag picker) share the glass texture; kind/tag dropdown options upgraded to glass capsules.
- Improved: compacted the "My Assets" card; unified the three page titles (Asset Management / Dashboard / Wishlist) in size and position; shortened the top search & view-toggle and removed the placeholder text.
- Fixed: removed the white obstruction band caused by the form footer's reserved height; the save button now floats over the scrolling form so the glass refraction works.

### v1.7.0

**Expiry fix + adaptive columns + cost-goal linking rework + UI polish**
- Fixed: expiry calibration — an asset stays "active / due today" on its expiry date and only turns "expired" from the next day on. Remaining days use a pure calendar-date difference (no time-of-day trap); the report reuses the same logic, and its reference date no longer slips a day early between 00:00–08:00 Beijing time.
- New: the matrix view auto-fits its columns to the panel width (2–6 columns as you resize the sidebar). The column preference (Auto / 2 / 3 / 4) now lives in Settings → General instead of a toolbar button, and defaults to Auto.
- New: the list view adapts too — it splits into two columns when the sidebar is wide enough and returns to one column when narrowed.
- Reworked: the target daily-cost ("goal") linking. "Price → Date" and "Date → Price" modes each keep one editable field plus a live read-only result, and both react to the purchase price in real time — so a brand-new asset can be estimated before it is saved, and editing the price updates the result instantly. Switching modes no longer flickers, and the chosen mode is remembered next time you edit. The "Date → Price" result now reads "Est. daily avg: ¥x".
- Improved: matrix cover thumbnails use corner radii that match the card frame (container 10px / image 8px) instead of looking over-rounded.
- Improved: the add/edit form scrolls correctly at any sidebar height — the header stays pinned a few pixels below the top while the body scrolls; the Save button stays a full-width floating pill with no blocking rectangle beneath it.
- Improved: Settings → About now reads the version from the plugin manifest, so it always matches the installed version.
- Fixed: typing a decimal point into the target daily-cost field no longer freezes the preview or the mode switch — amount parsing now tolerates in-progress input like "2.".

### v1.6.0

**Expiry reminders reworked + visual polish**
- Reworked: the home page now shows a compact "Expiring soon" bar pinned at the top (🔔 title + count + close button). Tapping the bar opens a small popover listing the due items, each opening its product card; the bar hides itself when nothing is due, and the × dismisses it for the current batch (a new batch reappears automatically).
- Improved: the report's "Expiring soon" block moves directly under the Asset Overview and drops the "(within 7 days)" suffix; its background and text are now neutral like every other card, with the name on the left and the exact due date right-aligned.
- Improved: the "My Assets" card, list cards, and matrix cards all share an 8px corner radius, matching the report cards.
- Improved: the filter bar's left/right edges now line up with the "My Assets" card, and the matrix view's two columns align with the list view's gutters.
- Improved: the "⋯" menu is now a snug horizontal rounded rectangle that lights up with a faint theme tint on hover and leaves no focus residue after clicking.
- Improved: the in-service status dot gains a barely-there contrast ring, so it reads clearly on low-contrast themes without looking washed out on high-contrast ones.
- New: preset cover icons grow from 19 to 33, adding a "Service" group (AI / cloud / data / report / chart) plus gold, token, diamond, book, map, and more.

### v1.5.0

**Report redesign + matrix polish**
- Redesigned: the report page now flows top-down as Asset Overview → Category Ranking → Tag Ranking → Expiring Soon → Amount Trend → Price Ranking. The old time-range switcher (30d / 6m / 12m) and the in-service donut chart are gone.
- New: the overview's total amount is split by currency, so multi-currency portfolios show one line per currency.
- New: an "Expiring soon" notice lists assets due within 7 days; each row opens the full product card.
- New: the amount trend is a smooth 12-month purchase-amount curve (≈¥) with each month's value labelled right on the line (e.g. 120K); months with no spending stay blank.
- New: a Tag Ranking section aggregates purchase amount per tag (≈¥), sorted high to low; tags attached to no asset are hidden.
- Improved: the category ranking now splits into two columns (by count and by amount), and the count column is correctly sorted from most to least.
- Improved: the price-ranking rows are now tappable product cards.
- Improved: in matrix view, the status badge sits in the space beside the cover image and tags move to their own line below it, so long names are no longer squeezed into an ellipsis.

### v1.4.0

**Wishlist & Markdown improvements**
- New: the wishlist form now has a "Reason" field (Markdown supported) so you can note why you want something.
- Improved: switching the target type (physical / virtual / prepaid) in the wishlist form no longer rebuilds the entire sheet — the pills toggle in place and your inputs are preserved.
- Improved: Markdown notes now render nested (indented) lists correctly, both ordered and unordered.
- Improved: the Markdown editor no longer shows a live preview panel that took up half the form — notes are rendered after saving, visible in the product detail card.
- Improved: Markdown heading shortcuts on macOS now use Cmd+Option+1–6 reliably (fixed a key-detection issue with non-US keyboard layouts).
- Improved: the notes textarea now auto-grows as you type instead of clipping content.
- Fixed: number input fields no longer show browser spinner arrows.
- Fixed: when a target daily cost is set on a physical item, the list card no longer shows the current daily cost alongside it (the target progress badge is sufficient).
- Improved: Tab / Shift+Tab now indent and outdent whole list lines, so you can build nested sub-lists; Enter on a list item continues at the same indent level, and Enter on an empty item outdents one level (press it again to keep climbing out).
- Improved: ordered-list numbers are re-numbered automatically after indenting or outdenting, so the source always matches the rendered result (a sub-item promoted back to the top level takes the next top-level number instead of a stale one).
- Improved: empty list items render as real empty bullets / numbers instead of leaking out as plain text.
- Improved: the notes field is now a single clean card — tap it to edit raw Markdown, tap outside to see it rendered, with no nested inner box; the edit and rendered views share the same frame.
- Improved: long notes no longer get clipped behind the Save button — the form body scrolls while the header and Save button stay fixed.
- Fixed: the "Tags" row label now lines up with the other field labels on the left edge.

### v1.3.1

**Markdown shortcuts + bug fixes**
- Improved: Markdown textarea shortcuts now support macOS (Cmd+Option+1–6 for headings, Cmd+Shift+7/8 for lists) alongside the existing Windows/Linux bindings.
- Fixed: tag filter on the home page now works correctly — a missing internal function caused the filter to silently fail and could freeze the entire dock UI.
- Fixed: editing an asset's price a second time no longer fails with "replacement must be active" — the void-and-replace chain now heals legacy data and prevents the invalid state from recurring.
- Fixed: filter dropdowns (status, type, sort, tag) no longer become unresponsive after repeated open/close cycles.

### v1.3.0

**Notes Markdown + logic fixes**
- New: asset notes now accept Markdown input (multi-level headings, ordered and unordered lists) with a live preview panel above the textarea. Shortcuts supported: Ctrl+Alt+1–6 for headings, Ctrl+Shift+7/8 for lists, plus automatic list continuation on Enter. All note inputs across the plugin (maintenance, retirement, sale, wishlist abandon) support Markdown.
- Fixed: the warranty calendar's 1/2/3-year shortcuts and default suggestion are now based on the purchase date instead of today; editing the purchase date automatically re-syncs the warranty end date (leap days fall back to a valid date).
- Fixed: tapping repair or prepaid transactions from the product detail card no longer leaves the input sheet hidden behind the card.
- Fixed: when creating a new virtual subscription, the expiry date display now updates in real time as the start date or billing cycle changes.
- Fixed: the notes input field was hidden in the physical asset edit form.

### v1.2.0

**UI optimization**
- Calendar: every date input across the plugin (warranty, purchase date, expiry, renewal, maintenance, prepaid transactions, etc.) is unified into a modern custom calendar with month/year switching and a "today" quick option; the popup follows scroll position and dismisses when you click outside.
- Product card: close button moved to the top-right corner; prices and daily cost now right-align with the detail rows below; expired virtual subscriptions display a grey status badge (matching the list card status dot).
- Other polish: preset cover icons now crop-fill the rounded frame (no more letterboxing); matrix view drops the daily/target emojis and stacks rows vertically; tag picker trigger becomes a rounded rectangle with vertically stacked options and the new-tag input on top; add-type picker dismisses when you tap the scrim. Plugin top-level overlays stay below SiYuan system UI to avoid covering the toolbar or menus.

### v1.1.0

**Fixed**
- Physical items, prepaid benefits, and one-time purchases can now have their price and purchase date edited. Price changes are written through the purchase-event replacement chain (void + replace), and date changes are saved to the acquisition date.
- The currency of a virtual asset is now locked while editing, preventing a currency switch from breaking projections and conversion.
- Editing the purchase cost of a prepaid benefit (stored-value card) no longer snaps the balance back to its old value. The previous correction logic wrote phantom transactions; the balance now follows the new purchase cost correctly, and changing only the price no longer creates phantom ledger entries.
- List-view cards no longer show a large empty gap below their content. A leftover fixed minimum height used to stretch the card taller than its content, leaving dead space under the daily / remaining row; the card height now follows its content, so together with the balanced padding the bottom is no longer empty.

**Improved**
- The daily cost of a subscription is now calculated over its current billing period (start → end, inclusive). The card, the top summary, and the report all use the same, more accurate figure.
- Usage-count benefit cards now show "remaining uses · price per use" at the bottom instead of a daily cost.
- List cards are now more compact: the type moves into the title row, tags align to the right, expired items no longer show a badge and their status dot turns grey (virtual items past expiry behave the same), the footer content is tailored per asset type, and the spacing between cards is reduced.
- The warranty end date of a physical item is now shown neatly on its detail card (tiered colouring + days remaining / out of warranty).
- The "My Assets" card at the top now follows the SiYuan theme colour and light/dark mode in real time (the hard-coded blue was removed).
- The redundant "expires in N days" text at the bottom-right of prepaid cards has been removed (the expiry badge in the title row already shows this).
- Card spacing in the matrix view has been restored to avoid a cramped layout, while spacing in the list view is reduced further.
- List-view cards now have balanced top and bottom padding: the distance from the daily cost to the bottom edge equals the distance from the title to the top edge.
- Multiple tags in the list view now lay out in a single horizontal row instead of stacking vertically.
- The maintenance / repair management interface is now built into the plugin (liquid-glass card style, semantic badges for history records, and continuous recording without closing the panel), replacing the original SiYuan native dialog.

**Behaviour changes**
- The new subscription daily-cost calculation changes the subscription daily figures in the top summary and reports (now more accurate).
- When editing a prepaid benefit, the price field is now pre-filled with the first purchase amount.

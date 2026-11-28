**The asset management plugin for SiYuan: physical items, memberships, and prepaid benefits in one place, covering the full lifecycle from wishlist to active to retired. Automatic daily cost, expiry tracking, a heartbeat wishlist, subscription & prepaid reports, two-way note links, an AI assistant, multi-currency with live exchange rates, and JSON / Markdown export.**

<div align="center">

Your personal asset keeper in SiYuan · Wishlist / Active / Retired · Daily cost · Expiry badges · Reports · Note links · AI assistant · Mobile ready

</div>

| 📖 Full guide | 🐛 Issues |
| :---: | :---: |
| **[Complete guide (LianDi)](https://ld246.com/article/1788492088313)** | **[GitHub Issues](https://github.com/DilyarEziz/siyuan-plugin-asset-management/issues)** |
| ⭐ **[Repository](https://github.com/DilyarEziz/siyuan-plugin-asset-management)** | ⬇️ **Install**: SiYuan marketplace → search "Asset Management" |

## Changelog

### v3.0.0

**The index document becomes a real SiYuan database (sort / filter / group / gallery)**

- New: permanent index database (no toggles) — the native SiYuan database "Asset Management Index" lives at the top of the index document (table + gallery views) with one row per asset (detached rows) and stable attribute columns only: status, type, acquired / expiry / retired dates, currency, tags, brand, channel, and a detail deep-link. Sorting, filtering, grouping and custom views are all native SiYuan. Volatile computed columns (daily cost, remaining) as well as expected price and cover stay out of the database — the plugin panel and text lines keep showing them.
- Primary key = the asset name, "Details" leads to the card: the primary-key column shows only the asset name; the "Details" column is pinned right after it (second column) and carries the same siyuan:// deep link as the text line's "open detail" — one click from browsing the table into the plugin's full view. On upgrade, legacy bound rows migrate to detached rows automatically (anchor text lines untouched), so the database becomes a clean short-name table right away.
- Text lines unchanged: the classic long-format lines keep their v2.7 semantics forever as the backlink anchor layer; they run side by side with the database and anchors stay consistent across devices.
- Dynamic updates: rename an asset or change brand A→B in the plugin and the debounced projection sync follows cell by cell (renames never swap rows); a second sync writes zero cells.
- Layout & polish: the database block sits right below the document header (header → database → text lines); the upgrade removes legacy daily-cost / remaining / expected-price / cover / detail columns automatically; date columns use a pure date format (00:00 suffix removed).
- Architecture: detached-row projection, rows follow assets — deleting an anchor text line does not remove its row; deleting the asset does; Repair Index can rebuild everything. The database is a rebuildable projection — the plugin's source of truth stays the independent JSON storage; user-added columns / views / filters are never touched and the primary-key column name stays yours to rename.
- Data safety: resource cleanup protection is carried by the resource-reference index block, unchanged. Zero migration, zero reset; new settings keys round-trip through backups.
- Backfillable subscription history: interrupted or earlier subscriptions can now be recorded with their dates and amounts — the "Inactive for N days · Backfill" badge in each gap backfills right there, and "Add past period" at the bottom of the timeline adds an earlier one, pre-filling the period right before the following one; a backfilled period cannot end after today and the current billing plan stays unchanged. The subscription's start date always follows the earliest period in its history.
- When nothing is recorded between the latest period and today, a "Inactive / pending for N days · Renew" row at the top of the timeline renews straight away.
- Boundary-managed period dates: a side connected to an adjacent period is locked, a side next to a gap can only move within the gap (unpickable dates are greyed out), and the earliest start / latest end are always adjustable; gaps are labelled with a dashed "Inactive for N days" pill and each period's actions live in a "•••" menu.
- Complete history management: any period can be deleted (at least one must remain) and have its amount corrected, and editing a period saves dates and amount together, all audit-logged; the product card refreshes in place after saving, without flashing.

### v2.7.0

**Note links in remarks, quick retire for perpetual / prepaid assets**

- New: note links in remarks — typing `[[` or `【【` (English and Chinese input methods) in a remark editor pops up a note search panel; pick a document and it is inserted as `[Title](siyuan://blocks/<blockID>)`, clickable in the detail card and edit-form preview to jump straight to the note. Only SiYuan block-ID URLs are accepted; other URLs stay plain text, and jumping from the form preview never discards unsaved input. Supported in asset remarks, wishlist reasons, abandon reasons, and retire / sale / maintenance notes; on mobile the panel auto-scrolls into view, tapping a remark puts the caret at the end (links cannot be split by a stray tap), the caret line stays in view as the keyboard rises, and the caret and panel accent follow the theme color.
- New: quick retire for perpetual and prepaid assets — the card "•••" menu gains "Mark Retired" (centered, theme-colored confirm; retired date = today, prepaid balance-preserved hint when applicable). Retired assets show "Reactivate" to restore service anytime, and the home list refreshes immediately. The perpetual / prepaid edit forms gain the same Status pills as physical, so the retired date is viewable / editable once retired. Physical assets keep their edit-form retire entry and subscriptions stay managed by expiry projection and renewals — no extra retire buttons. Prepaid quick entries (charge / consume / refund / count / adjust) now open as the in-app glass sheet matching the maintenance presentation, no longer a native dialog outside the plugin UI.
- Improved: the `retired` status is no longer exclusive to physical assets — every owned kind can retire. Old data never contained non-physical retired records, so the relaxation is purely additive: existing files validate unchanged, no migration or reset.

### v2.6.8

**Editable & deletable renewal periods, renewed-expiry display fix, mobile dropdown fix**

- New: per-period editing — every entry in the subscription history has an Edit button, so mis-typed start / end dates can be fixed directly; saving validates against overlapping adjacent periods and voids the original record for a traceable audit trail.
- New: delete a mistaken renewal — the latest period shows a Delete button (offered once there are at least two periods); its payment is voided in the same transaction, so net cost, daily cost and subscription reports roll back. Recorded in the operation log.
- Fixed: after renewing, product cards kept showing the original end date — card expiry, home reminders and sorting now use the latest period's end date, matching the "Renewed" badge.
- Fixed: mobile dropdowns not responding — billing-cycle / currency dropdowns and the date picker could pop entirely off-screen; panels now clamp to the viewport, flip above when there is no room below, and close on more touch-reliable pointer events.
- Improved: the four home filter dropdowns (status / type / sort / filter) now share one look — the status menu's filled highlight with 8px rounded corners, consistent in light and dark themes.
- Fixed: deleting a prepaid transaction always failed (its operation-log type was missing from the storage whitelist); whitelisted again.


> For the full changelog, see [CHANGELOG.md](./CHANGELOG.md).

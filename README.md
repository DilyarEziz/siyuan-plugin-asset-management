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

**The index document becomes a SiYuan database, and subscription history can be backfilled**

- New: index database — the index document starts with a native SiYuan database called "Asset Management Index" (table and gallery views) with one row per asset and columns for status, type, acquired / expiry / retirement dates, currency, tags, brand and purchase channel; sorting, filtering and grouping use SiYuan's built-in features. Values that change daily, such as daily cost and remaining balance, stay out of the database.
- One click into the plugin: the primary-key column shows only the asset name, and the "Details" column is a clickable link that opens the product card.
- Automatic updates: after you change a name, brand, date or status in the plugin, the database follows on its own. The existing text lines are kept in full, so block references and links in your notes are unaffected (SiYuan database rows cannot be referenced as blocks).
- New: backfill past subscriptions — subscriptions that were interrupted or started earlier can now be recorded with their dates and amounts. Tap "Inactive for N days · Backfill" in a gap between two periods to fill it, use "Add past period" at the bottom of the timeline for an earlier one, or use the "Renew" entry at the top when nothing is recorded after the latest period. Dates can only be picked inside the gap, so they never overlap an existing period.
- A subscription's start date always equals the start of its earliest period and follows along after backfilling, editing or deleting that period; existing subscriptions are aligned the first time the plugin opens after upgrading.
- Editing periods: a side that touches the previous or next period cannot be changed, and a side next to a gap can only move within the gap (dates that cannot be picked are greyed out); every period can be deleted (at least one must remain) and have its amount changed.
- Fixed: an edited subscription period could not be deleted; dropdowns in the asset form (tags / brand / channel) now collapse when the same spot is tapped again.
- Polish: after backfilling, editing, deleting or renewing from the subscription history, the product card updates in place instead of flashing.
- Upgrade note: if you use several devices, upgrade the plugin to 3.0.0 on all of them — backfilled subscriptions write operation-log entries that older versions cannot read.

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

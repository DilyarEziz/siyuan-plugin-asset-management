**The asset management plugin for SiYuan: physical items, memberships, and prepaid benefits in one place, covering the full lifecycle from wishlist to active to retired. Automatic daily cost, expiry tracking, a heartbeat wishlist, subscription & prepaid reports, two-way note links, an AI assistant, multi-currency with live exchange rates, and JSON / Markdown export.**

<div align="center">

Your personal asset keeper in SiYuan · Wishlist / Active / Retired · Daily cost · Expiry badges · Reports · Note links · AI assistant · Mobile ready

</div>

| 📖 Full guide | 🐛 Issues |
| :---: | :---: |
| **[Complete guide (LianDi)](https://ld246.com/article/1788492088313)** | **[GitHub Issues](https://github.com/DilyarEziz/siyuan-plugin-asset-management/issues)** |
| ⭐ **[Repository](https://github.com/DilyarEziz/siyuan-plugin-asset-management)** | ⬇️ **Install**: SiYuan marketplace → search "Asset Management" |

## Changelog

### v3.2.0

- Added “Record in asset total” with Include / Exclude choices. Excluded assets remain available in lists, history and exports, while active total amount, daily total and price rankings omit them.
- Purchase prices can be corrected from the edit form. The edit intent survives rerenders across all five asset kinds, and clearing an existing price blocks saving.
- Retired details now show cash profit/loss, with signed money formatting for net cost, daily cost and final daily cost.
- The three equal-width tabs show product totals beside Wishing, Purchased and Abandoned. Each history tab counts a product only once. Search the wishlist by name, reason or type from the top bar and clear the search with one tap. Filtering the list leaves the totals unchanged. Wishlist cards are more compact and show numeric heartbeat counts.
- Asset status, subscription / perpetual and prepaid amount / count choices use consistent segmented buttons, preserving exclusive selection, keyboard access and form updates. Retired details keep the edit entry, with restoration available in supported asset forms and the existing home-menu Reactivate entry preserved.
- Fixed home and report rendering for negative daily costs, including plugin startup and list / matrix switching. Matrix cards place Renew beside the daily cost and keep their alignment in narrow panels.
- Fixed gaps when adding past subscription periods across month ends or leap days. The default start is one selected cycle before the next period, or the first day of the gap if later. The default end is the day before the next period starts, capped at today. Both dates are included.
- Prepaid details expose balance, remaining uses and transactions.

### v3.1.0

**Product cards redesigned**

- One skeleton for every card: the header now holds only the cover, the name and the tags, and the name takes at most two lines (hover for the full name). Long names used to be squeezed into five or six lines by the price block, with English words broken in the middle.
- Summary strip: three figures at the top of every product card, so the numbers that matter are visible at a glance and each appears only once.
  - Active: purchase price (total paid for subscriptions; balance or remaining uses for prepaid) · daily or per-use cost · days owned;
  - Retired: retirement date · time in service · final daily cost;
  - Wishlist: expected price (with the change since the last update) · heartbeat · days wished for.
- Progress bars wherever there is a ratio: the daily-cost goal (target ÷ current daily cost, turning green once reached), warranty (elapsed ÷ total), the current subscription period, and prepaid usage (orange once less than a fifth is left).
- Leaner sections: the basics keep only things like type, brand, purchase channel, plan and merchant; the cost section only appears when net cost differs from the purchase price; a subscription's expiry becomes a status block (covered until / last period ended / ended on a date) with this period's cost and dates and the auto-renew switch; the "Permanent · no expiry" placeholder for licences becomes "Licence term: perpetual".

**After retirement**

- Numbers stop moving: the daily cost of a retired asset stops on the retirement date (it used to fall the longer the asset stayed retired), and the product card and the home cards show the same figure. Active-only content such as the cost goal is put away.
- Physical: a sold item shows its sale price and retirement note; the daily-cost goal only appears while the asset is active.
- Subscriptions: the card shows the expiry date and labels it "Mid-period" (already paid for) or "Ended". Tap "Still on / Off" to update the auto-renew record; while it is still on, the card reminds you to cancel with the provider. The subscription history is kept, without the "Renew" entry.
- Prepaid: when a balance or uses remain, the card says how much is left and that it has been kept. The charge / consume / refund / adjust buttons are hidden after retirement; "Prepaid Ledger" stays available for late entries such as refunds, and the expiry date is shown without a countdown.
- "Reactivate" sits in the footer of a retired card. Confirm and the asset is active again, with the card refreshing in place. The entry in the home card's "•••" menu is unchanged.
- Fixed: retired subscriptions and licences still showed "Active" on the product card, and retired assets still showed countdown badges such as "N days left" on the home cards. Both now read "Retired".

**Matrix and list: every card in a row lines up**

- In each row of cards, the cover, name, tag line, price, divider and daily-cost line now sit at the same height. Cards with tags used to shift down, and the daily-cost line moved around whenever a Renew button or a cost goal was present.
- Layout: the type chip moves next to the cover; the expiry badge and the tags share one line under the name, and tags that do not fit fade out at the right edge; "Renew" and the cost goal move above the divider, so spare space collects in one place.
- The bottom of the home cards now uses the same label + value shape: Daily ¥X/day, Left ¥X, Left N uses (a count card's price per use follows as secondary text).
- List view in two columns (on a wide panel): cards in the same row now share one height, with the divider and the daily-cost line aligned at the bottom. A card with a Renew button used to be a dozen or so pixels taller than its neighbour.

**No extra icons inside cards**

- Product card: the warranty block loses its shield icon and its duplicated line, keeping "Warranty until date" and the status badge; the icons on the "Prepaid Ledger" button and the cost-goal reached note are gone as well.
- Home cards: the icons before the daily cost and the cost goal are removed.

This release only changes what is shown. Your data is untouched and there is nothing to do after upgrading.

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

> For the full changelog, see [CHANGELOG.md](./CHANGELOG.md).

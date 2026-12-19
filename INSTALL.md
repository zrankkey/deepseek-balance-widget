# DeepSeek balance widget · installation

Source: <https://github.com/zrankkey/deepseek-balance-widget> (or the share file `deepseek-balance-widget-1.4.1.zip`)  
Plugin: DeepSeek balance (`@local/deepseek-balance-widget`)

## Requirements

- **DeepSeek Harness Desktop**. Verified on **Windows, DSH Desktop 0.3.0-rc.2**; the manifest accepts the DSH `0.2.2-rc.5` and `0.3.0-rc.2` version lines. Other platforms and releases are untested.
- A signed-in **DeepSeek account** is recommended. Balance display and the observed-balance ledger need it; budgets and local spend statistics still work when it is signed out.
- No API key, Node.js, pnpm, or command line is needed.

## Install

1. **Get the source and extract it to a permanent folder** — do not select the zip itself in DSH:
   - **From GitHub**: open <https://github.com/zrankkey/deepseek-balance-widget> → **Code → Download ZIP** (or `git clone https://github.com/zrankkey/deepseek-balance-widget.git`) and extract it. GitHub's Download ZIP folder is usually `deepseek-balance-widget-main`.
   - **From the share file**: if you received `deepseek-balance-widget-1.4.1.zip`, extract it.

   For example, place it at:

   ```text
   C:\Users\<you>\Documents\deepseek-balance-widget-main
   ```

   The folder must directly contain `package.json`, `index.js`, `client.js`, and `cordis.patch.yml`. Do not rename, move, or delete the folder afterwards; DSH installs from this local directory.

2. Open DeepSeek Harness Desktop.
3. In the left sidebar click **Plugins** (插件).
4. Click **Add plugin** (添加插件).
5. Paste the **full local folder path** (for example `C:\Users\Alice\Documents\deepseek-balance-widget`) into the “package name or address” field. On Windows you can copy the path from Explorer; remove surrounding quotes.
6. Click **Install** and confirm. Wait for “Installed”.
7. If DSH asks for a restart, restart it; otherwise refresh the page (`Ctrl+R`).
8. Check the bottom of the sidebar beside Settings: a balance button (coin icon plus amount) should be there. In the collapsed rail it is an icon. Click it to open the panel.

If it does not appear: check **Plugins** for **DeepSeek balance** (`@local/deepseek-balance-widget`) and that it is enabled; refresh or restart; verify the path points to the folder containing `package.json`; update DSH if it reports an incompatible version.

> Security: plugins run with your user permissions. Only install code you trust.

## Using the panel

- **Per-turn cost**: when each reply finishes, a small **Turn cost ¥x.xxx** pill appears beside the turn’s bottom action row. It prices every step of that turn at the peak/off-peak rate in force when the request started and includes that turn’s compaction summaries. Auxiliary calls (auto review, title generation, web search) stay in the sidebar’s daily/session totals and are not attributed to the pill; hover it for the scope note. Historical turns are recalculated from their saved session usage as well.
- **Countdown** tab: limits for all conversations and the current conversation; `−` / `+` step the limit by ¥1; switch On/Off to enable/pause; Reset clears spent and restarts the task. Each budget has an **At limit** choice (default **Pause calls**):
  - **Remind** shows a dismissible notice at the top right when the limit is reached (also visible while the panel is closed) and marks the budget row “Limit reached (remind mode)”; it does **not** block calls, and later calls keep adding to the used amount.
  - **Pause calls** blocks the next DeepSeek call before it is sent (in-flight calls finish) until Reset or a raised limit.
  The history button lists finished tasks with spend, start/end and every on/off switch.
  A third row, **This conversation · per-turn limit**, limits each individual user turn for the current conversation. It has an On/Off switch, a CNY limit with −/+ buttons, the same Remind / Pause calls choice, Reset and a ⓘ explanation. A new user message (new turn) resets the bucket to 0 automatically. It counts only while this row is On; switching it Off stops accumulation (already counted value stays; Reset or a new turn clears it). It covers this turn’s main conversation-model calls and compaction summaries, excluding auto review, title generation and web search. In Pause calls mode an exhausted turn refuses its next DeepSeek call; Remind only shows a notice. Reset clears the current turn’s spent amount only, not the other countdowns.
- **Spending** tab: opens on **Today** by default; All / Last month / Last 10 days / Last 7 days / Last 3 days / Today totals and per-conversation spend. A visible reminder under the total notes that actual balance changes may lag — wait a moment after spending before comparing Actual with Calculated. Below the per-conversation list is a **Dates & chart** block, collapsed by default: click its heading to expand both the **last-30-days bar chart** and the calendar. The chart shows calculated spend (per-request cost plus recorded auxiliary calls for conversations with per-day data); today is highlighted, hovering/focusing a bar shows its date and amount in the chart heading, and clicking a bar selects that day in the calendar below it. The chart is fixed to the last 30 days regardless of the range chips and does not include manual actuals or balance observations. The calendar marks days with spend; clicking a day shows the date’s total, per-conversation spend, auxiliary-call breakdown, and Actual vs Calculated. In the date detail, enter the platform’s true daily amount in the **Actual:** field and press Enter/blur to save; `×` clears the manual value. A manual value takes precedence; the observed balance change is shown as a note when present. Long explanatory notes (countdown rules, statistics and chart scope, per-conversation note) are no longer printed inline: hover or focus the **ⓘ** beside each section heading (or hover the heading) to read them.
- **Balance timer** tab: two independent timers, **All conversations** and **This conversation**, each showing the start time and the amount accumulated from start to now. Toggle one On to start accumulating; Off pauses it and keeps the total; turning it On again resumes; Reset restarts from zero at the current time. While any timer is On, a draggable floating **Balance timer** bubble appears at the **top right** below the Windows title bar with larger type and one row per active timer (All / This chat). Drag is clamped below the caption and the bubble is marked no-drag, so grabbing it again near the top never drags the whole app window. Its × only hides the bubble while the timers keep running; use **Show floating timer** in this tab to bring it back (turning a timer on again also shows it). Timers use the same pricing and DeepSeek-call ledger as the countdown and never block calls: the All timer counts every session (including auxiliary calls), the This conversation timer counts that session only. Timer state lives in the same `budget.json` under `timers`; resetting a timer archives its previous run into the same `tasks/` folder with `kind: "timer"`, listed under **Timer history (N)** in this tab (the Countdown task history excludes timer records).

## Data and privacy

All data stays in the current user’s profile, under:

```text
~/.dsh/storages/balance-widget/
├─ budget.json          # countdowns, per-turn limit configs, balance timers, active tasks
├─ tasks/               # finished countdown records; reset timer records carry kind:"timer"
├─ daily-actual.json    # observed wallet-total decreases
├─ manual-actual.json   # manually entered platform daily actuals
└─ aux-usage.json       # auxiliary model-call usage
```

On Windows `~/.dsh` is `C:\Users\<you>\.dsh`. The shared zip contains **no personal history or budget data**. The plugin does not upload conversation content; balance comes from DSH’s signed-in account API, and all accounting runs locally.

## Update / uninstall

- Update: uninstall the old version from **Plugins**, unzip the new package, and add the new folder path. Data files are kept.
- Uninstall: **Plugins** → DeepSeek balance → Uninstall. Data under `~/.dsh/storages/balance-widget` is not deleted automatically.
- This plugin uses DSH-internal extension points (session projections, host Web routes, client services, and a `globalThis.fetch` observer for web search). Major DSH updates may require an updated plugin build.

## Known limits

- **Not an official bill.** It counts conversation model calls priced per request at the model and peak/off-peak tier at request start, plus auxiliary model calls that can be observed/recorded (compaction summaries, auto review, title generation, web search). Historical auxiliary calls that left no usage record cannot be reconstructed (compaction is backfilled from session events); usage from other devices/API keys, search/fetch/parsing/OCR per-request fees, and failed requests without usage are not included. The Platform usage page remains authoritative.
- **Observed balance** only starts when the plugin first runs and samples wallet changes every 15 seconds; it is not a full-day bill. Manual platform actuals are needed for older dates.
- Tested on Windows DSH Desktop 0.3.0-rc.2; other DSH versions and macOS/Linux are unverified.
- DSH’s experimental **auto review** makes hidden model calls for tool approvals; those calls are now counted, and disabling auto review reduces hidden spend.

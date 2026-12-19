/* DeepSeek balance & per-conversation spend widget: browser half. */
window.__ModuleLoader__.load({
  id: '@local/deepseek-balance-widget',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useLayoutEffect, useRef } = React

    const NS = 'balance.widget'
    const REFRESH_MS = 15000
    const BUDGET_REFRESH_MS = 5000

    /* Official DeepSeek API prices, CNY per 1M tokens (api-docs.deepseek.com pricing, 2026-12-14).
       deepseek-flash = DeepSeek-V4.1-Flash-1017, deepseek-v4-pro = DeepSeek-V4-Pro-0813.
       Peak: Beijing time Mon-Fri 09:00-12:00 and 14:00-18:00; everything else is off-peak.
       Statutory-holiday peak exceptions are not modelled. Update these numbers if prices change. */
    const PRICES = {
      flash: { miss: { peak: 2, off: 1 }, hit: { peak: 0.04, off: 0.02 }, out: { peak: 8, off: 4 } },
      pro: { miss: { peak: 9, off: 4.5 }, hit: { peak: 0.3, off: 0.15 }, out: { peak: 27, off: 13.5 } },
    }

    const en = {
      'widget.aria': 'DeepSeek balance',
      'widget.ariaAmount': 'DeepSeek balance: {amount}',
      'wallet.label': 'Balance',
      'wallet.title': 'DeepSeek balance',
      'wallet.loading': 'Loading…',
      'wallet.signedOut': 'Not signed in to a DeepSeek account',
      'wallet.signedOutHint': 'Sign in from Settings → Account.',
      'wallet.failed': 'Balance request failed',
      'wallet.error': 'Balance request failed: {message}',
      'wallet.refresh': 'Refresh',
      'wallet.refreshing': 'Refreshing…',
      'wallet.updated': 'Updated {time}',
      'wallet.recharge': 'Recharge balance',
      'wallet.bonus': 'Bonus balance',
      'wallet.hint': 'Click to view per-conversation spend',
      'usage.title': 'Spend by conversation',
      'usage.empty': 'No conversation spend yet',
      'usage.total': 'Estimated total (mixed)',
      'usage.totalExact': 'Total',
      'usage.tokens': '{tokens} tokens',
      'usage.subagent': 'Subagent',
      'usage.exact': 'per request',
      'usage.rowAria': 'Open {title}',
      'usage.estimate': '≈ {amount}',
      'usage.note': 'Rows marked “per request” sum each settled request priced at the peak/off-peak tier of the moment that request started, plus recorded auxiliary model calls (web search, auto review, titles; compaction is folded from session events). Other rows fall back to a per-conversation estimate. This is not a bill: Search/Fetch/OCR per-request fees and other devices on the same account are not included.',
      'usage.period.peak': 'peak',
      'usage.period.off': 'off-peak',
      'row.tooltip': '{period} · {tokens} tokens · ≈ {amount}',
      'row.exactTooltip': '{tokens} tokens · {amount}',
      'row.costExact': '{amount}',
      'row.cost': '≈ {amount}',
      'budget.title': 'Spend limits (countdown)',
      'budget.global': 'All conversations',
      'budget.session': 'This conversation',
      'budget.sessionName': 'This conversation · {title}',
      'budget.limit': 'Limit ¥',
      'budget.limitAria': '{title} limit in CNY',
      'budget.remaining': '{amount} left / {limit}',
      'budget.spent': 'Used {amount} while enabled',
      'budget.on': 'On',
      'budget.off': 'Off',
      'budget.reset': 'Reset',
      'budget.mode': 'At limit',
      'budget.mode.remind': 'Remind',
      'budget.mode.pause': 'Pause calls',
      'budget.mode.remindHint': 'Reaching the limit only shows a reminder; DeepSeek calls continue.',
      'budget.mode.pauseHint': 'Reaching the limit pauses further DeepSeek calls (in-flight calls finish).',
      'budget.modeAria': 'Behavior at the limit for {title}',
      'budget.exhausted': 'Limit reached — further DeepSeek calls are paused until you reset or raise the limit.',
      'budget.exhaustedRemind': 'Limit reached (remind mode) — calls are not paused; reset or raise the limit to start a new countdown.',
      'budget.reminderToast': 'Countdown reminder · {title}: reached the limit (used {spent} / limit {limit}). Calls are not paused in remind mode.',
      'budget.reminderDismiss': 'Dismiss',
      'budget.noSession': 'Open a conversation to set its limit.',
      'budget.note': 'Only DeepSeek calls made while enabled are counted. At the limit, Remind only shows a notice; Pause calls blocks the next DeepSeek call (in-flight calls finish). Switching off keeps the remaining amount; Reset restores the full limit.',
      'budget.loading': 'Loading limits…',
      'budget.error': 'Limits unavailable: {message}',
      'budget.decrease': 'Decrease by ¥1',
      'budget.increase': 'Increase by ¥1',
      'tabs.countdown': 'Countdown',
      'tabs.stats': 'Spending',
      'tabs.timer': 'Balance timer',
      'timer.title': 'Balance timer',
      'timer.note': 'Counts DeepSeek spend while a timer is running, using the same pricing and ledger as the countdown. A floating bubble shows active timers; its × only hides it while timers keep running. Turning a timer off pauses it and keeps the total; Reset restarts from zero at the current time. Timer state is stored in the same budget.json as the countdown.',
      'timer.global': 'All conversations',
      'timer.session': 'This conversation',
      'timer.loading': 'Loading timers…',
      'timer.notStarted': 'Not started',
      'timer.startedAt': 'Started {time}',
      'timer.pausedAt': 'Paused · started {time}',
      'timer.floatTitle': 'Balance timer',
      'timer.floatGlobal': 'All',
      'timer.floatSession': 'This chat',
      'timer.floatSince': 'since {time}',
      'timer.hideFloat': 'Hide floating timer',
      'timer.showFloat': 'Show floating timer',
      'timer.dragHint': 'Drag to move',
      'timer.noSession': 'Open a conversation to time it.',
      'timer.history': 'Timer history ({count})',
      'timer.hideHistory': 'Hide timer history',
      'timer.historyEmpty': 'No timer records yet (resetting a timer archives one)',
      'timer.historyReason.reset': 'Reset',
      'turnLimit.title': 'This conversation · per-turn limit',
      'turnLimit.limitAria': 'Per-turn limit for this conversation in CNY',
      'turnLimit.remaining': '{amount} left this turn / {limit}',
      'turnLimit.spent': 'Used {amount} this turn',
      'turnLimit.exhausted': 'This turn’s limit is reached — further DeepSeek calls in this turn are paused; send a new message to start a new turn.',
      'turnLimit.exhaustedRemind': 'This turn’s limit is reached (remind mode) — calls are not paused; the next turn starts fresh.',
      'turnLimit.tip': 'The per-turn limit resets to 0 for every new user message (turn). It counts this turn’s conversation-model calls and compaction summaries, excluding auxiliary calls such as auto review, title generation and web search. At the limit it follows the Remind / Pause calls choice.',
      'stats.title': 'Spend by period',
      'range.all': 'All',
      'range.30d': 'Last month',
      'range.10d': 'Last 10 days',
      'range.7d': 'Last 7 days',
      'range.3d': 'Last 3 days',
      'range.today': 'Today',
      'stats.estimate': '≈ {amount}',
      'stats.exact': '{amount}',
      'stats.note': 'Sums each request at the peak/off-peak tier of its start time, by local calendar day, including auxiliary model calls (web search, auto review, title generation, compaction) when recorded. Sessions without a per-request projection are not included; other devices and non-model fees are not included.',
      'stats.lagNote': 'Note: observed balance changes may lag behind actual charges — wait a moment after spending before comparing Actual with Calculated.',
      'chart.title': 'Last 30 days',
      'chart.hint': 'Click a bar for that day',
      'chart.hover': '{date}: {amount}',
      'chart.empty': 'No spend in the last 30 days',
      'chart.aria': 'Daily spend over the last 30 days',
      'chart.note': 'Per-request cost of conversations with per-day data plus recorded auxiliary calls; manual actuals and balance observations are not included.',
      'date.section': 'Dates & chart',
      'date.toggleHint': 'Click to expand or collapse the 30-day chart and calendar',
      'tasks.title': 'Task history',
      'tasks.spent': '{amount} / limit {limit}',
      'tasks.range': '{start} → {end}',
      'tasks.reason.reset': 'Reset',
      'tasks.reason.exhausted': 'Limit reached',
      'tasks.turnOn': 'On',
      'tasks.turnOff': 'Off',
      'tasks.savedTo': 'Saved in {path}',
      'tasks.history': 'Task history ({count})',
      'tasks.hideHistory': 'Hide history',
      'tasks.empty': 'No finished tasks yet',
      'stats.empty': 'No per-request spend in this period',
      'aux.title': 'Auxiliary calls',
      'aux.included': 'Includes auxiliary calls {amount}',
      'aux.webSearch': 'Web search',
      'aux.sessionTitle': 'Title generation',
      'aux.autoReview': 'Auto review',
      'aux.timelineReport': 'Timeline report',
      'aux.compaction': 'Compaction summary',
      'aux.other': 'Other auxiliary',
      'usage.auxUnattributed': 'Auxiliary calls (unattributed)',
      'usage.auxOnly': 'Auxiliary calls',
      'usage.auxIncluded': '+ auxiliary {amount}',
      'turn.label': 'Turn cost',
      'turn.tooltip': 'Priced per request at the model and peak/off-peak tier at request start, including compaction summaries; excludes auxiliary calls such as auto review, title generation and web search.',
      'cal.title': 'Calendar',
      'cal.prev': 'Previous month',
      'cal.next': 'Next month',
      'cal.weekdays': 'Mon,Tue,Wed,Thu,Fri,Sat,Sun',
      'day.actual': 'Actual (balance change)',
      'day.actualManual': 'Actual (platform/manual)',
      'day.observed': 'Observed balance change: {amount}',
      'day.calculated': 'Calculated (per request)',
      'day.none': 'No conversation spend on this date',
      'day.setActual': 'Actual:',
      'day.actualEditAria': 'Platform actual for {day}',
      'day.actualPlaceholder': 'platform actual',
      'day.actualHint': 'Enter the platform daily consumption; leave empty to fall back to observed balance change.',
      'day.clearActual': 'Clear manual actual',
    }

    const zh = {
      'widget.aria': 'DeepSeek 余额',
      'widget.ariaAmount': 'DeepSeek 余额：{amount}',
      'wallet.label': '余额',
      'wallet.title': 'DeepSeek 余额',
      'wallet.loading': '读取中…',
      'wallet.signedOut': '未登录 DeepSeek 账号',
      'wallet.signedOutHint': '请在 设置 → 账户 中登录。',
      'wallet.failed': '余额读取失败',
      'wallet.error': '余额读取失败：{message}',
      'wallet.refresh': '刷新',
      'wallet.refreshing': '刷新中…',
      'wallet.updated': '{time} 更新',
      'wallet.recharge': '充值余额',
      'wallet.bonus': '赠送余额',
      'wallet.hint': '点击查看各对话消耗',
      'usage.title': '各对话消耗',
      'usage.empty': '还没有对话消耗',
      'usage.total': '合计（含估算）',
      'usage.totalExact': '合计',
      'usage.tokens': '{tokens} tokens',
      'usage.subagent': '子代理',
      'usage.exact': '逐笔计价',
      'usage.rowAria': '打开 {title}',
      'usage.estimate': '≈ {amount}',
      'usage.note': '标“逐笔计价”的行，是把每条请求按它开始时刻的峰谷单价与所用模型累加得到，并加上已记录的辅助模型调用（联网搜索、自动审查、标题生成；压缩摘要从会话事件计入）；其余行回退为按会话估算。仍不是账单：搜索/抓取/OCR 等按次费用，以及同账号其它设备的消费。',
      'usage.period.peak': '高峰时段',
      'usage.period.off': '空闲时段',
      'row.tooltip': '{period} · {tokens} tokens · ≈ {amount}',
      'row.exactTooltip': '{tokens} tokens · {amount}',
      'row.costExact': '{amount}',
      'row.cost': '≈ {amount}',
      'budget.title': '额度倒计时',
      'budget.global': '所有对话',
      'budget.session': '当前对话',
      'budget.sessionName': '当前对话 · {title}',
      'budget.limit': '上限 ¥',
      'budget.limitAria': '{title} 上限（元）',
      'budget.remaining': '剩 {amount} / {limit}',
      'budget.spent': '已用 {amount}（启用期间）',
      'budget.on': '已开启',
      'budget.off': '已关闭',
      'budget.reset': '重置',
      'budget.mode': '到达上限时',
      'budget.mode.remind': '提醒',
      'budget.mode.pause': '直接暂停',
      'budget.mode.remindHint': '达到上限只弹出提醒，不拦截 DeepSeek 调用。',
      'budget.mode.pauseHint': '达到上限后暂停后续 DeepSeek 调用（进行中的请求仍会完成）。',
      'budget.modeAria': '{title} 达到上限时的行为',
      'budget.exhausted': '额度已用完——后续 DeepSeek 调用已暂停，请重置或调高上限。',
      'budget.exhaustedRemind': '已到上限（提醒模式）——不会暂停调用；重置或调高上限可开始新的倒计时。',
      'budget.reminderToast': '余额倒计时提醒 · {title}：已达到上限（已用 {spent} / 上限 {limit}）。提醒模式不会暂停调用。',
      'budget.reminderDismiss': '知道了',
      'budget.noSession': '打开一个对话后可设置单对话额度。',
      'budget.note': '只累计启用期间的 DeepSeek 调用。达到上限时：「提醒」只提示、不拦截；「直接暂停」会拦截下一次 DeepSeek 调用（进行中的不受影响）。关闭会暂停并保留剩余额度；重置恢复全额。',
      'budget.loading': '读取额度中…',
      'budget.error': '额度服务不可用：{message}',
      'budget.decrease': '减少 1 元',
      'budget.increase': '增加 1 元',
      'tabs.countdown': '余额倒计时',
      'tabs.stats': '消耗统计',
      'tabs.timer': '余额计时',
      'timer.title': '余额计时',
      'timer.note': '累计计时开启期间的 DeepSeek 消耗，计费口径与余额倒计时相同。浮窗显示正在进行的计时；点 × 只会隐藏浮窗，计时继续。关闭某项计时会暂停并保留已累计金额；重置会从当前时刻重新从 0 开始。计时状态与余额倒计时保存在同一份 budget.json。',
      'timer.global': '所有对话',
      'timer.session': '当前对话',
      'timer.loading': '读取计时中…',
      'timer.notStarted': '尚未开启',
      'timer.startedAt': '开始于 {time}',
      'timer.pausedAt': '已暂停 · 开始于 {time}',
      'timer.floatTitle': '余额计时',
      'timer.floatGlobal': '全体',
      'timer.floatSession': '本对话',
      'timer.floatSince': '从 {time} 开始',
      'timer.hideFloat': '隐藏浮窗',
      'timer.showFloat': '显示浮窗',
      'timer.dragHint': '拖动以移动',
      'timer.noSession': '打开一个对话后可开启本对话计时。',
      'timer.history': '计时记录（{count}）',
      'timer.hideHistory': '收起计时记录',
      'timer.historyEmpty': '还没有计时记录（重置计时会归档一条）',
      'timer.historyReason.reset': '已重置',
      'turnLimit.title': '当前对话 · 每轮上限',
      'turnLimit.limitAria': '当前对话每轮上限（元）',
      'turnLimit.remaining': '本轮剩 {amount} / {limit}',
      'turnLimit.spent': '本轮已用 {amount}',
      'turnLimit.exhausted': '本轮上限已用完——本轮后续 DeepSeek 调用已暂停；发送下一条消息会重新开始新一轮。',
      'turnLimit.exhaustedRemind': '本轮已达上限（提醒模式）——不会暂停调用；新的一轮会重新计算。',
      'turnLimit.tip': '每轮上限会在新的用户消息（新的一轮）自动从 0 重新计数；按本轮的主对话模型调用与压缩摘要计算，不含自动审查、标题生成、联网搜索等辅助调用。到达上限后按上方所选模式提醒或暂停。',
      'stats.title': '消耗统计（按时间段）',
      'range.all': '全部',
      'range.30d': '近一个月',
      'range.10d': '近10天',
      'range.7d': '近7天',
      'range.3d': '近三天',
      'range.today': '今天',
      'stats.estimate': '≈ {amount}',
      'stats.exact': '{amount}',
      'stats.note': '按每条请求开始时刻的峰谷价与模型逐笔累加，按本地日期归属；已尽力纳入辅助模型调用（联网搜索、自动审查、标题生成、压缩摘要）；还没有逐笔投影的旧会话不计入；不含其它设备与按次费用。',
      'stats.lagNote': '提醒：实际余额变化可能滞后；刚消费完请稍等片刻，再对比“真实”与“计算”。',
      'chart.title': '统计图 · 近30天',
      'chart.hint': '点柱查看该日',
      'chart.hover': '{date}：{amount}',
      'chart.empty': '近30天暂无消耗',
      'chart.aria': '近30天每日消耗统计图',
      'chart.note': '含逐笔日数据的对话的逐笔费用 + 已记录辅助调用（不含手动真实值与余额观测）。',
      'date.section': '日期与统计图',
      'date.toggleHint': '点击展开或收起近30天统计图与日历',
      'tasks.title': '任务记录',
      'tasks.spent': '消耗 {amount} / 上限 {limit}',
      'tasks.range': '{start} → {end}',
      'tasks.reason.reset': '已重置',
      'tasks.reason.exhausted': '已用完',
      'tasks.turnOn': '开',
      'tasks.turnOff': '关',
      'tasks.savedTo': '记录保存在 {path}',
      'tasks.history': '历史记录（{count}）',
      'tasks.hideHistory': '收起历史记录',
      'tasks.empty': '还没有结束的倒计时任务',
      'stats.empty': '该时间段没有可统计的逐笔消耗',
      'aux.title': '辅助调用',
      'aux.included': '含辅助调用 {amount}',
      'aux.webSearch': '联网搜索',
      'aux.sessionTitle': '标题生成',
      'aux.autoReview': '自动审查',
      'aux.timelineReport': '时间线报告',
      'aux.compaction': '压缩摘要',
      'aux.other': '其它辅助',
      'usage.auxUnattributed': '辅助调用（未归属对话）',
      'usage.auxOnly': '辅助调用',
      'usage.auxIncluded': '含辅助 {amount}',
      'turn.label': '本轮消耗',
      'turn.tooltip': '按每步模型请求开始时刻的峰谷价与模型逐笔计算，包含压缩摘要；不含自动审查、标题生成、联网搜索等辅助调用。',
      'cal.title': '日历',
      'cal.prev': '上个月',
      'cal.next': '下个月',
      'cal.weekdays': '一,二,三,四,五,六,日',
      'day.actual': '真实（余额变化）',
      'day.actualManual': '真实（平台/手动）',
      'day.observed': '余额观测：{amount}',
      'day.calculated': '计算（逐笔费用）',
      'day.none': '这一天没有对话消耗',
      'day.setActual': '真实：',
      'day.actualEditAria': '{day} 的平台真实消耗',
      'day.actualPlaceholder': '平台真实值',
      'day.actualHint': '输入平台当日真实消耗；留空则回退到余额变化观测',
      'day.clearActual': '清除手动真实值',
    }

    function isPeak(at) {
      const beijing = new Date(at + 8 * 3600 * 1000)
      const day = beijing.getUTCDay()
      if (day === 0 || day === 6) return false
      const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
      return (minutes >= 540 && minutes < 720) || (minutes >= 840 && minutes < 1080)
    }

    function priceTable(model) {
      return typeof model === 'string' && /pro/i.test(model) ? PRICES.pro : PRICES.flash
    }

    function tokensOf(summary) {
      const usage = summary === null || summary === undefined
        ? undefined
        : summary.projectionValues === undefined ? undefined : summary.projectionValues.tokenUsage
      if (usage === null || usage === undefined) return 0
      return (usage.uncachedInputTokens || 0) + (usage.outputTokens || 0)
        + (usage.cacheReadTokens || 0) + (usage.cacheWriteTokens || 0)
    }

    function modelOf(summary) {
      const selection = summary === null || summary === undefined
        ? undefined
        : summary.projectionValues === undefined ? undefined : summary.projectionValues.modelSelection
      if (selection === null || selection === undefined) return ''
      const used = selection.lastUsed || selection.next
      return used && typeof used.model === 'string' ? used.model : ''
    }

    function estimateCost(summary, at) {
      const usage = summary === null || summary === undefined
        ? undefined
        : summary.projectionValues === undefined ? undefined : summary.projectionValues.tokenUsage
      if (usage === null || usage === undefined) return null
      const prices = priceTable(modelOf(summary))
      const tier = isPeak(at) ? 'peak' : 'off'
      const miss = prices.miss[tier]
      const hit = prices.hit[tier]
      const out = prices.out[tier]
      return ((usage.uncachedInputTokens || 0) * miss
        + (usage.cacheReadTokens || 0) * hit
        + (usage.cacheWriteTokens || 0) * miss
        + (usage.outputTokens || 0) * out) / 1e6
    }

    function formatAmount(value, symbol) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—'
      if (value === 0) return symbol + '0'
      if (Math.abs(value) < 0.01) return symbol + value.toFixed(4)
      if (Math.abs(value) < 1) return symbol + value.toFixed(3)
      return symbol + value.toFixed(2)
    }

    function formatMoney(value) {
      return formatAmount(value, '¥')
    }

    function formatManualMoney(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—'
      return '¥' + Number(value).toFixed(2)
    }

    function formatTokens(value) {
      const n = Number(value || 0)
      return Number.isFinite(n) ? n.toLocaleString('en-US') : '0'
    }

    function addCommas(value) {
      const parts = value.split('.')
      return Number(parts[0]).toLocaleString('en-US') + (parts.length > 1 ? '.' + parts[1] : '')
    }

    /* Mirrors the Settings → Account balance rules: two decimals rounded down,
       `<¥0.01` for positive sub-cent amounts, and `-¥0.01` for negative ones. */
    function formatBalance(amount, symbol) {
      const value = Number(amount)
      if (!Number.isFinite(value)) return symbol + String(amount)
      if (value === 0) return symbol + '0.00'
      if (value < 0) return '-' + symbol + (value > -0.01 ? '0.01' : addCommas(Math.abs(value).toFixed(2)))
      if (value < 0.01) return '<' + symbol + '0.01'
      return symbol + addCommas((Math.floor(value * 100 + 1e-7) / 100).toFixed(2))
    }

    function walletSymbol(currency) {
      return currency === 'USD' ? '$' : currency === 'CNY' ? '¥' : String(currency) + ' '
    }

    function walletText(wallets) {
      if (!Array.isArray(wallets) || wallets.length === 0) return '—'
      return wallets.map((wallet) => formatBalance(wallet.balance, walletSymbol(wallet.currency))).join(' / ')
    }

    function totalWalletText(wallets, bonusWallets) {
      const totals = new Map()
      for (const wallet of [...(wallets || []), ...(bonusWallets || [])]) {
        const currency = String(wallet.currency || 'CNY')
        const value = Number(wallet.balance)
        if (!Number.isFinite(value)) continue
        totals.set(currency, (totals.get(currency) || 0) + value)
      }
      if (totals.size === 0) return '—'
      return [...totals.entries()]
        .map(([currency, value]) => formatBalance(String(value), walletSymbol(currency)))
        .join(' / ')
    }

    /* Price a whole conversation at the tier in force when it last ran: a session
       concentrates its usage around its own activity, while the page clock does not. */
    function sessionTime(summary, fallback) {
      const values = summary === null || summary === undefined ? undefined : summary.projectionValues
      const metadata = values === undefined ? undefined : values.sessionListMetadata
      const lastPrompt = metadata === undefined ? undefined : metadata.lastPromptAt
      if (typeof lastPrompt === 'number' && Number.isFinite(lastPrompt)) return lastPrompt
      if (summary !== null && summary !== undefined && typeof summary.updatedAt === 'number' && Number.isFinite(summary.updatedAt)) {
        return summary.updatedAt
      }
      return fallback
    }

    /* Host-computed per-request cost carried by the `exactUsageCost` projection. */
    function exactCostOf(summary) {
      if (summary === null || summary === undefined) return null
      const values = summary.projectionValues
      if (values === undefined || values === null) return null
      const value = values.exactUsageCost
      if (value === null || value === undefined || typeof value !== 'object') return null
      if (typeof value.cost !== 'number' || !Number.isFinite(value.cost)) return null
      const tokens = typeof value.tokens === 'number' && Number.isFinite(value.tokens) ? value.tokens : tokensOf(summary)
      const days = value.days !== null && value.days !== undefined && typeof value.days === 'object' ? value.days : null
      return { cost: value.cost, tokens, days }
    }

    function localDayKey(date) {
      const pad = (value) => String(value).padStart(2, '0')
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    }

    /* Prefer the live summary; a session fetched on demand can fill a missing projection. */
    function exactWithOverlay(summary, overlayEntry) {
      const base = exactCostOf(summary)
      if (base !== null && base.days !== null && base.days !== undefined) return base
      if (overlayEntry !== null && overlayEntry !== undefined && typeof overlayEntry === 'object'
        && typeof overlayEntry.cost === 'number' && Number.isFinite(overlayEntry.cost)) {
        const tokens = typeof overlayEntry.tokens === 'number' && Number.isFinite(overlayEntry.tokens)
          ? overlayEntry.tokens
          : (base !== null ? base.tokens : 0)
        const days = overlayEntry.days !== null && overlayEntry.days !== undefined && typeof overlayEntry.days === 'object'
          ? overlayEntry.days
          : (base !== null ? base.days : null)
        return { cost: overlayEntry.cost, tokens, days }
      }
      return base
    }

    function rangeDayKeys(range) {
      const count = range === 'today' ? 1 : range === '3d' ? 3 : range === '7d' ? 7 : range === '10d' ? 10 : range === '30d' ? 30 : 0
      const keys = []
      const now = new Date()
      for (let index = 0; index < count; index++) {
        keys.push(localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - index)))
      }
      return keys
    }

    function dailyTotalsOf(state, overlay) {
      const totals = {}
      if (state === null || state === undefined || !Array.isArray(state.ids)) return totals
      for (const id of state.ids) {
        const summary = state.byId[id]
        const exact = exactWithOverlay(summary, overlay !== null && overlay !== undefined ? overlay[id] : undefined)
        if (exact === null || exact.days === null || exact.days === undefined) continue
        for (const [day, amount] of Object.entries(exact.days)) {
          if (typeof amount === 'number' && Number.isFinite(amount)) totals[day] = (totals[day] || 0) + amount
        }
      }
      return totals
    }

    function actualTextForDay(actualDays, dayKey) {
      const entry = actualDays !== null && actualDays !== undefined ? actualDays[dayKey] : undefined
      if (entry === null || entry === undefined || typeof entry !== 'object') return null
      const parts = []
      for (const [currency, amount] of Object.entries(entry)) {
        if (typeof amount !== 'number' || !Number.isFinite(amount)) continue
        parts.push(formatAmount(amount, walletSymbol(currency)))
      }
      return parts.length === 0 ? null : parts.join(' / ')
    }

    function auxEntryOf(auxDays, day) {
      const entry = auxDays !== null && auxDays !== undefined ? auxDays[day] : undefined
      return entry !== null && entry !== undefined && typeof entry === 'object' ? entry : null
    }

    function auxCostOf(auxDays, day) {
      const entry = auxEntryOf(auxDays, day)
      return entry !== null && typeof entry.cost === 'number' && Number.isFinite(entry.cost) ? entry.cost : 0
    }

    function auxSessionCostOf(auxDays, day, sessionId) {
      const entry = auxEntryOf(auxDays, day)
      const sessions = entry !== null && entry.sessions !== null && entry.sessions !== undefined ? entry.sessions : undefined
      const value = sessions !== undefined && sessions !== null ? sessions[sessionId] : undefined
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }

    function auxRangeSessions(auxDays, keys, all) {
      const sessions = {}
      const entries = all
        ? Object.values(auxDays !== null && auxDays !== undefined && typeof auxDays === 'object' ? auxDays : {})
        : (keys !== null && keys !== undefined ? keys.map((key) => auxEntryOf(auxDays, key)).filter((entry) => entry !== null) : [])
      for (const entry of entries) {
        if (entry.sessions === null || entry.sessions === undefined || typeof entry.sessions !== 'object') continue
        for (const [sessionId, amount] of Object.entries(entry.sessions)) {
          if (typeof amount === 'number' && Number.isFinite(amount)) sessions[sessionId] = (sessions[sessionId] || 0) + amount
        }
      }
      return sessions
    }

    function auxPurposeLabel(t, purpose) {
      if (purpose === 'web-search') return t('aux.webSearch')
      if (purpose === 'session-title') return t('aux.sessionTitle')
      if (purpose === 'auto-review') return t('aux.autoReview')
      if (purpose === 'timeline-report') return t('aux.timelineReport')
      if (purpose === 'compaction') return t('aux.compaction')
      if (purpose === 'other') return t('aux.other')
      return String(purpose)
    }

    function auxPurposeText(t, entry) {
      const purposes = entry !== null && entry.purposes !== null && entry.purposes !== undefined && typeof entry.purposes === 'object'
        ? entry.purposes : {}
      const parts = []
      for (const [purpose, amount] of Object.entries(purposes)) {
        if (typeof amount !== 'number' || !Number.isFinite(amount) || !(amount > 0)) continue
        parts.push({ purpose, amount })
      }
      parts.sort((left, right) => right.amount - left.amount)
      return parts.map((part) => auxPurposeLabel(t, part.purpose) + ' ' + formatMoney(part.amount)).join(' · ')
    }

    function formatMoment(ms) {
      const date = new Date(ms)
      const pad = (value) => String(value).padStart(2, '0')
      return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    function listSessions(state, at, overlay) {
      if (state === null || state === undefined || !Array.isArray(state.ids)) return []
      const rows = []
      for (const id of state.ids) {
        const summary = state.byId[id]
        if (summary === null || summary === undefined) continue
        if (summary.blank) continue
        const exact = exactWithOverlay(summary, overlay !== null && overlay !== undefined ? overlay[id] : undefined)
        const tokens = exact === null ? tokensOf(summary) : exact.tokens
        if (!(tokens > 0) && (exact === null || !(exact.cost > 0))) continue
        const sessionAt = sessionTime(summary, at)
        const cost = exact === null ? estimateCost(summary, sessionAt) : exact.cost
        rows.push({
          id: summary.id,
          title: summary.displayTitle || summary.title || summary.id,
          tokens,
          cost: cost === null ? 0 : cost,
          exact: exact !== null,
          days: exact === null ? null : exact.days,
          subagent: summary.origin === 'subagent',
          tier: exact === null ? (isPeak(sessionAt) ? 'peak' : 'off') : null,
        })
      }
      rows.sort((left, right) => right.cost - left.cost || right.tokens - left.tokens)
      return rows
    }

    const CSS = `
.dsh-bw-layer { position: relative; display: flex; align-items: center; height: 42px; flex: 1 1 0; min-width: 0; }
.dsh-bw-layer[data-rail="true"] { width: 36px; height: 36px; flex: none; justify-content: center; }
.dsh-bw-button { display: flex; align-items: center; gap: 8px; width: calc(100% + 4px); height: 42px; margin: 0 -2px; padding: 0 10px 0 8px; border: none; border-radius: 12px; background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 14px; cursor: pointer; overflow: hidden; text-align: left; }
@media (hover: hover) { .dsh-bw-button:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-bw-layer[data-rail="true"] .dsh-bw-button { justify-content: center; width: 36px; height: 36px; margin: 0; padding: 0; border-radius: 50%; }
.dsh-bw-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-bw-amount { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 18px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-bw-panel { position: fixed; isolation: isolate; z-index: 30; display: flex; flex-direction: column; width: 420px; max-width: calc(100vw - 24px); max-height: 60vh; overflow: hidden; border: 0; border-radius: 12px; box-shadow: var(--dsw-elevation-prominent); background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-2)); backdrop-filter: var(--dsw-menu-backdrop-filter); color: var(--dsw-alias-label-primary); font-family: inherit; }
.dsh-bw-head { flex: none; display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 10px 12px; box-sizing: border-box; }
.dsh-bw-title { flex: 1; min-width: 0; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dsh-bw-iconbtn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 8px; border: none; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 12px; cursor: pointer; }
@media (hover: hover) { .dsh-bw-iconbtn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }
.dsh-bw-body { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 12px; }
.dsh-bw-note { margin: 4px 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.dsh-bw-lagNote { color: var(--dsw-alias-label-secondary); }
.dsh-bw-error { color: var(--dsw-alias-state-error-primary); }
.dsh-bw-wallets { display: flex; flex-direction: column; gap: 6px; margin: 0 0 12px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 12px; }
.dsh-bw-wallet { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: 13px; line-height: 20px; }
.dsh-bw-walletName { color: var(--dsw-alias-label-secondary); }
.dsh-bw-walletValue { color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh-bw-group { margin: 12px 0 6px; font-size: 11px; font-weight: 500; line-height: 16px; color: var(--dsw-alias-label-caption); text-transform: uppercase; letter-spacing: 0.04em; }
.dsh-bw-rows { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.dsh-bw-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: none; border-radius: 8px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; }
@media (hover: hover) { .dsh-bw-row:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-bw-rowMain { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsh-bw-rowTitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-primary); }
.dsh-bw-rowMeta { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dsh-bw-rowCost { flex: none; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-bw-total { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 8px 0 0; padding: 8px 8px 0; border-top: 0.5px solid var(--dsw-alias-border-l4); font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.dsh-bw-budget { display: flex; flex-direction: column; gap: 6px; margin: 0 0 8px; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 12px; }
.dsh-bw-budgetHead { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsh-bw-budgetTitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-primary); }
.dsh-bw-toggle { flex: none; height: 24px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 12px; background: transparent; color: var(--dsw-alias-label-tertiary); font-family: inherit; font-size: 11px; line-height: 16px; cursor: pointer; }
.dsh-bw-toggle[aria-checked="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.dsh-bw-budgetLine { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-bw-budgetName { flex: none; white-space: nowrap; }
.dsh-bw-limitInput { width: 64px; height: 24px; padding: 0 6px; box-sizing: border-box; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; font-variant-numeric: tabular-nums; }
.dsh-bw-budgetRemain { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary); white-space: nowrap; }
.dsh-bw-bar { height: 4px; border-radius: 2px; background: var(--dsw-alias-border-l4); overflow: hidden; }
.dsh-bw-barFill { height: 100%; border-radius: 2px; background: var(--dsw-alias-brand-primary); }
.dsh-bw-barFillFull { background: var(--dsw-alias-state-error-primary); }
.dsh-bw-budgetMeta { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dsh-bw-tabs { display: flex; gap: 4px; margin: 2px 0 10px; border-bottom: 0.5px solid var(--dsw-alias-border-l4); }
.dsh-bw-tab { flex: 1; height: 32px; padding: 0 8px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 13px; cursor: pointer; }
.dsh-bw-tab[aria-selected="true"] { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.dsh-bw-step { display: inline-flex; align-items: center; gap: 4px; }
.dsh-bw-stepBtn { width: 24px; height: 24px; padding: 0; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 14px; line-height: 1; cursor: pointer; }
@media (hover: hover) { .dsh-bw-stepBtn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }
.dsh-bw-calHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 4px; }
.dsh-bw-calMonth { font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh-bw-calGrid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; margin: 0 0 8px; }
.dsh-bw-calWd { padding: 2px 0; text-align: center; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-caption); }
.dsh-bw-calCell { height: 28px; padding: 0; border: 0.5px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; cursor: pointer; }
.dsh-bw-calCell[data-empty="true"] { color: var(--dsw-alias-label-tertiary); }
.dsh-bw-calCell[data-blank="true"] { visibility: hidden; cursor: default; }
.dsh-bw-calCell[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); font-weight: 500; }
@media (hover: hover) { .dsh-bw-calCell:not([data-blank="true"]):hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-bw-actualEdit { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 2px 0 6px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.dsh-bw-dayCompare { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 2px 0 6px; font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-bw-dayCompare span { color: var(--dsw-alias-label-primary); }
.dsh-bw-dayCompare span:first-child { color: var(--dsw-alias-label-secondary); }
.dsh-bw-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
.dsh-bw-chip { height: 24px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 12px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 11px; line-height: 16px; cursor: pointer; white-space: nowrap; }
.dsh-bw-chip[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.dsh-bw-statsAmount { margin: 0 0 2px; font-size: 18px; line-height: 24px; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh-bw-task { display: flex; flex-direction: column; gap: 2px; padding: 6px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l4); }
.dsh-bw-task:last-child { border-bottom: none; }
.dsh-bw-taskHead { display: flex; align-items: baseline; gap: 8px; }
.dsh-bw-taskTitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); }
.dsh-bw-taskCost { flex: none; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsh-bw-taskMeta { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.dsh-bw-budgetModes { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.dsh-bw-budgetModeChips { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.dsh-bw-budgetModeChip { height: 22px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 11px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 11px; line-height: 16px; cursor: pointer; white-space: nowrap; }
.dsh-bw-budgetModeChip[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
@media (hover: hover) { .dsh-bw-budgetModeChip:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-bw-chartSection { margin: 10px 0 2px; }
.dsh-bw-chartHead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.dsh-bw-chartHead .dsh-bw-group { flex: none; margin: 12px 0 6px; }
.dsh-bw-chartHint { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dsh-bw-chartPlot { display: flex; align-items: flex-start; gap: 6px; }
.dsh-bw-chartY { flex: none; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; width: 38px; height: 86px; font-size: 10px; line-height: 12px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dsh-bw-chartMain { flex: 1; min-width: 0; }
.dsh-bw-chartBars { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); align-items: stretch; gap: 2px; height: 86px; padding: 0 1px; box-sizing: border-box; }
.dsh-bw-chartBar { display: flex; align-items: flex-end; height: 100%; min-width: 0; padding: 0; border: none; border-radius: 3px; background: transparent; font-family: inherit; cursor: pointer; }
@media (hover: hover) { .dsh-bw-chartBar:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-bw-chartBar:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-bw-chartBarFill { display: block; width: 100%; border-radius: 2px 2px 0 0; background: var(--dsw-alias-brand-primary); opacity: 0.55; }
.dsh-bw-chartBar[data-today="true"] .dsh-bw-chartBarFill,
.dsh-bw-chartBar[aria-pressed="true"] .dsh-bw-chartBarFill { opacity: 1; }
.dsh-bw-chartAxis { display: flex; justify-content: space-between; gap: 4px; margin: 3px 0 0 44px; font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dsh-bw-reminder { position: fixed; top: 16px; right: 16px; z-index: 60; display: flex; align-items: flex-start; gap: 8px; width: min(360px, calc(100vw - 24px)); box-sizing: border-box; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-brand-primary); border-radius: 12px; background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-2)); box-shadow: var(--dsw-elevation-prominent); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px; }
.dsh-bw-reminderText { flex: 1; min-width: 0; }
.dsh-bw-help { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 14px; height: 14px; margin-left: 4px; border-radius: 50%; color: var(--dsw-alias-label-caption); font-size: 12px; line-height: 14px; font-weight: 400; letter-spacing: 0; text-transform: none; cursor: help; vertical-align: -2px; }
.dsh-bw-help:hover, .dsh-bw-help:focus-visible { color: var(--dsw-alias-label-primary); }
.dsh-bw-fold { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; margin: 12px 0 6px; padding: 0; border: none; background: transparent; font-family: inherit; font-size: 11px; line-height: 16px; font-weight: 500; letter-spacing: 0.04em; color: var(--dsw-alias-label-caption); text-transform: uppercase; cursor: pointer; }
@media (hover: hover) { .dsh-bw-fold:hover { color: var(--dsw-alias-label-primary); } }
.dsh-bw-foldChevron { flex: none; font-size: 12px; line-height: 16px; letter-spacing: 0; }
.dsh-bw-dateBody[hidden] { display: none; }
.dsh-bw-timerAmount { margin: 2px 0 4px; font-size: 22px; line-height: 28px; font-weight: 500; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh-bw-timerFloat { position: fixed; z-index: 80; min-width: 200px; max-width: 300px; box-sizing: border-box; padding: 10px 12px 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 14px; background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-2)); box-shadow: var(--dsw-elevation-prominent); backdrop-filter: var(--dsw-menu-backdrop-filter); color: var(--dsw-alias-label-primary); font-family: inherit; user-select: none; }
.dsh-bw-timerFloat, .dsh-bw-timerFloat * { -webkit-app-region: no-drag; }
.dsh-bw-timerFloatHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 5px; cursor: grab; touch-action: none; }
.dsh-bw-timerFloatTitle { font-size: 13px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dsh-bw-timerFloatClose { height: 24px; padding: 0 6px; margin-right: -4px; font-size: 16px; line-height: 20px; cursor: pointer; }
.dsh-bw-timerFloatRow { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; padding: 3px 0; }
.dsh-bw-timerFloatLabel { font-size: 14px; line-height: 20px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsh-bw-timerFloatAmount { font-size: 19px; line-height: 24px; font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsh-bw-timerFloatSince { margin-top: 5px; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
`

    /* A small hover/focus target for explanatory text that would otherwise stay expanded. */
    function HelpMark(props) {
      return h('span', {
        className: 'dsh-bw-help',
        role: 'note',
        tabIndex: 0,
        'aria-label': props.text,
        title: props.text,
      }, 'ⓘ')
    }

    function CoinIcon(props) {
      const size = props.size
      return h('svg', {
        width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true',
        style: { flex: 'none', display: 'block' },
      },
      h('circle', { cx: 18, cy: 18, r: 10, fill: 'url(#dsh-bw-coin)' }),
      h('path', { d: 'M13.6 12.8L18 18.4L22.4 12.8', stroke: '#FFFFFF', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M18 18.4V25', stroke: '#FFFFFF', strokeWidth: 2, strokeLinecap: 'round' }),
      h('path', { d: 'M14.6 19.4H21.4', stroke: '#FFFFFF', strokeWidth: 2, strokeLinecap: 'round' }),
      h('path', { d: 'M14.6 22.2H21.4', stroke: '#FFFFFF', strokeWidth: 2, strokeLinecap: 'round' }),
      h('defs', null, h('linearGradient', { id: 'dsh-bw-coin', x1: '11', y1: '9', x2: '25', y2: '27', gradientUnits: 'userSpaceOnUse' },
        h('stop', { stopColor: '#41E1AC' }),
        h('stop', { offset: '1', stopColor: '#3650DE' }))))
    }

    function LimitInput(props) {
      const { t, value, onCommit, label } = props
      const [draft, setDraft] = useState(String(value))
      const focused = useRef(false)
      useEffect(() => {
        if (!focused.current) setDraft(String(value))
      }, [value])
      const commit = () => {
        focused.current = false
        const parsed = Number(draft)
        if (Number.isFinite(parsed) && parsed >= 0) {
          const rounded = Math.round(parsed * 100) / 100
          if (rounded !== value && typeof onCommit === 'function') onCommit(rounded)
          else setDraft(String(value))
        } else {
          setDraft(String(value))
        }
      }
      const step = (delta) => {
        const next = Math.max(0, Math.round((Number(value) + delta) * 100) / 100)
        if (next !== value && typeof onCommit === 'function') onCommit(next)
      }
      return h('span', { className: 'dsh-bw-step' },
        h('button', {
          type: 'button',
          className: 'dsh-bw-stepBtn',
          'aria-label': t ? t('budget.decrease') : '-1',
          title: t ? t('budget.decrease') : '-1',
          onClick: () => step(-1),
        }, '−'),
        h('input', {
          type: 'number', min: '0', step: '1', value: draft,
          className: 'dsh-bw-limitInput',
          'aria-label': label,
          onFocus: () => { focused.current = true },
          onBlur: commit,
          onChange: (event) => setDraft(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Enter' && event.currentTarget !== null && event.currentTarget !== undefined) event.currentTarget.blur()
          },
        }),
        h('button', {
          type: 'button',
          className: 'dsh-bw-stepBtn',
          'aria-label': t ? t('budget.increase') : '+1',
          title: t ? t('budget.increase') : '+1',
          onClick: () => step(1),
        }, '+'))
    }

    /* Manual daily platform actual, editable per selected date; empty clears the override. */
    function ActualInput(props) {
      const { t, day, value, onCommit } = props
      const [draft, setDraft] = useState(value === null || value === undefined ? '' : String(value))
      const focused = useRef(false)
      useEffect(() => {
        if (!focused.current) setDraft(value === null || value === undefined ? '' : String(value))
      }, [value])
      const commit = () => {
        focused.current = false
        const text = draft.trim()
        if (text === '') {
          if (value !== null && value !== undefined && typeof onCommit === 'function') onCommit(null)
          return
        }
        const parsed = Number(text)
        if (!Number.isFinite(parsed) || parsed < 0) {
          setDraft(value === null || value === undefined ? '' : String(value))
          return
        }
        const rounded = Math.round(parsed * 100) / 100
        if (rounded !== value && typeof onCommit === 'function') onCommit(rounded)
      }
      return h('span', { className: 'dsh-bw-step', title: t('day.actualHint') },
        h('input', {
          type: 'number', min: '0', step: '0.01', value: draft,
          className: 'dsh-bw-limitInput',
          'aria-label': t('day.actualEditAria', { day }),
          placeholder: t('day.actualPlaceholder'),
          onFocus: () => { focused.current = true },
          onBlur: commit,
          onChange: (event) => setDraft(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Enter' && event.currentTarget !== null && event.currentTarget !== undefined) event.currentTarget.blur()
          },
        }),
        value !== null && value !== undefined
          ? h('button', {
              type: 'button',
              className: 'dsh-bw-stepBtn',
              'aria-label': t('day.clearActual'),
              title: t('day.clearActual'),
              onClick: () => {
                focused.current = false
                setDraft('')
                if (typeof onCommit === 'function') onCommit(null)
              },
            }, '×')
          : null)
    }

    function BudgetRow(props) {
      const { t, title, entry, onToggle, onLimit, onMode, onReset, inputLabel, kind, hint } = props
      if (entry === null || entry === undefined) return null
      const remaining = Math.max(0, entry.limitCny - entry.spentCny)
      const ratio = entry.limitCny > 0 ? Math.min(1, Math.max(0, entry.spentCny / entry.limitCny)) : 1
      const exhausted = entry.enabled && entry.spentCny >= entry.limitCny
      const mode = entry.mode === 'remind' ? 'remind' : 'pause'
      const isTurn = kind === 'turn'
      const remainingKey = isTurn ? 'turnLimit.remaining' : 'budget.remaining'
      const spentKey = isTurn ? 'turnLimit.spent' : 'budget.spent'
      const exhaustedKey = isTurn
        ? (mode === 'remind' ? 'turnLimit.exhaustedRemind' : 'turnLimit.exhausted')
        : (mode === 'remind' ? 'budget.exhaustedRemind' : 'budget.exhausted')
      return h('div', { className: 'dsh-bw-budget' },
        h('div', { className: 'dsh-bw-budgetHead' },
          h('span', { className: 'dsh-bw-budgetTitle', title }, title),
          hint !== undefined && hint !== null ? h(HelpMark, { text: hint }) : null,
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': entry.enabled ? 'true' : 'false',
            className: 'dsh-bw-toggle',
            onClick: onToggle,
          }, t(entry.enabled ? 'budget.on' : 'budget.off')),
          h('button', { type: 'button', className: 'dsh-bw-iconbtn', onClick: onReset }, t('budget.reset'))),
        h('div', { className: 'dsh-bw-budgetLine' },
          h('span', { className: 'dsh-bw-budgetName' }, t('budget.limit')),
          h(LimitInput, { t, value: entry.limitCny, onCommit: onLimit, label: inputLabel }),
          h('span', { className: 'dsh-bw-budgetRemain' },
            t(remainingKey, { amount: formatMoney(remaining), limit: formatMoney(entry.limitCny) }))),
        h('div', { className: 'dsh-bw-budgetModes' },
          h('span', { className: 'dsh-bw-budgetName' }, t('budget.mode')),
          h('div', { className: 'dsh-bw-budgetModeChips', role: 'group', 'aria-label': t('budget.modeAria', { title }) },
            h('button', {
              type: 'button',
              className: 'dsh-bw-budgetModeChip',
              'aria-pressed': mode === 'remind' ? 'true' : 'false',
              title: t('budget.mode.remindHint'),
              onClick: () => { if (typeof onMode === 'function') onMode('remind') },
            }, t('budget.mode.remind')),
            h('button', {
              type: 'button',
              className: 'dsh-bw-budgetModeChip',
              'aria-pressed': mode === 'pause' ? 'true' : 'false',
              title: t('budget.mode.pauseHint'),
              onClick: () => { if (typeof onMode === 'function') onMode('pause') },
            }, t('budget.mode.pause')))),
        h('div', { className: 'dsh-bw-bar' },
          h('div', {
            className: exhausted ? 'dsh-bw-barFill dsh-bw-barFillFull' : 'dsh-bw-barFill',
            style: { width: (ratio * 100).toFixed(1) + '%' },
          })),
        h('div', { className: 'dsh-bw-budgetMeta' }, t(spentKey, { amount: formatMoney(entry.spentCny) })),
        exhausted
          ? h('p', { className: 'dsh-bw-note dsh-bw-error' }, t(exhaustedKey))
          : null)
    }

    function TimerRow(props) {
      const { t, title, entry, onToggle, onReset } = props
      if (entry === null || entry === undefined) return null
      const started = typeof entry.startedAt === 'number' && Number.isFinite(entry.startedAt) ? entry.startedAt : null
      return h('div', { className: 'dsh-bw-budget dsh-bw-timer' },
        h('div', { className: 'dsh-bw-budgetHead' },
          h('span', { className: 'dsh-bw-budgetTitle', title }, title),
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': entry.enabled ? 'true' : 'false',
            className: 'dsh-bw-toggle',
            onClick: onToggle,
          }, t(entry.enabled ? 'budget.on' : 'budget.off')),
          h('button', { type: 'button', className: 'dsh-bw-iconbtn', onClick: onReset }, t('budget.reset'))),
        h('div', { className: 'dsh-bw-timerAmount' }, formatMoney(entry.spentCny)),
        h('div', { className: 'dsh-bw-budgetMeta' }, started === null
          ? t('timer.notStarted')
          : t(entry.enabled ? 'timer.startedAt' : 'timer.pausedAt', { time: formatMoment(started) })))
    }

    function BalanceWidget(props) {
      const { wide, t, useSessions, useBalance, useBudget, useDays, refresh, refreshBudget, updateBudget, ensureUsageDays, openSession, updateActual } = props
      const balance = useBalance((snapshot) => snapshot)
      const budget = useBudget((snapshot) => snapshot)
      const sessionsState = useSessions((state) => state)
      const daysOverlay = typeof useDays === 'function' ? useDays((state) => state || {}) : {}
      const [open, setOpen] = useState(false)
      const [range, setRange] = useState('today')
      const [tab, setTab] = useState('countdown')
      const [showHistory, setShowHistory] = useState(false)
      const [calMonth, setCalMonth] = useState(() => {
        const now = new Date()
        return { year: now.getFullYear(), month: now.getMonth() }
      })
      const todayKey = localDayKey(new Date())
      const [selectedDay, setSelectedDay] = useState(todayKey)
      const [anchor, setAnchor] = useState(undefined)
      const [chartHover, setChartHover] = useState(null)
      const [dismissedReminders, setDismissedReminders] = useState([])
      const [showDates, setShowDates] = useState(false)
      const [timerFloatHidden, setTimerFloatHidden] = useState(false)
      const [timerFloatPos, setTimerFloatPos] = useState(null)
      const [showTimerHistory, setShowTimerHistory] = useState(false)
      const rootRef = useRef(null)
      const timerDragRef = useRef(null)
      const buttonRef = useRef(null)
      const panelRef = useRef(null)
      const balanceRef = useRef(balance)
      balanceRef.current = balance
      const wasOpen = useRef(false)
      const tokenSum = sessionsState !== null && sessionsState !== undefined && Array.isArray(sessionsState.ids)
        ? sessionsState.ids.reduce((sum, id) => sum + tokensOf(sessionsState.byId[id]), 0)
        : 0
      const lastTokenSum = useRef(-1)
      const currentSession = sessionsState !== null && sessionsState !== undefined
        && sessionsState.byId !== null && sessionsState.byId !== undefined
        ? Object.values(sessionsState.byId).find((item) => item !== null && item !== undefined
          && item.retainedBy !== undefined && (item.retainedBy.mainView || 0) > 0)
        : undefined
      const currentId = currentSession !== undefined && currentSession !== null ? currentSession.id : ''
      const currentIdRef = useRef(currentId)
      currentIdRef.current = currentId

      /* A settled model response raises the token total; refresh the balance once right after. */
      useEffect(() => {
        if (lastTokenSum.current !== -1 && tokenSum !== lastTokenSum.current) refresh()
        lastTokenSum.current = tokenSum
      }, [tokenSum, refresh])

      useEffect(() => {
        refresh()
        const timer = setInterval(() => {
          if (balanceRef.current.status !== 'signed-out') refresh()
        }, REFRESH_MS)
        const onFocus = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
          refresh()
        }
        window.addEventListener('focus', onFocus)
        document.addEventListener('visibilitychange', onFocus)
        return () => {
          clearInterval(timer)
          window.removeEventListener('focus', onFocus)
          document.removeEventListener('visibilitychange', onFocus)
        }
      }, [refresh])

      useEffect(() => {
        if (typeof refreshBudget !== 'function') return undefined
        refreshBudget(currentId)
        const timer = setInterval(() => { refreshBudget(currentIdRef.current) }, BUDGET_REFRESH_MS)
        return () => { clearInterval(timer) }
      }, [refreshBudget, currentId])

      useEffect(() => {
        if (open && typeof refreshBudget === 'function') refreshBudget(currentIdRef.current)
      }, [open, refreshBudget])

      /* Cold sessions may only carry a cached projection. Ask the Host for each
         session's current projection once so old conversations join the stats. */
      useEffect(() => {
        if (typeof ensureUsageDays !== 'function' || sessionsState === null || sessionsState === undefined
          || !Array.isArray(sessionsState.ids)) return
        for (const id of sessionsState.ids) {
          const summary = sessionsState.byId[id]
          const values = summary !== null && summary !== undefined ? summary.projectionValues : undefined
          const value = values !== null && values !== undefined ? values.exactUsageCost : undefined
          const hasDays = value !== null && value !== undefined && value.days !== null && value.days !== undefined
            && typeof value.days === 'object'
          const overlay = daysOverlay !== null && daysOverlay !== undefined ? daysOverlay[id] : undefined
          const hasOverlayDays = overlay !== null && overlay !== undefined && overlay.days !== null
            && overlay.days !== undefined && typeof overlay.days === 'object'
          if (hasDays || hasOverlayDays) continue
          ensureUsageDays(id)
        }
      }, [ensureUsageDays, sessionsState, daysOverlay])

      useLayoutEffect(() => {
        if (!open) return undefined
        const place = () => {
          const el = rootRef.current
          if (el === null || el === undefined) return
          const rect = el.getBoundingClientRect()
          const panelWidth = Math.min(420, window.innerWidth - 24)
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - panelWidth - 8))
          setAnchor({ left, bottom: Math.max(8, window.innerHeight - rect.top + 8) })
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [open])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          if (rootRef.current !== null && rootRef.current !== undefined && !rootRef.current.contains(event.target)) setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      /* Move focus into the panel on open and return it to the chip on close. */
      useEffect(() => {
        if (open) {
          const panel = panelRef.current
          if (panel !== null && panel !== undefined) panel.focus()
        } else if (wasOpen.current) {
          const button = buttonRef.current
          if (button !== null && button !== undefined) button.focus()
        }
        wasOpen.current = open
      }, [open])

      const headline = balance.status === 'ready'
        ? totalWalletText(balance.wallets, balance.bonusWallets)
        : balance.status === 'loading' ? '…' : '—'
      const chipLabel = balance.status === 'ready'
        ? t('widget.ariaAmount', { amount: headline })
        : t('widget.aria')
      const bonusWallets = (balance.bonusWallets || []).filter((wallet) => Number(wallet.balance) > 0)

      let body
      if (balance.status === 'ready') {
        body = h('div', { className: 'dsh-bw-wallets' },
          h('div', { className: 'dsh-bw-wallet' },
            h('span', { className: 'dsh-bw-walletName' }, t('wallet.recharge')),
            h('span', { className: 'dsh-bw-walletValue' }, walletText(balance.wallets))),
          bonusWallets.length > 0
            ? h('div', { className: 'dsh-bw-wallet' },
                h('span', { className: 'dsh-bw-walletName' }, t('wallet.bonus')),
                h('span', { className: 'dsh-bw-walletValue' }, walletText(bonusWallets)))
            : null)
      } else if (balance.status === 'signed-out') {
        body = h('div', null,
          h('p', { className: 'dsh-bw-note' }, t('wallet.signedOut')),
          h('p', { className: 'dsh-bw-note' }, t('wallet.signedOutHint')))
      } else if (balance.status === 'failed' || balance.status === 'error') {
        body = h('p', { className: 'dsh-bw-note dsh-bw-error' },
          t('wallet.error', { message: balance.message || t('wallet.failed') }))
      } else {
        body = h('p', { className: 'dsh-bw-note' }, t('wallet.loading'))
      }

      const budgetReady = budget !== null && budget !== undefined && budget.status === 'ready'
      const globalBudget = budgetReady ? budget.global : null
      const sessionBudget = budgetReady && currentId !== '' && budget.sessionId === currentId ? budget.session : null
      const turnLimitBudget = budgetReady && currentId !== '' && budget.sessionId === currentId
        && budget.turnLimit !== null && budget.turnLimit !== undefined && typeof budget.turnLimit === 'object'
        ? budget.turnLimit
        : null
      const timerState = budgetReady && budget.timers !== null && budget.timers !== undefined && typeof budget.timers === 'object'
        ? budget.timers
        : null
      const timerGlobal = timerState !== null && timerState.global !== null && timerState.global !== undefined
        && typeof timerState.global === 'object' ? timerState.global : null
      const timerSession = timerState !== null && currentId !== '' && budget.sessionId === currentId
        && timerState.session !== null && timerState.session !== undefined && typeof timerState.session === 'object'
        ? timerState.session
        : null
      const sessionTitle = currentSession !== undefined && currentSession !== null
        ? (currentSession.displayTitle || currentSession.title || currentId)
        : t('budget.session')
      const sessionLabel = t('budget.sessionName', { title: sessionTitle })
      const reminderEntries = []
      const pushReminder = (entry, scope, sid) => {
        if (entry === null || entry === undefined || entry.enabled !== true || entry.mode !== 'remind') return
        const exhausted = entry.exhausted === true
          || (typeof entry.spentCny === 'number' && typeof entry.limitCny === 'number' && entry.spentCny >= entry.limitCny)
        if (!exhausted) return
        const stamp = entry.reachedAt === null || entry.reachedAt === undefined ? 0 : entry.reachedAt
        reminderEntries.push({
          key: scope + ':' + (sid || '') + ':' + String(stamp) + ':' + String(entry.limitCny),
          title: scope === 'global' ? t('budget.global') : sessionLabel,
          spentCny: Number(entry.spentCny) || 0,
          limitCny: Number(entry.limitCny) || 0,
        })
      }
      if (budgetReady) {
        pushReminder(globalBudget, 'global', '')
        pushReminder(sessionBudget, 'session', currentId)
        if (turnLimitBudget !== null && turnLimitBudget.enabled === true && turnLimitBudget.mode === 'remind') {
          const exhaustedTurn = turnLimitBudget.exhausted === true
            || (typeof turnLimitBudget.spentCny === 'number' && typeof turnLimitBudget.limitCny === 'number'
              && turnLimitBudget.spentCny >= turnLimitBudget.limitCny)
          if (exhaustedTurn) {
            const turnNumber = turnLimitBudget.turn === null || turnLimitBudget.turn === undefined ? 0 : turnLimitBudget.turn
            const turnStamp = turnLimitBudget.reachedAt === null || turnLimitBudget.reachedAt === undefined ? 0 : turnLimitBudget.reachedAt
            reminderEntries.push({
              key: 'turn:' + currentId + ':' + String(turnNumber) + ':' + String(turnStamp) + ':' + String(turnLimitBudget.limitCny),
              title: t('turnLimit.title'),
              spentCny: Number(turnLimitBudget.spentCny) || 0,
              limitCny: Number(turnLimitBudget.limitCny) || 0,
            })
          }
        }
      }
      const activeReminder = reminderEntries.find((item) => !dismissedReminders.includes(item.key)) || null
      const budgetContent = []
      if (globalBudget === null) {
        budgetContent.push(h('p', { className: 'dsh-bw-note' }, budget !== null && budget !== undefined && budget.status === 'error'
          ? t('budget.error', { message: budget.error || '' })
          : t('budget.loading')))
      } else {
        budgetContent.push(h(BudgetRow, {
          t, title: t('budget.global'), entry: globalBudget,
          inputLabel: t('budget.limitAria', { title: t('budget.global') }),
          onToggle: () => { void updateBudget({ scope: 'global', enabled: !globalBudget.enabled }) },
          onLimit: (limitCny) => { void updateBudget({ scope: 'global', limitCny }) },
          onMode: (mode) => { void updateBudget({ scope: 'global', mode }) },
          onReset: () => { void updateBudget({ scope: 'global', reset: true }) },
        }))
        if (currentId === '') {
          budgetContent.push(h('p', { className: 'dsh-bw-note' }, t('budget.noSession')))
        } else {
          if (sessionBudget === null) {
            budgetContent.push(h('p', { className: 'dsh-bw-note' }, t('budget.loading')))
          } else {
            budgetContent.push(h(BudgetRow, {
              t, title: sessionLabel, entry: sessionBudget,
              inputLabel: t('budget.limitAria', { title: sessionLabel }),
              onToggle: () => { void updateBudget({ scope: 'session', sessionId: currentId, enabled: !sessionBudget.enabled }) },
              onLimit: (limitCny) => { void updateBudget({ scope: 'session', sessionId: currentId, limitCny }) },
              onMode: (mode) => { void updateBudget({ scope: 'session', sessionId: currentId, mode }) },
              onReset: () => { void updateBudget({ scope: 'session', sessionId: currentId, reset: true }) },
            }))
          }
          if (turnLimitBudget !== null) {
            budgetContent.push(h(BudgetRow, {
              t, title: t('turnLimit.title'), entry: turnLimitBudget, kind: 'turn', hint: t('turnLimit.tip'),
              inputLabel: t('turnLimit.limitAria'),
              onToggle: () => { void updateBudget({ scope: 'turnLimit', sessionId: currentId, enabled: !turnLimitBudget.enabled }) },
              onLimit: (limitCny) => { void updateBudget({ scope: 'turnLimit', sessionId: currentId, limitCny }) },
              onMode: (mode) => { void updateBudget({ scope: 'turnLimit', sessionId: currentId, mode }) },
              onReset: () => { void updateBudget({ scope: 'turnLimit', sessionId: currentId, reset: true }) },
            }))
          }
        }
      }
      const budgetSection = h('div', null,
        h('h3', { className: 'dsh-bw-group', title: t('budget.note') }, t('budget.title'), h(HelpMark, { text: t('budget.note') })),
        ...budgetContent)

      const at = Date.now()
      const rows = listSessions(sessionsState, at, daysOverlay)
      const computedDays = dailyTotalsOf(sessionsState, daysOverlay)
      const auxDays = budget !== null && budget !== undefined && budget.auxDays !== null
        && budget.auxDays !== undefined && typeof budget.auxDays === 'object'
        ? budget.auxDays
        : {}
      const manualActualDays = budget !== null && budget !== undefined && budget.manualActualDays !== null
        && budget.manualActualDays !== undefined && typeof budget.manualActualDays === 'object'
        ? budget.manualActualDays
        : {}
      const rangeKeys = range === 'all' ? null : rangeDayKeys(range)
      const auxRangeTotal = range === 'all'
        ? Object.values(auxDays).reduce((sum, entry) => sum
          + (entry !== null && entry !== undefined && typeof entry.cost === 'number' && Number.isFinite(entry.cost) ? entry.cost : 0), 0)
        : rangeKeys.reduce((sum, key) => sum + auxCostOf(auxDays, key), 0)
      const auxRangeBySession = auxRangeSessions(auxDays, rangeKeys, range === 'all')
      const baseRows = rows
        .filter((row) => range === 'all' || (row.exact && row.days !== null && row.days !== undefined))
        .map((row) => {
          if (range === 'all') return { ...row, rangeCost: row.cost, rangeExact: row.exact }
          let amount = 0
          for (const key of rangeKeys) amount += Number(row.days[key]) || 0
          return { ...row, rangeCost: amount, rangeExact: true }
        })
        .filter((row) => range === 'all' || row.rangeCost > 0)
      const rangeRows = []
      const rangeMatched = new Set()
      for (const row of baseRows) {
        const auxCost = auxRangeBySession[row.id] || 0
        rangeMatched.add(row.id)
        rangeRows.push({ ...row, auxCost, rangeCost: row.rangeCost + auxCost })
      }
      for (const [sessionId, auxCost] of Object.entries(auxRangeBySession)) {
        if (rangeMatched.has(sessionId) || !(auxCost > 0)) continue
        const summary = sessionsState !== null && sessionsState !== undefined
          && sessionsState.byId !== null && sessionsState.byId !== undefined
          ? sessionsState.byId[sessionId]
          : undefined
        rangeRows.push({
          id: sessionId,
          title: summary !== null && summary !== undefined ? (summary.displayTitle || summary.title || sessionId) : sessionId,
          tokens: 0,
          cost: 0,
          exact: true,
          days: null,
          subagent: summary !== null && summary !== undefined && summary.origin === 'subagent',
          tier: null,
          rangeCost: auxCost,
          rangeExact: true,
          auxCost,
          auxOnly: true,
        })
      }
      const auxAttributed = Object.values(auxRangeBySession).reduce((sum, value) => sum + value, 0)
      const auxUnattributed = auxRangeTotal - auxAttributed
      if (auxUnattributed > 1e-9) {
        rangeRows.push({
          id: '__aux_unattributed',
          title: t('usage.auxUnattributed'),
          tokens: 0,
          cost: 0,
          exact: true,
          days: null,
          subagent: false,
          tier: null,
          rangeCost: auxUnattributed,
          rangeExact: true,
          auxCost: auxUnattributed,
          auxOnly: true,
          auxUnattributed: true,
        })
      }
      rangeRows.sort((left, right) => right.rangeCost - left.rangeCost || right.tokens - left.tokens)
      const rangeTotal = rangeRows.reduce((sum, row) => sum + row.rangeCost, 0)
      const rangeAllExact = rangeRows.length > 0 && rangeRows.every((row) => row.rangeExact)
      const rangeApprox = range === 'all' ? !rangeAllExact : false
      const RANGES = ['all', '30d', '10d', '7d', '3d', 'today']
      const statsSection = h('div', null,
        h('h3', { className: 'dsh-bw-group', title: t('stats.note') }, t('stats.title'), h(HelpMark, { text: t('stats.note') })),
        h('div', { className: 'dsh-bw-chips', role: 'group', 'aria-label': t('stats.title') },
          RANGES.map((key) => h('button', {
            key,
            type: 'button',
            className: 'dsh-bw-chip',
            'aria-pressed': range === key ? 'true' : 'false',
            onClick: () => setRange(key),
          }, t('range.' + key)))),
        h('div', { className: 'dsh-bw-statsAmount' },
          rangeApprox
            ? t('stats.estimate', { amount: formatMoney(rangeTotal) })
            : t('stats.exact', { amount: formatMoney(rangeTotal) })),
        h('p', { className: 'dsh-bw-note dsh-bw-lagNote', role: 'note' }, t('stats.lagNote')))

      /* The 30-day bar chart from the whale widget's overview, rebuilt on the same daily totals
         as the calendar. It is always the last 30 calendar days, independent of the range chips. */
      const chartDays = rangeDayKeys('30d').reverse().map((key) => ({
        key,
        total: (computedDays[key] || 0) + auxCostOf(auxDays, key),
      }))
      const chartMax = chartDays.reduce((max, day) => Math.max(max, day.total), 0)
      const chartHoverDay = chartHover === null || chartHover === undefined
        ? null
        : chartDays.find((day) => day.key === chartHover) || null
      const chartSection = h('div', { className: 'dsh-bw-chartSection' },
        h('div', { className: 'dsh-bw-chartHead' },
          h('h3', { className: 'dsh-bw-group', title: t('chart.note') }, t('chart.title'), h(HelpMark, { text: t('chart.note') })),
          h('span', { className: 'dsh-bw-chartHint', 'aria-live': 'polite' },
            chartHoverDay === null
              ? (chartMax > 0 ? t('chart.hint') : '')
              : t('chart.hover', { date: chartHoverDay.key, amount: formatMoney(chartHoverDay.total) }))),
        chartMax > 0
          ? h('div', null,
              h('div', { className: 'dsh-bw-chartPlot', role: 'group', 'aria-label': t('chart.aria') },
                h('div', { className: 'dsh-bw-chartY', 'aria-hidden': 'true' },
                  h('span', null, formatMoney(chartMax)),
                  h('span', null, formatMoney(chartMax / 2)),
                  h('span', null, '¥0')),
                h('div', { className: 'dsh-bw-chartMain' },
                  h('div', { className: 'dsh-bw-chartBars' },
                    chartDays.map((day) => {
                      const height = day.total > 0 ? Math.max(2, (day.total / chartMax) * 100) : 3.5
                      return h('button', {
                        key: day.key,
                        type: 'button',
                        className: 'dsh-bw-chartBar',
                        'data-today': day.key === todayKey ? 'true' : undefined,
                        'aria-pressed': selectedDay === day.key ? 'true' : 'false',
                        'aria-label': t('chart.hover', { date: day.key, amount: formatMoney(day.total) }),
                        title: t('chart.hover', { date: day.key, amount: formatMoney(day.total) }),
                        onMouseEnter: () => setChartHover(day.key),
                        onMouseLeave: () => setChartHover((current) => (current === day.key ? null : current)),
                        onFocus: () => setChartHover(day.key),
                        onBlur: () => setChartHover((current) => (current === day.key ? null : current)),
                        onClick: () => {
                          setSelectedDay(day.key)
                          setCalMonth({ year: Number(day.key.slice(0, 4)), month: Number(day.key.slice(5, 7)) - 1 })
                        },
                      }, h('span', { className: 'dsh-bw-chartBarFill', style: { height: height.toFixed(1) + '%' } }))
                    })),
                  h('div', { className: 'dsh-bw-chartAxis', 'aria-hidden': 'true' },
                    h('span', null, chartDays[0].key.slice(5)),
                    h('span', null, chartDays[14].key.slice(5)),
                    h('span', null, chartDays[29].key.slice(5))))))
          : h('p', { className: 'dsh-bw-note' }, t('chart.empty')))

      const recentTasks = budget !== null && budget !== undefined && Array.isArray(budget.recentTasks)
        ? budget.recentTasks
        : []
      const taskLabel = (task) => {
        if (task.scope === 'global') return t('budget.global')
        const summary = sessionsState !== null && sessionsState !== undefined
          && sessionsState.byId !== null && sessionsState.byId !== undefined
          ? sessionsState.byId[task.sessionId]
          : undefined
        const title = summary !== undefined && summary !== null
          ? (summary.displayTitle || summary.title || task.sessionId)
          : (task.sessionId || t('budget.session'))
        return t('budget.sessionName', { title })
      }
      const tasksSection = recentTasks.length === 0
        ? null
        : h('div', null,
            h('h3', { className: 'dsh-bw-group' }, t('tasks.title')),
            h('ul', { className: 'dsh-bw-rows' }, recentTasks.map((task, index) => {
              const segments = Array.isArray(task.segments) ? task.segments : []
              return h('li', { key: task.id || ('task-' + index), className: 'dsh-bw-task' },
                h('div', { className: 'dsh-bw-taskHead' },
                  h('span', { className: 'dsh-bw-taskTitle' }, taskLabel(task)),
                  h('span', { className: 'dsh-bw-taskCost' }, t('tasks.spent', {
                    amount: formatMoney(Number(task.spentCny) || 0),
                    limit: formatMoney(Number(task.limitCny) || 0),
                  }))),
                h('div', { className: 'dsh-bw-taskMeta' }, t('tasks.range', {
                  start: formatMoment(task.startedAt),
                  end: formatMoment(task.endedAt),
                }) + ' · ' + t('tasks.reason.' + (task.endReason === 'exhausted' ? 'exhausted' : 'reset'))),
                segments.length === 0
                  ? null
                  : h('div', { className: 'dsh-bw-taskMeta' }, segments.map((segment) => (segment.state === 'on' ? t('tasks.turnOn') : t('tasks.turnOff')) + ' ' + formatMoment(segment.at)).join(' → ')))
            })),
            budget !== null && budget !== undefined && typeof budget.tasksDir === 'string' && budget.tasksDir !== ''
              ? h('p', { className: 'dsh-bw-note' }, t('tasks.savedTo', { path: budget.tasksDir }))
              : null)
      const historySection = showHistory
        ? (recentTasks.length > 0
            ? tasksSection
            : h('p', { className: 'dsh-bw-note' }, t('tasks.empty')))
        : null
      const historyToggle = h('div', { style: { margin: '2px 0 6px' } },
        h('button', {
          type: 'button',
          className: 'dsh-bw-iconbtn',
          'aria-expanded': showHistory ? 'true' : 'false',
          onClick: () => setShowHistory((value) => !value),
        }, showHistory ? t('tasks.hideHistory') : t('tasks.history', { count: recentTasks.length })))

      const usageSection = h('div', null,
        h('h3', { className: 'dsh-bw-group', title: t('usage.note') }, t('usage.title'), h(HelpMark, { text: t('usage.note') })),
        rangeRows.length === 0
          ? h('p', { className: 'dsh-bw-note' }, t(range === 'all' ? 'usage.empty' : 'stats.empty'))
          : h('ul', { className: 'dsh-bw-rows' }, rangeRows.map((row) =>
              h('li', { key: row.id },
                h('button', {
                  type: 'button',
                  className: 'dsh-bw-row',
                  title: t('usage.rowAria', { title: row.title }),
                  onClick: () => {
                    setOpen(false)
                    if (!row.auxUnattributed && typeof openSession === 'function') openSession(row.id)
                  },
                },
                h('span', { className: 'dsh-bw-rowMain' },
                  h('span', { className: 'dsh-bw-rowTitle' }, row.title),
                  h('span', { className: 'dsh-bw-rowMeta' },
                    (row.auxOnly
                      ? t('usage.auxOnly')
                      : (range === 'all' ? t('usage.tokens', { tokens: formatTokens(row.tokens) }) + ' · ' : '')
                        + (row.rangeExact
                          ? t('usage.exact')
                          : t(row.tier === 'peak' ? 'usage.period.peak' : 'usage.period.off')))
                    + (!row.auxOnly && row.auxCost > 0 ? ' · ' + t('usage.auxIncluded', { amount: formatMoney(row.auxCost) }) : '')
                    + (row.subagent ? ' · ' + t('usage.subagent') : ''))),
                h('span', { className: 'dsh-bw-rowCost' }, row.rangeExact
                  ? t('row.costExact', { amount: formatMoney(row.rangeCost) })
                  : t('usage.estimate', { amount: formatMoney(row.rangeCost) })))))),
        rangeRows.length > 0
          ? h('div', { className: 'dsh-bw-total' },
              h('span', null, t(rangeAllExact ? 'usage.totalExact' : 'usage.total')),
              h('span', null, rangeAllExact
                ? t('row.costExact', { amount: formatMoney(rangeTotal) })
                : t('usage.estimate', { amount: formatMoney(rangeTotal) })))
          : null,
        auxRangeTotal > 0
          ? h('p', { className: 'dsh-bw-note' }, t('aux.included', { amount: formatMoney(auxRangeTotal) }))
          : null)

      /* Calendar: days with spend are normal-coloured, days without are muted. */
      const budgetActualDays = budget !== null && budget !== undefined && budget.actualDays !== null
        && budget.actualDays !== undefined && typeof budget.actualDays === 'object'
        ? budget.actualDays
        : {}
      const auxSelectedEntry = auxEntryOf(auxDays, selectedDay)
      const auxSelectedTotal = auxCostOf(auxDays, selectedDay)
      const auxSelectedBySession = auxRangeSessions(auxDays, [selectedDay], false)
      const dayRows = []
      const dayMatched = new Set()
      for (const row of rows) {
        if (!row.exact || row.days === null || row.days === undefined) continue
        const baseCost = Number(row.days[selectedDay]) || 0
        const auxCost = auxSelectedBySession[row.id] || 0
        if (!(baseCost > 0) && !(auxCost > 0)) continue
        dayMatched.add(row.id)
        dayRows.push({ ...row, dayCost: baseCost + auxCost, auxCost, auxOnly: !(baseCost > 0) })
      }
      for (const [sessionId, auxCost] of Object.entries(auxSelectedBySession)) {
        if (dayMatched.has(sessionId) || !(auxCost > 0)) continue
        const summary = sessionsState !== null && sessionsState !== undefined
          && sessionsState.byId !== null && sessionsState.byId !== undefined
          ? sessionsState.byId[sessionId]
          : undefined
        dayRows.push({
          id: sessionId,
          title: summary !== null && summary !== undefined ? (summary.displayTitle || summary.title || sessionId) : sessionId,
          tokens: 0,
          cost: 0,
          exact: true,
          days: null,
          subagent: summary !== null && summary !== undefined && summary.origin === 'subagent',
          tier: null,
          dayCost: auxCost,
          auxCost,
          auxOnly: true,
        })
      }
      const dayAuxAttributed = Object.values(auxSelectedBySession).reduce((sum, value) => sum + value, 0)
      const dayAuxUnattributed = auxSelectedTotal - dayAuxAttributed
      if (dayAuxUnattributed > 1e-9) {
        dayRows.push({
          id: '__aux_unattributed',
          title: t('usage.auxUnattributed'),
          tokens: 0,
          cost: 0,
          exact: true,
          days: null,
          subagent: false,
          tier: null,
          dayCost: dayAuxUnattributed,
          auxCost: dayAuxUnattributed,
          auxOnly: true,
          auxUnattributed: true,
        })
      }
      dayRows.sort((left, right) => right.dayCost - left.dayCost)
      const dayTotal = dayRows.reduce((sum, row) => sum + row.dayCost, 0)
      const observedText = actualTextForDay(budgetActualDays, selectedDay)
      const manualActual = typeof manualActualDays[selectedDay] === 'number' && Number.isFinite(manualActualDays[selectedDay])
        ? manualActualDays[selectedDay]
        : null
      const actualLabel = manualActual === null ? t('day.actual') : t('day.actualManual')
      const actualText = manualActual === null ? observedText : formatManualMoney(manualActual)
      const auxBreakdown = auxPurposeText(t, auxSelectedEntry)
      const dayDetail = h('div', null,
        h('div', { className: 'dsh-bw-calMonth' }, selectedDay),
        h('div', { className: 'dsh-bw-dayCompare' },
          h('span', null, actualLabel + ' ' + (actualText === null ? '—' : actualText)),
          h('span', null, t('day.calculated') + ' ' + formatMoney(dayTotal))),
        manualActual !== null && observedText !== null
          ? h('p', { className: 'dsh-bw-note' }, t('day.observed', { amount: observedText }))
          : null,
        h('div', { className: 'dsh-bw-actualEdit' },
          h('span', null, t('day.setActual')),
          h(ActualInput, {
            key: selectedDay,
            t,
            day: selectedDay,
            value: manualActual,
            onCommit: (amount) => {
              if (typeof updateActual === 'function') void updateActual(selectedDay, amount)
            },
          })),
        auxSelectedTotal > 0
          ? h('p', { className: 'dsh-bw-note' }, t('aux.included', { amount: formatMoney(auxSelectedTotal) })
            + (auxBreakdown === '' ? '' : ' · ' + auxBreakdown))
          : null,
        dayRows.length === 0
          ? h('p', { className: 'dsh-bw-note' }, t('day.none'))
          : h('ul', { className: 'dsh-bw-rows' }, dayRows.map((row) =>
              h('li', { key: row.id },
                h('button', {
                  type: 'button',
                  className: 'dsh-bw-row',
                  title: t('usage.rowAria', { title: row.title }),
                  onClick: () => {
                    setOpen(false)
                    if (!row.auxUnattributed && typeof openSession === 'function') openSession(row.id)
                  },
                },
                h('span', { className: 'dsh-bw-rowMain' },
                  h('span', { className: 'dsh-bw-rowTitle' }, row.title),
                  h('span', { className: 'dsh-bw-rowMeta' },
                    (row.auxOnly ? t('usage.auxOnly') : t('usage.exact'))
                    + (!row.auxOnly && row.auxCost > 0 ? ' · ' + t('usage.auxIncluded', { amount: formatMoney(row.auxCost) }) : '')
                    + (row.subagent ? ' · ' + t('usage.subagent') : ''))),
                h('span', { className: 'dsh-bw-rowCost' }, t('row.costExact', { amount: formatMoney(row.dayCost) })))))))

      const weekdayLabels = t('cal.weekdays').split(',')
      const monthStart = new Date(calMonth.year, calMonth.month, 1)
      const offset = (monthStart.getDay() + 6) % 7
      const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate()
      const monthLabel = calMonth.year + '-' + String(calMonth.month + 1).padStart(2, '0')
      const calCells = []
      for (let index = 0; index < offset; index++) {
        calCells.push(h('span', { key: 'blank-' + index, className: 'dsh-bw-calCell', 'data-blank': 'true', 'aria-hidden': 'true' }))
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const key = localDayKey(new Date(calMonth.year, calMonth.month, day))
        const actualEntry = budgetActualDays[key]
        const actualHasSpend = actualEntry !== null && actualEntry !== undefined && typeof actualEntry === 'object'
          && Object.values(actualEntry).some((value) => typeof value === 'number' && value > 0)
        const manualHasSpend = typeof manualActualDays[key] === 'number' && manualActualDays[key] > 0
        const hasSpend = (computedDays[key] || 0) > 0 || auxCostOf(auxDays, key) > 0 || actualHasSpend || manualHasSpend
        calCells.push(h('button', {
          key,
          type: 'button',
          className: 'dsh-bw-calCell',
          'data-day': key,
          'data-empty': hasSpend ? 'false' : 'true',
          'aria-pressed': selectedDay === key ? 'true' : 'false',
          'aria-label': key,
          onClick: () => setSelectedDay(key),
        }, String(day)))
      }
      const calendarSection = h('div', null,
        h('h3', { className: 'dsh-bw-group' }, t('cal.title')),
        h('div', { className: 'dsh-bw-calHead' },
          h('button', {
            type: 'button', className: 'dsh-bw-iconbtn',
            'aria-label': t('cal.prev'), title: t('cal.prev'),
            onClick: () => setCalMonth((value) => {
              const date = new Date(value.year, value.month - 1, 1)
              return { year: date.getFullYear(), month: date.getMonth() }
            }),
          }, '‹'),
          h('span', { className: 'dsh-bw-calMonth' }, monthLabel),
          h('button', {
            type: 'button', className: 'dsh-bw-iconbtn',
            'aria-label': t('cal.next'), title: t('cal.next'),
            onClick: () => setCalMonth((value) => {
              const date = new Date(value.year, value.month + 1, 1)
              return { year: date.getFullYear(), month: date.getMonth() }
            }),
          }, '›')),
        h('div', { className: 'dsh-bw-calGrid', role: 'grid' },
          weekdayLabels.map((label, index) => h('span', { key: 'wd-' + index, className: 'dsh-bw-calWd' }, label)),
          calCells),
        dayDetail)

      /* Chart and calendar share one collapsed date area. */
      const dateSection = h('div', { className: 'dsh-bw-dateSection' },
        h('button', {
          type: 'button',
          className: 'dsh-bw-fold',
          'aria-expanded': showDates ? 'true' : 'false',
          title: t('date.toggleHint'),
          onClick: () => setShowDates((value) => !value),
        },
          h('span', null, t('date.section')),
          h('span', { className: 'dsh-bw-foldChevron', 'aria-hidden': 'true' }, showDates ? '▾' : '▸')),
        h('div', { className: 'dsh-bw-dateBody', hidden: !showDates },
          chartSection,
          calendarSection))

      /* Balance timer: separate tab with all-conversation and current-conversation timers. */
      const anyTimerActive = (timerGlobal !== null && timerGlobal.enabled === true)
        || (timerSession !== null && timerSession.enabled === true)
      const timerCards = []
      if (!budgetReady) {
        timerCards.push(h('p', { className: 'dsh-bw-note' }, budget !== null && budget !== undefined && budget.status === 'error'
          ? t('budget.error', { message: budget.error || '' })
          : t('timer.loading')))
      } else {
        timerCards.push(h(TimerRow, {
          t, title: t('timer.global'), entry: timerGlobal,
          onToggle: () => {
            if (timerGlobal !== null && timerGlobal.enabled !== true) setTimerFloatHidden(false)
            void updateBudget({
              scope: 'timer', timerScope: 'global',
              ...(currentId === '' ? {} : { sessionId: currentId }),
              enabled: !(timerGlobal !== null && timerGlobal.enabled === true),
            })
          },
          onReset: () => { void updateBudget({
            scope: 'timer', timerScope: 'global',
            ...(currentId === '' ? {} : { sessionId: currentId }),
            reset: true,
          }) },
        }))
        if (currentId === '') {
          timerCards.push(h('p', { className: 'dsh-bw-note' }, t('timer.noSession')))
        } else {
          timerCards.push(h(TimerRow, {
            t, title: sessionLabel, entry: timerSession,
            onToggle: () => {
              if (timerSession !== null && timerSession.enabled !== true) setTimerFloatHidden(false)
              void updateBudget({
                scope: 'timer', timerScope: 'session', sessionId: currentId,
                enabled: !(timerSession !== null && timerSession.enabled === true),
              })
            },
            onReset: () => { void updateBudget({ scope: 'timer', timerScope: 'session', sessionId: currentId, reset: true }) },
          }))
        }
        if (anyTimerActive && timerFloatHidden) {
          timerCards.push(h('div', { className: 'dsh-bw-timerActions' },
            h('button', { type: 'button', className: 'dsh-bw-chip', onClick: () => setTimerFloatHidden(false) }, t('timer.showFloat'))))
        }
      }
      const recentTimerTasks = budget !== null && budget !== undefined && Array.isArray(budget.recentTimerTasks)
        ? budget.recentTimerTasks
        : []
      const timerHistoryToggle = h('div', { style: { margin: '4px 0 6px' } },
        h('button', {
          type: 'button',
          className: 'dsh-bw-iconbtn',
          'aria-expanded': showTimerHistory ? 'true' : 'false',
          onClick: () => setShowTimerHistory((value) => !value),
        }, showTimerHistory ? t('timer.hideHistory') : t('timer.history', { count: recentTimerTasks.length })))
      const timerHistorySection = showTimerHistory
        ? (recentTimerTasks.length === 0
            ? h('p', { className: 'dsh-bw-note' }, t('timer.historyEmpty'))
            : h('div', null,
                h('ul', { className: 'dsh-bw-rows' }, recentTimerTasks.map((task, index) => h('li', {
                  key: task.id || ('timer-task-' + index), className: 'dsh-bw-task',
                },
                  h('div', { className: 'dsh-bw-taskHead' },
                    h('span', { className: 'dsh-bw-taskTitle' }, taskLabel(task)),
                    h('span', { className: 'dsh-bw-taskCost' }, formatMoney(Number(task.spentCny) || 0))),
                  h('div', { className: 'dsh-bw-taskMeta' }, t('tasks.range', {
                    start: formatMoment(Number(task.startedAt) || Date.now()),
                    end: formatMoment(Number(task.endedAt) || Date.now()),
                  }) + ' · ' + t('timer.historyReason.reset'))))),
                budget !== null && budget !== undefined && typeof budget.tasksDir === 'string' && budget.tasksDir !== ''
                  ? h('p', { className: 'dsh-bw-note' }, t('tasks.savedTo', { path: budget.tasksDir }))
                  : null))
        : null
      const timerSection = h('div', null,
        h('h3', { className: 'dsh-bw-group', title: t('timer.note') }, t('timer.title'), h(HelpMark, { text: t('timer.note') })),
        ...timerCards,
        budgetReady ? timerHistoryToggle : null,
        budgetReady ? timerHistorySection : null)

      const floatRows = []
      if (budgetReady) {
        if (timerGlobal !== null && timerGlobal.enabled === true) {
          floatRows.push({ key: 'global', label: t('timer.floatGlobal'), amount: Number(timerGlobal.spentCny) || 0, startedAt: timerGlobal.startedAt })
        }
        if (timerSession !== null && timerSession.enabled === true) {
          floatRows.push({ key: 'session', label: t('timer.floatSession'), amount: Number(timerSession.spentCny) || 0, startedAt: timerSession.startedAt })
        }
      }
      let timerTitlebarHeight = 0
      try {
        if (typeof document !== 'undefined' && document.documentElement !== null
          && typeof document.documentElement.hasAttribute === 'function'
          && document.documentElement.hasAttribute('data-windows-titlebar') && typeof window !== 'undefined'
          && typeof window.getComputedStyle === 'function') {
          const titlebarValue = Number.parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-windows-titlebar-height'))
          if (Number.isFinite(titlebarValue) && titlebarValue > 0) timerTitlebarHeight = titlebarValue
        }
      } catch { /* the titlebar height is optional */ }
      const timerFloatMinTop = 8 + timerTitlebarHeight
      const startTimerDrag = (event) => {
        if (event === null || event === undefined) return
        if (typeof event.button === 'number' && event.button !== 0) return
        const target = event.currentTarget
        if (target === null || target === undefined || typeof target.getBoundingClientRect !== 'function') return
        const rect = target.getBoundingClientRect()
        const card = target.parentElement
        const cardRect = card !== null && card !== undefined && typeof card.getBoundingClientRect === 'function'
          ? card.getBoundingClientRect()
          : null
        timerDragRef.current = {
          dx: event.clientX - rect.left,
          dy: event.clientY - rect.top,
          width: cardRect !== null ? cardRect.width : 220,
          height: cardRect !== null ? cardRect.height : 110,
          pointerId: event.pointerId,
        }
        if (typeof target.setPointerCapture === 'function' && event.pointerId !== undefined) {
          try { target.setPointerCapture(event.pointerId) } catch { /* pointer capture is optional */ }
        }
      }
      const moveTimerDrag = (event) => {
        const drag = timerDragRef.current
        if (drag === null || drag === undefined) return
        const viewportWidth = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1024
        const viewportHeight = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 768
        const maxX = Math.max(8, viewportWidth - (drag.width || 220) - 8)
        const maxY = Math.max(timerFloatMinTop, viewportHeight - (drag.height || 110) - 8)
        const x = Math.max(8, Math.min(maxX, event.clientX - drag.dx))
        const y = Math.max(timerFloatMinTop, Math.min(maxY, event.clientY - drag.dy))
        setTimerFloatPos({ x, y })
      }
      const endTimerDrag = (event) => {
        const drag = timerDragRef.current
        timerDragRef.current = null
        const target = event !== null && event !== undefined ? event.currentTarget : null
        if (drag !== null && drag !== undefined && target !== null && target !== undefined
          && typeof target.releasePointerCapture === 'function' && drag.pointerId !== undefined) {
          try { target.releasePointerCapture(drag.pointerId) } catch { /* already released */ }
        }
      }
      const timerStartTimes = floatRows.map((row) => row.startedAt)
        .filter((value) => typeof value === 'number' && Number.isFinite(value))
      const timerOverlay = budgetReady && !timerFloatHidden && floatRows.length > 0
        ? h('div', {
            className: 'dsh-bw-timerFloat',
            'data-timer-float': '',
            role: 'status',
            'aria-live': 'polite',
            style: timerFloatPos === null || timerFloatPos === undefined
              ? { right: '16px', top: 'calc(var(--dsh-windows-titlebar-height, 0px) + 16px)' }
              : { left: timerFloatPos.x + 'px', top: timerFloatPos.y + 'px' },
          },
            h('div', {
              className: 'dsh-bw-timerFloatHead',
              title: t('timer.dragHint'),
              onPointerDown: startTimerDrag,
              onPointerMove: moveTimerDrag,
              onPointerUp: endTimerDrag,
              onPointerCancel: endTimerDrag,
            },
              h('span', { className: 'dsh-bw-timerFloatTitle' }, t('timer.floatTitle')),
              h('button', {
                type: 'button',
                className: 'dsh-bw-iconbtn dsh-bw-timerFloatClose',
                title: t('timer.hideFloat'),
                'aria-label': t('timer.hideFloat'),
                onPointerDown: (event) => {
                  if (event !== null && event !== undefined && typeof event.stopPropagation === 'function') event.stopPropagation()
                },
                onClick: () => setTimerFloatHidden(true),
              }, '×')),
            floatRows.map((row) => h('div', { key: row.key, className: 'dsh-bw-timerFloatRow' },
              h('span', { className: 'dsh-bw-timerFloatLabel' }, row.label),
              h('span', { className: 'dsh-bw-timerFloatAmount' }, formatMoney(row.amount)))),
            timerStartTimes.length > 0
              ? h('div', { className: 'dsh-bw-timerFloatSince' }, t('timer.floatSince', { time: formatMoment(Math.min(...timerStartTimes)) }))
              : null)
        : null

      const tabsSection = h('div', { className: 'dsh-bw-tabs', role: 'tablist', 'aria-label': t('wallet.title') },
        h('button', {
          type: 'button', role: 'tab', className: 'dsh-bw-tab',
          'aria-selected': tab === 'countdown' ? 'true' : 'false',
          onClick: () => setTab('countdown'),
        }, t('tabs.countdown')),
        h('button', {
          type: 'button', role: 'tab', className: 'dsh-bw-tab',
          'aria-selected': tab === 'stats' ? 'true' : 'false',
          onClick: () => { setTab('stats'); setRange('today') },
        }, t('tabs.stats')),
        h('button', {
          type: 'button', role: 'tab', className: 'dsh-bw-tab',
          'aria-selected': tab === 'timer' ? 'true' : 'false',
          onClick: () => setTab('timer'),
        }, t('tabs.timer')))
      const tabContent = tab === 'countdown'
        ? h('div', null, budgetSection, historyToggle, historySection)
        : tab === 'stats'
          ? h('div', null, statsSection, usageSection, dateSection)
          : h('div', null, timerSection)

      const panel = open
        ? h('section', {
            ref: panelRef,
            tabIndex: -1,
            className: 'dsh-bw-panel',
            style: {
              left: (anchor === undefined ? 8 : anchor.left) + 'px',
              bottom: (anchor === undefined ? 48 : anchor.bottom) + 'px',
              outline: 'none',
            },
            role: 'dialog',
            'aria-label': t('wallet.title'),
            'data-balance-panel': '',
          },
          h('div', { className: 'dsh-bw-head' },
            h('span', { className: 'dsh-bw-title' }, t('wallet.title')),
            balance.status === 'ready' && balance.at
              ? h('span', { className: 'dsh-bw-note', style: { margin: '0' } },
                  t('wallet.updated', { time: new Date(balance.at).toLocaleTimeString('zh-CN', { hour12: false }) }))
              : null,
            h('button', {
              type: 'button',
              className: 'dsh-bw-iconbtn',
              disabled: balance.refreshing ? true : undefined,
              onClick: () => { refresh() },
            }, t(balance.refreshing ? 'wallet.refreshing' : 'wallet.refresh'))),
          h('div', { className: 'dsh-bw-body' }, body, tabsSection, tabContent))
        : null

      return h('div', { ref: rootRef, className: 'dsh-bw-layer', 'data-rail': wide ? 'false' : 'true' },
        h('style', null, CSS),
        activeReminder === null
          ? null
          : h('div', { className: 'dsh-bw-reminder', role: 'status', 'aria-live': 'polite' },
              h('span', { className: 'dsh-bw-reminderText' }, t('budget.reminderToast', {
                title: activeReminder.title,
                spent: formatMoney(activeReminder.spentCny),
                limit: formatMoney(activeReminder.limitCny),
              })),
              h('button', {
                type: 'button',
                className: 'dsh-bw-iconbtn',
                title: t('budget.reminderDismiss'),
                onClick: () => {
                  setDismissedReminders((keys) => keys.includes(activeReminder.key) ? keys : [...keys, activeReminder.key])
                },
              }, t('budget.reminderDismiss'))),
        timerOverlay,
        h('button', {
          ref: buttonRef,
          type: 'button',
          className: 'dsh-bw-button',
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          'aria-label': chipLabel,
          title: wide ? t('wallet.hint') : chipLabel,
          onClick: () => setOpen((value) => !value),
        },
        h(CoinIcon, { size: wide ? 18 : 20 }),
        wide ? h('span', { className: 'dsh-bw-label' }, t('wallet.label')) : null,
        wide ? h('span', { className: 'dsh-bw-amount', 'aria-live': 'polite' }, headline) : null),
        panel)
    }

    function SessionCostBadge(props) {
      const { sessionId, useSessions, t } = props
      const summary = useSessions((state) => state.byId[sessionId])
      const exact = exactCostOf(summary)
      const tokens = exact === null ? tokensOf(summary) : exact.tokens
      if (!(tokens > 0) && (exact === null || !(exact.cost > 0))) return null
      const sessionAt = sessionTime(summary, Date.now())
      const cost = exact === null ? estimateCost(summary, sessionAt) : exact.cost
      if (cost === null) return null
      const label = exact === null
        ? t('row.tooltip', {
            period: t(isPeak(sessionAt) ? 'usage.period.peak' : 'usage.period.off'),
            tokens: formatTokens(tokens),
            amount: formatMoney(cost),
          })
        : t('row.exactTooltip', { tokens: formatTokens(tokens), amount: formatMoney(cost) })
      return h('span', {
        'aria-label': label,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          marginLeft: '6px',
          fontSize: '11px',
          lineHeight: '16px',
          color: 'var(--dsw-alias-label-tertiary)',
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        },
        title: label,
      }, exact === null
        ? t('row.cost', { amount: formatMoney(cost) })
        : t('row.costExact', { amount: formatMoney(cost) }))
    }

    /* Per-turn cost at the end of each completed chat turn, read from the Host projection. */
    function TurnCostBadge(props) {
      const { turn, useProjection, t } = props
      const projection = useProjection('exactUsageCost')
      if (turn === null || turn === undefined || typeof turn.turn !== 'number') return null
      if (projection === null || projection === undefined || typeof projection !== 'object') return null
      const turns = projection.turns !== null && projection.turns !== undefined && typeof projection.turns === 'object'
        ? projection.turns
        : null
      const cost = turns !== null ? turns[String(turn.turn)] : undefined
      if (typeof cost !== 'number' || !Number.isFinite(cost) || !(cost > 0)) return null
      const text = t('turn.label') + ' ' + formatMoney(cost)
      const title = t('turn.tooltip')
      return h('span', {
        className: 'dsh-bw-turn-cost',
        'aria-label': text,
        title,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          height: '22px',
          padding: '0 8px',
          marginRight: '6px',
          border: '0.5px solid var(--dsw-alias-border-l4)',
          borderRadius: '999px',
          color: 'var(--dsw-alias-label-secondary)',
          fontFamily: 'inherit',
          fontSize: '11px',
          lineHeight: '16px',
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        },
      }, text)
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'balance-widget: dictionaries')

      const listeners = new Set()
      let current = { status: 'idle', wallets: [], bonusWallets: [], at: 0, refreshing: false, message: undefined }
      let inflight = null
      const publish = (patch) => {
        current = { ...current, ...patch }
        for (const listener of listeners) listener()
      }
      const reportBalance = (wallets, bonusWallets) => {
        try {
          void fetch('/balance-widget/api/balance-snapshot', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ wallets, bonusWallets }),
          }).catch(() => {})
        } catch { /* fetch unavailable */ }
      }
      const refresh = () => {
        if (inflight !== null) return inflight
        publish({
          refreshing: true,
          ...(current.status === 'idle' || current.status === 'failed' || current.status === 'error'
            ? { status: 'loading' }
            : {}),
        })
        inflight = (async () => {
          try {
            const result = await ctx.remote.account.getBalance(
              ctx.accountUi.clientMetadata(ctx.locale.getSnapshot().active),
            )
            if (result !== null && result !== undefined && result.ok) {
              const value = result.value
              if (value === null || value === undefined) {
                publish({ status: 'signed-out', wallets: [], bonusWallets: [], at: Date.now(), refreshing: false, message: undefined })
              } else if (value.status === 'ready') {
                publish({
                  status: 'ready',
                  wallets: value.value || [],
                  bonusWallets: value.bonusWallets || [],
                  at: Date.now(),
                  refreshing: false,
                  message: undefined,
                })
                reportBalance(value.value || [], value.bonusWallets || [])
              } else {
                publish({ status: 'failed', at: Date.now(), refreshing: false, message: undefined })
              }
            } else {
              const message = result !== null && result !== undefined && result.error !== undefined
                ? result.error.message
                : undefined
              publish({ status: 'error', at: Date.now(), refreshing: false, message })
            }
          } catch (error) {
            publish({
              status: 'error',
              at: Date.now(),
              refreshing: false,
              message: error instanceof Error ? error.message : String(error),
            })
          } finally {
            inflight = null
          }
        })()
        return inflight
      }

      const balanceHook = {
        getSnapshot: () => current,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }

      const budgetListeners = new Set()
      let budgetCurrent = {
        status: 'idle', global: null, session: null, turnLimit: null, timers: null, sessionId: null,
        recentTasks: [], recentTimerTasks: [], tasksDir: '', actualDays: {}, manualActualDays: {}, auxDays: {}, error: null, at: 0,
      }
      const publishBudget = (patch) => {
        budgetCurrent = { ...budgetCurrent, ...patch }
        for (const listener of budgetListeners) listener()
      }
      const budgetHook = {
        getSnapshot: () => budgetCurrent,
        subscribe: (listener) => {
          budgetListeners.add(listener)
          return () => { budgetListeners.delete(listener) }
        },
      }
      const budgetRequest = async (url, init) => {
        const response = await fetch(url, init)
        if (!response.ok) throw new Error('HTTP ' + response.status)
        const json = await response.json()
        if (json === null || json === undefined || json.ok !== true) {
          throw new Error(json !== null && json !== undefined && typeof json.error === 'string' ? json.error : 'request failed')
        }
        publishBudget({
          status: 'ready',
          global: json.global || null,
          session: json.session || null,
          sessionId: typeof json.sessionId === 'string' ? json.sessionId : null,
          recentTasks: Array.isArray(json.recentTasks) ? json.recentTasks : [],
          recentTimerTasks: Array.isArray(json.recentTimerTasks) ? json.recentTimerTasks : [],
          tasksDir: typeof json.tasksDir === 'string' ? json.tasksDir : '',
          actualDays: json.actualDays !== null && json.actualDays !== undefined && typeof json.actualDays === 'object'
            ? json.actualDays
            : {},
          manualActualDays: json.manualActualDays !== null && json.manualActualDays !== undefined
            && typeof json.manualActualDays === 'object'
            ? json.manualActualDays
            : {},
          auxDays: json.auxDays !== null && json.auxDays !== undefined && typeof json.auxDays === 'object'
            ? json.auxDays
            : {},
          turnLimit: json.turnLimit !== null && json.turnLimit !== undefined && typeof json.turnLimit === 'object'
            ? json.turnLimit
            : null,
          timers: json.timers !== null && json.timers !== undefined && typeof json.timers === 'object'
            ? json.timers
            : null,
          error: null,
          at: Date.now(),
        })
        return json
      }
      const refreshBudget = (sessionId) => {
        const sid = typeof sessionId === 'string' ? sessionId : ''
        return budgetRequest('/balance-widget/api/budget?session=' + encodeURIComponent(sid), { headers: { accept: 'application/json' } })
          .catch((error) => {
            publishBudget({ status: 'error', error: error instanceof Error ? error.message : String(error), at: Date.now() })
          })
      }
      const updateBudget = (body) => budgetRequest('/balance-widget/api/budget', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      }).catch((error) => {
        publishBudget({ status: 'error', error: error instanceof Error ? error.message : String(error), at: Date.now() })
      })
      /* Save or clear the manually recorded platform actual for one local day. */
      const updateActual = (day, amount) => fetch('/balance-widget/api/actual', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ day, amount }),
      }).then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      }).then((json) => {
        if (json !== null && json !== undefined && json.ok === true) {
          publishBudget({
            manualActualDays: json.manualActualDays !== null && json.manualActualDays !== undefined
              && typeof json.manualActualDays === 'object'
              ? json.manualActualDays
              : {},
          })
        }
        return json
      }).catch((error) => {
        console.error('[balance-widget] saving manual actual failed', error)
        return null
      })

      const daysListeners = new Set()
      let daysOverlay = {}
      const publishDays = (next) => {
        daysOverlay = next
        for (const listener of daysListeners) listener()
      }
      const daysHook = {
        getSnapshot: () => daysOverlay,
        subscribe: (listener) => {
          daysListeners.add(listener)
          return () => { daysListeners.delete(listener) }
        },
      }
      const requestedDays = new Set()
      const ensureUsageDays = (sessionId) => {
        if (typeof sessionId !== 'string' || sessionId === '' || requestedDays.has(sessionId)) return
        requestedDays.add(sessionId)
        try {
          const remote = ctx.remote
          const sessionRemote = remote !== null && remote !== undefined ? remote.session : undefined
          if (sessionRemote === null || sessionRemote === undefined || typeof sessionRemote.projections !== 'function') return
          Promise.resolve(sessionRemote.projections({ sessionId }, new AbortController().signal)).then((result) => {
            if (result === null || result === undefined || result.ok !== true) return
            const value = result.value
            if (value === null || value === undefined || value.kind !== 'sequenced') return
            const values = value.values
            const exact = values !== null && values !== undefined ? values.exactUsageCost : undefined
            if (exact === null || exact === undefined || typeof exact !== 'object' || typeof exact.cost !== 'number') return
            publishDays({
              ...daysOverlay,
              [sessionId]: { cost: exact.cost, tokens: exact.tokens, days: exact.days !== null && exact.days !== undefined ? exact.days : null },
            })
          }).catch(() => {})
        } catch { /* ignore */ }
      }

      const openSession = (sessionId) => {
        try {
          const workspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
          if (workspace !== null && workspace !== undefined && typeof workspace.openSession === 'function') {
            workspace.openSession(sessionId)
          }
        } catch (error) {
          console.error('[balance-widget] opening session failed', error)
        }
      }

      const face = {
        hooks: { balance: balanceHook, budget: budgetHook, days: daysHook },
        refresh, refreshBudget, updateBudget, ensureUsageDays, openSession, updateActual,
      }

      ctx.on('account-ui/change', () => { void refresh() })
      ctx.on('account-ui/refresh', () => { void refresh() })

      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'balance-widget',
        order: 10,
        locale: NS,
        inject: () => face,
      }, BalanceWidget))

      ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
        name: 'sidebar.session.row.trailing',
        id: 'balance-session-cost',
        order: 10,
        locale: NS,
      }, SessionCostBadge))

      ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
        name: 'conversation.chat.turnTail',
        id: 'balance-turn-cost',
        order: 30,
        locale: NS,
      }, TurnCostBadge))
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.account', 'remote.session', 'accountUi'],
      apply,
    }
  },
})

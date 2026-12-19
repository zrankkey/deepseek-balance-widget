/**
 * Host half of the DeepSeek balance widget.
 *
 * 1. `exactUsageCost` session projection: every model request appends a `step/start`
 *    (request begin) and, on settlement, an `assistant/message` carrying
 *    provider-reported usage. The fold prices each settled sample at the
 *    peak/off-peak tier in force when its request began and at the model that
 *    request used, so the value is a per-request sum instead of one tier for the
 *    whole conversation. Fork-inherited events are skipped: the parent already paid.
 * 2. Spend limits: a countdown budget for all conversations and for each
 *    conversation. DeepSeek calls made while a budget is enabled add their cost;
 *    once a budget is exhausted, the next DeepSeek call is refused before it is
 *    sent. Budgets can be paused/resumed and reset.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'balance-widget-usage-cost'
/** The projection registry is the plugin's whole purpose. */
export const inject = ['sessionProjections']

/* Official DeepSeek API prices, CNY per 1M tokens (api-docs.deepseek.com pricing, 2026-12-14).
   Peak: Beijing time Mon-Fri 09:00-12:00 and 14:00-18:00; everything else is off-peak.
   Statutory-holiday peak exceptions are not modelled. Keep in sync with client.js. */
const PRICES = {
  flash: { miss: { peak: 2, off: 1 }, hit: { peak: 0.04, off: 0.02 }, out: { peak: 8, off: 4 } },
  pro: { miss: { peak: 9, off: 4.5 }, hit: { peak: 0.3, off: 0.15 }, out: { peak: 27, off: 13.5 } },
}

function priceTable(model) {
  return typeof model === 'string' && /pro/i.test(model) ? PRICES.pro : PRICES.flash
}

/* Beijing weekday business hours, evaluated from an epoch-millisecond timestamp. */
function isPeak(at) {
  const beijing = new Date(at + 8 * 3600 * 1000)
  const day = beijing.getUTCDay()
  if (day === 0 || day === 6) return false
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
  return (minutes >= 540 && minutes < 720) || (minutes >= 840 && minutes < 1080)
}

function tokenTotal(usage) {
  return (usage.inputTokens || 0) + (usage.outputTokens || 0)
    + (usage.cacheReadTokens || 0) + (usage.cacheWriteTokens || 0)
}

function costOf(usage, model, at) {
  const prices = priceTable(model)
  const tier = isPeak(at) ? 'peak' : 'off'
  return ((usage.inputTokens || 0) * prices.miss[tier]
    + (usage.cacheReadTokens || 0) * prices.hit[tier]
    + (usage.cacheWriteTokens || 0) * prices.miss[tier]
    + (usage.outputTokens || 0) * prices.out[tier]) / 1e6
}

/** Provider usage from an Anthropic-compatible Messages response body (the web-search path). */
function usageOfAnthropicPayload(payload) {
  const usage = payload !== null && payload !== undefined && typeof payload === 'object' ? payload.usage : undefined
  if (usage === null || usage === undefined || typeof usage !== 'object') return undefined
  const count = (value) => typeof value === 'number' && Number.isFinite(value) ? value : 0
  const inputTokens = count(usage.input_tokens !== undefined ? usage.input_tokens : usage.inputTokens)
  const outputTokens = count(usage.output_tokens !== undefined ? usage.output_tokens : usage.outputTokens)
  const cacheReadTokens = count(usage.cache_read_input_tokens !== undefined ? usage.cache_read_input_tokens : usage.cacheReadTokens)
  const cacheWriteTokens = count(usage.cache_creation_input_tokens !== undefined ? usage.cache_creation_input_tokens : usage.cacheWriteTokens)
  if (inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens === 0) return undefined
  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }
}

/** Last usage-bearing stream chunk, mirroring the token meter's sample lookup. */
function streamUsage(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index--) {
    const chunk = stream[index]
    if (chunk !== null && chunk !== undefined && chunk.usage !== undefined) return chunk.usage
  }
  return undefined
}

/** Provider usage a settlement event reports for its attempt, if any. */
function usageOf(event) {
  const data = event.data
  if (event.type === 'assistant/message') {
    if (data.usage !== undefined && data.usage !== null) return data.usage
    return streamUsage(data.stream)
  }
  if (event.type === 'assistant/attempt') return streamUsage(data.stream)
  return undefined
}

function sampleKey(data) {
  return String(data.turn) + '/' + String(data.step)
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6
}

/** Local calendar day of a request start, e.g. `2026-12-15`. */
function dayKeyOf(ms) {
  const date = new Date(ms)
  const pad = (value) => String(value).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}

function parseDays(value) {
  const days = {}
  if (value === null || typeof value !== 'object') return days
  for (const [key, amount] of Object.entries(value)) {
    if (typeof key !== 'string' || key === '') continue
    if (typeof amount === 'number' && Number.isFinite(amount)) days[key] = round6(Math.max(0, amount))
  }
  return days
}

function roundedDays(days) {
  const out = {}
  for (const [key, amount] of Object.entries(days)) {
    const value = round6(amount)
    if (value > 0) out[key] = value
  }
  return out
}

function parseTurns(value) {
  const turns = {}
  if (value === null || typeof value !== 'object') return turns
  for (const [key, amount] of Object.entries(value)) {
    if (!/^\d+$/.test(key)) continue
    if (typeof amount === 'number' && Number.isFinite(amount)) turns[key] = round6(Math.max(0, amount))
  }
  return turns
}

function roundedTurns(turns) {
  const out = {}
  for (const [key, amount] of Object.entries(turns)) {
    const value = round6(amount)
    if (value > 0) out[key] = value
  }
  return out
}

function nullableNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function addTurnCost(turns, turn, cost) {
  if (typeof turn !== 'number' || !Number.isFinite(turn)) return turns
  const next = { ...turns }
  const key = String(turn)
  next[key] = (next[key] || 0) + cost
  return next
}

function subtractTurnCost(turns, turn, cost) {
  if (typeof turn !== 'number' || !Number.isFinite(turn)) return turns
  const next = { ...turns }
  const key = String(turn)
  const remaining = (next[key] || 0) - cost
  if (remaining > 0) next[key] = remaining
  else delete next[key]
  return next
}

function parseState(value) {
  if (typeof value !== 'object' || value === null) throw new Error('usage-cost: state must be an object')
  const view = value.view
  if (typeof view !== 'object' || view === null
    || typeof view.cost !== 'number' || !Number.isFinite(view.cost)
    || typeof view.tokens !== 'number' || !Number.isFinite(view.tokens)) {
    throw new Error('usage-cost: state.view must carry finite cost and tokens')
  }
  return {
    inheritedCut: typeof value.inheritedCut === 'number' && Number.isFinite(value.inheritedCut) ? value.inheritedCut : 0,
    model: typeof value.model === 'string' ? value.model : '',
    cost: typeof value.cost === 'number' && Number.isFinite(value.cost) ? value.cost : 0,
    tokens: typeof value.tokens === 'number' && Number.isFinite(value.tokens) ? value.tokens : 0,
    days: parseDays(value.days),
    turns: parseTurns(value.turns),
    lastDay: typeof value.lastDay === 'string' ? value.lastDay : null,
    lastTurn: nullableNumber(value.lastTurn),
    lastKey: typeof value.lastKey === 'string' ? value.lastKey : null,
    lastCost: typeof value.lastCost === 'number' && Number.isFinite(value.lastCost) ? value.lastCost : 0,
    lastTokens: typeof value.lastTokens === 'number' && Number.isFinite(value.lastTokens) ? value.lastTokens : 0,
    currentKey: typeof value.currentKey === 'string' ? value.currentKey : null,
    currentTurn: nullableNumber(value.currentTurn),
    compactionTurn: nullableNumber(value.compactionTurn),
    compactionId: typeof value.compactionId === 'string' ? value.compactionId : null,
    requestAt: typeof value.requestAt === 'number' && Number.isFinite(value.requestAt) ? value.requestAt : null,
    view: {
      cost: round6(view.cost),
      tokens: view.tokens,
      days: parseDays(view.days),
      turns: parseTurns(view.turns),
    },
  }
}

const stateSchema = { parse: parseState }

const viewSchema = {
  parse(value) {
    if (typeof value !== 'object' || value === null
      || typeof value.cost !== 'number' || !Number.isFinite(value.cost)
      || typeof value.tokens !== 'number' || !Number.isFinite(value.tokens)) {
      throw new Error('usage-cost: view must carry finite cost and tokens')
    }
    return {
      cost: round6(value.cost),
      tokens: value.tokens,
      days: parseDays(value.days),
      turns: parseTurns(value.turns),
    }
  },
}

function initialView(cost, tokens, days, turns) {
  return { cost: round6(cost), tokens, days: roundedDays(days), turns: roundedTurns(turns) }
}

/** Pure fold over committed Session events. */
function fold(state, event) {
  if (event.seq < state.inheritedCut) return state
  const eventData = event.data !== null && event.data !== undefined ? event.data : {}
  if (event.type === 'turn/start') {
    const turn = typeof eventData.turn === 'number' && Number.isFinite(eventData.turn)
      ? eventData.turn
      : state.currentTurn
    return turn === state.currentTurn ? state : { ...state, currentTurn: turn }
  }
  if (event.type === 'compaction/start') {
    const turn = typeof eventData.turn === 'number' && Number.isFinite(eventData.turn)
      ? eventData.turn
      : state.currentTurn
    const compactionId = typeof eventData.compactionId === 'string' ? eventData.compactionId : null
    return { ...state, compactionId, compactionTurn: turn }
  }
  /* Compaction summaries are their own model call with usage on the event; they have no
     assistant/message settlement. Price them at the event time and attribute them to the
     turn that started the compaction when that is known. */
  if (event.type === 'compaction/summary') {
    const usage = eventData.usage
    if (usage === undefined || usage === null) return state
    const modelForCall = typeof eventData.model === 'string' && eventData.model !== ''
      ? eventData.model
      : state.model
    const at = event.time
    const cost = costOf(usage, modelForCall, at)
    const tokens = tokenTotal(usage)
    const day = dayKeyOf(at)
    const days = { ...state.days, [day]: (state.days[day] || 0) + cost }
    const matches = state.compactionId === null || state.compactionId === eventData.compactionId
    const turn = matches && state.compactionTurn !== null ? state.compactionTurn : state.currentTurn
    const turns = addTurnCost(state.turns, turn, cost)
    const totalCost = state.cost + cost
    const totalTokens = state.tokens + tokens
    return {
      ...state,
      cost: totalCost,
      tokens: totalTokens,
      days,
      turns,
      compactionId: null,
      compactionTurn: null,
      view: initialView(totalCost, totalTokens, days, turns),
    }
  }
  let next = state
  if (event.type === 'request/header') {
    const config = event.data === undefined || event.data === null ? undefined : event.data.header
    const model = config === undefined || config === null || config.config === undefined ? undefined : config.config.model
    if (typeof model === 'string' && model !== '' && model !== next.model) next = { ...next, model }
  } else if (event.type === 'step/start') {
    next = { ...next, currentKey: sampleKey(event.data || {}), requestAt: event.time }
  } else if (event.type === 'llm/retry-started') {
    const key = sampleKey(event.data || {})
    /* A retry starts a new billed attempt: keep the earlier sample and add the next one,
       matching the token meter's replacement-slot reset. */
    if (key === next.currentKey) next = { ...next, requestAt: event.time, lastKey: null }
  }
  const usage = usageOf(event)
  if (usage === undefined) return next
  const key = sampleKey(event.data || {})
  /* Price at the request's own start; a settlement that crosses a tier boundary
     still belongs to the tier its request was billed at. */
  const at = key === next.currentKey && next.requestAt !== null && next.requestAt !== undefined
    ? next.requestAt
    : event.time
  const cost = costOf(usage, next.model, at)
  const tokens = tokenTotal(usage)
  const day = dayKeyOf(at)
  const sampleTurn = event.data !== null && event.data !== undefined
    && typeof event.data.turn === 'number' && Number.isFinite(event.data.turn)
    ? event.data.turn
    : next.currentTurn
  const replacing = next.lastKey === key
  const totalCost = next.cost - (replacing ? next.lastCost : 0) + cost
  const totalTokens = next.tokens - (replacing ? next.lastTokens : 0) + tokens
  const days = { ...next.days }
  if (replacing && next.lastDay !== null) {
    const remaining = (days[next.lastDay] || 0) - next.lastCost
    if (remaining > 0) days[next.lastDay] = remaining
    else delete days[next.lastDay]
  }
  days[day] = (days[day] || 0) + cost
  let turns = next.turns
  if (replacing && next.lastTurn !== null) turns = subtractTurnCost(turns, next.lastTurn, next.lastCost)
  turns = addTurnCost(turns, sampleTurn, cost)
  return {
    ...next,
    cost: totalCost,
    tokens: totalTokens,
    days,
    turns,
    lastDay: day,
    lastTurn: sampleTurn,
    lastKey: key,
    lastCost: cost,
    lastTokens: tokens,
    view: initialView(totalCost, totalTokens, days, turns),
  }
}

/** The `exactUsageCost` projection unit: per-request CNY cost, token count, and per-day cost. */
export const exactUsageCostProjection = {
  key: 'exactUsageCost',
  stateVersion: 4,
  stateSchema,
  init: (_header, inheritedEventCount) => ({
    inheritedCut: typeof inheritedEventCount === 'number' && Number.isFinite(inheritedEventCount) ? inheritedEventCount : 0,
    model: '',
    cost: 0,
    tokens: 0,
    days: {},
    turns: {},
    lastDay: null,
    lastTurn: null,
    lastKey: null,
    lastCost: 0,
    lastTokens: 0,
    currentKey: null,
    currentTurn: null,
    compactionTurn: null,
    compactionId: null,
    requestAt: null,
    view: { cost: 0, tokens: 0, days: {}, turns: {} },
  }),
  apply: fold,
  wire: { viewSchema, view: (state) => state.view },
}

/* ── Spend limits ─────────────────────────────────────────────────────────── */

const DEFAULT_GLOBAL_LIMIT_CNY = 5
const DEFAULT_SESSION_LIMIT_CNY = 1
const DEFAULT_TURN_LIMIT_CNY = 1
const MAX_LIMIT_CNY = 1e6
const BUDGET_ROUTE = '/balance-widget/api/budget'
const ACTUAL_ROUTE = '/balance-widget/api/actual'

function dshHomeDir() {
  return typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME !== ''
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
}

function budgetPaths() {
  const root = join(dshHomeDir(), 'storages', 'balance-widget')
  return {
    root,
    file: join(root, 'budget.json'),
    legacyFile: join(dshHomeDir(), 'storages', 'balance-widget-budget.json'),
    actualFile: join(root, 'daily-actual.json'),
    manualActualFile: join(root, 'manual-actual.json'),
    auxFile: join(root, 'aux-usage.json'),
    tasksDir: join(root, 'tasks'),
  }
}

function normalizeTask(task) {
  if (task === null || task === undefined || typeof task !== 'object') return null
  if (typeof task.id !== 'string' || task.id === '') return null
  if (typeof task.startedAt !== 'number' || !Number.isFinite(task.startedAt)) return null
  const segments = []
  if (Array.isArray(task.segments)) {
    for (const segment of task.segments) {
      if (segment === null || segment === undefined || typeof segment !== 'object') continue
      if ((segment.state === 'on' || segment.state === 'off')
        && typeof segment.at === 'number' && Number.isFinite(segment.at)) {
        segments.push({ at: segment.at, state: segment.state })
      }
    }
  }
  return {
    id: task.id,
    startedAt: task.startedAt,
    spentCny: typeof task.spentCny === 'number' && Number.isFinite(task.spentCny) && task.spentCny >= 0
      ? task.spentCny
      : 0,
    segments,
  }
}

function normalizeTurnLimit(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const limit = typeof source.limitCny === 'number' && Number.isFinite(source.limitCny)
    && source.limitCny >= 0 && source.limitCny <= MAX_LIMIT_CNY
    ? source.limitCny
    : DEFAULT_TURN_LIMIT_CNY
  return {
    enabled: source.enabled === true,
    limitCny: limit,
    mode: source.mode === 'remind' ? 'remind' : 'pause',
  }
}

function normalizeBudgetEntry(value, fallbackLimit) {
  const entry = value !== null && typeof value === 'object' ? value : {}
  const limit = typeof entry.limitCny === 'number' && Number.isFinite(entry.limitCny)
    && entry.limitCny >= 0 && entry.limitCny <= MAX_LIMIT_CNY
    ? entry.limitCny
    : fallbackLimit
  const spent = typeof entry.spentCny === 'number' && Number.isFinite(entry.spentCny) && entry.spentCny >= 0
    ? entry.spentCny
    : 0
  return {
    enabled: entry.enabled === true,
    limitCny: limit,
    spentCny: spent,
    mode: entry.mode === 'remind' ? 'remind' : 'pause',
    reachedAt: typeof entry.reachedAt === 'number' && Number.isFinite(entry.reachedAt) ? entry.reachedAt : null,
    turnLimit: normalizeTurnLimit(entry.turnLimit),
    task: normalizeTask(entry.task),
  }
}

function normalizeTimer(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const spent = typeof source.spentCny === 'number' && Number.isFinite(source.spentCny) && source.spentCny >= 0
    ? source.spentCny
    : 0
  return { enabled: source.enabled === true, spentCny: spent, task: normalizeTask(source.task) }
}

function defaultTimerEntry() {
  return { enabled: false, spentCny: 0, task: null }
}

function newTaskId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function startTask(entry, at) {
  entry.task = { id: newTaskId(), startedAt: at, spentCny: 0, segments: [{ at, state: 'on' }] }
}

function pushSegment(task, state, at) {
  const last = task.segments[task.segments.length - 1]
  if (last !== undefined && last.state === state) return
  task.segments.push({ at, state })
}

function normalizeBudget(raw) {
  const data = raw !== null && typeof raw === 'object' ? raw : {}
  const sessions = {}
  if (data.sessions !== null && typeof data.sessions === 'object') {
    for (const [sessionId, value] of Object.entries(data.sessions)) {
      if (typeof sessionId === 'string' && sessionId !== '') {
        sessions[sessionId] = normalizeBudgetEntry(value, DEFAULT_SESSION_LIMIT_CNY)
      }
    }
  }
  const timers = { global: normalizeTimer(data.timers !== null && data.timers !== undefined ? data.timers.global : undefined), sessions: {} }
  if (data.timers !== null && data.timers !== undefined && data.timers.sessions !== null && typeof data.timers.sessions === 'object') {
    for (const [sessionId, value] of Object.entries(data.timers.sessions)) {
      if (typeof sessionId === 'string' && sessionId !== '') timers.sessions[sessionId] = normalizeTimer(value)
    }
  }
  return {
    version: 4,
    global: normalizeBudgetEntry(data.global, DEFAULT_GLOBAL_LIMIT_CNY),
    sessions,
    timers,
  }
}

function budgetView(entry) {
  return {
    enabled: entry.enabled,
    limitCny: entry.limitCny,
    spentCny: round6(entry.spentCny),
    remainingCny: round6(Math.max(0, entry.limitCny - entry.spentCny)),
    exhausted: entry.enabled && entry.spentCny >= entry.limitCny,
    mode: entry.mode === 'remind' ? 'remind' : 'pause',
    reachedAt: typeof entry.reachedAt === 'number' && Number.isFinite(entry.reachedAt) ? entry.reachedAt : null,
  }
}

function budgetEntryFor(data, sessionId, create) {
  let entry = data.sessions[sessionId]
  if (entry === undefined && create) {
    entry = {
      enabled: false, limitCny: DEFAULT_SESSION_LIMIT_CNY, spentCny: 0, mode: 'pause', reachedAt: null,
      turnLimit: normalizeTurnLimit(undefined), task: null,
    }
    data.sessions[sessionId] = entry
  }
  return entry
}

function defaultSessionEntry() {
  return {
    enabled: false, limitCny: DEFAULT_SESSION_LIMIT_CNY, spentCny: 0, mode: 'pause', reachedAt: null,
    turnLimit: normalizeTurnLimit(undefined), task: null,
  }
}

function timerEntryFor(data, timerScope, sessionId, create) {
  if (timerScope === 'global') return data.timers.global
  if (timerScope !== 'session' || typeof sessionId !== 'string' || sessionId === '') return undefined
  let entry = data.timers.sessions[sessionId]
  if (entry === undefined && create) {
    entry = defaultTimerEntry()
    data.timers.sessions[sessionId] = entry
  }
  return entry
}

function timerView(entry) {
  const timer = entry !== null && entry !== undefined ? entry : defaultTimerEntry()
  const task = timer.task !== null && timer.task !== undefined ? timer.task : null
  return {
    enabled: timer.enabled === true,
    spentCny: round6(timer.spentCny || 0),
    startedAt: task !== null && typeof task.startedAt === 'number' ? task.startedAt : null,
  }
}

function turnLimitView(entry, state) {
  const config = entry !== undefined ? entry.turnLimit : normalizeTurnLimit(undefined)
  const spent = state !== null && state !== undefined && typeof state.spentCny === 'number' ? round6(state.spentCny) : 0
  return {
    enabled: config.enabled,
    limitCny: config.limitCny,
    mode: config.mode,
    spentCny: spent,
    remainingCny: round6(Math.max(0, config.limitCny - spent)),
    exhausted: config.enabled && spent >= config.limitCny,
    reachedAt: state !== null && state !== undefined && typeof state.reachedAt === 'number' ? state.reachedAt : null,
    turn: state !== null && state !== undefined && typeof state.turn === 'number' ? state.turn : null,
    active: state !== null && state !== undefined && state.active === true,
  }
}

function addTimerSpend(entry, cost) {
  entry.spentCny = round6((entry.spentCny || 0) + cost)
  if (entry.task !== null && entry.task !== undefined) {
    entry.task.spentCny = round6((entry.task.spentCny || 0) + cost)
  }
}

function budgetResponse(data, sessionId, store) {
  const sid = typeof sessionId === 'string' && sessionId !== '' ? sessionId : null
  const entry = sid === null ? undefined : budgetEntryFor(data, sid, false)
  const turnState = sid !== null && store !== undefined && store !== null && store.turnStates !== undefined
    ? store.turnStates.get(sid)
    : undefined
  return {
    ok: true,
    sessionId: sid,
    global: budgetView(data.global),
    /* A session without a stored entry still has a usable default budget row. */
    session: sid === null
      ? null
      : budgetView(entry === undefined ? defaultSessionEntry() : entry),
    turnLimit: sid === null ? null : turnLimitView(entry, turnState),
    timers: {
      global: timerView(data.timers.global),
      session: sid === null ? null : timerView(timerEntryFor(data, 'session', sid, false)),
    },
    defaults: { globalLimitCny: DEFAULT_GLOBAL_LIMIT_CNY, sessionLimitCny: DEFAULT_SESSION_LIMIT_CNY, turnLimitCny: DEFAULT_TURN_LIMIT_CNY },
    recentTasks: store !== undefined && store !== null ? store.recentTasks() : [],
    recentTimerTasks: store !== undefined && store !== null && typeof store.recentTimerTasks === 'function' ? store.recentTimerTasks() : [],
    tasksDir: store !== undefined && store !== null ? store.tasksDir : '',
    actualDays: store !== undefined && store !== null && typeof store.actualDays === 'function' ? store.actualDays() : {},
    manualActualDays: store !== undefined && store !== null && typeof store.manualActualDays === 'function' ? store.manualActualDays() : {},
    auxDays: store !== undefined && store !== null && typeof store.auxDays === 'function' ? store.auxDays() : {},
  }
}

function budgetBlockReason(data, sessionId) {
  const format = (value) => '¥' + Number(value).toFixed(2)
  const global = data.global
  if (global.enabled && global.mode !== 'remind' && global.spentCny >= global.limitCny) {
    return 'DeepSeek 额度已用完（所有对话，已暂停后续调用）：已用 ' + format(global.spentCny) + ' / 上限 ' + format(global.limitCny)
      + '。请在侧栏余额面板重置或调高上限；本次请求未发出。'
  }
  if (typeof sessionId === 'string' && sessionId !== '') {
    const entry = budgetEntryFor(data, sessionId, false)
    if (entry !== undefined && entry.enabled && entry.mode !== 'remind' && entry.spentCny >= entry.limitCny) {
      return '当前对话的 DeepSeek 额度已用完（已暂停后续调用）：已用 ' + format(entry.spentCny) + ' / 上限 ' + format(entry.limitCny)
        + '。请在侧栏余额面板重置或调高上限；本次请求未发出。'
    }
  }
  return null
}

function finishTask(store, scope, sessionId, entry, endedAt, reason) {
  const task = entry.task
  if (task === null || task === undefined) return
  entry.task = null
  store.appendTask({
    id: task.id,
    scope,
    sessionId: scope === 'session' ? sessionId : null,
    limitCny: entry.limitCny,
    spentCny: round6(task.spentCny || 0),
    startedAt: task.startedAt,
    endedAt,
    endReason: reason,
    currency: 'CNY',
    segments: task.segments.map((segment) => ({ at: segment.at, state: segment.state })),
  })
}

function finishTimerTask(store, scope, sessionId, entry, endedAt, reason) {
  const task = entry.task
  if (task === null || task === undefined) return
  entry.task = null
  store.appendTask({
    id: task.id,
    kind: 'timer',
    scope,
    sessionId: scope === 'session' ? sessionId : null,
    spentCny: round6(task.spentCny || 0),
    startedAt: task.startedAt,
    endedAt,
    endReason: reason,
    currency: 'CNY',
    segments: task.segments.map((segment) => ({ at: segment.at, state: segment.state })),
  })
}

/* Book one settled request into an entry. Reaching the limit finishes the task. */
function bookSpend(store, scope, sessionId, entry, cost, at) {
  entry.spentCny = round6(entry.spentCny + cost)
  if (entry.enabled && entry.spentCny >= entry.limitCny && (entry.reachedAt === null || entry.reachedAt === undefined)) {
    entry.reachedAt = at
  }
  if (entry.task !== null && entry.task !== undefined) {
    entry.task.spentCny = round6((entry.task.spentCny || 0) + cost)
    if (entry.enabled && entry.spentCny >= entry.limitCny) {
      finishTask(store, scope, sessionId, entry, at, 'exhausted')
    }
  }
}

function applyTimerChange(data, body, store) {
  const timerScope = body !== null && typeof body === 'object' ? body.timerScope : undefined
  if (timerScope !== 'global' && timerScope !== 'session') {
    return { ok: false, error: 'timerScope must be "global" or "session"' }
  }
  const sessionId = timerScope === 'session' && typeof body.sessionId === 'string' ? body.sessionId : ''
  if (timerScope === 'session' && sessionId === '') {
    return { ok: false, error: 'sessionId is required for a session timer' }
  }
  const entry = timerEntryFor(data, timerScope, sessionId, true)
  const now = Date.now()
  if (body.reset === true) {
    finishTimerTask(store, timerScope, sessionId, entry, now, 'reset')
    entry.spentCny = 0
    entry.task = null
    if (entry.enabled) startTask(entry, now)
  }
  if (typeof body.enabled === 'boolean' && body.enabled !== entry.enabled) {
    if (body.enabled) {
      entry.enabled = true
      if (entry.task !== null && entry.task !== undefined) pushSegment(entry.task, 'on', now)
      else startTask(entry, now)
    } else {
      entry.enabled = false
      if (entry.task !== null && entry.task !== undefined) pushSegment(entry.task, 'off', now)
    }
  }
  return { ok: true }
}

function applyTurnLimitChange(data, body, store) {
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
  if (sessionId === '') return { ok: false, error: 'sessionId is required for the per-turn limit' }
  if (body.mode !== undefined && body.mode !== 'remind' && body.mode !== 'pause') {
    return { ok: false, error: 'mode must be "remind" or "pause"' }
  }
  if (body.limitCny !== undefined) {
    const limit = Number(body.limitCny)
    if (!Number.isFinite(limit) || limit < 0 || limit > MAX_LIMIT_CNY) {
      return { ok: false, error: 'limitCny must be a number between 0 and 1000000' }
    }
  }
  const entry = budgetEntryFor(data, sessionId, true)
  const config = entry.turnLimit
  const state = store !== undefined && store !== null && store.turnStates !== undefined
    ? store.turnStates.get(sessionId)
    : undefined
  const now = Date.now()
  if (body.reset === true && state !== undefined) {
    state.spentCny = 0
    state.reachedAt = null
  }
  if (body.mode === 'remind' || body.mode === 'pause') config.mode = body.mode
  if (typeof body.enabled === 'boolean') config.enabled = body.enabled
  if (body.limitCny !== undefined) config.limitCny = Math.round(Number(body.limitCny) * 10000) / 10000
  if (state !== undefined) {
    if (config.enabled && state.spentCny >= config.limitCny) {
      if (state.reachedAt === null || state.reachedAt === undefined) state.reachedAt = now
    } else if (state.spentCny < config.limitCny) {
      state.reachedAt = null
    }
  }
  return { ok: true }
}

function applyBudgetChange(data, body, store) {
  const scope = body !== null && typeof body === 'object' ? body.scope : undefined
  if (scope === 'timer') return applyTimerChange(data, body, store)
  if (scope === 'turnLimit') return applyTurnLimitChange(data, body, store)
  if (scope !== 'global' && scope !== 'session') return { ok: false, error: 'scope must be "global", "session", "turnLimit" or "timer"' }
  let entry
  let sessionId = null
  if (scope === 'global') {
    entry = data.global
  } else {
    sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    if (sessionId === '') return { ok: false, error: 'sessionId is required for the session scope' }
    entry = budgetEntryFor(data, sessionId, true)
  }
  if (body.mode !== undefined && body.mode !== 'remind' && body.mode !== 'pause') {
    return { ok: false, error: 'mode must be "remind" or "pause"' }
  }
  const now = Date.now()
  if (body.reset === true) {
    if (entry.task !== null && entry.task !== undefined) finishTask(store, scope, sessionId, entry, now, 'reset')
    entry.spentCny = 0
    entry.reachedAt = null
    if (entry.enabled) startTask(entry, now)
  }
  if (body.mode === 'remind' || body.mode === 'pause') entry.mode = body.mode
  if (typeof body.enabled === 'boolean' && body.enabled !== entry.enabled) {
    if (body.enabled) {
      entry.enabled = true
      if (entry.task !== null && entry.task !== undefined) pushSegment(entry.task, 'on', now)
      else if (entry.spentCny < entry.limitCny) startTask(entry, now)
    } else {
      entry.enabled = false
      if (entry.task !== null && entry.task !== undefined) pushSegment(entry.task, 'off', now)
    }
  }
  if (body.limitCny !== undefined) {
    const limit = Number(body.limitCny)
    if (!Number.isFinite(limit) || limit < 0 || limit > MAX_LIMIT_CNY) {
      return { ok: false, error: 'limitCny must be a number between 0 and 1000000' }
    }
    entry.limitCny = Math.round(limit * 10000) / 10000
  }
  /* Settle after the edit: a task that now meets its limit ends; an enabled budget
     with room and no active task starts a new countdown. */
  if (entry.enabled && entry.task !== null && entry.task !== undefined && entry.spentCny >= entry.limitCny) {
    finishTask(store, scope, sessionId, entry, now, 'exhausted')
  }
  if (entry.enabled && (entry.task === null || entry.task === undefined) && entry.spentCny < entry.limitCny) {
    startTask(entry, now)
  }
  if (entry.spentCny < entry.limitCny) {
    entry.reachedAt = null
  } else if (entry.enabled && (entry.reachedAt === null || entry.reachedAt === undefined)) {
    entry.reachedAt = now
  }
  return { ok: true }
}

function formatFileTime(ms) {
  const date = new Date(ms)
  const pad = (value) => String(value).padStart(2, '0')
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate())
    + '-' + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds())
}

function normalizeLedger(raw) {
  const data = raw !== null && typeof raw === 'object' ? raw : {}
  const last = {}
  if (data.last !== null && data.last !== undefined && typeof data.last === 'object') {
    for (const [currency, value] of Object.entries(data.last)) {
      if (typeof value === 'number' && Number.isFinite(value)) last[currency] = value
    }
  }
  const days = {}
  if (data.days !== null && data.days !== undefined && typeof data.days === 'object') {
    for (const [day, entry] of Object.entries(data.days)) {
      if (typeof day !== 'string' || day === '' || entry === null || entry === undefined || typeof entry !== 'object') continue
      const out = {}
      for (const [currency, value] of Object.entries(entry)) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) out[currency] = value
      }
      if (Object.keys(out).length > 0) days[day] = out
    }
  }
  return { version: 1, last, days }
}

function normalizeManualActual(raw) {
  const data = raw !== null && typeof raw === 'object' ? raw : {}
  const days = {}
  if (data.days !== null && data.days !== undefined && typeof data.days === 'object') {
    for (const [day, value] of Object.entries(data.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) days[day] = value
    }
  }
  return { version: 1, days }
}

function normalizeAux(raw) {
  const data = raw !== null && typeof raw === 'object' ? raw : {}
  const days = {}
  if (data.days !== null && data.days !== undefined && typeof data.days === 'object') {
    for (const [day, value] of Object.entries(data.days)) {
      if (typeof day !== 'string' || day === '' || value === null || value === undefined || typeof value !== 'object') continue
      const cost = typeof value.cost === 'number' && Number.isFinite(value.cost) && value.cost >= 0 ? value.cost : 0
      const sessions = {}
      const purposes = {}
      if (value.sessions !== null && value.sessions !== undefined && typeof value.sessions === 'object') {
        for (const [sessionId, amount] of Object.entries(value.sessions)) {
          if (sessionId !== '' && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) sessions[sessionId] = amount
        }
      }
      if (value.purposes !== null && value.purposes !== undefined && typeof value.purposes === 'object') {
        for (const [purpose, amount] of Object.entries(value.purposes)) {
          if (purpose !== '' && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) purposes[purpose] = amount
        }
      }
      if (cost > 0 || Object.keys(sessions).length > 0 || Object.keys(purposes).length > 0) {
        days[day] = { cost, sessions, purposes }
      }
    }
  }
  return { version: 1, days }
}

function createBudgetStore() {
  const paths = budgetPaths()
  let data
  try {
    data = normalizeBudget(JSON.parse(readFileSync(paths.file, 'utf8')))
  } catch {
    try {
      data = normalizeBudget(JSON.parse(readFileSync(paths.legacyFile, 'utf8')))
    } catch {
      data = normalizeBudget(null)
    }
  }
  let ledger
  try {
    ledger = normalizeLedger(JSON.parse(readFileSync(paths.actualFile, 'utf8')))
  } catch {
    ledger = normalizeLedger(null)
  }
  let aux
  try {
    aux = normalizeAux(JSON.parse(readFileSync(paths.auxFile, 'utf8')))
  } catch {
    aux = normalizeAux(null)
  }
  let manual
  try {
    manual = normalizeManualActual(JSON.parse(readFileSync(paths.manualActualFile, 'utf8')))
  } catch {
    manual = normalizeManualActual(null)
  }
  const recent = []
  try {
    for (const name of readdirSync(paths.tasksDir)) {
      if (!name.endsWith('.json')) continue
      try {
        const record = JSON.parse(readFileSync(join(paths.tasksDir, name), 'utf8'))
        if (record !== null && typeof record === 'object' && typeof record.id === 'string') recent.push(record)
      } catch { /* skip an unreadable task file */ }
    }
    recent.sort((left, right) => (right.endedAt || 0) - (left.endedAt || 0))
    if (recent.length > 40) recent.length = 40
  } catch { /* the tasks folder appears with the first finished task */ }
  return {
    get data() { return data },
    turnStates: new Map(),
    tasksDir: paths.tasksDir,
    recentTasks: () => recent.filter((record) => record.kind !== 'timer').slice(0, 20),
    recentTimerTasks: () => recent.filter((record) => record.kind === 'timer').slice(0, 20),
    actualDays: () => ledger.days,
    manualActualDays: () => manual.days,
    /* A manually recorded platform daily actual; null clears the override. */
    setManualActual(day, amount) {
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
      if (amount === null || amount === undefined) {
        delete manual.days[day]
      } else {
        const numeric = Number(amount)
        if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1e6) return false
        manual.days[day] = round6(numeric)
      }
      try {
        mkdirSync(dirname(paths.manualActualFile), { recursive: true })
        writeFileSync(paths.manualActualFile, JSON.stringify(manual, null, 2), 'utf8')
        return true
      } catch (error) {
        console.error('[balance-widget] saving manual actual failed:', error)
        return false
      }
    },
    auxDays: () => aux.days,
    /* Book one auxiliary model call (title/auto-review/web-search/etc.) by local day and session. */
    recordAux(sessionId, purpose, cost, at) {
      if (!(typeof cost === 'number' && Number.isFinite(cost) && cost > 0)) return
      const day = dayKeyOf(at)
      const entry = aux.days[day] === undefined
        ? (aux.days[day] = { cost: 0, sessions: {}, purposes: {} })
        : aux.days[day]
      entry.cost = round6((entry.cost || 0) + cost)
      if (typeof sessionId === 'string' && sessionId !== '') {
        entry.sessions[sessionId] = round6((entry.sessions[sessionId] || 0) + cost)
      }
      const purposeKey = typeof purpose === 'string' && purpose !== '' ? purpose : 'other'
      entry.purposes[purposeKey] = round6((entry.purposes[purposeKey] || 0) + cost)
      try {
        mkdirSync(dirname(paths.auxFile), { recursive: true })
        writeFileSync(paths.auxFile, JSON.stringify(aux, null, 2), 'utf8')
      } catch (error) {
        console.error('[balance-widget] saving auxiliary usage failed:', error)
      }
    },
    recordBalance(wallets, bonusWallets, at) {
      const totals = {}
      for (const wallet of [...wallets, ...bonusWallets]) {
        if (wallet === null || wallet === undefined || typeof wallet !== 'object') continue
        const currency = typeof wallet.currency === 'string' && wallet.currency !== '' ? wallet.currency : 'CNY'
        const value = Number(wallet.balance)
        if (!Number.isFinite(value)) continue
        totals[currency] = (totals[currency] || 0) + value
      }
      if (Object.keys(totals).length === 0) return
      const day = dayKeyOf(at)
      const currencies = new Set([...Object.keys(ledger.last), ...Object.keys(totals)])
      let changed = false
      for (const currency of currencies) {
        const now = totals[currency] === undefined ? 0 : totals[currency]
        const previous = ledger.last[currency]
        if (typeof previous === 'number' && Number.isFinite(previous)) {
          const spent = previous - now
          if (spent > 1e-6) {
            const entry = ledger.days[day] === undefined ? (ledger.days[day] = {}) : ledger.days[day]
            entry[currency] = round6((entry[currency] || 0) + spent)
            changed = true
          }
        }
        if (now !== previous) {
          ledger.last[currency] = now
          changed = true
        }
      }
      if (changed) {
        try {
          mkdirSync(dirname(paths.actualFile), { recursive: true })
          writeFileSync(paths.actualFile, JSON.stringify(ledger, null, 2), 'utf8')
        } catch (error) {
          console.error('[balance-widget] saving actual ledger failed:', error)
        }
      }
    },
    save() {
      try {
        mkdirSync(dirname(paths.file), { recursive: true })
        writeFileSync(paths.file, JSON.stringify(data, null, 2), 'utf8')
      } catch (error) {
        console.error('[balance-widget] saving budget failed:', error)
      }
    },
    appendTask(record) {
      recent.unshift(record)
      if (recent.length > 40) recent.length = 40
      try {
        mkdirSync(paths.tasksDir, { recursive: true })
        const safeId = String(record.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)
        const safeSession = record.sessionId === null || record.sessionId === undefined
          ? ''
          : '-' + String(record.sessionId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)
        const name = formatFileTime(record.endedAt) + '-' + record.scope + safeSession + '-' + safeId + '.json'
        writeFileSync(join(paths.tasksDir, name), JSON.stringify(record, null, 2), 'utf8')
      } catch (error) {
        console.error('[balance-widget] saving task record failed:', error)
      }
    },
  }
}

function isDeepSeekCall(options) {
  const provider = options !== null && options !== undefined ? String(options.provider || '') : ''
  const model = options !== null && options !== undefined ? String(options.model || '') : ''
  return /deepseek/i.test(provider) || /deepseek/i.test(model)
}

function budgetError(message) {
  const error = new Error(message)
  error.name = 'BudgetExhaustedError'
  error.code = 'BUDGET_EXHAUSTED'
  return error
}

function budgetJson(res, status, body) {
  if (res.writableEnded) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function readRequestBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    let settled = false
    const finish = (value) => { if (!settled) { settled = true; resolve(value) } }
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 65536) { finish(''); req.destroy() }
    })
    req.on('end', () => finish(raw))
    req.on('error', () => finish(''))
    req.on('close', () => finish(raw))
  })
}

function sameOrigin(req) {
  const origin = req.headers !== undefined && req.headers !== null ? req.headers.origin : undefined
  if (origin === undefined || origin === null || origin === '') return true
  const host = req.headers.host
  try {
    return new URL(String(origin)).host === host
  } catch {
    return false
  }
}

/** Identify the web-search provider's direct Messages call from its URL and body. */
function searchRequestInfo(input, init) {
  try {
    const url = typeof input === 'string'
      ? input
      : (input !== null && input !== undefined && typeof input.url === 'string' ? input.url : '')
    const method = String(init !== null && init !== undefined && init.method !== undefined
      ? init.method
      : (input !== null && input !== undefined && typeof input.method === 'string' ? input.method : 'GET')).toUpperCase()
    const bodyText = init !== null && init !== undefined && typeof init.body === 'string' ? init.body : null
    if (method !== 'POST' || bodyText === null || !bodyText.includes('web_search_20250305')
      || !/\/messages(?:\?|$|\/)/.test(url)) return null
    const body = JSON.parse(bodyText)
    if (body === null || body === undefined || !Array.isArray(body.tools)) return null
    if (!body.tools.some((tool) => tool !== null && tool !== undefined && tool.type === 'web_search_20250305')) return null
    return { model: typeof body.model === 'string' ? body.model : '' }
  } catch {
    return null
  }
}

/* The initiating agent session for a call running inside its tool/LLM context. */
function initiatorSessionId(ctx) {
  try {
    const agents = ctx !== null && ctx !== undefined && typeof ctx.get === 'function' ? ctx.get('agents') : undefined
    const initiator = agents !== null && agents !== undefined && typeof agents.currentInitiator === 'function'
      ? agents.currentInitiator()
      : undefined
    const id = initiator !== null && initiator !== undefined
      && initiator.session !== null && initiator.session !== undefined
      ? initiator.session.id
      : undefined
    return typeof id === 'string' && id !== '' ? id : null
  } catch {
    return null
  }
}

/* ── Plugin entry ─────────────────────────────────────────────────────────── */

export async function apply(ctx) {
  const budget = createBudgetStore()

  /* Resume countdowns that were enabled before the last restart. */
  let resumed = false
  for (const entry of [budget.data.global, ...Object.values(budget.data.sessions)]) {
    if (entry.enabled && (entry.task === null || entry.task === undefined) && entry.spentCny < entry.limitCny) {
      startTask(entry, Date.now())
      resumed = true
    }
  }
  for (const entry of [budget.data.timers.global, ...Object.values(budget.data.timers.sessions)]) {
    if (entry.enabled && (entry.task === null || entry.task === undefined)) {
      startTask(entry, Date.now())
      resumed = true
    }
  }
  if (resumed) budget.save()

  /* Track each turn's conversation-model spending (assistant calls and compaction)
     for the per-turn limit. The tracker is in memory; configuration lives in budget.json. */
  ctx.on('session/event', (session, event) => {
    const sid = session !== null && session !== undefined && typeof session.id === 'string' ? session.id : ''
    if (sid === '' || event === null || event === undefined) return
    if (event.type === 'turn/start') {
      const turn = event.data !== null && event.data !== undefined && typeof event.data.turn === 'number' ? event.data.turn : NaN
      if (!Number.isFinite(turn)) return
      const previous = budget.turnStates.get(sid)
      if (previous === undefined || previous.turn !== turn) {
        budget.turnStates.set(sid, { turn, spentCny: 0, reachedAt: null, active: true })
      } else {
        previous.active = true
      }
    } else if (event.type === 'turn/end') {
      const state = budget.turnStates.get(sid)
      if (state !== undefined) state.active = false
    }
  })
  ctx.on('session/disposed', (session) => {
    const sid = session !== null && session !== undefined && typeof session.id === 'string' ? session.id : ''
    if (sid !== '') budget.turnStates.delete(sid)
  })

  /* Gate every DeepSeek model call and book its settled cost into the budgets
     that were enabled when the request started. */
  ctx.on('llm/stream', (options, next) => {
    if (!isDeepSeekCall(options)) return next()
    const model = options !== null && options !== undefined ? String(options.model || '') : ''
    const sessionId = options !== null && options !== undefined
      && typeof options.sessionId === 'string' && options.sessionId !== ''
      ? options.sessionId : null
    const purpose = options !== null && options !== undefined
      && typeof options.purpose === 'string' && options.purpose !== ''
      ? options.purpose : null
    /* Declared auxiliary purposes, plus session-less calls (e.g. translation).
       Compaction is folded from its own session event instead. */
    const auxPurpose = purpose !== null ? purpose : (sessionId === null ? 'other' : null)
    const startedAt = Date.now()
    const sessionEntry = sessionId === null ? undefined : budgetEntryFor(budget.data, sessionId, false)
    const reason = budgetBlockReason(budget.data, sessionId)
    if (reason !== null) {
      return (async function* () {
        throw budgetError(reason)
      })()
    }
    const countsTurn = sessionId !== null && (purpose === null || purpose === 'compaction')
    const turnStateAtStart = countsTurn ? budget.turnStates.get(sessionId) : undefined
    const turnConfig = sessionEntry !== undefined ? sessionEntry.turnLimit : undefined
    const turnLimitActive = countsTurn && turnConfig !== undefined && turnConfig.enabled === true
    if (turnLimitActive && turnConfig.mode !== 'remind'
      && turnStateAtStart !== undefined && turnStateAtStart.active === true
      && turnStateAtStart.spentCny >= turnConfig.limitCny) {
      const fixed = (value) => '¥' + Number(value).toFixed(2)
      const turnReason = '当前对话的本轮额度已用完：本轮已用 ' + fixed(turnStateAtStart.spentCny)
        + ' / 每轮上限 ' + fixed(turnConfig.limitCny)
        + '。本轮后续 DeepSeek 调用已暂停；发送下一条消息会重新开始一轮，或可在侧栏余额面板重置本轮额度/调高上限。'
      return (async function* () {
        throw budgetError(turnReason)
      })()
    }
    const globalCounting = budget.data.global.enabled
    const sessionCounting = sessionEntry !== undefined && sessionEntry.enabled
    const timerGlobalCounting = budget.data.timers.global.enabled === true
    const timerSessionEntry = sessionId === null ? undefined : timerEntryFor(budget.data, 'session', sessionId, false)
    const timerSessionCounting = timerSessionEntry !== undefined && timerSessionEntry.enabled === true
    const stream = Promise.resolve().then(() => next())
    return (async function* () {
      let usage
      try {
        for await (const chunk of await stream) {
          if (chunk !== null && chunk !== undefined && chunk.type === 'usage' && chunk.usage !== undefined) usage = chunk.usage
          yield chunk
        }
      } finally {
        if (usage !== undefined) {
          const cost = costOf(usage, model, startedAt)
          if (auxPurpose !== null && auxPurpose !== 'compaction') {
            budget.recordAux(sessionId, auxPurpose, cost, startedAt)
          }
          const settledAt = Date.now()
          let changed = false
          if (globalCounting) {
            bookSpend(budget, 'global', null, budget.data.global, cost, settledAt)
            changed = true
          }
          if (sessionCounting && sessionEntry !== undefined) {
            bookSpend(budget, 'session', sessionId, sessionEntry, cost, settledAt)
            changed = true
          }
          if (timerGlobalCounting) {
            addTimerSpend(budget.data.timers.global, cost)
            changed = true
          }
          if (timerSessionCounting && timerSessionEntry !== undefined) {
            addTimerSpend(timerSessionEntry, cost)
            changed = true
          }
          if (turnLimitActive && turnStateAtStart !== undefined && budget.turnStates.get(sessionId) === turnStateAtStart) {
            turnStateAtStart.spentCny = round6(turnStateAtStart.spentCny + cost)
            if (turnStateAtStart.spentCny >= turnConfig.limitCny
              && (turnStateAtStart.reachedAt === null || turnStateAtStart.reachedAt === undefined)) {
              turnStateAtStart.reachedAt = settledAt
            }
          }
          if (changed) budget.save()
        }
      }
    })()
  })

  /* The DeepSeek web-search provider calls the Messages endpoint with its own fetch
     and discards the response usage. Observe that path so its cost is not invisible. */
  const originalFetch = globalThis.fetch
  if (typeof originalFetch === 'function') {
    const wrappedFetch = async (input, init) => {
      const info = searchRequestInfo(input, init)
      const at = Date.now()
      const sessionId = info !== null ? initiatorSessionId(ctx) : null
      const globalCounting = info !== null && budget.data.global.enabled
      const sessionEntry = info !== null && sessionId !== null ? budgetEntryFor(budget.data, sessionId, false) : undefined
      const sessionCounting = sessionEntry !== undefined && sessionEntry.enabled
      const timerGlobalCounting = info !== null && budget.data.timers.global.enabled === true
      const timerSessionEntry = info !== null && sessionId !== null ? timerEntryFor(budget.data, 'session', sessionId, false) : undefined
      const timerSessionCounting = timerSessionEntry !== undefined && timerSessionEntry.enabled === true
      const response = await originalFetch(input, init)
      if (info !== null) {
        try {
          const copy = response.clone()
          void copy.json().then((payload) => {
            const usage = usageOfAnthropicPayload(payload)
            if (usage === undefined) return
            const payloadModel = payload !== null && payload !== undefined && typeof payload.model === 'string'
              ? payload.model : ''
            const model = info.model !== '' ? info.model : payloadModel
            const cost = costOf(usage, model, at)
            if (!(cost > 0)) return
            budget.recordAux(sessionId, 'web-search', cost, at)
            let changed = false
            if (globalCounting) {
              bookSpend(budget, 'global', null, budget.data.global, cost, at)
              changed = true
            }
            if (sessionCounting && sessionEntry !== undefined) {
              bookSpend(budget, 'session', sessionId, sessionEntry, cost, at)
              changed = true
            }
            if (timerGlobalCounting) {
              addTimerSpend(budget.data.timers.global, cost)
              changed = true
            }
            if (timerSessionCounting && timerSessionEntry !== undefined) {
              addTimerSpend(timerSessionEntry, cost)
              changed = true
            }
            if (changed) budget.save()
          }).catch(() => {})
        } catch { /* an opaque response cannot expose usage */ }
      }
      return response
    }
    globalThis.fetch = wrappedFetch
    ctx.effect(() => () => {
      if (globalThis.fetch === wrappedFetch) globalThis.fetch = originalFetch
    }, 'balance-widget: web search usage observer')
  }

  ctx.inject(['webServer'], (scope) => {
    const dispose = scope.webServer.register({
      kind: 'exact',
      path: BUDGET_ROUTE,
      auth: 'anonymous',
      handler: async (req, res) => {
        const method = String(req.method || 'GET').toUpperCase()
        if (method === 'GET') {
          const url = new URL(req.url || '/', 'http://localhost')
          budgetJson(res, 200, budgetResponse(budget.data, url.searchParams.get('session') || '', budget))
          return
        }
        if (method !== 'POST') {
          budgetJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        if (!sameOrigin(req)) {
          budgetJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
          return
        }
        const raw = await readRequestBody(req)
        let body
        try {
          body = raw === '' ? {} : JSON.parse(raw)
        } catch {
          budgetJson(res, 400, { ok: false, error: 'invalid JSON body' })
          return
        }
        const result = applyBudgetChange(budget.data, body, budget)
        if (!result.ok) {
          budgetJson(res, 400, { ok: false, error: result.error })
          return
        }
        budget.save()
        const sessionId = body !== null && typeof body === 'object' && typeof body.sessionId === 'string'
          ? body.sessionId : ''
        budgetJson(res, 200, budgetResponse(budget.data, sessionId, budget))
      },
    })
    scope.effect(() => dispose, 'balance-widget: budget route')
    const disposeBalance = scope.webServer.register({
      kind: 'exact',
      path: '/balance-widget/api/balance-snapshot',
      auth: 'anonymous',
      handler: async (req, res) => {
        const method = String(req.method || 'GET').toUpperCase()
        if (method !== 'POST') {
          budgetJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        if (!sameOrigin(req)) {
          budgetJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
          return
        }
        const raw = await readRequestBody(req)
        let body
        try {
          body = raw === '' ? {} : JSON.parse(raw)
        } catch {
          budgetJson(res, 400, { ok: false, error: 'invalid JSON body' })
          return
        }
        const wallets = body !== null && typeof body === 'object' && Array.isArray(body.wallets) ? body.wallets : []
        const bonusWallets = body !== null && typeof body === 'object' && Array.isArray(body.bonusWallets) ? body.bonusWallets : []
        budget.recordBalance(wallets, bonusWallets, Date.now())
        budgetJson(res, 200, { ok: true, actualDays: budget.actualDays() })
      },
    })
    scope.effect(() => disposeBalance, 'balance-widget: balance snapshot route')
    const disposeActual = scope.webServer.register({
      kind: 'exact',
      path: ACTUAL_ROUTE,
      auth: 'anonymous',
      handler: async (req, res) => {
        const method = String(req.method || 'GET').toUpperCase()
        if (method !== 'POST') {
          budgetJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        if (!sameOrigin(req)) {
          budgetJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
          return
        }
        const raw = await readRequestBody(req)
        let body
        try {
          body = raw === '' ? {} : JSON.parse(raw)
        } catch {
          budgetJson(res, 400, { ok: false, error: 'invalid JSON body' })
          return
        }
        const day = body !== null && typeof body === 'object' && typeof body.day === 'string' ? body.day : ''
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          budgetJson(res, 400, { ok: false, error: 'day must be YYYY-MM-DD' })
          return
        }
        const amount = body !== null && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'amount')
          ? body.amount : null
        if (amount !== null && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 1e6)) {
          budgetJson(res, 400, { ok: false, error: 'amount must be null or a number between 0 and 1000000' })
          return
        }
        if (!budget.setManualActual(day, amount)) {
          budgetJson(res, 400, { ok: false, error: 'could not save manual actual' })
          return
        }
        budgetJson(res, 200, { ok: true, manualActualDays: budget.manualActualDays() })
      },
    })
    scope.effect(() => disposeActual, 'balance-widget: manual actual route')
  })

  await ctx.sessionProjections.register(exactUsageCostProjection)
}

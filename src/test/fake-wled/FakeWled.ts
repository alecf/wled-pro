/**
 * A stateful, transport-agnostic fake WLED device.
 *
 * Adapters call `handle()` for HTTP and `connect()` for WebSocket clients.
 * Tests read `sim.state` / `sim.presets` / `sim.files` directly, push external
 * changes with `applyState()`, and inject faults with `fail()` / `latency()` /
 * `goOffline()`.
 */
import type { WledInfo, WledPresetsFile } from '@/types/wled'
import { type FailOptions, Faults } from './faults'
import { minimalFixture } from './fixtures/minimal'
import { isStatePath, matches } from './matcher'
import { route } from './router'
import { applyConfigUpdate } from './semantics/config'
import { liveFrameBinary, liveJson } from './semantics/live'
import { applyStateUpdate, type DeviceModel } from './semantics/state'
import { clone, deepMergeInto, isPlainObject, parseJson } from './semantics/values'
import type {
  DeepPartial,
  JsonObject,
  RecordedRequest,
  RequestMatcher,
  RequestVia,
  SimRequest,
  SimResponse,
  SimState,
  SimWsClient,
  SimWsConnection,
  WledFixture,
} from './types'

export interface FakeWledOptions {
  /** Device to boot (default: the hand-built minimal fixture). */
  fixture?: WledFixture
  /** Deep-partial overrides applied on top of the fixture (arrays replace). */
  overrides?: DeepPartial<Pick<WledFixture, 'state' | 'info' | 'cfg' | 'presets' | 'files'>>
  /**
   * What POST /json/state answers with. Real WLED answers `{"success":true}`
   * unless the body contains `v: true` (then the full state). Default 'success'.
   */
  postResponse?: 'success' | 'state'
  /** How long the device is unreachable after /reset or /update (default 0). */
  rebootDowntimeMs?: number
  /** Max concurrent WebSocket clients; the oldest is dropped (default 4, like ESP32). */
  maxWsClients?: number
  /**
   * Also send the live client a frame this often, like WLED (~40 ms). Default 0: frames only
   * when the stream starts and after each state change, so unit tests stay deterministic.
   */
  liveFrameIntervalMs?: number
  now?: () => number
  random?: () => number
}

type Events = {
  broadcast: (message: string) => void
  request: (req: RecordedRequest) => void
  stateChange: (state: SimState) => void
}

export interface WaitOptions {
  timeout?: number
}

export class FakeWled {
  readonly options: Required<Omit<FakeWledOptions, 'overrides'>> &
    Pick<FakeWledOptions, 'overrides'>

  state!: SimState
  /** Segment slot count, including deleted-but-not-purged slots (see semantics/segments.ts) */
  private segmentSlots = { count: 0 }
  info!: WledInfo
  cfg!: JsonObject
  presets!: WledPresetsFile
  files!: Map<string, string>
  effects!: string[]
  palettes!: string[]
  fxdata!: string[]
  palx!: WledFixture['palx']
  nodes!: WledFixture['nodes']
  net!: WledFixture['net']

  /** Every request seen (HTTP, WS messages and external `applyState` calls). */
  readonly requests: RecordedRequest[] = []

  private readonly faults: Faults
  private clients: SimWsClient[] = []
  /** The client receiving the live LED stream (`{"lv":true}`); WLED has at most one */
  private liveClient: SimWsClient | null = null
  private liveTimer: ReturnType<typeof setInterval> | null = null
  private listeners: { [K in keyof Events]: Set<Events[K]> } = {
    broadcast: new Set(),
    request: new Set(),
    stateChange: new Set(),
  }

  constructor(options: FakeWledOptions = {}) {
    this.options = {
      fixture: options.fixture ?? minimalFixture(),
      overrides: options.overrides,
      postResponse: options.postResponse ?? 'success',
      rebootDowntimeMs: options.rebootDowntimeMs ?? 0,
      maxWsClients: options.maxWsClients ?? 4,
      liveFrameIntervalMs: options.liveFrameIntervalMs ?? 0,
      now: options.now ?? (() => Date.now()),
      random: options.random ?? Math.random,
    }
    this.faults = new Faults(() => this.options.now())
    this.load()
  }

  // ---------------------------------------------------------------------------
  // Lifecycle

  /** Restore fixture state; clear recorded requests, faults and WS clients (listeners stay). */
  reset(): void {
    this.dropWsClients()
    this.requests.length = 0
    this.faults.clear()
    this.load()
  }

  /** Deep copy of the device's mutable data, handy for assertions and debugging. */
  snapshot() {
    return clone({
      state: this.state,
      info: this.info,
      cfg: this.cfg,
      presets: this.presets,
      files: Object.fromEntries(this.files),
    })
  }

  /** Simulate a reboot: drop WS clients and go offline for `rebootDowntimeMs`. */
  reboot(): void {
    this.dropWsClients()
    if (this.options.rebootDowntimeMs > 0) this.faults.goOffline(this.options.rebootDowntimeMs)
    this.info.uptime = 0
  }

  private load(factoryDefaults = false) {
    const fx = clone(this.options.fixture)
    if (this.options.overrides && !factoryDefaults) {
      deepMergeInto(fx as unknown as JsonObject, clone(this.options.overrides) as JsonObject)
    }
    this.state = fx.state
    this.segmentSlots = { count: Math.max(0, ...fx.state.seg.map((s) => s.id + 1)) }
    this.info = fx.info
    this.cfg = fx.cfg
    this.presets = fx.presets
    this.files = new Map(Object.entries(fx.files))
    this.effects = fx.effects
    this.palettes = fx.palettes
    this.fxdata = fx.fxdata
    this.palx = fx.palx
    this.nodes = fx.nodes
    this.net = fx.net
    this.info.fxcount = this.effects.length
    this.info.palcount = this.palettes.length
    this.syncDerivedInfo()
  }

  /** Factory reset (POST /reset with FR=1): fixture defaults without overrides. */
  factoryReset(): void {
    this.load(true)
  }

  // ---------------------------------------------------------------------------
  // State

  /**
   * Apply a state update as if it came from somewhere other than the app under
   * test (another phone, a button, a schedule). Broadcasts to WS clients.
   */
  applyState(update: JsonObject, opts: { source?: RequestVia } = {}): void {
    this.record({
      method: 'POST',
      path: '/json/state',
      query: '',
      json: update,
      via: opts.source ?? 'external',
    })
    this.applyStateInternal(update)
  }

  /** @internal used by the router and WS handling. */
  applyStateInternal(update: JsonObject): void {
    applyStateUpdate(this.model(), update)
    this.syncDerivedInfo()
    this.emit('stateChange', this.state)
    this.broadcast()
  }

  /** @internal */
  applyConfig(patch: JsonObject): void {
    applyConfigUpdate(this.cfg, this.info, patch)
  }

  /**
   * Every decoded state mutation the app sent via HTTP or WS (excludes pure
   * `{v:true}`, external `applyState()` calls and requests failed by a fault).
   */
  stateUpdates(): JsonObject[] {
    return this.requests
      .filter(
        (r) =>
          !r.failed &&
          (r.via === 'ws' || (r.via === 'http' && r.method === 'POST' && isStatePath(r.path))) &&
          isMutation(r.json, r.via),
      )
      .map((r) => r.json as JsonObject)
  }

  private model(): DeviceModel {
    return {
      state: this.state,
      slots: this.segmentSlots,
      presets: this.presets,
      ledCount: this.info.leds.count,
      maxSeg: this.info.leds.maxseg,
      fxCount: this.effects.length,
      palCount: this.palettes.length,
      random: this.options.random,
    }
  }

  private syncDerivedInfo() {
    const leds = this.info.leds as WledInfo['leds'] & { seglc?: number[] }
    if (Array.isArray(leds.seglc)) leds.seglc = this.state.seg.map((_, i) => leds.seglc?.[i] ?? 1)
  }

  // ---------------------------------------------------------------------------
  // HTTP

  /** Handle one HTTP request. Used by every adapter. */
  async handle(req: SimRequest): Promise<SimResponse> {
    if (req.method === 'OPTIONS') {
      // An unreachable device cannot answer a CORS preflight either.
      if (this.faults.isOffline()) return { status: 0, networkError: true }
      return { status: 204, headers: corsHeaders() }
    }
    const rec = this.record({
      method: req.method,
      path: req.path,
      query: req.query.toString(),
      json: typeof req.body === 'string' ? parseJson(req.body) : undefined,
      body: req.body,
      via: 'http',
    })
    const delay = this.faults.delayFor(req)
    if (delay > 0) await new Promise((r) => setTimeout(r, delay))
    const failure = this.faults.takeFailure(req)
    if (failure) rec.failed = true
    const res = failure ?? route(this, req)
    return { ...res, headers: { ...corsHeaders(), ...res.headers } }
  }

  // ---------------------------------------------------------------------------
  // WebSocket

  /** Register a WebSocket client. Sends the initial `{state, info}` immediately. */
  connect(client: SimWsClient): SimWsConnection {
    if (this.faults.isOffline()) {
      client.close()
      return { receive: () => {}, close: () => {} }
    }
    while (this.clients.length >= this.options.maxWsClients) {
      this.clients.shift()?.close()
    }
    this.clients.push(client)
    client.send(this.fullMessage())
    return {
      receive: (message) => this.receiveWs(client, message),
      close: () => {
        this.clients = this.clients.filter((c) => c !== client)
        if (this.liveClient === client) this.setLiveClient(null)
      },
    }
  }

  /** Number of currently connected WebSocket clients. */
  get wsClientCount(): number {
    return this.clients.length
  }

  /** Close every WebSocket connection (clients will typically reconnect). */
  dropWsClients(): void {
    const clients = this.clients
    this.clients = []
    this.setLiveClient(null)
    for (const c of clients) c.close()
  }

  private receiveWs(client: SimWsClient, message: string) {
    const json = parseJson(message)
    this.record({ method: 'WS', path: '/ws', query: '', json, via: 'ws' })
    if (!isPlainObject(json)) return // WLED ignores bad JSON
    const body = json
    const onlyV = body.v === true && Object.keys(body).length === 1
    if (!onlyV && 'lv' in body) {
      // Like ws.cpp: a message with `lv` only sets the live client (anything else in it is
      // ignored). Another client asking takes the stream over; `lv: false` from anyone stops it.
      this.setLiveClient(body.lv ? client : null)
      this.sendLiveFrame()
      return
    }
    if (!isMutation(body, 'ws')) {
      if (body.v) client.send(this.fullMessage())
      return
    }
    this.applyStateInternal(body)
  }

  private fullMessage(): string {
    return JSON.stringify({ state: this.state, info: this.info })
  }

  private broadcast() {
    const message = this.fullMessage()
    for (const c of this.clients) c.send(message)
    this.emit('broadcast', message)
    this.sendLiveFrame()
  }

  /** Set (or clear) the live client, and run the frame timer while there is one */
  private setLiveClient(client: SimWsClient | null) {
    this.liveClient = client
    if (this.liveTimer) clearInterval(this.liveTimer)
    this.liveTimer = null
    if (client && this.options.liveFrameIntervalMs > 0) {
      this.liveTimer = setInterval(() => this.sendLiveFrame(), this.options.liveFrameIntervalMs)
    }
  }

  /**
   * Send the live client a frame: when the stream starts, after every state change, and every
   * `liveFrameIntervalMs` if set (real WLED sends one every ~40 ms).
   */
  private sendLiveFrame() {
    this.liveClient?.send(liveFrameBinary(this.state, this.info.leds.count))
  }

  /** `/json/live` @internal */
  liveJson() {
    return liveJson(this.state, this.info.leds.count)
  }

  /** True while a WebSocket client receives the live LED stream */
  get isStreamingLive(): boolean {
    return this.liveClient !== null
  }

  // ---------------------------------------------------------------------------
  // Faults

  fail(match: RequestMatcher, options?: FailOptions): void {
    this.faults.fail(match, options)
  }

  latency(rule: number | { match?: RequestMatcher; ms: number }): void {
    this.faults.latency(rule)
  }

  /** Refuse HTTP and WS for `ms` (or until `goOnline()`), dropping current WS clients. */
  goOffline(ms?: number): void {
    this.faults.goOffline(ms)
    this.dropWsClients()
  }

  goOnline(): void {
    this.faults.goOnline()
  }

  get isOffline(): boolean {
    return this.faults.isOffline()
  }

  // ---------------------------------------------------------------------------
  // Events & waiting

  on<K extends keyof Events>(event: K, fn: Events[K]): () => void {
    this.listeners[event].add(fn)
    return () => this.listeners[event].delete(fn)
  }

  private emit<K extends keyof Events>(event: K, ...args: Parameters<Events[K]>) {
    for (const fn of this.listeners[event]) (fn as (...a: Parameters<Events[K]>) => void)(...args)
  }

  private record(r: Omit<RecordedRequest, 'ts'>): RecordedRequest {
    const rec: RecordedRequest = { ...r, ts: this.options.now() }
    this.requests.push(rec)
    this.emit('request', rec)
    return rec
  }

  /** Resolve with the first recorded (past or future) request matching `matcher`. */
  waitForRequest(matcher: RequestMatcher, opts: WaitOptions = {}): Promise<RecordedRequest> {
    const found = this.requests.find((r) => matches(matcher, r))
    if (found) return Promise.resolve(found)
    return this.waitFor('request', (r) => matches(matcher, r), opts, `request ${String(matcher)}`)
  }

  /** Resolve once `predicate(state)` holds (checked now and after every state change). */
  waitForState(predicate: (s: SimState) => boolean, opts: WaitOptions = {}): Promise<SimState> {
    if (predicate(this.state)) return Promise.resolve(this.state)
    return this.waitFor('stateChange', predicate, opts, 'state predicate')
  }

  private waitFor<K extends 'request' | 'stateChange'>(
    event: K,
    predicate: (arg: Parameters<Events[K]>[0]) => boolean,
    { timeout = 2000 }: WaitOptions,
    label: string,
  ): Promise<Parameters<Events[K]>[0]> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off()
        reject(new Error(`FakeWled: timed out after ${timeout}ms waiting for ${label}`))
      }, timeout)
      const off = this.on(event, ((arg: Parameters<Events[K]>[0]) => {
        if (!predicate(arg)) return
        clearTimeout(timer)
        off()
        resolve(arg)
      }) as Events[K])
    })
  }
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  }
}

/**
 * True if a state body does more than request data (`v`) or, over the WebSocket, a live
 * stream (`lv`: WLED ignores everything else in a WS message that has it; HTTP applies it).
 */
function isMutation(json: unknown, via: RequestVia): boolean {
  if (!isPlainObject(json)) return false
  if (via === 'ws' && 'lv' in json) return false
  return Object.keys(json).some((k) => k !== 'v' && k !== 'lv')
}

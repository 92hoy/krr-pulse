/**
 * useBrokerArena — single source of truth for the dashboard.
 *
 * - Picks the transport: LIVE (backend reachable) or DEMO (in-browser engine).
 * - Tracks one runId per scenario channel and drops events from stale runs.
 * - Folds the event stream into UI state (lanes, milestone feed, cards).
 */
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { DemoSimulationEngine } from '../engine/demoSimulationEngine';
import { LiveArenaTransport, probeBackend } from '../engine/sseClient';
import { BROKER_META } from '../lib/brokers';
import { fmtInt } from '../lib/format';
import {
  BROKERS,
  type ArenaEvent,
  type ArenaMode,
  type ArenaState,
  type ArenaTransport,
  type BrokerId,
  type ConnectionStatus,
  type DlqLaneState,
  type DlqSummary,
  type FeedItem,
  type LaneState,
  type ReplayLaneState,
  type SpikeLaneState,
} from '../types/brokerArena';

export const TOTAL_ORDERS = 2000;
export const REPLAY_FROM = 0;
export const SPIKE_COUNT = 10000;
export const POISON_BAD = 50;
export const POISON_GOOD = 150;
export const CONSUMER_DELAY_MS = 50;
const FEED_LIMIT = 8;

type Channel = 'race' | 'replay' | 'spike' | 'poison';

interface InternalState extends ArenaState {
  awaiting: Record<Channel, boolean>;
}

type Action =
  | { type: 'EVENT'; event: ArenaEvent }
  | { type: 'COMMAND'; channel: Channel; kind?: 'POISON' | 'REPLAY' }
  | { type: 'RUN_ID'; channel: Channel; runId: string }
  | { type: 'COMMAND_FAILED'; channel: Channel; message: string }
  | { type: 'DELAY'; delayMs: number }
  | { type: 'RESET' }
  | { type: 'MODE'; mode: ArenaMode; connection: ConnectionStatus; notice: string | null }
  | { type: 'CONNECTION'; connection: ConnectionStatus }
  | { type: 'DISMISS_NOTICE' };

const emptySummary = (): DlqSummary => ({
  successCount: 0,
  retryingCount: 0,
  dlqCount: 0,
  reasonBreakdown: { NEGATIVE_QUANTITY: 0, PG_TIMEOUT: 0 },
});

const emptyLane = (broker: BrokerId): LaneState => ({
  broker,
  processedCount: 0,
  totalCount: TOTAL_ORDERS,
  progressPercent: 0,
  currentTps: 0,
  backlogCount: 0,
  backlogLabel: BROKER_META[broker].backlogLabel,
  result: null,
});

const emptyLanes = () =>
  Object.fromEntries(BROKERS.map((b) => [b, emptyLane(b)])) as Record<BrokerId, LaneState>;

const byBroker = <L,>(make: (b: BrokerId) => L) => Object.fromEntries(BROKERS.map((b) => [b, make(b)])) as Record<BrokerId, L>;

const initialScenarios = () => ({
  replay: {
    runId: null,
    lanes: byBroker<ReplayLaneState>((broker) => ({ broker, status: 'IDLE', progress: null, result: null })),
  },
  spike: {
    runId: null,
    lanes: byBroker<SpikeLaneState>((broker) => ({ broker, status: 'IDLE', progress: null, result: null })),
  },
  dlq: {
    runId: null,
    lanes: byBroker<DlqLaneState>((broker) => ({ broker, status: 'IDLE', summary: emptySummary(), items: [], lastReplay: null, isolatedAfterMs: null })),
  },
});

const initialState = (): InternalState => ({
  mode: 'DEMO',
  connection: 'DETECTING',
  notice: null,
  raceStatus: 'READY',
  raceRunId: null,
  elapsedMs: 0,
  totalCount: TOTAL_ORDERS,
  consumerDelayMs: 0,
  lanes: emptyLanes(),
  feed: [],
  ...initialScenarios(),
  awaiting: { race: false, replay: false, spike: false, poison: false },
});

const channelOf = (event: ArenaEvent): Channel | null => {
  const t = event.eventType;
  if (t.startsWith('RACE_')) return 'race';
  if (t.startsWith('REPLAY_')) return 'replay';
  if (t.startsWith('SPIKE_')) return 'spike';
  if (t.startsWith('DLQ_')) return 'poison';
  return null;
};

const scenarioKey = { replay: 'replay', spike: 'spike', poison: 'dlq' } as const;

const currentRunId = (s: InternalState, c: Channel) => (c === 'race' ? s.raceRunId : s[scenarioKey[c]].runId);

const withRunId = (s: InternalState, c: Channel, runId: string): InternalState => {
  const awaiting = { ...s.awaiting, [c]: false };
  if (c === 'race') return { ...s, awaiting, raceRunId: runId };
  const k = scenarioKey[c];
  return { ...s, awaiting, [k]: { ...s[k], runId } };
};

const setLane = <K extends 'replay' | 'spike' | 'dlq'>(
  s: InternalState,
  k: K,
  broker: BrokerId,
  patch: Partial<InternalState[K]['lanes'][BrokerId]>,
): InternalState => ({
  ...s,
  [k]: { ...s[k], lanes: { ...s[k].lanes, [broker]: { ...s[k].lanes[broker], ...patch } } },
});

const pushFeed = (feed: FeedItem[], item: FeedItem) => [item, ...feed].slice(0, FEED_LIMIT);

function applyEvent(s: InternalState, event: ArenaEvent): InternalState {
  switch (event.eventType) {
    case 'RACE_STARTED':
      return {
        ...s,
        raceStatus: 'RUNNING',
        elapsedMs: 0,
        totalCount: event.payload.totalCount,
        consumerDelayMs: event.payload.consumerDelayMs,
      };
    case 'RACE_PROGRESS':
    case 'RACE_MILESTONE': {
      const p = event.payload;
      const prev = s.lanes[p.broker];
      if (prev.result) return s;
      const lane: LaneState = {
        ...prev,
        processedCount: p.processedCount,
        totalCount: p.totalCount,
        progressPercent: p.progressPercent,
        currentTps: p.currentTps,
        backlogCount: p.backlogCount,
        backlogLabel: p.backlogLabel,
      };
      const feed =
        event.eventType === 'RACE_MILESTONE' && p.milestone
          ? pushFeed(s.feed, {
              id: event.eventId,
              broker: p.broker,
              elapsedMs: event.elapsedMs,
              kind: 'MILESTONE',
              message: p.milestone.message,
            })
          : s.feed;
      return {
        ...s,
        raceStatus: 'RUNNING',
        elapsedMs: Math.max(s.elapsedMs, event.elapsedMs),
        lanes: { ...s.lanes, [p.broker]: lane },
        feed,
      };
    }
    case 'RACE_FINISHED': {
      const p = event.payload;
      const lanes = {
        ...s.lanes,
        [p.broker]: {
          ...s.lanes[p.broker],
          processedCount: p.totalCount,
          progressPercent: 100,
          backlogCount: 0,
          currentTps: p.avgTps,
          result: p,
        },
      };
      const allDone = BROKERS.every((b) => lanes[b].result);
      return {
        ...s,
        lanes,
        raceStatus: allDone ? 'FINISHED' : 'RUNNING',
        elapsedMs: Math.max(s.elapsedMs, event.elapsedMs),
        feed: pushFeed(s.feed, {
          id: event.eventId,
          broker: p.broker,
          elapsedMs: event.elapsedMs,
          kind: 'FINISH',
          message: `[${BROKER_META[p.broker].short}] #${fmtInt(p.totalCount)} 완주 (${p.rank}위 · 평균 ${fmtInt(p.avgTps)} TPS)`,
        }),
      };
    }
    case 'CONSUMER_DELAY_CHANGED':
      return { ...s, consumerDelayMs: event.payload.delayMs };
    case 'RUN_RESET':
      return resetState(s);
    case 'REPLAY_PROGRESS':
      return setLane(s, 'replay', event.payload.broker, { status: 'RUNNING', progress: event.payload });
    case 'REPLAY_COMPLETED': {
      const p = event.payload;
      return setLane(s, 'replay', p.broker, {
        status: 'DONE',
        result: p,
        progress: {
          broker: p.broker,
          fromOffset: p.fromOffset,
          currentOffset: p.fromOffset + p.processedCount,
          processedCount: p.processedCount,
          totalCount: p.totalCount,
          availableCount: p.availableCount,
          supported: p.supported,
        },
      });
    }
    case 'SPIKE_PROGRESS':
      return setLane(s, 'spike', event.payload.broker, { status: 'RUNNING', progress: event.payload });
    case 'SPIKE_COMPLETED':
      return setLane(s, 'spike', event.payload.broker, { status: 'DONE', progress: event.payload, result: event.payload });
    case 'DLQ_RETRY_PROGRESS': {
      const lane = s.dlq.lanes[event.payload.broker];
      return setLane(s, 'dlq', event.payload.broker, {
        summary: event.payload.summary,
        status: lane.status === 'REPLAYING' ? 'REPLAYING' : 'INJECTING',
      });
    }
    case 'DLQ_QUARANTINED':
      return setLane(s, 'dlq', event.payload.broker, {
        status: 'QUARANTINED',
        summary: event.payload.summary,
        items: event.payload.items,
        lastReplay: null,
        isolatedAfterMs: event.elapsedMs,
      });
    case 'DLQ_REPLAY_COMPLETED': {
      const p = event.payload;
      const failed = new Set(p.results.filter((r) => r.status === 'STILL_FAILED').map((r) => r.dlqId));
      return setLane(s, 'dlq', p.broker, {
        status: 'REPLAYED',
        summary: p.summary,
        items: s.dlq.lanes[p.broker].items.filter((i) => failed.has(i.dlqId)),
        lastReplay: p,
      });
    }
  }
}

function resetState(s: InternalState): InternalState {
  const fresh = initialState();
  return { ...fresh, mode: s.mode, connection: s.connection, notice: s.notice };
}

function reducer(s: InternalState, a: Action): InternalState {
  switch (a.type) {
    case 'EVENT': {
      const c = channelOf(a.event);
      if (c) {
        const runId = currentRunId(s, c);
        if (runId !== a.event.runId) {
          // A run we just requested: adopt its runId from the first event
          // (for the race, only its RACE_STARTED may claim the channel).
          const canAdopt = s.awaiting[c] && (c !== 'race' || a.event.eventType === 'RACE_STARTED');
          if (!canAdopt) return s;
          s = withRunId(s, c, a.event.runId);
        }
      }
      return applyEvent(s, a.event);
    }
    case 'COMMAND': {
      const awaiting = { ...s.awaiting, [a.channel]: true };
      const scen = initialScenarios();
      switch (a.channel) {
        case 'race':
          return {
            ...s,
            awaiting,
            raceRunId: null,
            raceStatus: 'RUNNING',
            elapsedMs: 0,
            lanes: emptyLanes(),
            feed: [],
          };
        case 'replay':
          return { ...s, awaiting, replay: { ...scen.replay, lanes: byBroker((b) => ({ ...scen.replay.lanes[b], status: 'RUNNING' })) } };
        case 'spike':
          return { ...s, awaiting, spike: { ...scen.spike, lanes: byBroker((b) => ({ ...scen.spike.lanes[b], status: 'RUNNING' })) } };
        case 'poison':
          return a.kind === 'REPLAY'
            ? {
                ...s,
                awaiting,
                dlq: {
                  runId: null,
                  lanes: byBroker((b) => {
                    const l = s.dlq.lanes[b];
                    return l.items.length ? { ...l, status: 'REPLAYING' as const } : l;
                  }),
                },
              }
            : { ...s, awaiting, dlq: { ...scen.dlq, lanes: byBroker((b) => ({ ...scen.dlq.lanes[b], status: 'INJECTING' as const })) } };
      }
      return s;
    }
    case 'RUN_ID':
      return currentRunId(s, a.channel) === a.runId ? s : withRunId(s, a.channel, a.runId);
    case 'COMMAND_FAILED':
      return { ...resetState(s), notice: a.message };
    case 'DELAY':
      return { ...s, consumerDelayMs: a.delayMs };
    case 'RESET':
      return resetState(s);
    case 'MODE':
      return { ...s, mode: a.mode, connection: a.connection, notice: a.notice };
    case 'CONNECTION':
      return { ...s, connection: a.connection };
    case 'DISMISS_NOTICE':
      return { ...s, notice: null };
  }
}

function resolveApiBase(): { api: string; forceDemo: boolean } {
  const params = new URLSearchParams(window.location.search);
  const api = (params.get('api') ?? import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '');
  return { api, forceDemo: params.get('mode') === 'demo' };
}

export function useBrokerArena() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const transportRef = useRef<ArenaTransport | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const attach = (t: ArenaTransport) => {
      unsubscribe?.();
      transportRef.current?.dispose();
      transportRef.current = t;
      unsubscribe = t.subscribe((event) => dispatch({ type: 'EVENT', event }));
    };

    const startDemo = (notice: string | null) => {
      if (cancelled) return;
      attach(new DemoSimulationEngine());
      dispatch({ type: 'RESET' });
      dispatch({ type: 'MODE', mode: 'DEMO', connection: 'DEMO', notice });
    };

    const { api, forceDemo } = resolveApiBase();
    if (!api || forceDemo) {
      startDemo(null);
    } else {
      probeBackend(api).then((ok) => {
        if (cancelled) return;
        if (!ok) {
          startDemo('백엔드에 연결할 수 없어 브라우저 내장 DEMO 엔진으로 전환했습니다.');
          return;
        }
        attach(
          new LiveArenaTransport(api, (status) => {
            if (cancelled) return;
            if (status === 'OPEN') dispatch({ type: 'CONNECTION', connection: 'LIVE' });
            else if (status === 'FAILED') startDemo('LIVE 스트림 연결이 끊겨 DEMO 엔진으로 전환했습니다.');
            else dispatch({ type: 'CONNECTION', connection: status === 'CONNECTING' ? 'DETECTING' : 'RECONNECTING' });
          }),
        );
        dispatch({ type: 'MODE', mode: 'LIVE', connection: 'DETECTING', notice: null });
      });
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
      transportRef.current?.dispose();
      transportRef.current = null;
    };
  }, []);

  const run = useCallback(
    async (channel: Channel, fn: (t: ArenaTransport) => Promise<{ runId: string }>, kind?: 'POISON' | 'REPLAY') => {
      const t = transportRef.current;
      if (!t) return;
      dispatch({ type: 'COMMAND', channel, kind });
      try {
        const { runId } = await fn(t);
        if (runId) dispatch({ type: 'RUN_ID', channel, runId });
      } catch (err) {
        dispatch({ type: 'COMMAND_FAILED', channel, message: `명령 실패: ${(err as Error).message}` });
      }
    },
    [],
  );

  const actions = useMemo(
    () => ({
      fireRace: () => run('race', (t) => t.startRace({ totalCount: TOTAL_ORDERS })),
      toggleConsumerDelay: async (enabled: boolean) => {
        const delayMs = enabled ? CONSUMER_DELAY_MS : 0;
        dispatch({ type: 'DELAY', delayMs });
        await transportRef.current?.setConsumerDelay({ delayMs }).catch(() => undefined);
      },
      reset: async () => {
        dispatch({ type: 'RESET' });
        await transportRef.current?.reset().catch(() => undefined);
      },
      replay: () => run('replay', (t) => t.replay({ fromOffset: REPLAY_FROM })),
      spike: () => run('spike', (t) => t.spike({ count: SPIKE_COUNT })),
      poison: () => run('poison', (t) => t.poison({ badCount: POISON_BAD, goodCount: POISON_GOOD }), 'POISON'),
      dlqReplay: () => run('poison', (t) => t.dlqReplay(), 'REPLAY'),
      dismissNotice: () => dispatch({ type: 'DISMISS_NOTICE' }),
    }),
    [run],
  );

  const { awaiting: _awaiting, ...publicState } = state;
  void _awaiting;
  return { state: publicState as ArenaState, actions };
}

export type ArenaActions = ReturnType<typeof useBrokerArena>['actions'];

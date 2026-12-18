import { evaluateAst, evaluateGuard, parseExpression } from './expression.js';
import type {
  ContextValue,
  SimulationState,
  SimulationStep,
  StateMachine,
  TransitionAttempt,
  TransitionEdge,
} from './types.js';

export function buildInitialContext(machine: StateMachine): Record<string, ContextValue> {
  const ctx: Record<string, ContextValue> = {};
  for (const v of machine.context) {
    ctx[v.name] = v.initial;
  }
  return ctx;
}

function stateStatus(machine: StateMachine, stateId: string): 'running' | 'final' | 'error' {
  const node = machine.states.find((s) => s.id === stateId);
  if (!node) return 'error';
  if (node.kind === 'final') return 'final';
  if (node.kind === 'error') return 'error';
  return 'running';
}

export function createSimulation(
  machine: StateMachine,
  contextOverride?: Record<string, ContextValue>
): SimulationState {
  const context = { ...buildInitialContext(machine), ...(contextOverride ?? {}) };
  const initialStep: SimulationStep = {
    index: 0,
    timestamp: new Date().toISOString(),
    event: null,
    fromState: null,
    toState: machine.initialState,
    transitionId: null,
    guardExpression: null,
    actionsExecuted: [],
    contextSnapshot: { ...context },
    attempts: [],
  };
  return {
    currentState: machine.initialState,
    context,
    history: [initialStep],
    cursor: 0,
    status: stateStatus(machine, machine.initialState),
  };
}

/**
 * Applies simple declarative context mutations:
 *  - `set foo = expr`
 *  - `inc foo [by n]`
 *  - `dec foo [by n]`
 *  - `toggle foo`
 * Any other action string is recorded as a named side-effect.
 */
export function applyActions(
  actions: string[],
  context: Record<string, ContextValue>
): { nextContext: Record<string, ContextValue>; executed: string[] } {
  const nextContext = { ...context };
  const executed: string[] = [];

  for (const raw of actions) {
    const action = raw.trim();
    if (!action) continue;

    const setMatch = action.match(/^set\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(.+)$/);
    if (setMatch) {
      const [, key, expr] = setMatch;
      try {
        const val = evaluateAst(parseExpression(expr), nextContext);
        nextContext[key] = val;
        executed.push(`${key} = ${JSON.stringify(val)}`);
      } catch {
        executed.push(action);
      }
      continue;
    }

    const incMatch = action.match(/^inc\s+([a-zA-Z_$][a-zA-Z0-9_$]*)(?:\s+by\s+(\d+(?:\.\d+)?))?$/);
    if (incMatch) {
      const [, key, stepRaw] = incMatch;
      const step = stepRaw ? Number(stepRaw) : 1;
      const current = Number(nextContext[key] ?? 0);
      nextContext[key] = current + step;
      executed.push(`${key} -> ${nextContext[key]}`);
      continue;
    }

    const decMatch = action.match(/^dec\s+([a-zA-Z_$][a-zA-Z0-9_$]*)(?:\s+by\s+(\d+(?:\.\d+)?))?$/);
    if (decMatch) {
      const [, key, stepRaw] = decMatch;
      const step = stepRaw ? Number(stepRaw) : 1;
      const current = Number(nextContext[key] ?? 0);
      nextContext[key] = current - step;
      executed.push(`${key} -> ${nextContext[key]}`);
      continue;
    }

    const toggleMatch = action.match(/^toggle\s+([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
    if (toggleMatch) {
      const [, key] = toggleMatch;
      nextContext[key] = !Boolean(nextContext[key]);
      executed.push(`${key} -> ${nextContext[key]}`);
      continue;
    }

    executed.push(action);
  }

  return { nextContext, executed };
}

export function getAvailableTransitions(
  machine: StateMachine,
  sim: SimulationState
): Array<{ edge: TransitionEdge; enabled: boolean; guardError?: string }> {
  return machine.transitions
    .filter((t) => t.source === sim.currentState)
    .map((edge) => {
      if (!edge.guard || !edge.guard.trim()) {
        return { edge, enabled: true };
      }
      const res = evaluateGuard(edge.guard, sim.context);
      return { edge, enabled: res.passed, guardError: res.error };
    });
}

export function sendEvent(
  machine: StateMachine,
  sim: SimulationState,
  eventName: string
): { state: SimulationState; transitioned: boolean; attempts: TransitionAttempt[] } {
  // Truncate redo stack when branching from an earlier cursor position
  const activeHistory = sim.history.slice(0, sim.cursor + 1);
  const candidates = machine.transitions.filter(
    (t) => t.source === sim.currentState && t.event === eventName
  );

  const attempts: TransitionAttempt[] = [];
  let chosen: TransitionEdge | null = null;

  for (const edge of candidates) {
    if (chosen) {
      attempts.push({
        transitionId: edge.id,
        source: edge.source,
        target: edge.target,
        event: edge.event,
        selected: false,
        reason: 'Skipped because an earlier transition matched.',
      });
      continue;
    }

    if (!edge.guard || !edge.guard.trim()) {
      chosen = edge;
      attempts.push({
        transitionId: edge.id,
        source: edge.source,
        target: edge.target,
        event: edge.event,
        selected: true,
        reason: 'Matched (unguarded transition).',
      });
    } else {
      const result = evaluateGuard(edge.guard, sim.context);
      if (result.passed) {
        chosen = edge;
        attempts.push({
          transitionId: edge.id,
          source: edge.source,
          target: edge.target,
          event: edge.event,
          guard: { expression: edge.guard, passed: true },
          selected: true,
          reason: `Guard "${edge.guard}" evaluated to true.`,
        });
      } else {
        attempts.push({
          transitionId: edge.id,
          source: edge.source,
          target: edge.target,
          event: edge.event,
          guard: { expression: edge.guard, passed: false, error: result.error },
          selected: false,
          reason: result.error
            ? `Guard error: ${result.error}`
            : `Guard "${edge.guard}" evaluated to false.`,
        });
      }
    }
  }

  if (!chosen) {
    return { state: sim, transitioned: false, attempts };
  }

  const targetNode = machine.states.find((s) => s.id === chosen!.target);
  const sourceNode = machine.states.find((s) => s.id === chosen!.source);
  const actionList = [
    ...(sourceNode?.onExit ?? []),
    ...(chosen.actions ?? []),
    ...(targetNode?.onEnter ?? []),
  ];
  const { nextContext, executed } = applyActions(actionList, sim.context);

  const step: SimulationStep = {
    index: activeHistory.length,
    timestamp: new Date().toISOString(),
    event: eventName,
    fromState: sim.currentState,
    toState: chosen.target,
    transitionId: chosen.id,
    guardExpression: chosen.guard ?? null,
    actionsExecuted: executed,
    contextSnapshot: { ...nextContext },
    attempts,
  };

  const nextHistory = [...activeHistory, step];
  return {
    state: {
      currentState: chosen.target,
      context: nextContext,
      history: nextHistory,
      cursor: nextHistory.length - 1,
      status: stateStatus(machine, chosen.target),
    },
    transitioned: true,
    attempts,
  };
}

export function jumpToStep(
  machine: StateMachine,
  sim: SimulationState,
  targetCursor: number
): SimulationState {
  const clamped = Math.max(0, Math.min(sim.history.length - 1, targetCursor));
  const step = sim.history[clamped];
  return {
    ...sim,
    cursor: clamped,
    currentState: step.toState,
    context: { ...step.contextSnapshot },
    status: stateStatus(machine, step.toState),
  };
}

export function setContextValue(
  sim: SimulationState,
  key: string,
  value: ContextValue
): SimulationState {
  const nextContext = { ...sim.context, [key]: value };
  const nextHistory = sim.history.map((s, idx) =>
    idx === sim.cursor ? { ...s, contextSnapshot: { ...nextContext } } : s
  );
  return {
    ...sim,
    context: nextContext,
    history: nextHistory,
  };
}

export interface FuzzResult {
  runs: number;
  maxSteps: number;
  visitedStates: string[];
  visitedTransitions: string[];
  finalStatesReached: Record<string, number>;
  deadEndsHit: string[];
  sampleTraces: Array<{ events: string[]; endState: string; steps: number }>;
}

/**
 * Deterministic pseudo-random walk explorer for stress-testing a machine.
 */
export function fuzzExplore(
  machine: StateMachine,
  runs = 25,
  maxSteps = 20,
  seed = 42
): FuzzResult {
  let rng = seed >>> 0;
  const nextRand = (): number => {
    rng = (1664525 * rng + 1013904223) >>> 0;
    return rng / 0xffffffff;
  };

  const visitedStates = new Set<string>();
  const visitedTransitions = new Set<string>();
  const finalStatesReached: Record<string, number> = {};
  const deadEndsHit = new Set<string>();
  const sampleTraces: Array<{ events: string[]; endState: string; steps: number }> = [];

  for (let r = 0; r < runs; r++) {
    let sim = createSimulation(machine);
    visitedStates.add(sim.currentState);
    const events: string[] = [];

    for (let s = 0; s < maxSteps; s++) {
      const available = getAvailableTransitions(machine, sim).filter((a) => a.enabled);
      if (available.length === 0) {
        const node = machine.states.find((n) => n.id === sim.currentState);
        if (node?.kind === 'final' || node?.kind === 'error') {
          finalStatesReached[sim.currentState] = (finalStatesReached[sim.currentState] ?? 0) + 1;
        } else {
          deadEndsHit.add(sim.currentState);
        }
        break;
      }
      const pick = available[Math.floor(nextRand() * available.length)];
      events.push(pick.edge.event);
      visitedTransitions.add(pick.edge.id);
      const res = sendEvent(machine, sim, pick.edge.event);
      sim = res.state;
      visitedStates.add(sim.currentState);
    }

    if (sampleTraces.length < 5) {
      sampleTraces.push({ events, endState: sim.currentState, steps: events.length });
    }
  }

  return {
    runs,
    maxSteps,
    visitedStates: Array.from(visitedStates),
    visitedTransitions: Array.from(visitedTransitions),
    finalStatesReached,
    deadEndsHit: Array.from(deadEndsHit),
    sampleTraces,
  };
}

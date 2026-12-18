import { extractIdentifiers, parseExpression } from './expression.js';
import type {
  Diagnostic,
  StateMachine,
  TransitionEdge,
  VerificationReport,
} from './types.js';

/**
 * Computes strongly connected components using Tarjan's algorithm.
 */
export function findStronglyConnectedComponents(
  nodeIds: string[],
  adj: Map<string, string[]>
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      sccs.push(component);
    }
  };

  for (const id of nodeIds) {
    if (!indices.has(id)) {
      strongConnect(id);
    }
  }

  return sccs;
}

/**
 * Finds the shortest sequence of transitions from `startId` to `goalId`.
 */
export function findShortestPath(
  machine: StateMachine,
  startId: string,
  goalId: string
): { states: string[]; transitions: TransitionEdge[] } | null {
  if (startId === goalId) {
    return { states: [startId], transitions: [] };
  }
  const outgoing = new Map<string, TransitionEdge[]>();
  for (const t of machine.transitions) {
    const list = outgoing.get(t.source) ?? [];
    list.push(t);
    outgoing.set(t.source, list);
  }

  const visited = new Set<string>([startId]);
  const queue: Array<{ state: string; states: string[]; transitions: TransitionEdge[] }> = [
    { state: startId, states: [startId], transitions: [] },
  ];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const edge of outgoing.get(curr.state) ?? []) {
      if (edge.target === goalId) {
        return {
          states: [...curr.states, edge.target],
          transitions: [...curr.transitions, edge],
        };
      }
      if (!visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push({
          state: edge.target,
          states: [...curr.states, edge.target],
          transitions: [...curr.transitions, edge],
        });
      }
    }
  }

  return null;
}

/**
 * Formally verifies a StateMachine definition for structural errors,
 * reachability, dead-ends, livelocks (escapeless SCCs), non-determinism,
 * guard expression syntax, and context variable hygiene.
 */
export function verifyMachine(machine: StateMachine): VerificationReport {
  const diagnostics: Diagnostic[] = [];

  // Duplicate state IDs
  const seenStates = new Set<string>();
  const stateMap = new Map(machine.states.map((s) => [s.id, s]));
  for (const s of machine.states) {
    if (seenStates.has(s.id)) {
      diagnostics.push({
        code: 'DUPLICATE_STATE_ID',
        severity: 'error',
        message: `Duplicate state ID "${s.id}".`,
        suggestion: 'Ensure every state has a unique identifier.',
        stateIds: [s.id],
      });
    }
    seenStates.add(s.id);
  }

  // Duplicate transition IDs
  const seenTransitions = new Set<string>();
  for (const t of machine.transitions) {
    if (seenTransitions.has(t.id)) {
      diagnostics.push({
        code: 'DUPLICATE_TRANSITION_ID',
        severity: 'error',
        message: `Duplicate transition ID "${t.id}".`,
        suggestion: 'Assign a unique ID to every transition.',
        transitionIds: [t.id],
      });
    }
    seenTransitions.add(t.id);
  }

  // Missing initial state
  const hasInitial = stateMap.has(machine.initialState);
  if (!hasInitial) {
    diagnostics.push({
      code: 'MISSING_INITIAL_STATE',
      severity: 'error',
      message: `Initial state "${machine.initialState}" does not exist.`,
      suggestion: 'Set initialState to the ID of a valid state in this machine.',
    });
  }

  // Build adjacency lists & check dangling transitions
  const adj = new Map<string, string[]>();
  const outgoingEdges = new Map<string, TransitionEdge[]>();
  for (const s of machine.states) {
    adj.set(s.id, []);
    outgoingEdges.set(s.id, []);
  }

  const contextNames = new Set(machine.context.map((v) => v.name));
  const usedContextVars = new Set<string>();
  const events = new Set<string>();

  for (const t of machine.transitions) {
    if (!t.event || !t.event.trim()) {
      diagnostics.push({
        code: 'EMPTY_EVENT_NAME',
        severity: 'error',
        message: `Transition "${t.id}" has an empty event name.`,
        suggestion: 'Give every transition a descriptive event name (e.g. SUBMIT, APPROVE).',
        transitionIds: [t.id],
      });
    } else {
      events.add(t.event);
    }

    const srcValid = stateMap.has(t.source);
    const tgtValid = stateMap.has(t.target);
    if (!srcValid) {
      diagnostics.push({
        code: 'INVALID_TRANSITION_SOURCE',
        severity: 'error',
        message: `Transition "${t.id}" references missing source state "${t.source}".`,
        suggestion: 'Update the transition source to an existing state ID.',
        transitionIds: [t.id],
      });
    }
    if (!tgtValid) {
      diagnostics.push({
        code: 'INVALID_TRANSITION_TARGET',
        severity: 'error',
        message: `Transition "${t.id}" references missing target state "${t.target}".`,
        suggestion: 'Update the transition target to an existing state ID.',
        transitionIds: [t.id],
      });
    }
    if (srcValid && tgtValid) {
      adj.get(t.source)!.push(t.target);
      outgoingEdges.get(t.source)!.push(t);
    }

    // Validate guard syntax and context references
    if (t.guard && t.guard.trim()) {
      try {
        const ast = parseExpression(t.guard);
        const refs = extractIdentifiers(ast);
        for (const ref of refs) {
          usedContextVars.add(ref);
          if (machine.context.length > 0 && !contextNames.has(ref)) {
            diagnostics.push({
              code: 'UNDEFINED_CONTEXT_VAR',
              severity: 'warning',
              message: `Guard "${t.guard}" on "${t.event}" references undefined context variable "${ref}".`,
              suggestion: `Add "${ref}" to the machine context schema or fix the variable name.`,
              transitionIds: [t.id],
            });
          }
        }
      } catch (err) {
        diagnostics.push({
          code: 'INVALID_GUARD_SYNTAX',
          severity: 'error',
          message: `Invalid guard expression "${t.guard}" on "${t.event}": ${err instanceof Error ? err.message : String(err)}`,
          suggestion: 'Use valid guard syntax such as: retries < 3 && !blocked',
          transitionIds: [t.id],
        });
      }
    }

    // Also track context vars mentioned in simple actions (set/inc/dec/toggle)
    for (const action of t.actions ?? []) {
      const m = action.match(/^(?:set|inc|dec|toggle)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/);
      if (m) {
        usedContextVars.add(m[1]);
      }
    }
  }

  // Reachability BFS
  const reachable = new Set<string>();
  if (hasInitial) {
    const queue = [machine.initialState];
    reachable.add(machine.initialState);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of adj.get(curr) ?? []) {
        if (!reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
    }
  }

  const unreachableStates = machine.states
    .filter((s) => !reachable.has(s.id))
    .map((s) => s.id);

  for (const id of unreachableStates) {
    diagnostics.push({
      code: 'UNREACHABLE_STATE',
      severity: 'warning',
      message: `State "${id}" is unreachable from initial state "${machine.initialState}".`,
      suggestion: 'Add an incoming transition from a reachable state or remove the orphaned state.',
      stateIds: [id],
    });
  }

  // Final states check
  const finalStates = machine.states.filter((s) => s.kind === 'final');
  const finalSet = new Set(finalStates.map((s) => s.id));
  if (finalStates.length === 0 && machine.states.length > 0) {
    diagnostics.push({
      code: 'NO_FINAL_STATE',
      severity: 'info',
      message: 'Machine defines no terminal (final) state.',
      suggestion: 'Mark at least one completion state with kind "final" if this workflow terminates.',
    });
  }

  // Dead-end / trap states
  const deadEndStates: string[] = [];
  for (const s of machine.states) {
    const outs = outgoingEdges.get(s.id) ?? [];
    if (outs.length === 0 && s.kind !== 'final' && s.kind !== 'error') {
      deadEndStates.push(s.id);
      diagnostics.push({
        code: 'DEAD_END_STATE',
        severity: 'error',
        message: `State "${s.id}" is a dead-end with no outgoing transitions and is not marked final.`,
        suggestion: 'Add an outgoing transition (e.g. RETRY, RESET, or COMPLETE) or mark it as "final".',
        stateIds: [s.id],
      });
    }
  }

  // Non-deterministic transitions: same (source, event) with multiple unguarded edges
  const bySourceEvent = new Map<string, TransitionEdge[]>();
  for (const t of machine.transitions) {
    const key = `${t.source}::${t.event}`;
    const arr = bySourceEvent.get(key) ?? [];
    arr.push(t);
    bySourceEvent.set(key, arr);
  }
  for (const group of bySourceEvent.values()) {
    if (group.length > 1) {
      const unguarded = group.filter((t) => !t.guard || !t.guard.trim());
      if (unguarded.length > 1 || (unguarded.length === 1 && group.length > 1)) {
        const isAmbiguous = unguarded.length > 1;
        diagnostics.push({
          code: 'NON_DETERMINISTIC_TRANSITION',
          severity: isAmbiguous ? 'error' : 'warning',
          message: isAmbiguous
            ? `Non-deterministic transition: state "${group[0].source}" has ${unguarded.length} unguarded transitions for event "${group[0].event}".`
            : `Event "${group[0].event}" on state "${group[0].source}" mixes guarded and unguarded transitions; order determines fallback.`,
          suggestion:
            'Add mutually exclusive guard expressions to each branch or merge duplicate transitions.',
          stateIds: [group[0].source],
          transitionIds: group.map((t) => t.id),
        });
      }
    }
  }

  // Escapeless cycles (livelock) using Tarjan's SCC
  const sccs = findStronglyConnectedComponents(
    machine.states.map((s) => s.id),
    adj
  );
  const escapelessCycles: string[][] = [];
  for (const scc of sccs) {
    if (scc.length <= 1) continue;
    const sccSet = new Set(scc);
    const hasExit = scc.some((id) =>
      (adj.get(id) ?? []).some((target) => !sccSet.has(target))
    );
    const containsFinal = scc.some((id) => finalSet.has(id));
    const isReachable = scc.some((id) => reachable.has(id));
    if (!hasExit && !containsFinal && isReachable) {
      escapelessCycles.push(scc);
      diagnostics.push({
        code: 'ESCAPELESS_CYCLE',
        severity: 'warning',
        message: `Potential livelock cycle detected with no exit path: ${scc.join(' ↔ ')}.`,
        suggestion: 'Add an escape transition (e.g. TIMEOUT, CANCEL, or FAIL) leading to a final or error state.',
        stateIds: scc,
      });
    }
  }

  // Unused context vars
  for (const v of machine.context) {
    if (!usedContextVars.has(v.name)) {
      diagnostics.push({
        code: 'UNUSED_CONTEXT_VAR',
        severity: 'info',
        message: `Context variable "${v.name}" is declared but never referenced in guards or actions.`,
        suggestion: 'Reference it in a transition guard/action or remove it to keep the schema minimal.',
      });
    }
  }

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const infoCount = diagnostics.filter((d) => d.severity === 'info').length;

  const healthScore = Math.max(
    0,
    Math.min(100, 100 - errorCount * 22 - warningCount * 9 - infoCount * 2)
  );

  // McCabe cyclomatic complexity for graph: E - V + 2P (P = 1)
  const cyclomaticComplexity = Math.max(
    1,
    machine.transitions.length - machine.states.length + 2
  );

  const reachabilityRatio =
    machine.states.length === 0 ? 1 : reachable.size / machine.states.length;

  return {
    valid: errorCount === 0,
    diagnostics,
    metrics: {
      stateCount: machine.states.length,
      transitionCount: machine.transitions.length,
      eventCount: events.size,
      finalStateCount: finalStates.length,
      reachableStateCount: reachable.size,
      unreachableStateCount: unreachableStates.length,
      deadEndCount: deadEndStates.length,
      cycleCount: escapelessCycles.length,
      cyclomaticComplexity,
      reachabilityRatio: Number(reachabilityRatio.toFixed(3)),
      healthScore,
    },
    reachableStates: Array.from(reachable),
    unreachableStates,
    deadEndStates,
    escapelessCycles,
  };
}

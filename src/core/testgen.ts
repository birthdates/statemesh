import { findShortestPath } from './verifier.js';
import type { GeneratedTestCase, StateMachine, TestFramework } from './types.js';

/**
 * Generates minimal transition-coverage test paths using BFS reachability.
 * Every reachable transition is covered by at least one generated test case.
 */
export function generateTestCases(machine: StateMachine): GeneratedTestCase[] {
  const cases: GeneratedTestCase[] = [];
  const coveredTransitions = new Set<string>();

  for (const edge of machine.transitions) {
    if (coveredTransitions.has(edge.id)) continue;

    const prefix = findShortestPath(machine, machine.initialState, edge.source);
    if (!prefix) continue;

    const fullTransitions = [...prefix.transitions, edge];
    const events = fullTransitions.map((t) => t.event);
    const expectedPath = [...prefix.states, edge.target];
    const newlyCovered = fullTransitions.map((t) => t.id);

    newlyCovered.forEach((id) => coveredTransitions.add(id));

    cases.push({
      id: `tc_${String(cases.length + 1).padStart(2, '0')}`,
      name: `covers ${edge.source} --(${edge.event})--> ${edge.target}`,
      description: edge.guard
        ? `Reaches "${edge.target}" via "${edge.event}" (guard: ${edge.guard})`
        : `Reaches "${edge.target}" via "${edge.event}"`,
      events,
      expectedPath,
      coveredTransitions: newlyCovered,
    });
  }

  return cases;
}

export function exportTestSuite(
  machine: StateMachine,
  framework: TestFramework
): string {
  const cases = generateTestCases(machine);

  if (framework === 'json') {
    return JSON.stringify(
      {
        machineId: machine.id,
        machineName: machine.name,
        version: machine.version,
        generatedTests: cases.length,
        cases,
      },
      null,
      2
    );
  }

  const header =
    framework === 'vitest'
      ? `import { describe, expect, it } from 'vitest';`
      : `import assert from 'node:assert/strict';\nimport { describe, it } from 'node:test';`;

  const body = cases
    .map((tc) => {
      const assertion =
        framework === 'vitest'
          ? `expect(sim.currentState).toBe(${JSON.stringify(tc.expectedPath[tc.expectedPath.length - 1])});`
          : `assert.equal(sim.currentState, ${JSON.stringify(tc.expectedPath[tc.expectedPath.length - 1])});`;

      const steps = tc.events
        .map((ev) => `    sim = sendEvent(machine, sim, ${JSON.stringify(ev)}).state;`)
        .join('\n');

      return `  it(${JSON.stringify(`${tc.id}: ${tc.name}`)}, () => {\n    let sim = createSimulation(machine);\n${steps}\n    ${assertion}\n  });`;
    })
    .join('\n\n');

  return `${header}
import { createSimulation, sendEvent } from 'statemesh/core';
import machine from './${machine.id}.json' with { type: 'json' };

describe(${JSON.stringify(`${machine.name} — generated transition coverage`)}, () => {
${body}
});
`;
}

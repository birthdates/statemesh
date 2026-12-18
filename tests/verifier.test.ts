import { describe, expect, it } from 'vitest';
import { findShortestPath, verifyMachine } from '../src/core/verifier.js';
import {
  BUGGY_APPROVAL_TEMPLATE,
  CI_DEPLOYMENT_GATE_TEMPLATE,
  OAUTH2_PKCE_TEMPLATE,
  PAYMENT_CHECKOUT_TEMPLATE,
} from '../src/templates/index.js';
import type { StateMachine } from '../src/core/types.js';

describe('formal state machine verifier', () => {
  it('passes all clean built-in templates with high health scores', () => {
    for (const template of [
      PAYMENT_CHECKOUT_TEMPLATE,
      OAUTH2_PKCE_TEMPLATE,
      CI_DEPLOYMENT_GATE_TEMPLATE,
    ]) {
      const report = verifyMachine(template);
      expect(report.valid).toBe(true);
      expect(report.unreachableStates).toEqual([]);
      expect(report.deadEndStates).toEqual([]);
      expect(report.escapelessCycles).toEqual([]);
      expect(report.metrics.healthScore).toBeGreaterThanOrEqual(85);
    }
  });

  it('catches unreachable states, dead-ends, livelock cycles, and non-determinism in buggy template', () => {
    const report = verifyMachine(BUGGY_APPROVAL_TEMPLATE);
    expect(report.valid).toBe(false);
    expect(report.unreachableStates).toContain('legacy_archive');
    expect(report.deadEndStates).toContain('stuck_queue');
    expect(report.escapelessCycles.length).toBeGreaterThanOrEqual(1);
    const codes = new Set(report.diagnostics.map((d) => d.code));
    expect(codes.has('NON_DETERMINISTIC_TRANSITION')).toBe(true);
    expect(codes.has('UNREACHABLE_STATE')).toBe(true);
    expect(codes.has('DEAD_END_STATE')).toBe(true);
    expect(codes.has('ESCAPELESS_CYCLE')).toBe(true);
    expect(codes.has('UNUSED_CONTEXT_VAR')).toBe(true);
  });

  it('flags invalid guard syntax and missing transition targets', () => {
    const broken: StateMachine = {
      id: 'broken',
      name: 'Broken',
      version: '0.1.0',
      description: '',
      initialState: 'missing',
      context: [{ name: 'x', type: 'number', initial: 0 }],
      states: [{ id: 'a', label: 'A', kind: 'atomic', x: 0, y: 0 }],
      transitions: [
        { id: 't1', source: 'a', target: 'ghost', event: 'GO', guard: 'x >=' },
      ],
    };
    const report = verifyMachine(broken);
    expect(report.valid).toBe(false);
    const codes = report.diagnostics.map((d) => d.code);
    expect(codes).toContain('MISSING_INITIAL_STATE');
    expect(codes).toContain('INVALID_TRANSITION_TARGET');
    expect(codes).toContain('INVALID_GUARD_SYNTAX');
  });

  it('finds shortest path witnesses accurately', () => {
    const path = findShortestPath(PAYMENT_CHECKOUT_TEMPLATE, 'idle', 'refunded');
    expect(path).not.toBeNull();
    expect(path!.states[0]).toBe('idle');
    expect(path!.states[path!.states.length - 1]).toBe('refunded');
    expect(path!.transitions.length).toBe(4);

    const impossible = findShortestPath(BUGGY_APPROVAL_TEMPLATE, 'draft', 'legacy_archive');
    expect(impossible).toBeNull();
  });
});

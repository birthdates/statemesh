import { describe, expect, it } from 'vitest';
import { generateCode } from '../src/core/codegen.js';
import { autoLayoutMachine } from '../src/core/layout.js';
import { exportTestSuite, generateTestCases } from '../src/core/testgen.js';
import { CI_DEPLOYMENT_GATE_TEMPLATE, PAYMENT_CHECKOUT_TEMPLATE } from '../src/templates/index.js';

describe('codegen, auto-layout, and test generator', () => {
  it('generates valid output for all 5 codegen targets', () => {
    const ts = generateCode(PAYMENT_CHECKOUT_TEMPLATE, 'typescript');
    expect(ts).toContain('export type PaymentCheckoutState =');
    expect(ts).toContain('export function transitionPaymentCheckout(');

    const py = generateCode(PAYMENT_CHECKOUT_TEMPLATE, 'python');
    expect(py).toContain('class PaymentCheckoutState(str, Enum):');
    expect(py).toContain('def send(self, event:');

    const mmd = generateCode(PAYMENT_CHECKOUT_TEMPLATE, 'mermaid');
    expect(mmd).toContain('stateDiagram-v2');
    expect(mmd).toContain('[*] --> idle');

    const dot = generateCode(PAYMENT_CHECKOUT_TEMPLATE, 'dot');
    expect(dot).toContain('digraph PaymentCheckout');

    const json = generateCode(PAYMENT_CHECKOUT_TEMPLATE, 'json');
    expect(JSON.parse(json).id).toBe('payment-checkout');
  });

  it('produces non-overlapping layered coordinates during auto-layout', () => {
    const laidOut = autoLayoutMachine(PAYMENT_CHECKOUT_TEMPLATE);
    expect(laidOut.states).toHaveLength(PAYMENT_CHECKOUT_TEMPLATE.states.length);
    const coords = new Set(laidOut.states.map((s) => `${s.x},${s.y}`));
    expect(coords.size).toBe(laidOut.states.length);
  });

  it('generates transition-coverage test suites in vitest, node, and json formats', () => {
    const cases = generateTestCases(CI_DEPLOYMENT_GATE_TEMPLATE);
    expect(cases.length).toBeGreaterThanOrEqual(4);
    const covered = new Set(cases.flatMap((c) => c.coveredTransitions));
    expect(covered.size).toBe(CI_DEPLOYMENT_GATE_TEMPLATE.transitions.length);

    const vitestCode = exportTestSuite(CI_DEPLOYMENT_GATE_TEMPLATE, 'vitest');
    expect(vitestCode).toContain("from 'vitest'");

    const nodeCode = exportTestSuite(CI_DEPLOYMENT_GATE_TEMPLATE, 'node');
    expect(nodeCode).toContain("from 'node:test'");

    const jsonPlan = JSON.parse(exportTestSuite(CI_DEPLOYMENT_GATE_TEMPLATE, 'json'));
    expect(jsonPlan.generatedTests).toBe(cases.length);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyActions,
  createSimulation,
  fuzzExplore,
  getAvailableTransitions,
  jumpToStep,
  sendEvent,
  setContextValue,
} from '../src/core/simulator.js';
import { PAYMENT_CHECKOUT_TEMPLATE } from '../src/templates/index.js';

describe('simulation engine & time-travel history', () => {
  it('executes transitions respecting guards and mutates context via actions', () => {
    let sim = createSimulation(PAYMENT_CHECKOUT_TEMPLATE);
    expect(sim.currentState).toBe('idle');

    // Submit checkout
    let res = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'SUBMIT');
    expect(res.transitioned).toBe(true);
    sim = res.state;
    expect(sim.currentState).toBe('validating');

    // With riskScore=18 & requires3DS=true, RISK_CHECK routes to auth_3ds
    res = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'RISK_CHECK');
    expect(res.transitioned).toBe(true);
    sim = res.state;
    expect(sim.currentState).toBe('auth_3ds');

    // Complete 3DS -> charging
    sim = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'AUTH_OK').state;
    expect(sim.currentState).toBe('charging');

    // Decline increments retries
    sim = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'DECLINE').state;
    expect(sim.currentState).toBe('retrying');
    expect(sim.context.retries).toBe(1);

    // Retry -> charging -> succeed -> captured (final)
    sim = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'RETRY').state;
    sim = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'SUCCEED').state;
    expect(sim.currentState).toBe('captured');
    expect(sim.status).toBe('final');
  });

  it('supports time-travel backward/forward and context overrides', () => {
    let sim = createSimulation(PAYMENT_CHECKOUT_TEMPLATE);
    sim = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'SUBMIT').state;
    sim = setContextValue(sim, 'riskScore', 95);
    const available = getAvailableTransitions(PAYMENT_CHECKOUT_TEMPLATE, sim);
    const flaggedEdge = available.find((a) => a.edge.target === 'flagged');
    expect(flaggedEdge?.enabled).toBe(true);

    sim = sendEvent(PAYMENT_CHECKOUT_TEMPLATE, sim, 'RISK_CHECK').state;
    expect(sim.currentState).toBe('flagged');

    // Jump back to step 0 (idle)
    const back = jumpToStep(PAYMENT_CHECKOUT_TEMPLATE, sim, 0);
    expect(back.currentState).toBe('idle');
    expect(back.cursor).toBe(0);

    // Jump forward again
    const fwd = jumpToStep(PAYMENT_CHECKOUT_TEMPLATE, back, 2);
    expect(fwd.currentState).toBe('flagged');
  });

  it('applies declarative set/inc/dec/toggle actions', () => {
    const { nextContext, executed } = applyActions(
      ['set total = count * 10', 'inc count by 2', 'dec count', 'toggle active', 'log("ok")'],
      { count: 3, active: false }
    );
    expect(nextContext.total).toBe(30);
    expect(nextContext.count).toBe(4);
    expect(nextContext.active).toBe(true);
    expect(executed).toHaveLength(5);
  });

  it('runs deterministic fuzz exploration', () => {
    const r1 = fuzzExplore(PAYMENT_CHECKOUT_TEMPLATE, 30, 15, 1337);
    const r2 = fuzzExplore(PAYMENT_CHECKOUT_TEMPLATE, 30, 15, 1337);
    expect(r1).toEqual(r2);
    expect(r1.visitedStates.length).toBeGreaterThan(3);
    expect(r1.deadEndsHit).toEqual([]);
  });
});

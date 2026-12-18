import type { StateMachine } from '../core/types.js';

export const PAYMENT_CHECKOUT_TEMPLATE: StateMachine = {
  id: 'payment-checkout',
  name: 'Payment Checkout Lifecycle',
  version: '1.2.0',
  description:
    'Production payment intent workflow with 3DS verification, retry limits, fraud screening, and refund support.',
  initialState: 'idle',
  context: [
    { name: 'amount', type: 'number', initial: 149.99, description: 'Order total in USD' },
    { name: 'retries', type: 'number', initial: 0, description: 'Failed charge attempts' },
    { name: 'maxRetries', type: 'number', initial: 3, description: 'Maximum retry limit' },
    { name: 'requires3DS', type: 'boolean', initial: true, description: 'Bank requires 3DS challenge' },
    { name: 'riskScore', type: 'number', initial: 18, description: 'Fraud risk score (0-100)' },
  ],
  states: [
    { id: 'idle', label: 'Idle Cart', kind: 'initial', x: 70, y: 200, description: 'Awaiting checkout initiation' },
    { id: 'validating', label: 'Fraud Check', kind: 'atomic', x: 290, y: 200, description: 'Risk scoring and card pre-check' },
    { id: 'auth_3ds', label: '3DS Challenge', kind: 'atomic', x: 520, y: 90, description: 'Customer completes bank 3DS verification' },
    { id: 'charging', label: 'Charging Card', kind: 'atomic', x: 520, y: 280, description: 'Submitting capture request to processor' },
    { id: 'retrying', label: 'Retry Backoff', kind: 'atomic', x: 760, y: 340, description: 'Scheduled retry after transient decline' },
    { id: 'captured', label: 'Captured', kind: 'final', x: 800, y: 120, description: 'Payment captured and receipt issued' },
    { id: 'flagged', label: 'Fraud Review', kind: 'error', x: 290, y: 380, description: 'Blocked for manual compliance review' },
    { id: 'failed', label: 'Payment Failed', kind: 'error', x: 1010, y: 300, description: 'Charge declined or retries exhausted' },
    { id: 'refunded', label: 'Refunded', kind: 'final', x: 1020, y: 120, description: 'Full refund settled to customer' },
  ],
  transitions: [
    { id: 't1', source: 'idle', target: 'validating', event: 'SUBMIT', guard: 'amount > 0', actions: ['log("Checkout started")'] },
    { id: 't2', source: 'validating', target: 'flagged', event: 'RISK_CHECK', guard: 'riskScore >= 80', actions: ['notify("Compliance team")'] },
    { id: 't3', source: 'validating', target: 'auth_3ds', event: 'RISK_CHECK', guard: 'riskScore < 80 && requires3DS', actions: ['sendChallenge()'] },
    { id: 't4', source: 'validating', target: 'charging', event: 'RISK_CHECK', guard: 'riskScore < 80 && !requires3DS', actions: ['createCharge()'] },
    { id: 't5', source: 'auth_3ds', target: 'charging', event: 'AUTH_OK', actions: ['attachToken()'] },
    { id: 't6', source: 'auth_3ds', target: 'failed', event: 'AUTH_FAIL', actions: ['log("3DS rejected")'] },
    { id: 't7', source: 'charging', target: 'captured', event: 'SUCCEED', actions: ['issueReceipt()'] },
    { id: 't8', source: 'charging', target: 'retrying', event: 'DECLINE', guard: 'retries < maxRetries', actions: ['inc retries'] },
    { id: 't9', source: 'charging', target: 'failed', event: 'DECLINE', guard: 'retries >= maxRetries', actions: ['notify("Payment failed")'] },
    { id: 't10', source: 'retrying', target: 'charging', event: 'RETRY', actions: ['log("Retrying charge")'] },
    { id: 't11', source: 'retrying', target: 'failed', event: 'CANCEL', actions: ['log("Customer canceled")'] },
    { id: 't12', source: 'captured', target: 'refunded', event: 'REFUND', actions: ['issueRefund()'] },
  ],
};

export const OAUTH2_PKCE_TEMPLATE: StateMachine = {
  id: 'oauth2-pkce',
  name: 'OAuth2 PKCE Auth Flow',
  version: '1.0.0',
  description:
    'Standards-compliant OAuth 2.0 Authorization Code with PKCE flow including token refresh and revocation.',
  initialState: 'signed_out',
  context: [
    { name: 'stateValid', type: 'boolean', initial: true, description: 'CSRF state parameter matches' },
    { name: 'tokenExpired', type: 'boolean', initial: false, description: 'Access token has expired' },
    { name: 'refreshRetries', type: 'number', initial: 0, description: 'Token refresh attempts' },
  ],
  states: [
    { id: 'signed_out', label: 'Signed Out', kind: 'initial', x: 70, y: 180 },
    { id: 'redirecting', label: 'Redirecting to IdP', kind: 'atomic', x: 290, y: 180 },
    { id: 'exchanging', label: 'Exchanging Code', kind: 'atomic', x: 520, y: 180 },
    { id: 'authenticated', label: 'Authenticated', kind: 'atomic', x: 760, y: 110 },
    { id: 'refreshing', label: 'Refreshing Token', kind: 'atomic', x: 760, y: 290 },
    { id: 'revoked', label: 'Session Revoked', kind: 'final', x: 1010, y: 110 },
    { id: 'auth_error', label: 'Auth Error', kind: 'error', x: 520, y: 340 },
  ],
  transitions: [
    { id: 'o1', source: 'signed_out', target: 'redirecting', event: 'LOGIN', actions: ['generatePkceVerifier()'] },
    { id: 'o2', source: 'redirecting', target: 'exchanging', event: 'CALLBACK', guard: 'stateValid', actions: ['verifyCodeChallenge()'] },
    { id: 'o3', source: 'redirecting', target: 'auth_error', event: 'CALLBACK', guard: '!stateValid', actions: ['log("CSRF mismatch")'] },
    { id: 'o4', source: 'exchanging', target: 'authenticated', event: 'TOKEN_OK', actions: ['set tokenExpired = false', 'set refreshRetries = 0'] },
    { id: 'o5', source: 'exchanging', target: 'auth_error', event: 'TOKEN_ERR' },
    { id: 'o6', source: 'authenticated', target: 'refreshing', event: 'EXPIRE', guard: 'refreshRetries < 2', actions: ['set tokenExpired = true', 'inc refreshRetries'] },
    { id: 'o7', source: 'authenticated', target: 'revoked', event: 'LOGOUT', actions: ['revokeToken()'] },
    { id: 'o8', source: 'refreshing', target: 'authenticated', event: 'REFRESH_OK', guard: 'tokenExpired', actions: ['set tokenExpired = false'] },
    { id: 'o9', source: 'refreshing', target: 'auth_error', event: 'REFRESH_FAIL' },
    { id: 'o10', source: 'auth_error', target: 'signed_out', event: 'RESET', actions: ['set refreshRetries = 0'] },
  ],
};

export const CI_DEPLOYMENT_GATE_TEMPLATE: StateMachine = {
  id: 'ci-deployment-gate',
  name: 'CI/CD Deployment Gate',
  version: '2.1.0',
  description:
    'Progressive canary release pipeline with automated health gates, manual approval, and automatic rollback.',
  initialState: 'queued',
  context: [
    { name: 'testsGreen', type: 'boolean', initial: true },
    { name: 'approvals', type: 'number', initial: 2 },
    { name: 'errorRate', type: 'number', initial: 0.2 },
    { name: 'isHotfix', type: 'boolean', initial: false },
  ],
  states: [
    { id: 'queued', label: 'Queued', kind: 'initial', x: 60, y: 190 },
    { id: 'building', label: 'Building & Testing', kind: 'atomic', x: 270, y: 190 },
    { id: 'awaiting_approval', label: 'Approval Gate', kind: 'atomic', x: 490, y: 90 },
    { id: 'canary', label: 'Canary (10%)', kind: 'atomic', x: 710, y: 190 },
    { id: 'rolling_back', label: 'Rolling Back', kind: 'atomic', x: 710, y: 340 },
    { id: 'production', label: 'Production (100%)', kind: 'final', x: 960, y: 190 },
    { id: 'aborted', label: 'Aborted', kind: 'error', x: 490, y: 340 },
  ],
  transitions: [
    { id: 'c1', source: 'queued', target: 'building', event: 'START_BUILD' },
    { id: 'c2', source: 'building', target: 'canary', event: 'BUILD_DONE', guard: 'testsGreen && isHotfix', actions: ['notify("Hotfix fast-track")'] },
    { id: 'c3', source: 'building', target: 'awaiting_approval', event: 'BUILD_DONE', guard: 'testsGreen && !isHotfix' },
    { id: 'c4', source: 'building', target: 'aborted', event: 'BUILD_FAIL' },
    { id: 'c5', source: 'awaiting_approval', target: 'canary', event: 'APPROVE', guard: 'approvals >= 2' },
    { id: 'c6', source: 'awaiting_approval', target: 'aborted', event: 'REJECT' },
    { id: 'c7', source: 'canary', target: 'production', event: 'PROMOTE', guard: 'errorRate < 1.0' },
    { id: 'c8', source: 'canary', target: 'rolling_back', event: 'HEALTH_ALERT', guard: 'errorRate >= 1.0', actions: ['triggerRollback()'] },
    { id: 'c9', source: 'rolling_back', target: 'aborted', event: 'ROLLBACK_DONE' },
  ],
};

export const BUGGY_APPROVAL_TEMPLATE: StateMachine = {
  id: 'buggy-approval-demo',
  name: 'Buggy Approval Flow (Diagnostic Demo)',
  version: '0.9.0-buggy',
  description:
    'Intentionally flawed workflow showcasing StateMesh formal verification: unreachable state, dead-end trap, livelock cycle, and non-deterministic transitions.',
  initialState: 'draft',
  context: [
    { name: 'budget', type: 'number', initial: 5000 },
    { name: 'unusedFlag', type: 'boolean', initial: false },
  ],
  states: [
    { id: 'draft', label: 'Draft Request', kind: 'initial', x: 70, y: 170 },
    { id: 'review', label: 'Manager Review', kind: 'atomic', x: 310, y: 100 },
    { id: 'revision', label: 'Needs Revision', kind: 'atomic', x: 310, y: 260 },
    { id: 'stuck_queue', label: 'Stuck Queue', kind: 'atomic', x: 560, y: 100 },
    { id: 'legacy_archive', label: 'Legacy Archive', kind: 'atomic', x: 560, y: 280 },
    { id: 'ping', label: 'Ping Loop A', kind: 'atomic', x: 800, y: 120 },
    { id: 'pong', label: 'Pong Loop B', kind: 'atomic', x: 800, y: 260 },
  ],
  transitions: [
    { id: 'b1', source: 'draft', target: 'review', event: 'SUBMIT' },
    { id: 'b2', source: 'draft', target: 'stuck_queue', event: 'SUBMIT' },
    { id: 'b3', source: 'review', target: 'revision', event: 'REQUEST_CHANGES' },
    { id: 'b4', source: 'revision', target: 'review', event: 'RESUBMIT', guard: 'budget > 0' },
    { id: 'b5', source: 'review', target: 'ping', event: 'ESCALATE' },
    { id: 'b6', source: 'ping', target: 'pong', event: 'BOUNCE' },
    { id: 'b7', source: 'pong', target: 'ping', event: 'BOUNCE' },
  ],
};

export const BUILTIN_TEMPLATES: StateMachine[] = [
  PAYMENT_CHECKOUT_TEMPLATE,
  OAUTH2_PKCE_TEMPLATE,
  CI_DEPLOYMENT_GATE_TEMPLATE,
  BUGGY_APPROVAL_TEMPLATE,
];

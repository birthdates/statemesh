export type StateKind = 'atomic' | 'initial' | 'final' | 'error';

export type ContextValue = string | number | boolean | null | ContextValue[];

export type ContextVarType = 'number' | 'boolean' | 'string';

export interface ContextVariable {
  name: string;
  type: ContextVarType;
  initial: string | number | boolean;
  description?: string;
}

export interface StateNode {
  id: string;
  label: string;
  kind: StateKind;
  x: number;
  y: number;
  description?: string;
  tags?: string[];
  onEnter?: string[];
  onExit?: string[];
}

export interface TransitionEdge {
  id: string;
  source: string;
  target: string;
  event: string;
  guard?: string;
  actions?: string[];
  description?: string;
  delayMs?: number;
}

export interface StateMachine {
  id: string;
  name: string;
  version: string;
  description: string;
  initialState: string;
  context: ContextVariable[];
  states: StateNode[];
  transitions: TransitionEdge[];
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export type DiagnosticCode =
  | 'MISSING_INITIAL_STATE'
  | 'INVALID_TRANSITION_SOURCE'
  | 'INVALID_TRANSITION_TARGET'
  | 'UNREACHABLE_STATE'
  | 'DEAD_END_STATE'
  | 'ESCAPELESS_CYCLE'
  | 'NON_DETERMINISTIC_TRANSITION'
  | 'INVALID_GUARD_SYNTAX'
  | 'UNDEFINED_CONTEXT_VAR'
  | 'UNUSED_CONTEXT_VAR'
  | 'NO_FINAL_STATE'
  | 'DUPLICATE_STATE_ID'
  | 'DUPLICATE_TRANSITION_ID'
  | 'EMPTY_EVENT_NAME';

export interface Diagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  message: string;
  suggestion: string;
  stateIds?: string[];
  transitionIds?: string[];
}

export interface VerificationMetrics {
  stateCount: number;
  transitionCount: number;
  eventCount: number;
  finalStateCount: number;
  reachableStateCount: number;
  unreachableStateCount: number;
  deadEndCount: number;
  cycleCount: number;
  cyclomaticComplexity: number;
  reachabilityRatio: number;
  healthScore: number;
}

export interface VerificationReport {
  valid: boolean;
  diagnostics: Diagnostic[];
  metrics: VerificationMetrics;
  reachableStates: string[];
  unreachableStates: string[];
  deadEndStates: string[];
  escapelessCycles: string[][];
}

export interface GuardEvaluation {
  expression: string;
  passed: boolean;
  error?: string;
}

export interface TransitionAttempt {
  transitionId: string;
  source: string;
  target: string;
  event: string;
  guard?: GuardEvaluation;
  selected: boolean;
  reason: string;
}

export interface SimulationStep {
  index: number;
  timestamp: string;
  event: string | null;
  fromState: string | null;
  toState: string;
  transitionId: string | null;
  guardExpression: string | null;
  actionsExecuted: string[];
  contextSnapshot: Record<string, ContextValue>;
  attempts: TransitionAttempt[];
}

export interface SimulationState {
  currentState: string;
  context: Record<string, ContextValue>;
  history: SimulationStep[];
  cursor: number;
  status: 'running' | 'final' | 'error';
}

export interface GeneratedTestCase {
  id: string;
  name: string;
  description: string;
  events: string[];
  expectedPath: string[];
  coveredTransitions: string[];
}

export type CodegenTarget = 'typescript' | 'python' | 'mermaid' | 'dot' | 'json';

export type TestFramework = 'vitest' | 'node' | 'json';

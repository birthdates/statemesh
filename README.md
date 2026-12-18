# StateMesh

> **Interactive Finite State Machine & Workflow Engine Studio** with formal static verification, a safe guard expression AST evaluator, time-travel simulation, deterministic fuzz exploration, transition-coverage test generation, and multi-target codegen.

[![CI](https://github.com/birthdates/statemesh/actions/workflows/ci.yml/badge.svg)](https://github.com/birthdates/statemesh/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tests](https://img.shields.io/badge/Coverage-93.8%25-34d399)](./vitest.config.ts)

![StateMesh Interactive Studio Preview](./docs/images/studio-preview.svg)

## Why StateMesh?

Complex production workflows — payment intents, OAuth2 flows, order fulfillment, approval chains, and CI/CD release gates — routinely ship with silent bugs:

- **Unreachable states** left behind after refactors
- **Dead-end traps** where a user or job gets permanently stuck
- **Livelock cycles** (strongly connected components with no exit path)
- **Non-deterministic transitions** where two unguarded edges share the same event
- **Broken or drifting guard logic** written in diagrams that never match code

**StateMesh** solves this by pairing a **pure, zero-dependency formal statechart engine** with both an **interactive visual studio** and a **CI-ready CLI**.

---

## Architecture

![StateMesh Architecture](./docs/images/architecture.svg)

| Module | Responsibility |
| --- | --- |
| [`src/core/expression.ts`](./src/core/expression.ts) | Safe lexer, recursive-descent parser, AST evaluator, and identifier extractor (zero `eval()` or `new Function()`). Supports comparisons, arithmetic, logical ops (`&&`, `||`, `!`, `and`, `or`, `not`), arrays, and membership (`in`). |
| [`src/core/verifier.ts`](./src/core/verifier.ts) | Formal static analyzer: BFS reachability, dead-end detection, **Tarjan's SCC** livelock cycle analysis, non-determinism checks, guard syntax & context hygiene checks, shortest-path witness finder, cyclomatic complexity, and 0–100 health score. |
| [`src/core/simulator.ts`](./src/core/simulator.ts) | Immutable step-by-step execution engine with guard evaluation traces, declarative context mutations (`set`, `inc`, `dec`, `toggle`), full time-travel history (back/forward/jump), and seeded deterministic fuzz exploration. |
| [`src/core/layout.ts`](./src/core/layout.ts) | Sugiyama-inspired layered auto-layout (BFS layering, barycenter crossing reduction, centered coordinate assignment). |
| [`src/core/testgen.ts`](./src/core/testgen.ts) | Minimal transition-coverage test path generator exporting runnable **Vitest**, **Node Test Runner**, or **JSON trace** suites. |
| [`src/core/codegen.ts`](./src/core/codegen.ts) | Multi-target exporter for **TypeScript** (strict discriminated unions), **Python** (dataclasses + `Enum`), **Mermaid** (`stateDiagram-v2`), **Graphviz DOT**, and canonical **JSON**. |
| [`src/cli/index.ts`](./src/cli/index.ts) | Command-line verifier, simulator, fuzzer, shortest-path finder, test generator, and codegen tool with `--json` and `--strict` flags for CI pipelines. |
| [`src/App.tsx`](./src/App.tsx) & [`src/components/GraphCanvas.tsx`](./src/components/GraphCanvas.tsx) | Interactive React studio with drag/pan/zoom SVG canvas, live verification badges, dark/light theme, and docked Simulate / Verify / Inspect / Export panels. |

---

## Quick Start

```bash
git clone https://github.com/birthdates/statemesh.git
cd statemesh
npm install

# Launch the interactive Web Studio (http://localhost:5173)
npm run dev
```

### Build, Test & Verify

```bash
npm run typecheck        # Strict TypeScript checking
npm run test:coverage    # Run Vitest suite with v8 coverage report
npm run build            # Build Vite web studio + Node CLI
npm run verify:examples  # Verify built-in example state machines via CLI
```

---

## CLI Usage & Sample Output

```bash
# Verify a clean workflow
node dist-cli/cli/index.js verify examples/payment-checkout.json

# Verify an intentionally flawed workflow (exits 1 for CI!)
node dist-cli/cli/index.js verify examples/buggy-approval-demo.json

# Find the shortest transition path between two states
node dist-cli/cli/index.js path examples/payment-checkout.json idle refunded

# Simulate a sequence of events
node dist-cli/cli/index.js simulate examples/payment-checkout.json --events SUBMIT,RISK_CHECK,AUTH_OK,SUCCEED

# Run deterministic fuzz exploration
node dist-cli/cli/index.js fuzz examples/oauth2-pkce.json --runs 50 --max-steps 20

# Generate TypeScript, Python, Mermaid, or Graphviz DOT
node dist-cli/cli/index.js codegen examples/ci-deployment-gate.json --target typescript
node dist-cli/cli/index.js codegen examples/ci-deployment-gate.json --target mermaid

# Generate a runnable Vitest transition-coverage suite
node dist-cli/cli/index.js testgen examples/ci-deployment-gate.json --framework vitest
```

### Example Terminal Output

```text
Payment Checkout Lifecycle (v1.2.0)
Status: ✔ PASS   Health Score: 100/100
States: 9  Transitions: 12  Events: 9  Reachable: 9/9  Complexity: 5

No issues detected. State machine is formally clean.


Buggy Approval Flow (Diagnostic Demo) (v0.9.0-buggy)
Status: ✖ FAIL   Health Score: 12/100
States: 7  Transitions: 7  Events: 5  Reachable: 6/7  Complexity: 2

  ▲ [UNREACHABLE_STATE] State "legacy_archive" is unreachable from initial state "draft".
    → Add an incoming transition from a reachable state or remove the orphaned state.
  ℹ [NO_FINAL_STATE] Machine defines no terminal (final) state.
    → Mark at least one completion state with kind "final" if this workflow terminates.
  ✖ [DEAD_END_STATE] State "stuck_queue" is a dead-end with no outgoing transitions and is not marked final.
    → Add an outgoing transition (e.g. RETRY, RESET, or COMPLETE) or mark it as "final".
  ✖ [DEAD_END_STATE] State "legacy_archive" is a dead-end with no outgoing transitions and is not marked final.
    → Add an outgoing transition (e.g. RETRY, RESET, or COMPLETE) or mark it as "final".
  ✖ [NON_DETERMINISTIC_TRANSITION] Non-deterministic transition: state "draft" has 2 unguarded transitions for event "SUBMIT".
    → Add mutually exclusive guard expressions to each branch or merge duplicate transitions.
  ▲ [ESCAPELESS_CYCLE] Potential livelock cycle detected with no exit path: pong ↔ ping.
    → Add an escape transition (e.g. TIMEOUT, CANCEL, or FAIL) leading to a final or error state.
  ℹ [UNUSED_CONTEXT_VAR] Context variable "unusedFlag" is declared but never referenced in guards or actions.
    → Reference it in a transition guard/action or remove it to keep the schema minimal.
```

---

## Built-in Real-World Templates

1. **Payment Checkout Lifecycle** (`examples/payment-checkout.json`) — Fraud screening, 3DS challenge branching, retry limits, capture, and refunds.
2. **OAuth2 PKCE Auth Flow** (`examples/oauth2-pkce.json`) — CSRF state guard, token exchange, refresh retry bounds, and session revocation.
3. **CI/CD Deployment Gate** (`examples/ci-deployment-gate.json`) — Build verification, hotfix fast-track, approval quorum, canary promotion, and automated rollback.
4. **Buggy Approval Flow** (`examples/buggy-approval-demo.json`) — Diagnostic showcase containing an unreachable state, dead-end traps, a livelock cycle, and non-deterministic transitions.

---

## License

StateMesh is free software licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See [`LICENSE`](./LICENSE) for the full license text.

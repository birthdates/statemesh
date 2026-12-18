#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  createSimulation,
  exportTestSuite,
  findShortestPath,
  fuzzExplore,
  generateCode,
  sendEvent,
  verifyMachine,
  type CodegenTarget,
  type StateMachine,
  type TestFramework,
} from '../core/index.js';

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function loadMachine(filePath: string): StateMachine {
  const abs = path.resolve(process.cwd(), filePath);
  const raw = fs.readFileSync(abs, 'utf8');
  return JSON.parse(raw) as StateMachine;
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function printHelp(): void {
  console.log(`
${C.bold}${C.cyan}StateMesh CLI${C.reset} ${C.dim}v1.0.0${C.reset}
Formal verification, simulation, test generation, and codegen for state machines.

${C.bold}USAGE${C.reset}
  statemesh <command> <machine.json> [options]

${C.bold}COMMANDS${C.reset}
  ${C.green}verify${C.reset}   <file>                   Run static verification & health scoring
  ${C.green}path${C.reset}     <file> <from> <to>       Find shortest transition path between states
  ${C.green}simulate${C.reset} <file> --events E1,E2    Execute a sequence of events with trace log
  ${C.green}fuzz${C.reset}     <file> [--runs 50]       Run deterministic random-walk stress exploration
  ${C.green}codegen${C.reset}  <file> --target <fmt>    Generate typescript | python | mermaid | dot | json
  ${C.green}testgen${C.reset}  <file> --framework <fw>  Generate transition-coverage suite (vitest | node | json)

${C.bold}OPTIONS${C.reset}
  --json      Emit machine-readable JSON output
  --strict    Exit non-zero on warnings as well as errors (verify)
  --help, -h  Show this help message
`);
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  const command = args[0];
  const filePath = args[1];
  const asJson = args.includes('--json');
  const strict = args.includes('--strict');

  if (!filePath) {
    console.error(`${C.red}Error:${C.reset} Missing machine JSON file path.`);
    printHelp();
    process.exit(1);
  }

  let machine: StateMachine;
  try {
    machine = loadMachine(filePath);
  } catch (err) {
    console.error(
      `${C.red}Error loading ${filePath}:${C.reset} ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  }

  switch (command) {
    case 'verify': {
      const report = verifyMachine(machine);
      if (asJson) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        const badge = report.valid
          ? `${C.green}${C.bold}✔ PASS${C.reset}`
          : `${C.red}${C.bold}✖ FAIL${C.reset}`;
        const scoreColor =
          report.metrics.healthScore >= 85
            ? C.green
            : report.metrics.healthScore >= 60
              ? C.yellow
              : C.red;

        console.log(`\n${C.bold}${machine.name}${C.reset} ${C.dim}(v${machine.version})${C.reset}`);
        console.log(`Status: ${badge}   Health Score: ${scoreColor}${C.bold}${report.metrics.healthScore}/100${C.reset}`);
        console.log(
          `${C.dim}States: ${report.metrics.stateCount}  Transitions: ${report.metrics.transitionCount}  Events: ${report.metrics.eventCount}  Reachable: ${report.metrics.reachableStateCount}/${report.metrics.stateCount}  Complexity: ${report.metrics.cyclomaticComplexity}${C.reset}\n`
        );

        if (report.diagnostics.length === 0) {
          console.log(`${C.green}No issues detected. State machine is formally clean.${C.reset}\n`);
        } else {
          for (const d of report.diagnostics) {
            const color =
              d.severity === 'error' ? C.red : d.severity === 'warning' ? C.yellow : C.blue;
            const icon = d.severity === 'error' ? '✖' : d.severity === 'warning' ? '▲' : 'ℹ';
            console.log(`  ${color}${icon} [${d.code}]${C.reset} ${d.message}`);
            console.log(`    ${C.dim}→ ${d.suggestion}${C.reset}`);
          }
          console.log('');
        }
      }

      const hasWarnings = report.diagnostics.some((d) => d.severity === 'warning');
      if (!report.valid || (strict && hasWarnings)) {
        process.exit(1);
      }
      break;
    }

    case 'path': {
      const from = args[2] ?? machine.initialState;
      const to = args[3];
      if (!to) {
        console.error(`${C.red}Error:${C.reset} Specify a target state: statemesh path <file> <from> <to>`);
        process.exit(1);
      }
      const found = findShortestPath(machine, from, to);
      if (asJson) {
        console.log(JSON.stringify(found, null, 2));
      } else if (!found) {
        console.log(`${C.red}No path found from "${from}" to "${to}".${C.reset}`);
        process.exit(1);
      } else {
        console.log(`\n${C.bold}Shortest path (${found.transitions.length} step(s)):${C.reset}`);
        let line = `  ${C.cyan}${found.states[0]}${C.reset}`;
        for (let i = 0; i < found.transitions.length; i++) {
          line += ` ${C.dim}--(${found.transitions[i].event})-->${C.reset} ${C.cyan}${found.states[i + 1]}${C.reset}`;
        }
        console.log(line + '\n');
      }
      break;
    }

    case 'simulate': {
      const eventsArg = getFlag(args, '--events') ?? '';
      const events = eventsArg
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean);
      let sim = createSimulation(machine);
      console.log(`\n${C.bold}Simulation:${C.reset} ${machine.name}`);
      console.log(`  ${C.dim}0:${C.reset} [${C.cyan}${sim.currentState}${C.reset}]`);
      for (const ev of events) {
        const res = sendEvent(machine, sim, ev);
        sim = res.state;
        if (res.transitioned) {
          const step = sim.history[sim.cursor];
          console.log(
            `  ${C.dim}${step.index}:${C.reset} ${C.green}${ev}${C.reset} → [${C.cyan}${sim.currentState}${C.reset}]${step.actionsExecuted.length ? ` ${C.dim}(${step.actionsExecuted.join(', ')})${C.reset}` : ''}`
          );
        } else {
          const reason = res.attempts[0]?.reason ?? 'No matching transition';
          console.log(`  ${C.yellow}blocked:${C.reset} ${ev} at [${sim.currentState}] — ${reason}`);
        }
      }
      console.log(`\nFinal state: ${C.bold}${C.cyan}${sim.currentState}${C.reset} (${sim.status})\n`);
      break;
    }

    case 'fuzz': {
      const runs = Number(getFlag(args, '--runs') ?? '50');
      const maxSteps = Number(getFlag(args, '--max-steps') ?? '20');
      const result = fuzzExplore(machine, runs, maxSteps);
      if (asJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`\n${C.bold}Fuzz Exploration:${C.reset} ${runs} runs (max ${maxSteps} steps)`);
        console.log(`  States visited:      ${result.visitedStates.length}/${machine.states.length}`);
        console.log(`  Transitions covered: ${result.visitedTransitions.length}/${machine.transitions.length}`);
        console.log(`  Final states hit:    ${JSON.stringify(result.finalStatesReached)}`);
        console.log(
          `  Dead-ends hit:       ${result.deadEndsHit.length === 0 ? `${C.green}none${C.reset}` : `${C.red}${result.deadEndsHit.join(', ')}${C.reset}`}\n`
        );
      }
      break;
    }

    case 'codegen': {
      const target = (getFlag(args, '--target') ?? 'typescript') as CodegenTarget;
      const validTargets: CodegenTarget[] = ['typescript', 'python', 'mermaid', 'dot', 'json'];
      if (!validTargets.includes(target)) {
        console.error(`${C.red}Invalid target "${target}". Use one of: ${validTargets.join(', ')}${C.reset}`);
        process.exit(1);
      }
      console.log(generateCode(machine, target));
      break;
    }

    case 'testgen': {
      const framework = (getFlag(args, '--framework') ?? 'vitest') as TestFramework;
      const validFrameworks: TestFramework[] = ['vitest', 'node', 'json'];
      if (!validFrameworks.includes(framework)) {
        console.error(`${C.red}Invalid framework "${framework}". Use one of: ${validFrameworks.join(', ')}${C.reset}`);
        process.exit(1);
      }
      console.log(exportTestSuite(machine, framework));
      break;
    }

    default:
      console.error(`${C.red}Unknown command "${command}".${C.reset}`);
      printHelp();
      process.exit(1);
  }
}

main();

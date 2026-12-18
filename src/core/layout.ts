import type { StateMachine, StateNode } from './types.js';

export interface LayoutOptions {
  nodeWidth?: number;
  nodeHeight?: number;
  layerSpacing?: number;
  nodeSpacing?: number;
  paddingX?: number;
  paddingY?: number;
}

const DEFAULT_OPTS: Required<LayoutOptions> = {
  nodeWidth: 168,
  nodeHeight: 58,
  layerSpacing: 230,
  nodeSpacing: 112,
  paddingX: 80,
  paddingY: 80,
};

/**
 * Sugiyama-inspired layered auto-layout:
 * 1. BFS layering from initialState (with fallback for disconnected states)
 * 2. Barycenter ordering inside each layer to reduce edge crossings
 * 3. Centered coordinate assignment
 */
export function autoLayoutMachine(
  machine: StateMachine,
  options: LayoutOptions = {}
): StateMachine {
  const opts = { ...DEFAULT_OPTS, ...options };
  if (machine.states.length === 0) return machine;

  const stateMap = new Map<string, StateNode>(machine.states.map((s) => [s.id, s]));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  for (const s of machine.states) {
    outgoing.set(s.id, []);
    incoming.set(s.id, []);
  }
  for (const t of machine.transitions) {
    if (stateMap.has(t.source) && stateMap.has(t.target) && t.source !== t.target) {
      outgoing.get(t.source)!.push(t.target);
      incoming.get(t.target)!.push(t.source);
    }
  }

  // Phase 1: BFS layering
  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  if (stateMap.has(machine.initialState)) {
    layerOf.set(machine.initialState, 0);
    queue.push(machine.initialState);
  }

  let maxLayer = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    const layer = layerOf.get(id)!;
    for (const next of outgoing.get(id) ?? []) {
      if (!layerOf.has(next)) {
        layerOf.set(next, layer + 1);
        maxLayer = Math.max(maxLayer, layer + 1);
        queue.push(next);
      }
    }
  }

  // Place disconnected/unreachable states in a separate bottom-right layer
  const unvisited = machine.states.filter((s) => !layerOf.has(s.id));
  if (unvisited.length > 0) {
    const orphanLayer = maxLayer + 1;
    for (const s of unvisited) {
      layerOf.set(s.id, orphanLayer);
    }
    maxLayer = orphanLayer;
  }

  const layers: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const s of machine.states) {
    const l = layerOf.get(s.id) ?? 0;
    layers[l].push(s.id);
  }

  // Phase 2: Barycenter crossing reduction (2 sweeps)
  for (let pass = 0; pass < 2; pass++) {
    for (let l = 1; l < layers.length; l++) {
      const prevOrder = new Map(layers[l - 1].map((id, idx) => [id, idx]));
      layers[l].sort((a, b) => {
        const parentsA = (incoming.get(a) ?? []).filter((p) => prevOrder.has(p));
        const parentsB = (incoming.get(b) ?? []).filter((p) => prevOrder.has(p));
        const baryA =
          parentsA.length > 0
            ? parentsA.reduce((acc, p) => acc + prevOrder.get(p)!, 0) / parentsA.length
            : Number.MAX_SAFE_INTEGER;
        const baryB =
          parentsB.length > 0
            ? parentsB.reduce((acc, p) => acc + prevOrder.get(p)!, 0) / parentsB.length
            : Number.MAX_SAFE_INTEGER;
        return baryA - baryB;
      });
    }
  }

  // Phase 3: Coordinate assignment centered around max layer height
  const maxNodesInLayer = Math.max(...layers.map((l) => l.length), 1);
  const totalHeight = (maxNodesInLayer - 1) * opts.nodeSpacing;

  const positions = new Map<string, { x: number; y: number }>();
  layers.forEach((layerIds, layerIndex) => {
    const layerHeight = (layerIds.length - 1) * opts.nodeSpacing;
    const offsetY = (totalHeight - layerHeight) / 2;
    layerIds.forEach((id, rowIndex) => {
      positions.set(id, {
        x: Math.round(opts.paddingX + layerIndex * opts.layerSpacing),
        y: Math.round(opts.paddingY + offsetY + rowIndex * opts.nodeSpacing),
      });
    });
  });

  return {
    ...machine,
    states: machine.states.map((s) => {
      const pos = positions.get(s.id);
      return pos ? { ...s, x: pos.x, y: pos.y } : s;
    }),
  };
}

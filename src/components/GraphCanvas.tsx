import React, { useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { StateMachine, StateNode, TransitionEdge, VerificationReport } from '../core/types';

export const NODE_W = 168;
export const NODE_H = 58;

interface GraphCanvasProps {
  machine: StateMachine;
  report: VerificationReport;
  activeStateId: string;
  selectedStateId: string | null;
  selectedEdgeId: string | null;
  highlightPathStateIds?: Set<string>;
  highlightPathEdgeIds?: Set<string>;
  onSelectState: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onMoveState: (id: string, x: number, y: number) => void;
  onAddStateAt: (x: number, y: number) => void;
}

interface Viewport {
  x: number;
  y: number;
  scale: number;
}

function getEdgePath(
  src: StateNode,
  tgt: StateNode,
  parallelIndex: number,
  parallelTotal: number
): { d: string; labelX: number; labelY: number } {
  const sx = src.x + NODE_W / 2;
  const sy = src.y + NODE_H / 2;
  const tx = tgt.x + NODE_W / 2;
  const ty = tgt.y + NODE_H / 2;

  if (src.id === tgt.id) {
    const cx = src.x + NODE_W / 2;
    const cy = src.y;
    const d = `M ${cx - 22} ${cy} C ${cx - 48} ${cy - 68}, ${cx + 48} ${cy - 68}, ${cx + 22} ${cy}`;
    return { d, labelX: cx, labelY: cy - 58 };
  }

  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;

  // Offset parallel edges so labels never collide
  const spread = (parallelIndex - (parallelTotal - 1) / 2) * 34;

  // Pick start/end anchor on box perimeter along dominant axis
  const padX = NODE_W / 2 + 2;
  const padY = NODE_H / 2 + 2;
  const ratioX = Math.abs(dx) / padX;
  const ratioY = Math.abs(dy) / padY;
  const scaleOut = Math.max(ratioX, ratioY, 1);

  const startX = sx + dx / scaleOut;
  const startY = sy + dy / scaleOut;
  const endX = tx - dx / scaleOut;
  const endY = ty - dy / scaleOut;

  const midX = (startX + endX) / 2 + nx * spread;
  const midY = (startY + endY) / 2 + ny * spread;

  const ctrlX = midX + nx * (spread * 0.4);
  const ctrlY = midY + ny * (spread * 0.4);

  const d = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`;
  const labelX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
  const labelY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;

  return { d, labelX, labelY };
}

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  machine,
  report,
  activeStateId,
  selectedStateId,
  selectedEdgeId,
  highlightPathStateIds,
  highlightPathEdgeIds,
  onSelectState,
  onSelectEdge,
  onMoveState,
  onAddStateAt,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ x: 30, y: 40, scale: 0.9 });
  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [panning, setPanning] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const stateMap = useMemo(
    () => new Map(machine.states.map((s) => [s.id, s])),
    [machine.states]
  );

  const unreachableSet = useMemo(() => new Set(report.unreachableStates), [report.unreachableStates]);
  const deadEndSet = useMemo(() => new Set(report.deadEndStates), [report.deadEndStates]);
  const cycleSet = useMemo(
    () => new Set(report.escapelessCycles.flat()),
    [report.escapelessCycles]
  );
  const errorEdgeSet = useMemo(() => {
    const ids = new Set<string>();
    for (const d of report.diagnostics) {
      if (d.severity === 'error' && d.transitionIds) {
        d.transitionIds.forEach((id) => ids.add(id));
      }
    }
    return ids;
  }, [report.diagnostics]);

  // Group parallel edges between same unordered pair of states
  const edgeMeta = useMemo(() => {
    const groups = new Map<string, TransitionEdge[]>();
    for (const t of machine.transitions) {
      const pair = [t.source, t.target].sort().join('||');
      const arr = groups.get(pair) ?? [];
      arr.push(t);
      groups.set(pair, arr);
    }
    const meta = new Map<string, { idx: number; total: number }>();
    for (const group of groups.values()) {
      group.forEach((t, idx) => meta.set(t.id, { idx, total: group.length }));
    }
    return meta;
  }, [machine.transitions]);

  const toCanvasCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.scale,
      y: (clientY - rect.top - viewport.y) / viewport.scale,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (draggingNode) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      const snappedX = Math.round((pt.x - draggingNode.offsetX) / 10) * 10;
      const snappedY = Math.round((pt.y - draggingNode.offsetY) / 10) * 10;
      onMoveState(draggingNode.id, snappedX, snappedY);
    } else if (panning) {
      setViewport((vp) => ({
        ...vp,
        x: panning.origX + (e.clientX - panning.startX),
        y: panning.origY + (e.clientY - panning.startY),
      }));
    }
  };

  const handlePointerUp = (): void => {
    setDraggingNode(null);
    setPanning(null);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>): void => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setViewport((vp) => ({
      ...vp,
      scale: Math.max(0.4, Math.min(2.0, vp.scale * factor)),
    }));
  };

  const fitView = (): void => {
    if (machine.states.length === 0 || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const minX = Math.min(...machine.states.map((s) => s.x));
    const minY = Math.min(...machine.states.map((s) => s.y));
    const maxX = Math.max(...machine.states.map((s) => s.x + NODE_W));
    const maxY = Math.max(...machine.states.map((s) => s.y + NODE_H));
    const bw = maxX - minX + 120;
    const bh = maxY - minY + 120;
    const scale = Math.max(0.45, Math.min(1.15, Math.min(rect.width / bw, rect.height / bh)));
    setViewport({
      scale,
      x: (rect.width - (maxX - minX) * scale) / 2 - minX * scale,
      y: (rect.height - (maxY - minY) * scale) / 2 - minY * scale,
    });
  };

  return (
    <div className="canvas-wrap">
      <div className="canvas-legend">
        <span className="legend-item">
          <span className="dot" style={{ background: 'var(--accent)' }} /> Active
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: 'var(--green)' }} /> Final
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: 'var(--red)' }} /> Error / Dead-End
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: 'var(--amber)' }} /> Warning
        </span>
      </div>

      <svg
        ref={svgRef}
        className="canvas-svg"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        onPointerDown={(e) => {
          if (e.target === svgRef.current) {
            onSelectState(null);
            onSelectEdge(null);
            setPanning({
              startX: e.clientX,
              startY: e.clientY,
              origX: viewport.x,
              origY: viewport.y,
            });
          }
        }}
        onDoubleClick={(e) => {
          if (e.target === svgRef.current) {
            const pt = toCanvasCoords(e.clientX, e.clientY);
            onAddStateAt(Math.round(pt.x - NODE_W / 2), Math.round(pt.y - NODE_H / 2));
          }
        }}
      >
        <defs>
          <marker id="arrow" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
            <polygon points="0 0, 10 3.5, 0 7" fill="var(--edge-color)" />
          </marker>
          <marker id="arrow-active" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
            <polygon points="0 0, 10 3.5, 0 7" fill="var(--accent)" />
          </marker>
          <marker id="arrow-error" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
            <polygon points="0 0, 10 3.5, 0 7" fill="var(--red)" />
          </marker>
        </defs>

        <g transform={`translate(${viewport.x}, ${viewport.y}) scale(${viewport.scale})`}>
          {/* Edges */}
          {machine.transitions.map((t) => {
            const src = stateMap.get(t.source);
            const tgt = stateMap.get(t.target);
            if (!src || !tgt) return null;
            const info = edgeMeta.get(t.id) ?? { idx: 0, total: 1 };
            const { d, labelX, labelY } = getEdgePath(src, tgt, info.idx, info.total);
            const isSelected = selectedEdgeId === t.id;
            const isHighlighted = highlightPathEdgeIds?.has(t.id) ?? false;
            const isError = errorEdgeSet.has(t.id);
            const isOutgoingActive = t.source === activeStateId;

            const stroke = isError
              ? 'var(--red)'
              : isSelected || isHighlighted
                ? 'var(--accent)'
                : isOutgoingActive
                  ? 'var(--accent)'
                  : 'var(--edge-color)';

            const marker = isError
              ? 'url(#arrow-error)'
              : isSelected || isHighlighted || isOutgoingActive
                ? 'url(#arrow-active)'
                : 'url(#arrow)';

            const labelText = t.guard ? `${t.event} [${t.guard}]` : t.event;
            const pillW = Math.max(58, labelText.length * 6.3 + 16);

            return (
              <g
                key={t.id}
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEdge(t.id);
                  onSelectState(null);
                }}
              >
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected || isHighlighted ? 2.6 : isOutgoingActive ? 2 : 1.5}
                  strokeOpacity={isOutgoingActive || isSelected || isHighlighted || isError ? 0.95 : 0.7}
                  markerEnd={marker}
                />
                <g transform={`translate(${labelX}, ${labelY})`}>
                  <rect
                    x={-pillW / 2}
                    y={-10}
                    width={pillW}
                    height={20}
                    rx={6}
                    fill="var(--bg-elevated)"
                    stroke={isSelected ? 'var(--accent)' : isError ? 'var(--red)' : 'var(--border)'}
                    strokeWidth={isSelected ? 1.5 : 1}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="mono"
                    fontSize={9.5}
                    fontWeight={isSelected || isOutgoingActive ? 600 : 500}
                    fill={isError ? 'var(--red)' : isSelected || isOutgoingActive ? 'var(--accent)' : 'var(--text-muted)'}
                  >
                    {labelText.length > 28 ? `${labelText.slice(0, 26)}…` : labelText}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Nodes */}
          {machine.states.map((s) => {
            const isActive = s.id === activeStateId;
            const isSelected = s.id === selectedStateId;
            const isInitial = s.id === machine.initialState;
            const isUnreachable = unreachableSet.has(s.id);
            const isDeadEnd = deadEndSet.has(s.id);
            const isInCycle = cycleSet.has(s.id);
            const isPathHighlight = highlightPathStateIds?.has(s.id) ?? false;

            const borderColor = isActive
              ? 'var(--accent)'
              : isDeadEnd || s.kind === 'error'
                ? 'var(--red)'
                : isUnreachable || isInCycle
                  ? 'var(--amber)'
                  : s.kind === 'final'
                    ? 'var(--green)'
                    : isSelected || isPathHighlight
                      ? 'var(--accent)'
                      : 'var(--border-strong)';

            const accentColor =
              s.kind === 'final'
                ? 'var(--green)'
                : s.kind === 'error' || isDeadEnd
                  ? 'var(--red)'
                  : isInitial || isActive
                    ? 'var(--accent)'
                    : isUnreachable || isInCycle
                      ? 'var(--amber)'
                      : 'var(--text-dim)';

            return (
              <g
                key={s.id}
                transform={`translate(${s.x}, ${s.y})`}
                style={{ cursor: 'grab' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const pt = toCanvasCoords(e.clientX, e.clientY);
                  setDraggingNode({
                    id: s.id,
                    offsetX: pt.x - s.x,
                    offsetY: pt.y - s.y,
                  });
                  onSelectState(s.id);
                  onSelectEdge(null);
                }}
              >
                {isActive && (
                  <rect
                    x={-4}
                    y={-4}
                    width={NODE_W + 8}
                    height={NODE_H + 8}
                    rx={14}
                    fill="none"
                    stroke="var(--accent)"
                    className="pulse-ring"
                  />
                )}
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={11}
                  fill="var(--node-bg)"
                  stroke={borderColor}
                  strokeWidth={isActive || isSelected || isPathHighlight ? 2.2 : 1.4}
                  strokeDasharray={isUnreachable ? '5 4' : undefined}
                />
                {/* Left accent bar */}
                <rect
                  x={0}
                  y={10}
                  width={4}
                  height={NODE_H - 20}
                  rx={2}
                  fill={accentColor}
                />
                <text
                  x={15}
                  y={24}
                  fill="var(--text)"
                  fontSize={12.5}
                  fontWeight={600}
                >
                  {s.label.length > 18 ? `${s.label.slice(0, 17)}…` : s.label}
                </text>
                <text
                  x={15}
                  y={42}
                  className="mono"
                  fill="var(--text-dim)"
                  fontSize={10}
                >
                  {isInitial ? '● ' : ''}
                  {s.id}
                  {s.kind === 'final' ? ' [final]' : ''}
                  {s.kind === 'error' ? ' [err]' : ''}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="canvas-hud">
        <button
          className="btn btn-icon btn-sm"
          title="Zoom out"
          onClick={() => setViewport((vp) => ({ ...vp, scale: Math.max(0.4, vp.scale - 0.12) }))}
        >
          <Minus size={13} />
        </button>
        <span className="mono" style={{ fontSize: 11, minWidth: 42, textAlign: 'center', color: 'var(--text-muted)' }}>
          {Math.round(viewport.scale * 100)}%
        </span>
        <button
          className="btn btn-icon btn-sm"
          title="Zoom in"
          onClick={() => setViewport((vp) => ({ ...vp, scale: Math.min(2.0, vp.scale + 0.12) }))}
        >
          <Plus size={13} />
        </button>
        <button className="btn btn-icon btn-sm" title="Fit view" onClick={fitView}>
          <Maximize2 size={13} />
        </button>
        <span style={{ fontSize: 10.5, color: 'var(--text-dim)', paddingLeft: 4 }}>
          Double-click canvas to add state
        </span>
      </div>
    </div>
  );
};

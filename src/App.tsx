import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  GitBranch,
  Info,
  LayoutGrid,
  Moon,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  StepBack,
  StepForward,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  autoLayoutMachine,
  createSimulation,
  exportTestSuite,
  findShortestPath,
  fuzzExplore,
  generateCode,
  getAvailableTransitions,
  jumpToStep,
  parseExpression,
  sendEvent,
  setContextValue,
  verifyMachine,
  type CodegenTarget,
  type ContextValue,
  type FuzzResult,
  type StateKind,
  type StateMachine,
  type TestFramework,
} from './core/index';
import { BUILTIN_TEMPLATES } from './templates/index';
import { GraphCanvas } from './components/GraphCanvas';

type PanelTab = 'simulate' | 'verify' | 'inspect' | 'export';

function cloneMachine(m: StateMachine): StateMachine {
  return JSON.parse(JSON.stringify(m)) as StateMachine;
}

export default function App(): React.ReactElement {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [machine, setMachine] = useState<StateMachine>(() => cloneMachine(BUILTIN_TEMPLATES[0]));
  const [sim, setSim] = useState(() => createSimulation(BUILTIN_TEMPLATES[0]));
  const [tab, setTab] = useState<PanelTab>('simulate');
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [fuzzResult, setFuzzResult] = useState<FuzzResult | null>(null);

  // Shortest-path finder
  const [pathFrom, setPathFrom] = useState<string>(BUILTIN_TEMPLATES[0].initialState);
  const [pathTo, setPathTo] = useState<string>(
    BUILTIN_TEMPLATES[0].states[BUILTIN_TEMPLATES[0].states.length - 1]?.id ?? ''
  );

  // Export panel
  const [exportKind, setExportKind] = useState<'code' | 'tests'>('code');
  const [codeTarget, setCodeTarget] = useState<CodegenTarget>('typescript');
  const [testFramework, setTestFramework] = useState<TestFramework>('vitest');
  const [copied, setCopied] = useState(false);

  const report = useMemo(() => verifyMachine(machine), [machine]);
  const available = useMemo(() => getAvailableTransitions(machine, sim), [machine, sim]);
  const shortestPath = useMemo(() => {
    if (!pathFrom || !pathTo) return null;
    return findShortestPath(machine, pathFrom, pathTo);
  }, [machine, pathFrom, pathTo]);

  const highlightPathStateIds = useMemo(() => {
    if (tab !== 'verify' || !shortestPath) return undefined;
    return new Set(shortestPath.states);
  }, [tab, shortestPath]);

  const highlightPathEdgeIds = useMemo(() => {
    if (tab !== 'verify' || !shortestPath) return undefined;
    return new Set(shortestPath.transitions.map((t) => t.id));
  }, [tab, shortestPath]);

  const exportOutput = useMemo(() => {
    return exportKind === 'code'
      ? generateCode(machine, codeTarget)
      : exportTestSuite(machine, testFramework);
  }, [machine, exportKind, codeTarget, testFramework]);

  const selectedState = machine.states.find((s) => s.id === selectedStateId) ?? null;
  const selectedEdge = machine.transitions.find((t) => t.id === selectedEdgeId) ?? null;

  const loadTemplate = (templateId: string): void => {
    const found = BUILTIN_TEMPLATES.find((t) => t.id === templateId);
    if (!found) return;
    const copy = cloneMachine(found);
    setMachine(copy);
    setSim(createSimulation(copy));
    setSelectedStateId(null);
    setSelectedEdgeId(null);
    setFuzzResult(null);
    setPathFrom(copy.initialState);
    setPathTo(copy.states[copy.states.length - 1]?.id ?? '');
  };

  const handleAutoLayout = (): void => {
    setMachine((prev) => autoLayoutMachine(prev));
  };

  const handleMoveState = (id: string, x: number, y: number): void => {
    setMachine((prev) => ({
      ...prev,
      states: prev.states.map((s) => (s.id === id ? { ...s, x, y } : s)),
    }));
  };

  const handleAddStateAt = (x: number, y: number): void => {
    const idx = machine.states.length + 1;
    const id = `state_${idx}`;
    setMachine((prev) => ({
      ...prev,
      states: [
        ...prev.states,
        { id, label: `State ${idx}`, kind: 'atomic', x, y },
      ],
    }));
    setSelectedStateId(id);
    setSelectedEdgeId(null);
    setTab('inspect');
  };

  const handleAddTransition = (): void => {
    if (machine.states.length < 2) return;
    const src = selectedStateId ?? machine.initialState;
    const tgt = machine.states.find((s) => s.id !== src)?.id ?? src;
    const id = `t_${Date.now().toString(36)}`;
    setMachine((prev) => ({
      ...prev,
      transitions: [
        ...prev.transitions,
        { id, source: src, target: tgt, event: 'NEXT' },
      ],
    }));
    setSelectedEdgeId(id);
    setSelectedStateId(null);
    setTab('inspect');
  };

  const handleSendEvent = (eventName: string): void => {
    const res = sendEvent(machine, sim, eventName);
    setSim(res.state);
  };

  const handleCopyExport = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(exportOutput);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors in restricted browsers
    }
  };

  const handleDownloadExport = (): void => {
    const extMap: Record<CodegenTarget, string> = {
      typescript: 'ts',
      python: 'py',
      mermaid: 'mmd',
      dot: 'dot',
      json: 'json',
    };
    const ext = exportKind === 'code' ? extMap[codeTarget] : testFramework === 'json' ? 'json' : 'test.ts';
    const blob = new Blob([exportOutput], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${machine.id}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const healthClass =
    report.metrics.healthScore >= 85
      ? 'health-good'
      : report.metrics.healthScore >= 60
        ? 'health-warn'
        : 'health-bad';

  const guardSyntaxError = useMemo(() => {
    if (!selectedEdge?.guard?.trim()) return null;
    try {
      parseExpression(selectedEdge.guard);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, [selectedEdge?.guard]);

  return (
    <div className="studio" data-theme={theme}>
      {/* Top Toolbar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <GitBranch size={16} />
          </div>
          <div>
            <div className="brand-title">StateMesh</div>
            <div className="brand-sub">Interactive Statechart &amp; Formal Verifier</div>
          </div>
        </div>

        <div className="topbar-center">
          <select
            className="select"
            value={machine.id}
            onChange={(e) => loadTemplate(e.target.value)}
            aria-label="Load template"
          >
            {BUILTIN_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button className="btn" onClick={handleAutoLayout} title="Run layered auto-layout">
            <LayoutGrid size={13} /> Auto-Layout
          </button>
          <button className="btn" onClick={() => handleAddStateAt(240, 180)}>
            <Plus size={13} /> State
          </button>
          <button className="btn" onClick={handleAddTransition}>
            <Plus size={13} /> Transition
          </button>
        </div>

        <div className="topbar-right">
          <button
            className={`health-pill ${healthClass}`}
            onClick={() => setTab('verify')}
            title="Open verification report"
          >
            <ShieldCheck size={13} />
            Health {report.metrics.healthScore}/100
          </button>
          <button
            className="btn btn-primary"
            onClick={() => setTab('export')}
          >
            <Code2 size={13} /> Export
          </button>
          <button
            className="btn btn-icon"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title="Toggle theme"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="workspace">
        <GraphCanvas
          machine={machine}
          report={report}
          activeStateId={sim.currentState}
          selectedStateId={selectedStateId}
          selectedEdgeId={selectedEdgeId}
          highlightPathStateIds={highlightPathStateIds}
          highlightPathEdgeIds={highlightPathEdgeIds}
          onSelectState={(id) => {
            setSelectedStateId(id);
            if (id) setTab('inspect');
          }}
          onSelectEdge={(id) => {
            setSelectedEdgeId(id);
            if (id) setTab('inspect');
          }}
          onMoveState={handleMoveState}
          onAddStateAt={handleAddStateAt}
        />

        <aside className="panel">
          <nav className="tabs">
            <button className={`tab ${tab === 'simulate' ? 'active' : ''}`} onClick={() => setTab('simulate')}>
              <Play size={12} /> Simulate
            </button>
            <button className={`tab ${tab === 'verify' ? 'active' : ''}`} onClick={() => setTab('verify')}>
              <ShieldCheck size={12} /> Verify
            </button>
            <button className={`tab ${tab === 'inspect' ? 'active' : ''}`} onClick={() => setTab('inspect')}>
              <Sliders size={12} /> Inspect
            </button>
            <button className={`tab ${tab === 'export' ? 'active' : ''}`} onClick={() => setTab('export')}>
              <Code2 size={12} /> Export
            </button>
          </nav>

          <div className="panel-body">
            {/* SIMULATE TAB */}
            {tab === 'simulate' && (
              <>
                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="form-label">Current State</span>
                    <span
                      className={`badge ${
                        sim.status === 'final'
                          ? 'badge-green'
                          : sim.status === 'error'
                            ? 'badge-red'
                            : 'badge-accent'
                      }`}
                    >
                      {sim.status}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent)' }}>
                    {sim.currentState}
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <button
                      className="btn btn-sm"
                      disabled={sim.cursor <= 0}
                      onClick={() => setSim(jumpToStep(machine, sim, sim.cursor - 1))}
                    >
                      <StepBack size={12} /> Back
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={sim.cursor >= sim.history.length - 1}
                      onClick={() => setSim(jumpToStep(machine, sim, sim.cursor + 1))}
                    >
                      <StepForward size={12} /> Forward
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => setSim(createSimulation(machine))}
                    >
                      <RotateCcw size={12} /> Reset
                    </button>
                  </div>
                </div>

                <div className="section">
                  <div className="section-title">
                    <span>Available Events ({available.length})</span>
                  </div>
                  {available.length === 0 ? (
                    <div className="card" style={{ color: 'var(--text-muted)' }}>
                      No outgoing transitions from <span className="mono">{sim.currentState}</span>.
                    </div>
                  ) : (
                    available.map(({ edge, enabled, guardError }) => (
                      <button
                        key={edge.id}
                        className="event-btn"
                        disabled={!enabled}
                        onClick={() => handleSendEvent(edge.event)}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="mono" style={{ fontWeight: 600, fontSize: 12 }}>
                            {edge.event}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-dim)' }}>
                            → {edge.target}
                            {edge.guard ? `  [${edge.guard}]` : ''}
                          </div>
                          {guardError && (
                            <div style={{ fontSize: 10, color: 'var(--red)' }}>{guardError}</div>
                          )}
                        </div>
                        <span className={`badge ${enabled ? 'badge-green' : 'badge-amber'}`}>
                          {enabled ? 'ready' : 'blocked'}
                        </span>
                      </button>
                    ))
                  )}
                </div>

                <div className="section">
                  <div className="section-title">
                    <span>Context Variables</span>
                  </div>
                  {machine.context.map((v) => {
                    const val = sim.context[v.name] ?? v.initial;
                    return (
                      <div key={v.name} className="ctx-row">
                        <div>
                          <div className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                            {v.name}
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>{v.type}</div>
                        </div>
                        {v.type === 'boolean' ? (
                          <button
                            className={`btn btn-sm ${val ? 'badge-green' : ''}`}
                            onClick={() => setSim(setContextValue(sim, v.name, !Boolean(val)))}
                          >
                            {String(Boolean(val))}
                          </button>
                        ) : (
                          <input
                            className="input mono"
                            style={{ width: 96, textAlign: 'right' }}
                            type={v.type === 'number' ? 'number' : 'text'}
                            value={String(val)}
                            onChange={(e) => {
                              const next: ContextValue =
                                v.type === 'number' ? Number(e.target.value) : e.target.value;
                              setSim(setContextValue(sim, v.name, next));
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="section">
                  <div className="section-title">
                    <span>Time-Travel History ({sim.history.length})</span>
                  </div>
                  <div className="history-list">
                    {sim.history.map((step) => (
                      <div
                        key={step.index}
                        className={`history-row ${step.index === sim.cursor ? 'active' : ''}`}
                        onClick={() => setSim(jumpToStep(machine, sim, step.index))}
                      >
                        <span className="mono" style={{ color: 'var(--text-dim)', width: 18 }}>
                          #{step.index}
                        </span>
                        <span className="mono" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                          {step.event ?? 'INIT'}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>→ {step.toState}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="section">
                  <div className="section-title">
                    <span>Fuzz Explorer</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => setFuzzResult(fuzzExplore(machine, 40, 20))}
                    >
                      <Sparkles size={11} /> Run 40 Walks
                    </button>
                  </div>
                  {fuzzResult && (
                    <div className="card" style={{ fontSize: 11.5 }}>
                      <div>
                        States visited:{' '}
                        <strong>
                          {fuzzResult.visitedStates.length}/{machine.states.length}
                        </strong>
                      </div>
                      <div>
                        Transitions covered:{' '}
                        <strong>
                          {fuzzResult.visitedTransitions.length}/{machine.transitions.length}
                        </strong>
                      </div>
                      <div>
                        Dead-ends hit:{' '}
                        <strong style={{ color: fuzzResult.deadEndsHit.length ? 'var(--red)' : 'var(--green)' }}>
                          {fuzzResult.deadEndsHit.length ? fuzzResult.deadEndsHit.join(', ') : 'None'}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* VERIFY TAB */}
            {tab === 'verify' && (
              <>
                <div className="metrics-grid">
                  <div className="metric-tile">
                    <div className="metric-val">{report.metrics.healthScore}</div>
                    <div className="metric-lbl">Health</div>
                  </div>
                  <div className="metric-tile">
                    <div className="metric-val">
                      {report.metrics.reachableStateCount}/{report.metrics.stateCount}
                    </div>
                    <div className="metric-lbl">Reachable</div>
                  </div>
                  <div className="metric-tile">
                    <div className="metric-val">{report.metrics.cyclomaticComplexity}</div>
                    <div className="metric-lbl">Complexity</div>
                  </div>
                </div>

                <div className="section">
                  <div className="section-title">
                    <span>Diagnostics ({report.diagnostics.length})</span>
                  </div>
                  {report.diagnostics.length === 0 ? (
                    <div className="card" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, color: 'var(--green)' }}>
                      <CheckCircle2 size={16} />
                      <span>All formal checks passed with zero issues.</span>
                    </div>
                  ) : (
                    report.diagnostics.map((d, i) => (
                      <div
                        key={`${d.code}-${i}`}
                        className={`diag-item diag-${d.severity}`}
                        onClick={() => {
                          if (d.stateIds?.[0]) {
                            setSelectedStateId(d.stateIds[0]);
                            setSelectedEdgeId(null);
                          } else if (d.transitionIds?.[0]) {
                            setSelectedEdgeId(d.transitionIds[0]);
                            setSelectedStateId(null);
                          }
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 11.5 }}>
                          {d.severity === 'error' ? (
                            <XCircle size={13} color="var(--red)" />
                          ) : d.severity === 'warning' ? (
                            <AlertTriangle size={13} color="var(--amber)" />
                          ) : (
                            <Info size={13} color="var(--accent)" />
                          )}
                          <span className="mono">{d.code}</span>
                        </div>
                        <div style={{ fontSize: 11.5 }}>{d.message}</div>
                        <div style={{ fontSize: 10.5, color: 'var(--text-dim)' }}>{d.suggestion}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="section">
                  <div className="section-title">
                    <span>Shortest Path Witness</span>
                  </div>
                  <div className="card">
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <select className="select" value={pathFrom} onChange={(e) => setPathFrom(e.target.value)}>
                        {machine.states.map((s) => (
                          <option key={s.id} value={s.id}>
                            From: {s.id}
                          </option>
                        ))}
                      </select>
                      <select className="select" value={pathTo} onChange={(e) => setPathTo(e.target.value)}>
                        {machine.states.map((s) => (
                          <option key={s.id} value={s.id}>
                            To: {s.id}
                          </option>
                        ))}
                      </select>
                    </div>
                    {shortestPath ? (
                      <div className="mono" style={{ fontSize: 11, color: 'var(--accent)', marginTop: 4 }}>
                        {shortestPath.states.join(' → ')} ({shortestPath.transitions.length} step
                        {shortestPath.transitions.length === 1 ? '' : 's'})
                      </div>
                    ) : (
                      <div style={{ fontSize: 11, color: 'var(--red)', marginTop: 4 }}>
                        No path exists between these states.
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* INSPECT TAB */}
            {tab === 'inspect' && (
              <>
                {selectedState ? (
                  <div className="section">
                    <div className="section-title">
                      <span>State Inspector</span>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          setMachine((prev) => ({
                            ...prev,
                            states: prev.states.filter((s) => s.id !== selectedState.id),
                            transitions: prev.transitions.filter(
                              (t) => t.source !== selectedState.id && t.target !== selectedState.id
                            ),
                          }));
                          setSelectedStateId(null);
                        }}
                      >
                        <Trash2 size={11} /> Delete
                      </button>
                    </div>
                    <div className="card">
                      <div className="form-row">
                        <label className="form-label">ID</label>
                        <input className="input mono" value={selectedState.id} disabled />
                      </div>
                      <div className="form-row">
                        <label className="form-label">Label</label>
                        <input
                          className="input"
                          value={selectedState.label}
                          onChange={(e) =>
                            setMachine((prev) => ({
                              ...prev,
                              states: prev.states.map((s) =>
                                s.id === selectedState.id ? { ...s, label: e.target.value } : s
                              ),
                            }))
                          }
                        />
                      </div>
                      <div className="form-row">
                        <label className="form-label">Kind</label>
                        <select
                          className="select"
                          value={selectedState.kind}
                          onChange={(e) =>
                            setMachine((prev) => ({
                              ...prev,
                              states: prev.states.map((s) =>
                                s.id === selectedState.id
                                  ? { ...s, kind: e.target.value as StateKind }
                                  : s
                              ),
                            }))
                          }
                        >
                          <option value="initial">initial</option>
                          <option value="atomic">atomic</option>
                          <option value="final">final</option>
                          <option value="error">error</option>
                        </select>
                      </div>
                      <button
                        className="btn btn-sm"
                        style={{ marginTop: 4 }}
                        disabled={machine.initialState === selectedState.id}
                        onClick={() =>
                          setMachine((prev) => ({ ...prev, initialState: selectedState.id }))
                        }
                      >
                        {machine.initialState === selectedState.id ? 'Current Initial State' : 'Set as Initial State'}
                      </button>
                    </div>
                  </div>
                ) : selectedEdge ? (
                  <div className="section">
                    <div className="section-title">
                      <span>Transition Inspector</span>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          setMachine((prev) => ({
                            ...prev,
                            transitions: prev.transitions.filter((t) => t.id !== selectedEdge.id),
                          }));
                          setSelectedEdgeId(null);
                        }}
                      >
                        <Trash2 size={11} /> Delete
                      </button>
                    </div>
                    <div className="card">
                      <div className="form-row">
                        <label className="form-label">Event Name</label>
                        <input
                          className="input mono"
                          value={selectedEdge.event}
                          onChange={(e) =>
                            setMachine((prev) => ({
                              ...prev,
                              transitions: prev.transitions.map((t) =>
                                t.id === selectedEdge.id ? { ...t, event: e.target.value } : t
                              ),
                            }))
                          }
                        />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <div className="form-row">
                          <label className="form-label">Source</label>
                          <select
                            className="select"
                            value={selectedEdge.source}
                            onChange={(e) =>
                              setMachine((prev) => ({
                                ...prev,
                                transitions: prev.transitions.map((t) =>
                                  t.id === selectedEdge.id ? { ...t, source: e.target.value } : t
                                ),
                              }))
                            }
                          >
                            {machine.states.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.id}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="form-row">
                          <label className="form-label">Target</label>
                          <select
                            className="select"
                            value={selectedEdge.target}
                            onChange={(e) =>
                              setMachine((prev) => ({
                                ...prev,
                                transitions: prev.transitions.map((t) =>
                                  t.id === selectedEdge.id ? { ...t, target: e.target.value } : t
                                ),
                              }))
                            }
                          >
                            {machine.states.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.id}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="form-row">
                        <label className="form-label">Guard Expression</label>
                        <input
                          className="input mono"
                          placeholder="e.g. retries < 3 && !blocked"
                          value={selectedEdge.guard ?? ''}
                          onChange={(e) =>
                            setMachine((prev) => ({
                              ...prev,
                              transitions: prev.transitions.map((t) =>
                                t.id === selectedEdge.id ? { ...t, guard: e.target.value } : t
                              ),
                            }))
                          }
                        />
                        {guardSyntaxError && (
                          <span style={{ fontSize: 10.5, color: 'var(--red)' }}>
                            {guardSyntaxError}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="card" style={{ color: 'var(--text-muted)', alignItems: 'center', padding: 20, textAlign: 'center' }}>
                    <Activity size={20} style={{ marginBottom: 4, opacity: 0.6 }} />
                    <div>Select any state or transition on the canvas to edit its properties.</div>
                  </div>
                )}

                <div className="section">
                  <div className="section-title">
                    <span>Machine Metadata</span>
                  </div>
                  <div className="card">
                    <div className="form-row">
                      <label className="form-label">Name</label>
                      <input
                        className="input"
                        value={machine.name}
                        onChange={(e) => setMachine((prev) => ({ ...prev, name: e.target.value }))}
                      />
                    </div>
                    <div className="form-row">
                      <label className="form-label">Description</label>
                      <textarea
                        className="textarea"
                        rows={3}
                        value={machine.description}
                        onChange={(e) =>
                          setMachine((prev) => ({ ...prev, description: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* EXPORT TAB */}
            {tab === 'export' && (
              <>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className={`btn btn-sm ${exportKind === 'code' ? 'btn-primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setExportKind('code')}
                  >
                    Code / Diagram
                  </button>
                  <button
                    className={`btn btn-sm ${exportKind === 'tests' ? 'btn-primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setExportKind('tests')}
                  >
                    Generated Tests
                  </button>
                </div>

                {exportKind === 'code' ? (
                  <select
                    className="select"
                    value={codeTarget}
                    onChange={(e) => setCodeTarget(e.target.value as CodegenTarget)}
                  >
                    <option value="typescript">TypeScript (strict union)</option>
                    <option value="python">Python (dataclass + Enum)</option>
                    <option value="mermaid">Mermaid (stateDiagram-v2)</option>
                    <option value="dot">Graphviz DOT</option>
                    <option value="json">Canonical JSON</option>
                  </select>
                ) : (
                  <select
                    className="select"
                    value={testFramework}
                    onChange={(e) => setTestFramework(e.target.value as TestFramework)}
                  >
                    <option value="vitest">Vitest Suite</option>
                    <option value="node">Node Test Runner</option>
                    <option value="json">JSON Trace Plan</option>
                  </select>
                )}

                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-sm" style={{ flex: 1 }} onClick={handleCopyExport}>
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                  <button className="btn btn-sm" style={{ flex: 1 }} onClick={handleDownloadExport}>
                    <Download size={12} /> Download
                  </button>
                </div>

                <pre className="code-block">{exportOutput}</pre>
              </>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}

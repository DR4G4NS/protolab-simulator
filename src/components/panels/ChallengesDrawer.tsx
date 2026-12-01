import React, { useEffect } from 'react';
import { CheckCircle2, CircleDashed, Play, Trophy, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PRACTICE_CHALLENGES } from '../../data/challenges';
import './panels.css';

export const ChallengesDrawer: React.FC = () => {
  const challengesOpen = useSimulatorStore((s) => s.challengesOpen);
  const setChallengesOpen = useSimulatorStore((s) => s.setChallengesOpen);
  const activeChallengeId = useSimulatorStore((s) => s.activeChallengeId);
  const solvedChallengeIds = useSimulatorStore((s) => s.solvedChallengeIds);
  const loadChallengeStarter = useSimulatorStore((s) => s.loadChallengeStarter);

  const simulation = useSimulatorStore((s) => s.simulation);
  const circuit = useSimulatorStore((s) => s.circuit);
  const instruments = useSimulatorStore((s) => s.instruments);
  const probes = useSimulatorStore((s) => s.probes);

  useEffect(() => {
    if (!challengesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChallengesOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [challengesOpen, setChallengesOpen]);

  if (!challengesOpen) return null;

  const evaluations = PRACTICE_CHALLENGES.map((ch) => ({
    challenge: ch,
    evalResult: ch.evaluate(simulation, circuit, instruments, probes),
  }));

  const solvedCount = solvedChallengeIds.length;

  const overallPct = Math.round((solvedCount / PRACTICE_CHALLENGES.length) * 100);

  return (
    <div
      className="pl-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Retos de Práctica"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setChallengesOpen(false);
      }}
    >
      <div className="pl-drawer">
        <div className="pl-drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Trophy size={18} style={{ color: 'var(--accent-amber)' }} />
            <div>
              <div className="font-display" style={{ fontWeight: 700, fontSize: 15 }}>
                Retos de Práctica
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Evaluación eléctrica en tiempo real sobre tu protoboard
              </div>
            </div>
          </div>
          <button
            type="button"
            className="pl-btn pl-btn-ghost pl-btn-icon"
            onClick={() => setChallengesOpen(false)}
            aria-label="Cerrar retos"
          >
            <X size={16} />
          </button>
        </div>

        {/* Summary Progress Banner */}
        <div
          style={{
            padding: '10px 16px',
            background: 'var(--bg-elevated)',
            borderBottom: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span style={{ color: 'var(--text-secondary)' }}>Progreso de laboratorio</span>
            <span className="mono" style={{ fontWeight: 700, color: 'var(--accent-emerald)' }}>
              {solvedCount} / {PRACTICE_CHALLENGES.length} completados ({overallPct}%)
            </span>
          </div>
          <div className="pl-progress-track">
            <div
              className={`pl-progress-fill ${solvedCount === PRACTICE_CHALLENGES.length ? 'is-passed' : ''}`}
              style={{ width: `${overallPct}%` }}
            />
          </div>
        </div>

        {/* Challenge Cards */}
        <div className="pl-drawer-body">
          {evaluations.map(({ challenge, evalResult }) => {
            const isActive = activeChallengeId === challenge.id;
            const everSolved = solvedChallengeIds.includes(challenge.id);
            const passedNow = isActive && everSolved && evalResult.passed;
            const pct = everSolved ? 100 : isActive ? (evalResult.progress ?? 0) : 0;

            return (
              <article
                key={challenge.id}
                className={`pl-challenge-card ${everSolved ? 'is-passed' : ''}`}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 13 }}>{challenge.title}</span>
                      {isActive && <span className="pl-badge pl-badge-orange">Activo</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4 }}>
                      <span className="pl-tag">{challenge.category}</span>
                      <span
                        className={`pl-badge ${
                          challenge.difficulty === 'Avanzado'
                            ? 'pl-badge-coral'
                            : challenge.difficulty === 'Intermedio'
                              ? 'pl-badge-amber'
                              : ''
                        }`}
                      >
                        {challenge.difficulty}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`pl-badge ${passedNow ? '' : everSolved ? '' : 'pl-badge-amber'}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                  >
                  {everSolved ? (
                      <>
                        <CheckCircle2 size={12} />
                        <span>{passedNow ? 'SUPERADO' : 'LOGRADO'}</span>
                      </>
                    ) : (
                      <>
                        <CircleDashed size={12} />
                        <span>{isActive ? 'EN PROGRESO' : 'PENDIENTE'}</span>
                      </>
                    )}
                  </span>
                </div>

                <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {challenge.description}
                </p>

                <div
                  style={{
                    padding: '7px 9px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-hairline)',
                    fontSize: 11.5,
                  }}
                >
                  <strong style={{ color: 'var(--text-primary)' }}>Objetivo: </strong>
                  <span style={{ color: 'var(--text-secondary)' }}>{challenge.objective}</span>
                </div>

                {/* Live Evaluation Feedback */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div className="pl-progress-track">
                    <div
                      className={`pl-progress-fill ${passedNow ? 'is-passed' : ''}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: passedNow ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                      fontWeight: passedNow ? 600 : 400,
                    }}
                  >
                    {isActive ? evalResult.hint : 'Inicia el reto para practicar con el circuito base.'}
                  </div>
                </div>

                {(challenge.starterPresetId || challenge.starterCircuit) && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
                    <button
                      type="button"
                      className="pl-btn"
                      onClick={() => {
                        loadChallengeStarter(challenge.id);
                        setChallengesOpen(false);
                      }}
                    >
                      <Play size={12} />
                      <span>Iniciar reto</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};

import { useCallback, useEffect } from 'react'
import { TRAVEL_SLOW } from '../../Core/sim.js'

export default function Velocidad({ mundo, ballita }) {
  const reglas = mundo?.reglas?.vel || { min: 0, max: 1, vacioK: 2.5 }
  const controlada = !!ballita?.mia
  const ritmo = ballita?.ritmo ?? null
  const fijar = useCallback((v) => { if (controlada) mundo.decidir(ballita, { ritmo: v }) }, [mundo, ballita, controlada])
  useEffect(() => {
    if (!controlada) return
    const tecla = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) && !(e.target?.tagName === 'INPUT' && e.target?.type === 'range'))) return
      if (e.key.toLowerCase() === 'w' || e.key === 'ArrowUp') { e.preventDefault(); fijar(Math.min(1, (ritmo ?? 0.5) + 0.1)) }
      if (e.key.toLowerCase() === 's' || e.key === 'ArrowDown') { e.preventDefault(); fijar(Math.max(0, (ritmo ?? 0.5) - 0.1)) }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [controlada, fijar, ritmo])
  const pct = ritmo == null ? 50 : Math.round(ritmo * 100)
  return <div className="vel-control" aria-label="Control de velocidad">
    <label className="vel-titulo" htmlFor="vel-ritmo">Velocidad</label>
    <span className="vel-lectura">{Math.round(Number(ballita?.speed || 0) * TRAVEL_SLOW)} u/s</span>
    <input id="vel-ritmo" className="vel-slider" type="range" min="0" max="1" step="0.01" value={pct / 100} disabled={!controlada} aria-label="Consigna de velocidad" onChange={(e) => fijar(Number(e.target.value))} />
    <span className="vel-extremos">{Math.round(reglas.min)}–{Math.round(reglas.max)} u/s</span>
    <button type="button" className={`vel-auto${ritmo == null ? ' activo' : ''}`} disabled={!controlada || ritmo == null} onClick={() => fijar(null)}>Auto</button>
  </div>
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { cargarMundo } from '../../Core/cargarMundo.js'
import { crearMundo } from '../../Core/mundo/index.js'
import { buildWorldAsync } from '../../Core/world.js'
import { avanceCarga } from '../../Components/Panels/Carga.jsx'
import Scene from '../../Components/World3D/Scene.jsx'
import Hud from '../../Components/Panels/Hud.jsx'
import Detail from '../../Components/Panels/Detail.jsx'
import BarraBallita from '../../Components/Panels/BarraBallita.jsx'
import ViewTabs from '../../Components/Panels/ViewTabs.jsx'
import Llegada from '../../Components/Panels/Llegada.jsx'
import Control from '../../Components/Control/index.jsx'
import { setFocoBallita } from '../../Components/World3D/mundos/foco.js'
import { StatsHud } from '../../Components/World3D/StatsOverlay.jsx'

function initialStatsOn() {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('stats') === '1'
}

// Arranque por etapas con avance continuo (#carga de index.html, Panels/Carga.jsx): elecciones del mundo (caché o
// worker) → construcción del mundo a trozos sin congelar el hilo (buildWorldAsync; la sim/remoto recogen el
// preparado) → conexión → la escena se monta por partes y avisa de sus etapas.
const TXT_MUNDO = { planetas: ['Formando los planetas…', 0.3, 0.38], caminos: ['Tendiendo los caminos…', 0.38, 0.5], sinuoso: ['Curvando los caminos…', 0.5, 0.58], colisiones: ['Ajustando los carriles…', 0.58, 0.6] }
export default function Main() {
  const [sim, setSim] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      avanceCarga('Trazando el mapa…', 0.06)
      await cargarMundo(369, (p) => avanceCarga('Trazando el mapa…', 0.06 + 0.22 * p))
      let n = 0; let prev = ''
      await buildWorldAsync(369, { onEtapa: (e) => {
        const [txt, a, b] = TXT_MUNDO[e] ?? TXT_MUNDO.caminos
        n = e === prev ? n + 1 : 0; prev = e
        avanceCarga(txt, a + (b - a) * (1 - 1 / (1 + n / 6)))
      } })
      if (!vivo) return
      avanceCarga('Conectando con el mundo…', 0.62)
      const m = await crearMundo({ semilla: 369 })
      if (vivo) { setSim(m); window.__mundo = m } else m.cerrar?.()
    })()
    return () => { vivo = false }
  }, [])
  useEffect(() => () => sim?.cerrar?.(), [sim])
  if (!sim) return null
  return <LoadedScene sim={sim} />
}

function LoadedScene({ sim }) {
  const progressRef = useRef(null)
  const [speed, setSpeed] = useState(1)
  const [selected, setSelected] = useState(null)
  const [vista, setVista] = useState('mapa')
  const [det, setDet] = useState(false) // ficha de detalle abierta con «Det.»
  const [focusWay, setFocusWay] = useState(null)
  const [routeIndex, setRouteIndex] = useState(0)
  const [seek, setSeek] = useState(null)
  const [caminoPaused, setCaminoPaused] = useState(false)
  const [caminoSpeed, setCaminoSpeed] = useState(0.05)
  const [cine, setCine] = useState(false)
  const [showStats, setShowStats] = useState(initialStatsOn)
  const [stats, setStats] = useState(null)
  const [, setTick] = useState(0)

  // Un único punto de vista «POV»: en carretera la cámara de la ballita; en un planeta, Scene pasa sola a la de seguimiento.
  const enBallita = vista === 'ballita'
  const pov = enBallita
  const activeWay = focusWay == null ? null : sim.world.ways[focusWay]
  // Foco de la vista de planeta: solo con la ballita en POV.
  const enFoco = pov && selected ? selected : null
  useEffect(() => { setFocoBallita(enFoco) }, [enFoco])

  // La sim vive fuera de React: se refresca la UI 5 veces por segundo.
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 200)
    return () => clearInterval(id)
  }, [])

  const enterWay = (way, ri = 0) => { setFocusWay(way.idx); setRouteIndex(ri); setSeek(null) }
  const pickWay = (way) => { if (way) enterWay(way) }

  const goVista = (id) => {
    if (id === 'camino') {
      let w = activeWay
      if (!w && selected?.way) { // camino de la ballita seleccionada, en su ruta
        w = selected.way
        enterWay(w, Math.max(0, w.routes.indexOf(selected.route)))
      }
      if (!w) { w = sim.world.ways[0]; if (!w) return; enterWay(w) } // sin camino elegido: el primero, sin carteles de ayuda
    }
    if (id === 'ballita') {
      let b = selected
      if (!b || b.phase === 'gone' || b.phase === 'dying') b =sim.ballitas.find((o) => o.phase !== 'dying' && o.phase !== 'gone')
      if (!b) return
      setSelected(b)
    }
    setVista(id)
  }

  // Atajos: 1/2/3 vistas, V entra/sale del POV, C cine, F3 stats, Esc al mapa (POV lo gestiona Scene).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F3') { e.preventDefault(); setShowStats((v) => !v); return }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = e.target?.tagName
      if (e.target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'Escape') { if (!document.pointerLockElement) setVista('mapa'); return }
      const k = e.key.toLowerCase()
      if (k === 'c') setCine((v) => !v)
      else if (k === '1') goVista('mapa')
      else if (k === '2') goVista('camino')
      else if (k === '3') goVista('ballita')
      else if (k === 'v') {
        if (enBallita) setVista('mapa')
        else goVista('ballita')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const select = (b) => {
    setSelected(b)
    if (!b) {
      setDet(false)
      if (enBallita) setVista('mapa')
      else if (vista === 'mapa') setFocusWay(null)
    }
  }
  const followBallita = (b) => {
    if (!b || b.phase === 'dying' || b.phase === 'gone') return
    setSelected(b)
    setVista('ballita')
  }
  // Si la ballita seguida muere, se vuelve sola al mapa.
  useEffect(() => {
    if (selected?.phase !== 'gone') return
    if (enBallita) setVista('mapa')
    setSelected(null)
    setDet(false)
  })
  const exitPov = useCallback(() => setVista('mapa'), [])
  // Control se suscribe a eventos del mundo con este callback: debe ser estable entre renders.
  const selectRef = useRef(select)
  selectRef.current = select
  const selectCtrl = useCallback((b) => selectRef.current(b), [])

  return (
    <div className="app">
      <Scene sim={sim} ballitas={sim.ballitas} speed={speed} selected={selected} pov={pov} cine={cine} showStats={showStats} onStatsSample={setStats}
        vista={vista} activeWay={activeWay} routeIndex={routeIndex} seek={seek} caminoSpeed={caminoSpeed} caminoPaused={caminoPaused} progressRef={progressRef}
        onSelect={select} onSelectWay={pickWay} onExitPov={exitPov} />
      {showStats && <StatsHud stats={stats} />}
      <Hud sim={sim} speed={speed} setSpeed={setSpeed} selected={selected} onSelect={select} follow={pov} onFollowBallita={followBallita} cine={cine} onToggleCine={() => setCine((v) => !v)} />
      <ViewTabs vista={vista} goVista={goVista} sim={sim} way={activeWay} routeIndex={routeIndex} setRouteIndex={(i) => { setRouteIndex(i); setSeek(null) }}
        paused={caminoPaused} setPaused={setCaminoPaused} caminoSpeed={caminoSpeed} setCaminoSpeed={setCaminoSpeed}
        seekTo={(i) => setSeek({ i, k: performance.now() })} onFollow={followBallita} progressRef={progressRef} />
      <Control mundo={sim} selected={selected} onSelect={selectCtrl} />
      {enFoco && <Llegada b={enFoco} world={sim.world} />}
      {selected && vista !== 'camino' && (
        <BarraBallita b={selected} mundo={sim} pov={pov} detAbierto={det} onPov={followBallita} onDet={() => setDet((v) => !v)} onExitPov={exitPov} />
      )}
      {selected && det && vista !== 'camino' && <Detail b={selected} sim={sim} pov={pov} onClose={() => setDet(false)} />}
    </div>
  )
}

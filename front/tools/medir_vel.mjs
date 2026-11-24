// Mide velocidad REAL (u/s = speed * TRAVEL_SLOW), tiempo por clase, duración de viaje, error de ETA, muertes/min y población.
// Uso: node tools/medir_vel.mjs [raiz_src=src] [semilla=369] [minutos=10]
// Para medir main: extraer su árbol (git archive main front/src) bajo _capturas/main_src y pasar esa ruta.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const raiz = resolve(process.argv[2] || 'src')
const semilla = Number(process.argv[3] || 369)
const minutos = Number(process.argv[4] || 10)
const imp = (f) => import(pathToFileURL(resolve(raiz, 'Core', f)))
const { Sim, TRAVEL_SLOW } = await imp('sim.js')
const { mulberry32 } = await imp('world.js')

const sim = new Sim({ rng: mulberry32(semilla), rngDialogos: mulberry32(semilla + 1), seed: 369 })
const dt = 0.1
const muestras = { detalle: [], vacio: [] }
const viajes = []; const inicio = new Map(); const eta = new Map()
const muertos = new Set(); let poblacion = 0
const pasos = Math.round(minutos * 60 / dt)
const vivas = () => sim.ballitas.filter((b) => b.phase !== 'dying' && b.phase !== 'gone').length
for (let i = 0; i < pasos; i++) {
  sim.tick(dt)
  for (const b of sim.ballitas) {
    if (b.phase === 'travel' && b.seg) {
      muestras[b.seg.air ? 'vacio' : 'detalle'].push(b.speed * TRAVEL_SLOW)
      if (!inicio.has(b.id)) { inicio.set(b.id, sim.t); eta.set(b.id, b.dur) }
    } else if (inicio.has(b.id)) {
      if (b.phase !== 'dying' && b.phase !== 'gone') viajes.push({ real: sim.t - inicio.get(b.id), eta: eta.get(b.id) })
      inicio.delete(b.id)
    }
    if (b.phase === 'dying') muertos.add(`${b.id}`)
  }
  poblacion += vivas()
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN }
const f = (x) => Number(x.toFixed(2))
const tot = muestras.detalle.length + muestras.vacio.length
const resumen = (xs) => ({ n: xs.length, p5: f(q(xs, 0.05)), media: f(xs.reduce((s, x) => s + x, 0) / xs.length), mediana: f(q(xs, 0.5)), p95: f(q(xs, 0.95)), max: f(q(xs, 1)), min: f(q(xs, 0)) })
const mediaDur = viajes.reduce((s, v) => s + v.real, 0) / (viajes.length || 1)
const errEta = viajes.reduce((s, v) => s + Math.abs(v.eta - v.real) / v.real, 0) / (viajes.length || 1)
console.log(JSON.stringify({
  raiz, semilla, minutos,
  detalle: resumen(muestras.detalle), vacio: resumen(muestras.vacio),
  pctDetalle: f(100 * muestras.detalle.length / tot), pctVacio: f(100 * muestras.vacio.length / tot),
  viajes: viajes.length, vacioSegPorViaje: f(muestras.vacio.length * dt / (viajes.length || 1)), duracionMediaReal: f(mediaDur), errorMedioEta: f(errEta),
  muertes: muertos.size, muertesPorMin: Number((muertos.size / minutos).toFixed(4)), poblacionMedia: f(poblacion / pasos),
}, null, 2))

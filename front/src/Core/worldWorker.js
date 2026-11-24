// Corre la búsqueda de huecos (lo caro de buildWorld) fuera del hilo principal y devuelve sólo las elecciones.
// soloPicks: sin el ajuste final (sinuoso y colisiones), que no cambia las elecciones; lo hace el hilo principal a trozos.
import { buildWorld } from './world.js'

self.onmessage = ({ data: { seed } }) => {
  const w = buildWorld(seed, (n) => self.postMessage({ progress: n }), { soloPicks: true })
  self.postMessage({ picks: w.picks })
}

// Indicador de arranque. Vive en index.html (#carga) desde antes de que cargue el JS y se maneja aquí sin React:
// su animación es CSS pura (transform/opacity en el compositor), así sigue viva durante trabajo síncrono del hilo
// principal. Las etapas solo avanzan (nunca retrocede la barra) y se retira con fundido al terminar.
const el = () => (typeof document === 'undefined' ? null : document.getElementById('carga'))
let actual = 0
let fin = false
let tope = null

export function avanceCarga(texto, frac, escena = false) {
  const c = el()
  if (!c || fin) return
  if (frac < actual) frac = actual
  actual = frac
  const t = c.querySelector('.carga-texto')
  if (t && texto && t.textContent !== texto) t.textContent = texto
  const b = c.querySelector('.carga-barra-llena')
  if (b) b.style.transform = `scaleX(${Math.min(1, Math.max(0.02, frac))})`
  if (escena) c.classList.add('carga-escena')
  // guardia: si la escena no llega a avisar (pestaña oculta, superficie abierta), el indicador no se queda para siempre
  if (!tope) tope = setTimeout(() => terminarCarga(), 45000)
}

export function terminarCarga() {
  const c = el()
  if (!c || fin) return
  fin = true
  clearTimeout(tope)
  avanceFinal(c)
  if (typeof window !== 'undefined') window.__carga = { fin: Math.round(performance.now()) }
}

function avanceFinal(c) {
  const b = c.querySelector('.carga-barra-llena')
  if (b) b.style.transform = 'scaleX(1)'
  c.classList.add('carga-fuera')
  setTimeout(() => c.remove(), 900)
}

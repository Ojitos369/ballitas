// Montaje escalonado del arranque: una unidad más por cuadro (0 → n), para que el primer cuadro no cargue con todo
// el mundo. `onListo` se llama una vez, cuando la última unidad ya se dibujó en un cuadro.
import { useEffect, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'

// Presupuesto: si el cuadro anterior ya fue largo (montar la unidad previa costó), se espera un cuadro antes de montar
// la siguiente; así cada montaje cae en su propio cuadro y entre medias se pinta.
const CUADRO_LARGO_MS = 50
export function useEscalonado(n, onListo) {
  const [k, setK] = useState(0)
  const st = useRef({ k: 0, avisado: false, t: 0 })
  const cb = useRef(onListo)
  cb.current = onListo
  useFrame(() => {
    const s = st.current
    const ahora = performance.now()
    const dt = s.t ? ahora - s.t : 0
    s.t = ahora
    if (s.k < n) {
      if (dt > CUADRO_LARGO_MS && s.k > 0) return
      s.k++
      setK(s.k)
    } else if (!s.avisado) { s.avisado = true; cb.current?.() }
  })
  // si n crece después (p. ej. nacen ballitas), lo nuevo se monta en el acto: el escalonado es solo para el arranque
  useEffect(() => { if (st.current.avisado && n > st.current.k) { st.current.k = n; setK(n) } }, [n])
  return st.current.avisado ? Math.max(k, n) : k
}

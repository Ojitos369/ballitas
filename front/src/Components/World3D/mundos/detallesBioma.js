import * as THREE from 'three'
import { conFoco } from './foco.js'

// Detalles del bioma junto a la calle, a escala de ballita (solo se ven en el planeta de la ballita seguida).
// Dos tipos por bioma («alto»: árbol, abeto, cactus, poste, cristal…; «bajo»: arbusto, roca, boya, brasa…),
// cada uno un InstancedMesh con UN material compartido por todos los planetas (una sola variante de programa,
// montada desde el inicio y oculta: el precompilado la enlaza antes de entrar).

const g = (geo) => {
  geo.computeBoundingSphere()
  return geo
}
// Geometrías unitarias (alto ≈ 1, apoyadas en y = 0); el ancho y alto real los da la matriz de cada instancia.
const GEOS = {
  cono: g(new THREE.ConeGeometry(0.42, 1, 7, 1).translate(0, 0.5, 0)),
  bola: g(new THREE.IcosahedronGeometry(0.5, 1).translate(0, 0.5, 0)),
  roca: g(new THREE.DodecahedronGeometry(0.5, 0).scale(1, 0.62, 1).translate(0, 0.24, 0)),
  poste: g(new THREE.CylinderGeometry(0.16, 0.2, 1, 7, 1).translate(0, 0.5, 0)),
  cristal: g(new THREE.OctahedronGeometry(0.5, 0).scale(0.55, 1, 0.55).translate(0, 0.5, 0)),
  caja: g(new THREE.BoxGeometry(0.6, 1, 0.6).translate(0, 0.5, 0)),
}

// [forma, alto en ballitas, ancho en ballitas, colores]; tonos medios para que lean como silueta del bioma.
const TIPOS = {
  bosque: { alto: ['cono', 2.6, 1.2, ['#2f6e39', '#3b7a40', '#28603a']], bajo: ['bola', 0.8, 1.1, ['#4c8552', '#5b9a5a']] },
  jardin: { alto: ['bola', 2.0, 1.5, ['#4f9a55', '#5fae5f']], bajo: ['bola', 0.55, 0.7, ['#e98bb5', '#f2d36b', '#c79bf2']] },
  mar: { alto: ['poste', 1.6, 0.6, ['#8a6a48', '#9c7a52']], bajo: ['bola', 0.55, 0.65, ['#ff7a4a', '#f5f1e6']] },
  desierto: { alto: ['poste', 1.9, 0.7, ['#6d9a4c', '#5f8c45']], bajo: ['roca', 0.8, 1.3, ['#c08a50', '#a8763f']] },
  hielo: { alto: ['cono', 2.4, 1.1, ['#cfe6f5', '#b7d6ea']], bajo: ['cristal', 0.9, 0.8, ['#9fd4f0', '#c4e8ff']] },
  volcan: { alto: ['cono', 2.0, 1.4, ['#5a3a34', '#4a302c']], bajo: ['roca', 0.6, 1.0, ['#ff6a2b', '#e0552a']] },
  cristal: { alto: ['cristal', 2.6, 1.0, ['#8ee3f5', '#b48cff']], bajo: ['cristal', 0.9, 0.7, ['#d0a8ff', '#7fd8ea']] },
  nubes: { alto: ['bola', 1.6, 1.8, ['#eef6ff', '#dfeaf8']], bajo: ['bola', 0.7, 1.0, ['#cfe0f5', '#f4f8ff']] },
  neon: { alto: ['poste', 2.6, 0.45, ['#4a5788', '#3d4a78']], bajo: ['caja', 0.7, 0.9, ['#ff4fd8', '#4fe3ff']] },
  sombrio: { alto: ['cono', 2.4, 0.9, ['#5a4b7a', '#4c406a']], bajo: ['roca', 0.7, 1.1, ['#6b5d8c', '#58507a']] },
}
const TIPO_DEFECTO = TIPOS.bosque

let _mat = null
/** Material único (conFoco; color por instancia). Sin foco (k = 0) nunca se ve: va oculto fuera del planeta enfocado. */
export function getDetalleMat() {
  if (!_mat) {
    _mat = conFoco(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0.0, flatShading: true }), { desat: 0.3, oscurece: 0.2, relleno: 1.0 })
  }
  return _mat
}

/**
 * Coloca detalles a ambos lados de las calles: a 1.5-4 u del eje (nunca encima), cada ~3 u de arco, alternando
 * lados y saltando lo que choque con destinos, puertos y monumento (`near`: [pos, radio] en mundo).
 * Devuelve { alto: { geo, items }, bajo: { geo, items } } con matrices locales al planeta.
 */
export function buildDetallesBioma(node, biome, surfaceR, ballU, roadHalfW, near, rng) {
  const tipo = TIPOS[biome?.id] || TIPO_DEFECTO
  const out = { alto: { geo: GEOS[tipo.alto[0]], items: [] }, bajo: { geo: GEOS[tipo.bajo[0]], items: [] } }
  const dir = new THREE.Vector3()
  const tan = new THREE.Vector3()
  const side = new THREE.Vector3()
  const p = new THREE.Vector3()
  const w = new THREE.Vector3()
  const up = new THREE.Vector3()
  const ax = new THREE.Vector3()
  const az = new THREE.Vector3()
  const puestos = []
  const MAX = 140
  const paso = Math.max(2.4, ballU * 3.5)
  for (const r of node.roads) {
    if (!r.points || r.points.length < 2) continue
    const pts = r.points.map((q) => q.clone().sub(node.pos))
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5)
    const largo = curve.getLength()
    const n = Math.floor(largo / paso)
    for (let i = 1; i < n; i++) {
      if (out.alto.items.length + out.bajo.items.length >= MAX) break
      const t = i / n
      curve.getPoint(t, p).normalize()
      dir.copy(p)
      curve.getTangent(t, tan)
      tan.addScaledVector(dir, -tan.dot(dir)).normalize()
      side.crossVectors(dir, tan).normalize()
      const lado = (i + Math.floor(rng() * 2)) % 2 ? 1 : -1
      const esAlto = rng() < 0.55
      const def = esAlto ? tipo.alto : tipo.bajo
      // distancia al eje: bordillo + medio ancho propio + 0.4-2.2 u (queda entre 1.5 y 4 u del eje)
      const off = Math.min(4, Math.max(1.5, roadHalfW * 1.12 + def[2] * ballU * 0.5 + 0.4 + rng() * 1.8))
      p.copy(dir).multiplyScalar(surfaceR).addScaledVector(side, off * lado)
      p.normalize()
      up.copy(p)
      p.multiplyScalar(surfaceR - 0.03)
      w.copy(p).add(node.pos)
      if (near.some(([q, m]) => q.distanceToSquared(w) < m * m)) continue
      if (puestos.some((q) => q.distanceToSquared(p) < (ballU * 2.2) ** 2)) continue
      puestos.push(p.clone())
      const h = def[1] * ballU * (0.8 + rng() * 0.45)
      const an = def[2] * ballU * (0.85 + rng() * 0.3)
      ax.crossVectors(Math.abs(up.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), up).normalize()
      const yaw = rng() * Math.PI * 2
      ax.applyAxisAngle(up, yaw)
      az.crossVectors(ax, up).normalize()
      const m = new THREE.Matrix4().makeBasis(ax.clone().multiplyScalar(an), up.clone().multiplyScalar(h), az.clone().multiplyScalar(an)).setPosition(p)
      const cols = def[3]
      const c = new THREE.Color(cols[Math.floor(rng() * cols.length)])
      ;(esAlto ? out.alto : out.bajo).items.push({ m, c })
    }
  }
  if (typeof window !== 'undefined' && window.__ballitasFoco) (window.__detalles ||= {})[node.idx] = [out.alto.items.length, out.bajo.items.length, node.roads.length, +surfaceR.toFixed(1)]
  return out
}

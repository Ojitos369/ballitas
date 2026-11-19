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

// [forma, alto en ballitas, ancho en ballitas, [color A, color B], emisión]; tonos medios-claros para que lean
// con su color (nada por debajo de luminancia media) aun en la cara nocturna del planeta.
const TIPOS = {
  bosque: { alto: ['cono', 2.6, 1.2, ['#3f8f4c', '#4d9c55']], bajo: ['bola', 0.8, 1.1, ['#5f9e62', '#72b06a']] },
  jardin: { alto: ['bola', 2.0, 1.5, ['#5aa860', '#6cba68']], bajo: ['bola', 0.55, 0.7, ['#ee95bd', '#f2d36b']] },
  mar: { alto: ['poste', 1.6, 0.6, ['#a7845c', '#b89566']], bajo: ['bola', 0.55, 0.65, ['#ff7a4a', '#f5f1e6']] },
  desierto: { alto: ['poste', 1.9, 0.7, ['#79a855', '#6c9a4c']], bajo: ['roca', 0.8, 1.3, ['#c99a62', '#b4854f']] },
  hielo: { alto: ['cono', 2.4, 1.1, ['#cfe6f5', '#b7d6ea']], bajo: ['cristal', 0.9, 0.8, ['#9fd4f0', '#c4e8ff']] },
  volcan: { alto: ['cono', 2.0, 1.4, ['#8a5f52', '#7a5448']], bajo: ['roca', 0.6, 1.0, ['#ff6a2b', '#ff8a3a'], 0.55] },
  cristal: { alto: ['cristal', 2.6, 1.0, ['#8ee3f5', '#b48cff'], 0.15], bajo: ['cristal', 0.9, 0.7, ['#d0a8ff', '#7fd8ea'], 0.15] },
  nubes: { alto: ['bola', 1.6, 1.8, ['#eef6ff', '#dfeaf8']], bajo: ['bola', 0.7, 1.0, ['#cfe0f5', '#f4f8ff']] },
  neon: { alto: ['poste', 2.6, 0.45, ['#7d8bc4', '#6e7cb6']], bajo: ['caja', 0.7, 0.9, ['#ff4fd8', '#4fe3ff'], 0.7] },
  sombrio: { alto: ['cono', 2.4, 0.9, ['#8473a8', '#76689a']], bajo: ['roca', 0.7, 1.1, ['#8a7cab', '#7a6e9c']] },
}
const TIPO_DEFECTO = TIPOS.bosque

// Color por VÉRTICE (no por instancia): cada malla de detalles lleva su propia geometría con `color` (tono A) y
// `aTonoB` (tono B + emisión). Así el color no depende de instanceColor ni del orden de precompilado (con
// instanceColor la pieza salía negra: atributo ausente → valor por defecto 0 en el programa compartido).
function tenir(base, [a, b = a], emis = 0) {
  const geo = base.clone()
  const n = geo.attributes.position.count
  const ca = new THREE.Color(a)
  const cb = new THREE.Color(b)
  const A = new Float32Array(n * 3)
  const B = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    A[i * 3] = ca.r; A[i * 3 + 1] = ca.g; A[i * 3 + 2] = ca.b
    B[i * 4] = cb.r; B[i * 4 + 1] = cb.g; B[i * 4 + 2] = cb.b; B[i * 4 + 3] = emis
  }
  geo.setAttribute('color', new THREE.BufferAttribute(A, 3))
  geo.setAttribute('aTonoB', new THREE.BufferAttribute(B, 4))
  return geo
}

let _mat = null
/** Material único (conFoco; color por vértice A/B elegido por instancia). Sin foco (k = 0) va oculto. */
export function getDetalleMat() {
  if (!_mat) {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.72, metalness: 0.0, flatShading: true })
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aTonoB;\nvarying vec4 vTonoB;\nvarying float vTonoSel;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTonoB = aTonoB;
          #ifdef USE_INSTANCING
            vTonoSel = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          #else
            vTonoSel = 0.0;
          #endif`)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vTonoB;\nvarying float vTonoSel;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, vTonoB.rgb, step(0.5, vTonoSel)) * (0.93 + 0.14 * fract(vTonoSel * 7.0));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vTonoB.a;`)
        // guarda: una normal plana degenerada (derivadas nulas) da NaN y la pieza sale negra; se cae al albedo
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          if (any(isnan(gl_FragColor.rgb))) gl_FragColor.rgb = diffuseColor.rgb;`)
    }
    m.customProgramCacheKey = () => 'detalle-v2'
    _mat = conFoco(m, { desat: 0.25, oscurece: 0.15, relleno: 1.0 })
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
  const out = { alto: { geo: tenir(GEOS[tipo.alto[0]], tipo.alto[3], tipo.alto[4]), items: [] }, bajo: { geo: tenir(GEOS[tipo.bajo[0]], tipo.bajo[3], tipo.bajo[4]), items: [] } }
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
      ;(esAlto ? out.alto : out.bajo).items.push({ m })
    }
  }
  if (typeof window !== 'undefined' && window.__ballitasFoco) (window.__detalles ||= {})[node.idx] = [out.alto.items.length, out.bajo.items.length, node.roads.length, +surfaceR.toFixed(1)]
  return out
}

// Mundo de Ballitas, sin React ni render: lo usan la sim y el 3D.
//
// ═══════════════════════════ CONTRATO DE DATOS ═══════════════════════════
// Unidades de mundo; Y es "arriba" (la gravedad tira hacia -Y). Todo `pos`/`dir` es THREE.Vector3.
// Escala global:
//   WORLD_SCALE (2.8): factor de separación entre centros de nodos, panza/arco/apertura de ways,
//                      amplitudes y caídas (`drop`) de obstáculos.
//   TUBE_SCALE  (1.8): factor del radio de los tubos (`P.radius`); `BALL_R` queda fijo (0.5)
//                      para dejar espacio interior a pórticos, gradas y decoración.
//   SIZE_K      (2.8): ampliación del mapa (SPHERE_R, panza y arco de los caminos) sin agrandar las pistas.
//   TRACK_K     (4.7): escala uniforme de todo lo espacial del trazado (incluidos NODE_R, LANE_W y el efecto de
//                      WORLD_SCALE/TUBE_SCALE); BALL_R no escala: calzada LANE_W = 4.89 u (~6 ballitas de ancho).
//   PORT_ZONE: radio desde el centro de un nodo donde los caminos que llegan a él se unen (inPort); fuera de él y de
//              las uniones fork/cross/merge (ROUTE_JOIN), todo par de caminos guarda >= 1.5 radios de pista de huelgo:
//              circuitos distintos, ida contra vuelta, rutas de un mismo sentido y carriles trenzados entre sí
//              (tools/overlap.mjs, layout.test.js).
//   TIME_SCALE  (4.5): definido en sim.js; escala objetivo del tiempo de viaje por circuito y
//                      de las tasas de desgaste/puntos para compensar caminos más largos.
// buildWorld(seed) es determinista y devuelve:
//
// world = { nodes[5], destinos[], circuits[10], ways[20], waysFrom[nodo] -> way[], routes[], segments[] }
//
// node = {
//   idx, name, color, pos (centro), radius (= NODE_R; el nodo es una ESFERA),
//   verts[]:    { dir (normal unitaria), pos (punto de la superficie) }  vértices de la red de carreteras
//   roads[]:    { a, b (índices de verts), length, points[] }  arco de círculo máximo; `points` ya
//               muestreado sobre la superficie (para pintar la carretera)
//   ports[4]:   { to (idx del otro nodo), dir (normal hacia ese nodo), in, out (índices de verts),
//                 wayIn, wayOut (way que llega a `in` / que sale de `out`) }
//   portTo[j]:  el puerto que mira al nodo j (hueco en el índice propio)
//   terminals[]: { vert (índice en node.verts), kind: 'out'|'in', way (way que sale/llega),
//                  to (idx del otro nodo), dir, pos,  (8+ por nodo, repartidos por toda la esfera)
//                  gate: tipo de boca. Salidas ('out'): OUT_GATES = 'arco_salida' | 'parrilla_semaforo' |
//                    'tunel_rampa' | 'lanzadera_aros' | 'puente_banderas'. Llegadas ('in'): IN_GATES =
//                    'meta_cuadros' | 'embudo_llegada' | 'portal_llegada' | 'arco_meta' | 'tunel_frenado'.
//                    Nunca coinciden entrada y salida; varían entre caminos (también en way.gates {out, in}
//                    y en segment.gate de la salida/llegada).
//                  approach: { kind: 'parrilla' (recta de salida) | 'recta_meta' (recta final), len (u),
//                    dir (unitario, sale del planeta a lo largo de la recta) }. La recta ocupa los primeros
//                    `len` de la salida (GRID_LEN) o los últimos de la llegada (FINISH_LEN); la puerta va en
//                    la boca (pos) y la meta/semáforo al final de la recta. }
//   destinos[]: los destinos (edificios) de este nodo
//   hop[a][b]:  siguiente vértice del camino más corto a -> b (ver cityPath)
// }
// destino = { idx (global), node, kind: 'puntos'|'energia', name, dp, de, vert, dir (normal), pos }
//   puntos: dp > 0 y de < 0; energia: de > 0 y dp < 0.
//
// circuit = { idx, a, b, theme (THEMES[idx]), ways: [ida a>b, vuelta b>a], mid (punto medio, para rótulos) }
//
// way (un sentido del circuito; es una pequeña red de tubos) = {
//   idx (global), id 'a>b', circuit, from, to, theme, params (PARAMS del tema: silueta),
//   segments[]:  TODOS los tramos del sentido (compartidos y de cada ruta); segments[0] es la salida
//   routes[2-3]: rutas alternativas
//   junctions[3]: { pos, kind: 'fork'|'cross'|'merge' }  uniones compartidas por todas las rutas
//   length (media de las rutas)
// }
//   Topología: salida -> fork -> [ruta r: 3 obstáculos (entrada, evento, salida)] -> cross
//              -> [ruta r: 3 obstáculos (entrada, evento, salida)] -> merge -> llegada.
//   En `fork` y en `cross` la ballita elige ruta, así que puede cambiar de ruta a mitad de circuito.
//
// route = { idx (global), r (local), name 'A'|'B'|'C', way, segments[8] (salida, 6 obstáculos, llegada),
//           kinds[6] (los obstáculos, todos distintos), length,
//           profile: { speed: 'rapida'|'media'|'lenta', thrill: 0..1, label } }
//
// segment = {
//   idx (global), i (índice en way.segments), way, route (r local, o -1 si es compartido),
//   kind (clave de KINDS), name, emoji,
//   curve (THREE.CatmullRomCurve3; curve.getPoint(1) de uno == getPoint(0) de cada `next`),
//   length, radius (radio interior del tubo de cristal),
//   air (true: va por el aire, SIN tubo: trampolin, canon, caida, geiser, erupcion, portal),
//   boost (velocidad mínima con la que sale disparada al entrar), drag (multiplicador de rozamiento),
//   speedK (multiplicador de velocidad del tramo: >1 rápido, <1 lento),
//   event (string con la clave del evento o null),
//   risk (0..1), next[] (índices `i` de los tramos siguientes; [] en la llegada),
//   tramo[] (kinds del medio-recorrido de ruta al que pertenece; lo usa la sim para decidir)
// }
//   Continuidad: posición siempre; tangente también salvo al salir de un tramo `air` o entrar a un embudo.
//   Trazado tipo circuito: los obstáculos de pista (rampa, horquilla, turbina, hielo_resbaloso, pantano,
//   cascada) se componen con piezas (PLANS): rectas largas y curvas de radio constante con entrada y salida
//   de curvatura progresiva (clotoide); ruta rápida = curvas abiertas, lenta = cerradas y con más relieve,
//   espectacular = peraltes fuertes y saltos. Hélices, embudo y rizo entran/salen sin quiebros.
//
// CAMINOS TRENZADOS
// segment.lanes[3-5] = { id estable, roll, width, name }. Los caminos comparten puntas y
// divergen en el tramo abierto. segment._braid conserva sus muestras 3D.
// laneFrame(seg,id,u) -> {pos,road,surface,tangent,up,side,relief,roll} y alias axis/wall/dir/angle.
// laneLength mide el camino; laneCurve devuelve su THREE.Curve.
// switches = {u,uLand,uEnd,apex,from,to,kind,...}; el vuelo entre las anclas lo da switchArc(seg,sw,t).
// El id se conserva entre tramos cuando existe; los cambios de camino ocurren al aterrizar de un arco.
//
// CARRILES Y EVENTOS DE CAMBIO (ruta > camino > carril)
// Cada camino (lane) tiene CARRILES = 5 carriles laterales: carrilLat(c, edge) es su desvío lateral (u) dentro de la
// calzada, de -edge (c = 0) a +edge (c = 4); edge = CARRIL_EDGE para la calzada LANE_W. Cada switch es un EVENTO de un carril:
//   { u, uLand, uEnd, from (camino origen), to (camino destino, siempre otro), carril (0..4, carril origen del evento),
//     kind (CAMBIOS: salto, botado, caida, rampa, portal, elevador, laberinto, o uno temático: geiser, tirolina, erupcion),
//     via (trayectoria: 'arco' | 'caida' | 'elevador' | 'portal' | 'laberinto'), style (= via), apex, duration, ... }
// Todos los carriles de todos los caminos tienen eventos, repartidos a lo largo del tramo abierto. El kind sale de la
// geometría en `u` (caida sólo hacia un camino más bajo, elevador hacia uno más alto, portal si está lejos,
// salto/rampa/botado/laberinto a nivel) y del tema. switchPath(seg, sw, t) -> { pos, tangent, up, vis } recorre la
// trayectoria (vis 0..1: el portal la oculta a mitad de camino). La sim elige carril al azar al entrar a una ruta y
// al aterrizar, y sólo toma los eventos de su carril.
// Helpers: frameAt(curve, u), cityPath(node, a, b), slerpDir(a, b, t, out), mulberry32(seed),
//          wallFrame, laneFrame, laneAngle, laneRelief, reliefSlope, segmentCurvature, nearestLane,
//          lowestLane, angDiff. Constantes: GRID_LEN, FINISH_LEN, OUT_GATES, IN_GATES.
// Catálogos de mecanismos: MECHANISMS (física, riesgo y recompensa), THEME_MECHS (los de cada mini
// mundo, con nombre temático: tronco-rampa, liana-tirolina, erupción...), LANE_NAMES.
// La forma de cada ballita y sus fases están documentadas al inicio de sim.js.
// ══════════════════════════════════════════════════════════════════════════
import * as THREE from 'three'

export const WORLD_SCALE = 2.8
export const TUBE_SCALE = 1.8
// Ampliación del mapa (esfera de nodos, panza y arco de los caminos) sin agrandar las pistas: más espacio entre caminos.
export const SIZE_K = 2.8 * 1.52 // 2.8 (main) × ANCHO_K
// ANCHO_K: envolvente de un camino (fila de 5 carriles con aire) / envolvente de main (9.7·TK). TODAS las distancias del
// reparto global (esfera de nodos, panza, arco, separación de rutas, abanicos, uniones, radios de hélice, celdas y pasos
// de muestreo de la búsqueda) van multiplicadas por él: la relación ancho de camino / espacio disponible es la de main.
export const ANCHO_K = 1.52
const AK = ANCHO_K
// Escala uniforme del trazado: TODO lo espacial (nodos, radios, separaciones, anchos, trenzas, rectas, márgenes, alturas y
// pasos de muestreo) se multiplica por TRACK_K; la ballita no (BALL_R fijo). Las holguras en radios de pista quedan como con
// TRACK_K = 1 y la calzada (LANE_W) queda TRACK_K veces más ancha respecto a la ballita: ~6 ballitas de ancho.
export const TRACK_K = 4.7
const TK = TRACK_K
const WS = WORLD_SCALE * TK
export const NODE_R = 8.5 * TK
export const BALL_R = 0.4
export const MIN_GAP_K = 1.5 // huelgo mínimo, en radios de pista, entre caminos de cualquier ruta (fuera de uniones)
const Y = new THREE.Vector3(0, 1, 0)
const X = new THREE.Vector3(1, 0, 0)
const TAU = Math.PI * 2
const PORT_K = 0.22 // separación angular (tan) entre la entrada y la salida de un puerto

// Diagnóstico del reparto (interruptor): con DIAG.on = true se cuenta en DIAG.rechazos el motivo de cada candidato
// rechazado por placeWay / evalCand / fila de rutas. tools/diag_reparto.mjs lo imprime. Apagado no cuesta nada.
export const DIAG = { on: false, rechazos: {} }
const rej = (k) => { if (DIAG.on) DIAG.rechazos[k] = (DIAG.rechazos[k] || 0) + 1; return null }

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// risk: atractivo para valientes. ecost: multiplicador del gasto de energía al recorrerlo.
// pps: puntos por segundo mientras se rueda (+ regala, - quita).
export const THEMES = [
  { id: 'sombrio', name: 'Camino Sombrío', emoji: '🌑', risk: 0.9, ecost: 1.2, pps: -0.5 },
  { id: 'bosque', name: 'Camino del Bosque', emoji: '🌲', risk: 0.3, ecost: 0.8, pps: 0.2 },
  { id: 'mar', name: 'Camino del Mar', emoji: '🌊', risk: 0.5, ecost: 1.0, pps: 0.1 },
  { id: 'desierto', name: 'Camino del Desierto', emoji: '🌵', risk: 0.6, ecost: 1.5, pps: -0.2 },
  { id: 'hielo', name: 'Camino de Hielo', emoji: '❄️', risk: 0.5, ecost: 0.5, pps: -0.1 },
  { id: 'volcan', name: 'Camino del Volcán', emoji: '🌋', risk: 1.0, ecost: 1.7, pps: 0.6 },
  { id: 'cristal', name: 'Camino de Cristal', emoji: '💎', risk: 0.4, ecost: 0.9, pps: 0.4 },
  { id: 'nubes', name: 'Camino de las Nubes', emoji: '☁️', risk: 0.2, ecost: 0.6, pps: 0 },
  { id: 'neon', name: 'Camino Neón', emoji: '🌃', risk: 0.7, ecost: 1.1, pps: 0.5 },
  { id: 'jardin', name: 'Camino del Jardín', emoji: '🌸', risk: 0.1, ecost: 0.7, pps: 0.15 },
]

// Silueta propia de cada circuito. n: rutas; bow: panza lateral; arch: joroba (+) o valle (-);
// spread: cuánto se abren las rutas entre sí; phase: giro de las rutas alrededor del eje;
// coil: escala de hélices, rizos y embudos; turns: vueltas extra; radius: radio del tubo;
// fav: obstáculos que el tema reparte primero.
const scaleParam = ({ bow, arch, spread, radius, ...rest }) => ({
  ...rest,
  bow: +(bow * WORLD_SCALE * SIZE_K).toFixed(1) * TK,
  arch: +(arch * WORLD_SCALE * SIZE_K).toFixed(1) * TK,
  spread: +(spread * WORLD_SCALE).toFixed(1) * TK * AK * 1.14, // 1.14: routeExtent creció algo más que ANCHO_K (56.8 / 49.9)
  radius: +(radius * TUBE_SCALE).toFixed(2) * TK,
})
export const PARAMS = {
  sombrio: scaleParam({ n: 3, bow: 36, arch: -16, spread: 21, phase: 0.4, coil: 0.8, turns: 1, radius: 1.15, fav: ['pantano', 'erupcion', 'caida', 'embudo', 'sacacorchos'] }),
  bosque: scaleParam({ n: 2, bow: 34, arch: 8, spread: 23, phase: 1.2, coil: 1.35, turns: 1, radius: 1.5, fav: ['pantano', 'cascada', 'espiral', 'horquilla', 'rampa'] }),
  mar: scaleParam({ n: 3, bow: 38, arch: 0, spread: 23, phase: 2.2, coil: 1.1, turns: 0, radius: 1.35, fav: ['cascada', 'geiser', 'embudo', 'rizo', 'trampolin'] }),
  desierto: scaleParam({ n: 2, bow: 40, arch: 18, spread: 20, phase: 0, coil: 1, turns: 0, radius: 1.4, fav: ['turbina', 'caida', 'espiral', 'canon', 'rampa'] }),
  hielo: scaleParam({ n: 3, bow: 35, arch: -9, spread: 23, phase: 3, coil: 0.9, turns: 2, radius: 1.2, fav: ['hielo_resbaloso', 'cascada', 'espiral', 'horquilla', 'sacacorchos'] }),
  volcan: scaleParam({ n: 3, bow: 34, arch: 26, spread: 20, phase: 1.6, coil: 1.2, turns: 1, radius: 1.3, fav: ['erupcion', 'canon', 'caida', 'espiral', 'rizo'] }),
  cristal: scaleParam({ n: 2, bow: 37, arch: 6, spread: 21, phase: 0.8, coil: 0.75, turns: 2, radius: 1.1, fav: ['portal', 'hielo_resbaloso', 'espiral', 'embudo', 'sacacorchos'] }),
  nubes: scaleParam({ n: 3, bow: 39, arch: 20, spread: 23, phase: 2.6, coil: 1.3, turns: 0, radius: 1.6, fav: ['geiser', 'turbina', 'embudo', 'caida', 'trampolin'] }),
  neon: scaleParam({ n: 3, bow: 34, arch: 5, spread: 21, phase: 3.6, coil: 1, turns: 1, radius: 1.25, fav: ['portal', 'turbina', 'caida', 'cascada', 'rizo'] }),
  jardin: scaleParam({ n: 2, bow: 34, arch: 11, spread: 23, phase: 1.9, coil: 1.15, turns: 0, radius: 1.45, fav: ['cascada', 'geiser', 'pantano', 'espiral', 'trampolin'] }),
}

// w: cuánta cuerda ocupa. drop: desnivel que necesita (obstáculos de gravedad).
// boost/drag/speedK/event/risk/air: ver el contrato (segment).
export const KINDS = {
  salida: { name: 'Lanzadera', emoji: '🚀', boost: 14, drag: 1, speedK: 1.2, risk: 0.2 },
  llegada: { name: 'Llegada', emoji: '🏁', boost: 0, drag: 1.5, speedK: 0.9, risk: 0 },
  rampa: { name: 'Rampa', emoji: '🛝', w: 1, boost: 0, drag: 1, speedK: 1.05, risk: 0.1 },
  horquilla: { name: 'Horquilla', emoji: '↩️', w: 1.2, boost: 0, drag: 1.2, speedK: 0.85, risk: 0.3 },
  rizo: { name: 'Rizo', emoji: '➰', w: 1.1, boost: 17, drag: 0.6, speedK: 1.3, risk: 0.8 },
  sacacorchos: { name: 'Sacacorchos', emoji: '🧬', w: 1.1, boost: 11, drag: 1, speedK: 1.1, risk: 0.5 },
  trampolin: { name: 'Trampolín', emoji: '🤸', w: 1.2, boost: 15, drag: 0, speedK: 1.25, risk: 0.7, air: true },
  canon: { name: 'Cañón', emoji: '💥', w: 1.6, boost: 30, drag: 0, speedK: 1.55, risk: 1, air: true },
  turbina: { name: 'Turbina', emoji: '💨', w: 1.3, boost: 21, drag: 0.5, speedK: 1.35, risk: 0.6, event: true },
  hielo_resbaloso: { name: 'Hielo resbaloso', emoji: '🧊', w: 1.5, boost: 12, drag: 0.15, speedK: 1.65, risk: 0.45, event: true },
  pantano: { name: 'Pantano', emoji: '🫧', w: 1.3, boost: 0, drag: 3.2, speedK: 0.52, risk: 0.2, event: true },
  portal: { name: 'Portal', emoji: '🌀', w: 0.95, boost: 34, drag: 0, speedK: 2.0, risk: 0.65, air: true, event: true },
  geiser: { name: 'Géiser', emoji: '⛲', w: 1.3, boost: 25, drag: 0, speedK: 1.35, risk: 0.75, air: true, event: true },
  erupcion: { name: 'Erupción', emoji: '🌋', w: 1.4, boost: 31, drag: 0, speedK: 1.45, risk: 0.95, air: true, event: true },
  espiral: { name: 'Espiral', emoji: '🌀', w: 0.9, boost: 0, drag: 0.8, speedK: 1.0, risk: 0.5, drop: 12 * WS * 1.52 },
  caida: { name: 'Caída libre', emoji: '🪂', w: 0.75, boost: 0, drag: 0, speedK: 1.45, risk: 0.9, drop: 13 * WS * 1.52, air: true },
  cascada: { name: 'Cascada', emoji: '🪜', w: 1.2, boost: 0, drag: 1.1, speedK: 1.15, risk: 0.4, drop: 10 * WS * 1.52, event: true },
  embudo: { name: 'Embudo', emoji: '🌪️', w: 0.85, boost: 0, drag: 4, speedK: 0.65, risk: 0.5, drop: 9 * WS * 1.52 },
}
// Mecanismos que cambian de carril. style: salto (vuelo por el interior), pared (rueda pegada),
// portal (teletransporte corto). dur: segundos base. fail: probabilidad base de fallar (cae al
// carril más bajo). reward: puntos/energía al completarlo. boost: multiplicador de velocidad.
export const MECHANISMS = {
  rampa: { name: 'Rampa', emoji: '🛝', style: 'salto', dur: 0.9, risk: 0.2, fail: 0.04, reward: { p: 0.8, e: -0.3 }, boost: 1.05 },
  trampolin: { name: 'Trampolín', emoji: '🤸', style: 'salto', dur: 1.0, risk: 0.45, fail: 0.08, reward: { p: 1.8, e: -0.6 }, boost: 1.1 },
  turbina: { name: 'Turbina', emoji: '💨', style: 'salto', dur: 1.1, risk: 0.5, fail: 0.1, reward: { p: 2, e: -0.8 }, boost: 1.15 },
  portal: { name: 'Portal', emoji: '🌀', style: 'portal', dur: 0.6, risk: 0.55, fail: 0.12, reward: { p: 3, e: -1 }, boost: 1.2 },
  iman: { name: 'Imán', emoji: '🧲', style: 'pared', dur: 1.2, risk: 0.15, fail: 0.03, reward: { p: 0.6, e: 0 }, boost: 1 },
  bumper: { name: 'Bumper', emoji: '🔴', style: 'salto', dur: 0.6, risk: 0.6, fail: 0.15, reward: { p: 2.4, e: -0.5 }, boost: 1.05 },
  resorte: { name: 'Resorte', emoji: '🌀', style: 'salto', dur: 0.8, risk: 0.35, fail: 0.07, reward: { p: 1.2, e: -0.3 }, boost: 1.08 },
  remolino: { name: 'Remolino', emoji: '🌪️', style: 'pared', dur: 1.5, risk: 0.4, fail: 0.08, reward: { p: 1.2, e: 0.3 }, boost: 0.95 },
  erupcion: { name: 'Erupción', emoji: '🌋', style: 'salto', dur: 1.3, risk: 0.9, fail: 0.22, reward: { p: 4, e: -1.5 }, boost: 1.25 },
  geiser: { name: 'Géiser', emoji: '⛲', style: 'salto', dur: 1.1, risk: 0.7, fail: 0.16, reward: { p: 3, e: -1 }, boost: 1.18 },
  cinta: { name: 'Cinta transportadora', emoji: '➿', style: 'pared', dur: 1.6, risk: 0.05, fail: 0.01, reward: { p: 0.3, e: 1.2 }, boost: 1 },
  tirolina: { name: 'Tirolina', emoji: '🪢', style: 'salto', dur: 1.5, risk: 0.5, fail: 0.1, reward: { p: 2.2, e: 0 }, boost: 1.1 },
  cascada: { name: 'Cascada', emoji: '🪜', style: 'pared', dur: 1.2, risk: 0.35, fail: 0.06, reward: { p: 1.2, e: 0.6 }, boost: 1.05 },
  pantano: { name: 'Pantano', emoji: '🫧', style: 'pared', dur: 2.0, risk: 0.15, fail: 0.04, reward: { p: 0.3, e: 1.5 }, boost: 0.85 },
  hielo_resbaloso: { name: 'Hielo resbaloso', emoji: '🧊', style: 'pared', dur: 0.9, risk: 0.45, fail: 0.1, reward: { p: 1.8, e: -0.3 }, boost: 1.12 },
  canon: { name: 'Cañón', emoji: '💥', style: 'salto', dur: 0.9, risk: 0.95, fail: 0.2, reward: { p: 3.6, e: -1.2 }, boost: 1.25 },
  caida: { name: 'Caída', emoji: '🕳️', style: 'caida', dur: 1.0, risk: 0.8, fail: 0.18, reward: { p: 2.6, e: -0.5 }, boost: 1.1 },
  arbol: { name: 'Árbol puente', emoji: '🌳', style: 'salto', dur: 1.1, risk: 0.3, fail: 0.05, reward: { p: 1.1, e: 0.2 }, boost: 1.05 },
  viento: { name: 'Ráfaga de viento', emoji: '💨', style: 'salto', dur: 0.9, risk: 0.4, fail: 0.08, reward: { p: 1.4, e: -0.1 }, boost: 1.1 },
  salto: { name: 'Salto', emoji: '🦘', style: 'arco', dur: 1.0, risk: 0.4, fail: 0.07, reward: { p: 1.4, e: -0.4 }, boost: 1.08 },
  botado: { name: 'Botado', emoji: '🏀', style: 'arco', dur: 1.15, risk: 0.5, fail: 0.09, reward: { p: 1.8, e: -0.3 }, boost: 1.1 },
  elevador: { name: 'Elevador', emoji: '🛗', style: 'elevador', dur: 1.8, risk: 0.1, fail: 0.02, reward: { p: 0.6, e: 0.4 }, boost: 1 },
  laberinto: { name: 'Laberinto', emoji: '🌀', style: 'laberinto', dur: 2.8, risk: 0.25, fail: 0.04, reward: { p: 2, e: -0.6 }, boost: 0.95 },
}
// Catálogo de eventos de cambio de camino por carril y su trayectoria (switchPath).
export const CARRILES = 5
export const CAMBIOS = { salto: 'arco', botado: 'arco', rampa: 'arco', caida: 'caida', portal: 'portal', elevador: 'elevador', laberinto: 'laberinto', geiser: 'arco', erupcion: 'arco', tirolina: 'arco' }
// Cambios temáticos que se suman a los de geometría: arriba (lanzadores), abajo (descensos), nivel.
const THEME_CAMBIOS = {
  mar: { arriba: ['geiser'] }, volcan: { arriba: ['erupcion'] }, jardin: { arriba: ['geiser'], abajo: ['tirolina'] },
  bosque: { abajo: ['tirolina'] }, nubes: { abajo: ['tirolina'] },
  cristal: { nivel: ['portal'] }, neon: { nivel: ['portal'] }, sombrio: { nivel: ['portal'] },
}
// Mecanismos propios del paisaje de cada mini mundo (clave -> nombre temático).
export const THEME_MECHS = {
  sombrio: { iman: 'Imán de sombras', remolino: 'Remolino umbrío', portal: 'Grieta-portal' },
  bosque: { rampa: 'Tronco-rampa', tirolina: 'Liana-tirolina', resorte: 'Hongo-resorte', arbol: 'Puente de árbol' },
  mar: { remolino: 'Remolino marino', geiser: 'Chorro de ballena', cinta: 'Corriente marina', viento: 'Viento de cola' },
  desierto: { turbina: 'Tolvanera', rampa: 'Duna-rampa', resorte: 'Cactus-resorte', viento: 'Viento del desierto' },
  hielo: { rampa: 'Ventisquero', cinta: 'Glaciar deslizante', bumper: 'Carámbano-bumper' },
  volcan: { erupcion: 'Erupción', geiser: 'Fumarola', rampa: 'Colada-rampa' },
  cristal: { portal: 'Prisma-portal', iman: 'Imán de cuarzo', bumper: 'Geoda-bumper' },
  nubes: { turbina: 'Ráfaga', trampolin: 'Nube-trampolín', tirolina: 'Arcoíris-tirolina', viento: 'Corriente de aire' },
  neon: { bumper: 'Bumper neón', portal: 'Portal neón', cinta: 'Cinta láser' },
  jardin: { resorte: 'Flor-resorte', tirolina: 'Enredadera', trampolin: 'Nenúfar-trampolín', arbol: 'Rama puente' },
}
export const LANE_NAMES = ['suelo', 'pared derecha', 'techo', 'pared izquierda', 'espiral']

const FLEX = ['rampa', 'horquilla', 'rizo', 'sacacorchos', 'trampolin', 'canon', 'turbina', 'hielo_resbaloso', 'pantano', 'portal', 'geiser', 'erupcion'] // unen dos puntos cualesquiera
const GRAV = ['espiral', 'caida', 'cascada', 'embudo'] // necesitan bajar
// Orden de los genes `kinds` del genoma.
export const OBSTACLES = [...FLEX, ...GRAV]

const DEST_NAMES = {
  puntos: ['Arcade', 'Torneo', 'Mercado', 'Galería', 'Concurso', 'Subasta', 'Carrera', 'Feria'],
  energia: ['Fuente', 'Siesta', 'Banquete', 'Spa', 'Hamaca', 'Hoguera', 'Manantial', 'Picnic'],
}

// Los nodos viven sobre una esfera grande centrada en el origen; su radio crece con el número de nodos.
const NODE_DEFS = [
  { name: 'Eco', color: '#c77dff', n: 8, bias: 0.5 },
  { name: 'Cima', color: '#6bcb77', n: 3, bias: 0.35 },
  { name: 'Delta', color: '#4d96ff', n: 5, bias: 0.5 },
  { name: 'Alba', color: '#ffb347', n: 4, bias: 0.5 },
  { name: 'Brasa', color: '#ff6b6b', n: 6, bias: 0.65 },
]
export const SPHERE_R = 52 * WS * Math.sqrt(NODE_DEFS.length) * SIZE_K

// Direcciones unitarias repartidas por Fibonacci y relajadas por repulsión (sin pares antípodas exactos).
function sphereDirs(n) {
  const d = Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n; const r = Math.sqrt(1 - y * y); const a = i * Math.PI * (3 - Math.sqrt(5)) + 0.7
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
  })
  for (let it = 0; it < 60; it++) {
    const f = d.map((p, i) => d.reduce((s, q, j) => (i === j ? s : s.addScaledVector(p.clone().sub(q), 1 / Math.pow(p.distanceTo(q), 3))), new THREE.Vector3()))
    d.forEach((p, i) => p.addScaledVector(f[i], 0.02).normalize())
  }
  // un giro fijo evita pares polares alineados con la gravedad
  return d.map((p) => p.applyAxisAngle(X, 0.5).applyAxisAngle(Y, 0.3))
}

const ri = (rng, a, b) => Math.round(a + rng() * (b - a))
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const shuffle = (arr, rng) => {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1));[arr[i], arr[j]] = [arr[j], arr[i]] }
  return arr
}

// Interpolación esférica entre dos direcciones unitarias.
export function slerpDir(a, b, t, out = new THREE.Vector3()) {
  const w = a.angleTo(b)
  if (w < 1e-4) return out.copy(a)
  const s = Math.sin(w)
  const ka = Math.sin((1 - t) * w) / s
  return out.copy(a).multiplyScalar(ka).addScaledVector(b, Math.sin(t * w) / s)
}

// Vértices (índices) del camino más corto por carretera entre dos vértices de un nodo.
export function cityPath(node, a, b) {
  const path = [a]
  while (a !== b) { a = node.hop[a][b]; path.push(a) }
  return path
}

// Marco local de un punto de una curva: T avance, N lateral, B "arriba". Es sin estado: en tramos
// verticales o rizos B salta; para barrer sin torsión usa curve.computeFrenetFrames(n).
export function frameAt(curve, u, out = {}) {
  const T = curve.getTangentAt(u)
  const N = new THREE.Vector3().crossVectors(Math.abs(T.y) > 0.98 ? X : Y, T).normalize()
  out.P = curve.getPointAt(u); out.T = T; out.N = N; out.B = new THREE.Vector3().crossVectors(T, N)
  return out
}

// ───────────────────────── carriles: marcos sobre la pared ─────────────────────────
const wrapAng = (a) => ((a % TAU) + TAU) % TAU
// diferencia angular más corta de a hacia b, en (-π, π]
export function angDiff(a, b) {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  if (d <= -Math.PI) d += TAU
  return d
}

// "Suelo" canónico de una sección: la gravedad del mundo proyectada en el plano normal a T.
function canonDown(T, out = new THREE.Vector3()) {
  out.set(0, -1, 0).addScaledVector(T, T.y)
  if (out.lengthSq() < 0.02) out.set(1, 0, 0).addScaledVector(T, -T.x)
  return out.normalize()
}

// Transporte paralelo a lo largo de una cadena de tramos contiguos. D (dirección eje->suelo) parte del
// suelo canónico; si `pinEnd`, la torsión residual se reparte por longitud para acabar también en el
// suelo canónico (así todas las rutas coinciden en las uniones). Resultado en seg._fr = { n, D }.
const FRAME_TMP = new THREE.Vector3()
function sampleChain(segs, pinEnd) {
  const q = new THREE.Quaternion()
  const T = new THREE.Vector3(); const Tprev = new THREE.Vector3()
  const D = new THREE.Vector3(); let hasPrev = false; let total = 0
  const data = []
  for (const s of segs) {
    // El transporte discreto pierde la torsión de curvas muy cerradas si se muestrea
    // cada 0.25 unidades; el marco se cachea en el tramo.
    const n = clamp(Math.ceil(s.length / (0.25 * TK)), 24, 2000)
    const Ts = new Float32Array((n + 1) * 3); const Ds = new Float32Array((n + 1) * 3)
    for (let i = 0; i <= n; i++) {
      const t = s.curve.getUtoTmapping(i / n)
      // = s.curve.getTangent(t, T) de three (diferencia central de ±1e-4, mismos números) sin crear dos vectores por muestra
      s.curve.getPoint(Math.max(0, t - 1e-4), FRAME_TMP); s.curve.getPoint(Math.min(1, t + 1e-4), T); T.sub(FRAME_TMP).normalize()
      if (!hasPrev) { canonDown(T, D); hasPrev = true }
      else { q.setFromUnitVectors(Tprev, T); D.applyQuaternion(q) }
      D.addScaledVector(T, -D.dot(T))
      if (D.lengthSq() < 1e-8) canonDown(T, D)
      D.normalize()
      Ts[i * 3] = T.x; Ts[i * 3 + 1] = T.y; Ts[i * 3 + 2] = T.z
      Ds[i * 3] = D.x; Ds[i * 3 + 1] = D.y; Ds[i * 3 + 2] = D.z
      Tprev.copy(T)
    }
    data.push({ s, n, Ts, Ds, start: total }); total += s.length
  }
  if (pinEnd && total > 0) {
    const C = canonDown(Tprev)
    const phi = Math.atan2(Tprev.dot(new THREE.Vector3().crossVectors(D, C)), D.dot(C))
    const T = new THREE.Vector3(); const d = new THREE.Vector3()
    for (const { s, n, Ts, Ds, start } of data) {
      for (let i = 0; i <= n; i++) {
        T.fromArray(Ts, i * 3); d.fromArray(Ds, i * 3)
        d.applyAxisAngle(T, (phi * (start + (s.length * i) / n)) / total)
        Ds[i * 3] = d.x; Ds[i * 3 + 1] = d.y; Ds[i * 3 + 2] = d.z
      }
    }
  }
  for (const { s, n, Ts, Ds } of data) s._fr = { n, T: Ts, D: Ds, arcLengths: s.curve.getLengths() }
}
const ensureFrames = (seg) => { if (!seg._fr) sampleChain([seg], false) }

// Equivalente a Curve.getUtoTmapping sobre la caché ya calculada, sin asignaciones.
function arcParamAt(fr, u) {
  const lengths = fr.arcLengths; const last = lengths.length - 1
  if (last <= 0 || !Number.isFinite(u)) return 0
  const target = clamp(u, 0, 1) * lengths[last]
  let low = 0; let high = last
  while (low <= high) {
    const i = Math.floor(low + (high - low) / 2)
    if (lengths[i] < target) low = i + 1
    else if (lengths[i] > target) high = i - 1
    else return i / last
  }
  const before = lengths[high]; const after = lengths[low]
  const fraction = after > before ? (target - before) / (after - before) : 0
  return (high + fraction) / last
}

// Marco sobre la pared a ángulo `angle` y avance `u`. Ver el contrato al inicio del archivo.
export function wallFrame(seg, angle, u, rho = seg.air ? 0 : seg.radius - BALL_R, out = {}) {
  ensureFrames(seg)
  u = Number.isFinite(u) ? clamp(u, 0, 1) : 0
  const fr = seg._fr; const f = u * fr.n; const i = Math.min(fr.n - 1, Math.floor(f)); const k = f - i; const A = fr.D
  const T = out.tangent || (out.tangent = new THREE.Vector3())
  T.fromArray(fr.T, i * 3); FRAME_TMP.fromArray(fr.T, (i + 1) * 3); T.lerp(FRAME_TMP, k).normalize()
  const w = out.dir || (out.dir = new THREE.Vector3())
  w.set(
    A[i * 3] + (A[i * 3 + 3] - A[i * 3]) * k,
    A[i * 3 + 1] + (A[i * 3 + 4] - A[i * 3 + 1]) * k,
    A[i * 3 + 2] + (A[i * 3 + 5] - A[i * 3 + 2]) * k,
  )
  w.addScaledVector(T, -w.dot(T))
  if (w.lengthSq() < 1e-8) canonDown(T, w)
  w.normalize().applyAxisAngle(T, angle)
  if (out.soloDir) return out // solo `dir` y `tangent` (surfAt, buildBraid): se ahorra el punto del eje (getPoint del spline, lo más caro)
  const axis = out.axis || (out.axis = new THREE.Vector3())
  const curveU = arcParamAt(fr, u)
  seg.curve.getPoint(curveU, axis)
  out.axis = axis; out.dir = w; out.angle = angle; out.tangent = T
  out.pos = (out.pos || new THREE.Vector3()).copy(axis).addScaledVector(w, rho)
  out.wall = (out.wall || new THREE.Vector3()).copy(axis).addScaledVector(w, seg.radius)
  out.up = (out.up || new THREE.Vector3()).copy(w).negate()
  out.side = (out.side || new THREE.Vector3()).crossVectors(T, out.up).normalize()
  return out
}

// Tangente de la tabla cacheada del tramo. Evita getTangentAt (que vuelve a mapear
// la longitud de arco en cada llamada) durante la simulación.
export function segmentTangent(seg, u, out = new THREE.Vector3()) {
  ensureFrames(seg)
  const fr = seg._fr
  const f = clamp(u, 0, 1) * fr.n
  const i = Math.min(fr.n - 1, Math.floor(f)); const k = f - i; const j = i * 3
  return out.set(
    fr.T[j] + (fr.T[j + 3] - fr.T[j]) * k,
    fr.T[j + 1] + (fr.T[j + 4] - fr.T[j + 1]) * k,
    fr.T[j + 2] + (fr.T[j + 5] - fr.T[j + 2]) * k,
  ).normalize()
}

const laneOf = (seg, id) => seg.lanes?.find((l) => l.id === id) || seg.lanes?.[0] || null
const lerpArr = (arr, u) => {
  const n = arr.length - 1; const f = clamp(Number.isFinite(u) ? u : 0, 0, 1) * n; const i = Math.min(n - 1, Math.floor(f))
  return arr[i] + (arr[i + 1] - arr[i]) * (f - i)
}

// ───────────────────────── caminos trenzados ─────────────────────────
// ancho de calzada de cada camino: 1.04 u con TRACK_K = 1 (1.3 ballitas); escala con el trazado, no con la ballita
export const LANE_W = +(0.4 * 2.6).toFixed(2) * TK
// Semiancho útil de la calzada para el centro de la ballita y desvío lateral (u) del carril c (0..CARRILES-1).
export const CARRIL_EDGE = LANE_W / 2 - BALL_R * 0.85
export const carrilLat = (c, edge = CARRIL_EDGE) => ((clamp(c, 0, CARRILES - 1) / (CARRILES - 1)) - 0.5) * 2 * edge
// Carriles en fila paralela, lado a lado y SIN enrollarse (nada de giro alrededor del eje: ningún carril pasa por
// encima de otro). ROW_GAP: centro a centro entre vecinos con la fila abierta (aire entre bermas = ROW_GAP - 2·RIBBON_HALF
// > AIRE_LAT). BRAID_A: semiancho (u) de la fila de 5 carriles, del eje al centro del carril exterior.
// El semiancho se limita a BRAID_A para que la fila quepa en el envolvente del reparto global: con 3 carriles el hueco
// es ROW_GAP completo, con 4 y 5 se reparte BRAID_A (rowGap). ENV_PAD: holgura del envolvente sobre BRAID_A.
export const ROW_GAP = 26
export const BRAID_A = 52
export const rowGap = (n) => Math.min(ROW_GAP, (2 * BRAID_A) / Math.max(1, n - 1))
const ENV_PAD = 9.7 * TK * AK - BRAID_A // envolvente total = 9.7·TK·ANCHO_K (69.3 u)
// Cinta visible de un carril (calzada + bordillo + berma, pista.jsx); ver «colisión de cintas visibles» más abajo.
export const RIBBON_CURB = 0.17 * TK
export const RIBBON_TERR = 0.55 * TK
export const RIBBON_HALF = LANE_W / 2 + RIBBON_CURB + RIBBON_TERR
export const RIBBON_GAP = 0.8 * TK // hueco entre cintas: una ballita con TRACK_K = 1 (escala con el trazado)
export const RIBBON_CLEAR = 2 * RIBBON_HALF + RIBBON_GAP
// Todos los caminos van sobre el anillo (ninguno por el eje): con n caminos el radio se ajusta para que la cuerda entre
// vecinos sea siempre la de 5 caminos. Así ningún camino pasa por encima de otro a menos del gálibo.
export const ringRadius = (n) => (BRAID_A * Math.sin(Math.PI / 5)) / Math.sin(Math.PI / clamp(n, 3, 5))
// Calzada fundida («fila»): donde el anillo no cabe (hélices, rizos, embudos y curvas más cerradas que el anillo) los
// caminos del tramo van en fila coplanar a lo largo de la binormal del eje (no cambia el radio de giro de ninguno),
// todos con la misma normal (hacia el centro de la curva). FILA_GAP: centro a centro; FILA_W: ancho total con 5 caminos.
export const FILA_GAP = ROW_GAP // (antes RIBBON_CLEAR + TK = 20 u: 8.5 u de aire, menos que AIRE_LAT) mismo hueco que la fila paralela
export const FILA_W = (5 - 1) * FILA_GAP + 2 * RIBBON_HALF
// (espiral y sacacorchos se quedan en anillo: en su zona delgada la fila se doblaba sobre sí misma; ver REPORTE_SEP)
const FILA_KINDS = new Set(['rizo', 'embudo', 'espiral', 'sacacorchos', 'horquilla'])
const HELI_KINDS = new Set(['espiral', 'sacacorchos']) // fila radial (rampa helicoidal), ver buildBraid
// Hueco (u) entre carriles en espiral y sacacorchos: calzada estrecha (RIBBON_CLEAR + 0.6·TK = 18.2 u, el mínimo que la
// medida de cintas admite con margen) en vez de FILA_GAP (26 u). Los carriles de fuera giran con menos brazo alrededor
// del eje de la hélice y la cinta se retuerce menos donde el radio nace o muere (sesión 7, tools/torsion.mjs).
export const HELI_GAP = RIBBON_CLEAR + 0.6 * TK
const HELI_MINR = 1.2 * TK // (u) radio mínimo de la hélice para tomar su rumbo radial
const HELI_TURN = 0.03 // (rad/u) giro máximo de la fila radial
const BRAID_PAD = 3.7 * TK // (texto previo: holgura del envolvente para ancho de pista, ballita y arcos (BRAID_A + BRAID_PAD = 9.7·TK, igual que antes de ensanchar el anillo: el reparto global no pierde sitio)
const BRAID_OPEN = 16 * TK * AK + (8.5 + 14) * TK * (AK - 1) // + (NODE_R + GRID_LEN)·(ANCHO_K − 1): la zona de puerto (PORT_ZONE) crece en proporción aunque el nodo y la parrilla no // retardo (u) extra antes de abrir la trenza en las rectas de parrilla/meta
const BRAID_RAMP = 18 * TK * AK // largo (u) de la apertura/cierre de la trenza en cada punta del tramo
export const ROLL_KINDS = ['plano', 'cabeza', 'lado_der', 'lado_izq', 'tirabuzon', 'tirabuzon_inv']

// Apertura de la trenza en `u` (0 en las puntas y en las rectas de parrilla/meta, 1 con los caminos abiertos).
// Sólo depende del largo y del tipo de tramo: la búsqueda de huecos la usa antes de construir los caminos.
export function braidEnv(seg, u, hubs = true) {
  const L = seg.length; const x = clamp(Number.isFinite(u) ? u : 0, 0, 1) * L
  const [a, b] = braidDelay(seg, hubs)
  const [ra, rb] = braidRamps(seg, hubs)
  return smooth01((x - a) / ra) * smooth01((L - b - x) / rb)
}
// Largo (u) de la rampa de apertura en cada punta. Junto a un nodo (salida/llegada) la rampa real es LA MISMA que la del
// envolvente de la búsqueda (BRAID_RAMP, ~128 u): los carriles nunca salen del envolvente que el reparto garantizó libre
// (con OPEN_RAMP, 52 u, la fila se abría antes que su envolvente y asomaba hasta 22 u sobre los caminos vecinos del nodo)
// y los vecinos pasan de fundidos a JOINT_SEP en ~78 u, dentro de JOINT_MAX.
export function braidRamps(seg, hubs = true) {
  if (hubs && seg.fan) return [seg.fan.ra, seg.fan.rb]
  const L = seg.length; const [a, b] = braidDelay(seg, hubs)
  const r = Math.max(4 * TK, Math.min(hubs ? OPEN_RAMP : BRAID_RAMP, (L - a - b) * 0.3))
  if (!hubs || (seg.kind !== 'salida' && seg.kind !== 'llegada')) return [r, r]
  const [a0, b0] = braidDelay(seg, false); const r0 = Math.max(4 * TK, Math.min(BRAID_RAMP, (L - a0 - b0) * 0.3))
  return seg.kind === 'salida' ? [r0, r] : [r, r0]
}
// Largo (u) en cada punta del tramo donde los carriles van juntos (una sola calzada) antes de abrirse la trenza. Los
// carriles reales se abren en abanico poco después de la punta (NODE_OPEN junto al nodo, HUB_OPEN junto a una unión
// fork/cross/merge, rampa OPEN_RAMP): así las cintas que nacen juntas se separan antes de JOINT_MAX. hubs = false da el
// envolvente de la búsqueda de huecos (braidRadius, routeExtent), que conserva la apertura tardía de siempre
// (parrilla/meta + BRAID_OPEN): las elecciones del reparto no cambian y el envolvente queda del lado holgado.
const NODE_OPEN = (14 + 2) * TK + 16 * TK * 1.52 + (8.5 + 14) * TK * 0.52 // = GRID_LEN + 2·TK + BRAID_OPEN: dentro de la zona de puerto los carriles van fundidos en una sola calzada (antes 8·TK: se abrían entre las salidas vecinas del nodo, a 0.8 u de otro camino)
const HUB_OPEN = 6 * TK
const OPEN_RAMP = 11 * TK // (16·TK con el anillo) la fila se abre de lado y tarda más en separar vecinos: rampa más corta
const FILA_TWIST = 8 * TK
const FILA_TURN = 0.008 // (rad/u) giro máximo de la dirección de la fila a lo largo del tramo
export function braidDelay(seg, hubs = true) {
  if (!hubs) return [seg.kind === 'salida' ? GRID_LEN + 2 * TK + BRAID_OPEN : 0, seg.kind === 'llegada' ? FINISH_LEN + 2 * TK + BRAID_OPEN : 0]
  const m = seg.fila ? FILA_TWIST : 0 // la fila gira hasta su normal mientras los carriles aún van juntos (una sola cinta)
  if (seg.fan) return [Math.max(m, seg.fan.a), Math.max(m, seg.fan.b)] // apertura medida contra las rutas vecinas (abanicoDeRutas)
  return [Math.max(m, seg.kind === 'salida' ? NODE_OPEN : seg.hubA ? HUB_OPEN : 0), Math.max(m, seg.kind === 'llegada' ? NODE_OPEN : seg.hubB ? HUB_OPEN : 0)]
}
// Radio del envolvente de la trenza alrededor del eje (para separar pistas distintas; la búsqueda de huecos no cuenta
// HUB_OPEN, así sus elecciones no cambian y el envolvente queda del lado holgado).
export const braidRadius = (seg, u) => Math.max(seg.radius, BRAID_A * braidEnv(seg, u, false) + ENV_PAD)

// Giro propio (rad) del camino alrededor de su avance; 0 (mod 2π) en las puntas.
function rollAt(seg, lane, u) {
  if (seg._braid?.fila) return lerpArr(seg._braid.roll, u) // calzada fundida: todos con la misma normal
  if (seg._braid?.row) { const r = lane && seg._braid.sroll?.[lane.id]; return r ? lerpArr(r, u) : 0 } // sinuoso: giro propio lejos de los hermanos; fila paralela: normal compartida (un giro propio pondría la calzada de uno mirando al vecino)
  if (!lane || lane.roll === 'plano' || !seg._braid) return 0
  const e = braidEnv(seg, u)
  if (lane.roll === 'cabeza') return Math.PI * e
  if (lane.roll === 'lado_der') return (Math.PI / 2) * e
  if (lane.roll === 'lado_izq') return (-Math.PI / 2) * e
  const [a, b] = seg._braid.full
  return (lane.roll === 'tirabuzon' ? 1 : -1) * TAU * smooth01((clamp(u, 0, 1) - a) / (b - a))
}
export const laneRoll = (seg, laneId, u) => rollAt(seg, laneOf(seg, laneId), u)

// Ángulo de la superficie del camino (convención de wallFrame: 0 = suelo, π = de cabeza): giro propio + peralte.
export function laneAngle(seg, laneId, u) {
  const l = laneOf(seg, laneId)
  if (!l) return 0
  const a = rollAt(seg, l, u)
  const bk = seg._bank
  if (!bk || seg._braid?.fila) return a // la fila ya mira al centro de la curva; un peralte por carril la escalonaría
  const x = lerpArr(bk.x, u); const y = lerpArr(bk.y, u); const m = Math.hypot(x, y)
  return m < 1e-6 ? a : a + m * Math.sin(angDiff(a, Math.atan2(y, x)))
}
// Altura del relieve del carril (unidades de mundo, de la pared hacia el eje) en `u`. 0 en los extremos.
export function laneRelief(seg, laneId, u) {
  const arr = seg._relief?.h.get(laneOf(seg, laneId)?.id)
  return arr ? lerpArr(arr, u) : 0
}
// Pendiente del relieve: d(altura)/d(longitud de arco).
export function reliefSlope(seg, laneId, u) {
  const r = seg._relief; const arr = r?.h.get(laneOf(seg, laneId)?.id)
  if (!arr) return 0
  const f = clamp(Number.isFinite(u) ? u : 0, 0, 1) * r.n; const i = Math.min(r.n - 1, Math.floor(f))
  return ((arr[i + 1] - arr[i]) * r.n) / seg.length
}
// Curvatura del eje en `u`: k (1/u) y `out`, ángulo (convención de carriles) que apunta hacia fuera de la curva.
export function segmentCurvature(seg, u) {
  const c = seg._curv
  if (!c) return { k: 0, out: 0 }
  const x = lerpArr(c.x, u); const y = lerpArr(c.y, u)
  return { k: Math.hypot(x, y), out: Math.atan2(-y, -x) }
}
// Centro del camino (sin relieve) en `u`, interpolado de las muestras de la trenza.
function roadAt(seg, laneId, u, out) {
  const br = seg._braid
  if (!br) return out.copy(wallFrame(seg, 0, u, 0, LF_W).axis)
  const P = br.P[laneOf(seg, laneId)?.id ?? 0] || br.P[0]
  const f = clamp(Number.isFinite(u) ? u : 0, 0, 1) * br.N; const i = Math.min(br.N - 1, Math.floor(f)); const k = f - i; const j = i * 3
  return out.set(P[j] + (P[j + 3] - P[j]) * k, P[j + 1] + (P[j + 4] - P[j + 1]) * k, P[j + 2] + (P[j + 5] - P[j + 2]) * k)
}
const LF_W = {}; const LF_D = { soloDir: true }; const LF_P0 = new THREE.Vector3(); const LF_P1 = new THREE.Vector3()
// Punto de la superficie (relieve incluido) y normal cruda (`up`, sin ortogonalizar) del camino en `u`.
function surfAt(seg, laneId, u, out, up) {
  const d = wallFrame(seg, laneAngle(seg, laneId, u), u, 0, LF_D).dir
  if (up) up.copy(d).negate()
  roadAt(seg, laneId, u, out)
  return seg.air ? out : out.addScaledVector(d, -laneRelief(seg, laneId, u))
}
// Marco del camino `laneId` en `u` (ver el contrato al inicio del archivo).
export function laneFrame(seg, laneId, u, out = {}) {
  u = Number.isFinite(u) ? clamp(u, 0, 1) : 0
  const up = out.up || (out.up = new THREE.Vector3())
  const surface = out.surface || (out.surface = new THREE.Vector3())
  surfAt(seg, laneId, u, surface, up)
  const road = out.road || (out.road = new THREE.Vector3())
  roadAt(seg, laneId, u, road)
  // tangente y normal reales de la superficie (relieve, trenza, giro y peralte incluidos)
  const du = Math.min(0.01, (0.4 * TK) / seg.length); const u0 = Math.max(0, u - du); const u1 = Math.min(1, u + du)
  const T = out.tangent || (out.tangent = new THREE.Vector3())
  T.subVectors(surfAt(seg, laneId, u1, LF_P1), surfAt(seg, laneId, u0, LF_P0))
  if (T.lengthSq() > 1e-12) T.normalize(); else segmentTangent(seg, u, T)
  up.addScaledVector(T, -up.dot(T))
  if (up.lengthSq() < 1e-10) canonDown(T, up).negate()
  up.normalize()
  out.side = (out.side || new THREE.Vector3()).crossVectors(T, up).normalize()
  out.pos = (out.pos || new THREE.Vector3()).copy(surface).addScaledVector(up, BALL_R)
  // alias del contrato viejo (tubo): axis = centro del camino, wall = superficie, dir = hacia la superficie
  out.axis = road; out.wall = surface; out.dir = (out.dir || new THREE.Vector3()).copy(up).negate()
  out.angle = laneAngle(seg, laneId, u); out.roll = laneRoll(seg, laneId, u)
  out.lane = laneOf(seg, laneId)
  out.relief = seg.air ? 0 : laneRelief(seg, laneId, u)
  return out
}
// Largo (u de mundo) del camino `laneId` del tramo (sin relieve).
export function laneLength(seg, laneId) {
  const br = seg._braid
  if (!br) return seg.length
  const id = laneOf(seg, laneId)?.id ?? 0
  if (br.len[id] == null) {
    const P = br.P[id]; let s = 0
    for (let i = 1; i <= br.N; i++) s += Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2], P[i * 3 + 2] - P[i * 3 - 1])
    br.len[id] = s
  }
  return br.len[id]
}
// Curva (THREE.Curve) de la superficie del camino: getPoint(t) = laneFrame(seg, laneId, t).surface (t = `u` del
// tramo, no longitud de arco del camino; getPointAt sí reparte por longitud). Cacheada por tramo y camino.
class LaneCurve extends THREE.Curve {
  constructor(seg, id) { super(); this.seg = seg; this.id = id; this.f = {}; this.arcLengthDivisions = clamp(Math.ceil(laneLength(seg, id) / TK), 50, 1000) }
  getPoint(t, out = new THREE.Vector3()) { return out.copy(laneFrame(this.seg, this.id, t, this.f).surface) }
}
export function laneCurve(seg, laneId) {
  const id = laneOf(seg, laneId)?.id ?? 0
  const c = seg._braid?.curves || (seg._braid ? (seg._braid.curves = []) : [])
  return c[id] || (c[id] = new LaneCurve(seg, id))
}

// Arco balístico de un evento de intercambio: Bézier cúbica que despega por la normal del camino origen en
// sw.u y aterriza por la normal del destino en sw.uLand (llega desde su lado "arriba"). t 0..1.
const ARC_A = {}; const ARC_B = {}
function arcCtrl(seg, sw) {
  const A = laneFrame(seg, sw.from, sw.u, ARC_A); const B = laneFrame(seg, sw.to, sw.uLand, ARC_B)
  const p0 = A.pos.clone().addScaledVector(A.side, sw.carril != null ? carrilLat(sw.carril) : 0) // despega desde su carril
  const d = p0.distanceTo(B.pos); const h = sw.apex
  return {
    p0, p3: B.pos.clone(), u0: A.up.clone(), u1: B.up.clone(), s0: A.side.clone(), t0: A.tangent.clone(), t1: B.tangent.clone(),
    p1: p0.clone().addScaledVector(A.up, h).addScaledVector(A.tangent, d * 0.3),
    p2: B.pos.clone().addScaledVector(B.up, h).addScaledVector(B.tangent, -d * 0.3),
  }
}
// Trayectoria de un evento según su `via` (ver el contrato): arco balístico (switchArc), caída libre (avance constante y
// descenso acelerado), elevador (sube vertical y luego entra al camino), portal (desaparece y aparece, sin arco) y
// laberinto (avance lento en zigzag lateral hasta el destino). t 0..1 -> { pos, tangent, up, vis }.
const SP_A = new THREE.Vector3(); const SP_B = new THREE.Vector3(); const SP_D = new THREE.Vector3(); const SP_V = new THREE.Vector3()
function pathPos(c, via, t, out) {
  const D = SP_D.subVectors(c.p3, c.p0); const V = SP_V.copy(Y).multiplyScalar(D.y); D.sub(V) // D: horizontal, V: vertical
  if (via === 'caida') return out.copy(c.p0).addScaledVector(D, t).addScaledVector(V, t * t)
  if (via === 'elevador') return out.copy(c.p0).addScaledVector(V, smooth01(t / 0.65)).addScaledVector(D, smooth01((t - 0.55) / 0.45))
  if (via === 'portal') return t < 0.5 ? out.copy(c.p0).addScaledVector(c.t0, t * 2 * TK) : out.copy(c.p3).addScaledVector(c.t1, (t - 1) * 2 * TK)
  // laberinto: pasillos en zigzag (onda triangular lateral) que se cierran al llegar
  const tri = 1 - 4 * Math.abs(((t * 3 + 0.25) % 1) - 0.5)
  return out.copy(c.p0).addScaledVector(D, smooth01(t)).addScaledVector(V, smooth01(t)).addScaledVector(c.s0, tri * 1.1 * TK * Math.sin(Math.PI * t))
}
export function switchPath(seg, sw, t, out = {}) {
  const via = sw.via || 'arco'
  if (via === 'arco') { switchArc(seg, sw, t, out); out.vis = 1; return out }
  const c = sw._arc || (sw._arc = arcCtrl(seg, sw))
  t = Number.isFinite(t) ? clamp(t, 0, 1) : 0
  const pos = pathPos(c, via, t, out.pos || (out.pos = new THREE.Vector3()))
  const T = out.tangent || (out.tangent = new THREE.Vector3())
  if (via === 'portal') T.copy(t < 0.5 ? c.t0 : c.t1)
  else {
    T.subVectors(pathPos(c, via, Math.min(1, t + 0.01), SP_B), pathPos(c, via, Math.max(0, t - 0.01), SP_A))
    if (T.lengthSq() < 1e-10) T.copy(c.t0)
    T.normalize()
  }
  const up = out.up || (out.up = new THREE.Vector3())
  up.copy(c.u0).lerp(c.u1, via === 'portal' ? (t < 0.5 ? 0 : 1) : smooth01(t)).addScaledVector(T, -up.dot(T))
  if (up.lengthSq() < 1e-8) up.copy(c.u1)
  up.normalize()
  out.vis = via === 'portal' ? clamp(Math.abs(t - 0.5) / 0.18, 0, 1) : 1
  return out
}
// Parábola balística (gravedad -Y): avance lineal de p0 a p3 más una joroba vertical de altura sw.apex; el botado da
// un bote grande y otro chico (rebota en el rebotante a 60 % del vuelo).
const arcLift = (bote, t) => bote ? (t < 0.6 ? 4 * (t / 0.6) * (1 - t / 0.6) : 1.4 * ((t - 0.6) / 0.4) * (1 - (t - 0.6) / 0.4)) : 4 * t * (1 - t)
const arcLiftD = (bote, t) => bote ? (t < 0.6 ? (4 / 0.6) * (1 - (2 * t) / 0.6) : (1.4 / 0.4) * (1 - (2 * (t - 0.6)) / 0.4)) : 4 * (1 - 2 * t)
export function switchArc(seg, sw, t, out = {}) {
  const c = sw._arc || (sw._arc = arcCtrl(seg, sw))
  t = Number.isFinite(t) ? clamp(t, 0, 1) : 0
  const bote = sw.kind === 'botado'
  const pos = out.pos || (out.pos = new THREE.Vector3())
  pos.copy(c.p0).lerp(c.p3, t).addScaledVector(Y, sw.apex * arcLift(bote, t))
  const T = out.tangent || (out.tangent = new THREE.Vector3())
  T.subVectors(c.p3, c.p0).addScaledVector(Y, sw.apex * arcLiftD(bote, t))
  if (T.lengthSq() < 1e-10) T.copy(c.t0)
  T.normalize()
  const up = out.up || (out.up = new THREE.Vector3())
  up.copy(c.u0).lerp(c.u1, smooth01(t)).addScaledVector(T, -up.dot(T))
  if (up.lengthSq() < 1e-8) up.copy(c.u1)
  up.normalize()
  return out
}
// Camino del tramo más cercano a un ángulo (contrato viejo; los caminos ya no son ángulos de un tubo).
export function nearestLane(seg, angle) {
  let best = 0; let bd = Infinity
  for (const l of seg.lanes || []) {
    const d = Math.abs(angDiff(angle, l.angle))
    if (d < bd) { bd = d; best = l.id }
  }
  return best
}
// Carril físicamente más bajo (respecto a la gravedad del mundo) en `u`: ahí cae si un mecanismo falla.
export function lowestLane(seg, u) {
  let best = 0; let bd = -Infinity
  for (const l of seg.lanes || []) {
    const d = -wallFrame(seg, laneAngle(seg, l.id, u), u, 0).dir.y
    if (d > bd) { bd = d; best = l.id }
  }
  return best
}

// ───────────────────────── relieve y peralte de los carriles ─────────────────────────
const ROLES = ['rapida', 'lenta', 'media']
const BANK_GAIN = { rapida: 14 * TK, lenta: 16 * TK, media: 24 * TK, shared: 10 * TK } // peralte (rad) por unidad de curvatura (1/u)
const BANK_MAX = 0.55; const BANK_RATE = 0.025 / TK // rad máx. y rad por unidad de longitud
// lomas (+) y badenes (-) por carril: cuántas y de qué altura (× TK); jumps: rampas de salto extra
const RELIEF = {
  rapida: { n: [1, 2], h: [0.1, 0.22], jumps: 0 },
  lenta: { n: [3, 5], h: [0.15, 0.4], jumps: 0 },
  media: { n: [2, 3], h: [0.15, 0.32], jumps: 2 },
  shared: { n: [1, 2], h: [0.08, 0.18], jumps: 0 },
}
const RELIEF_BASE = 0.15 * TK // altura base del firme (así caben los badenes sin atravesar el cristal)
const KICK_DROP = 0.9 * TK // largo (u) de la caída tras la cresta de una rampa: ahí la ballita despega

// Curvatura suavizada y peralte del eje. Solo depende de los marcos del eje (sin azar): buildLanes lo llama ANTES de
// buildBraid para que la fila paralela se tienda por la lateral ya peraltada (si se calcula después, la fila queda
// fuera del plano de la calzada: escalón de ~4 u entre hermanos al final de la rampa de apertura sobre eje ondulado).
function buildBank(s) {
  s._curv = s._bank = null
  if (s.air) return
  ensureFrames(s)
  const { n, T, D } = s._fr; const ds = s.length / n
  const kx = new Float32Array(n + 1); const ky = new Float32Array(n + 1)
  const t = new THREE.Vector3(); const d = new THREE.Vector3(); const k = new THREE.Vector3(); const b = new THREE.Vector3(); const t0 = new THREE.Vector3()
  for (let i = 0; i <= n; i++) {
    const i0 = Math.max(0, i - 1); const i1 = Math.min(n, i + 1)
    t0.fromArray(T, i0 * 3); k.fromArray(T, i1 * 3).sub(t0).divideScalar((i1 - i0) * ds)
    t.fromArray(T, i * 3); d.fromArray(D, i * 3); b.crossVectors(t, d)
    kx[i] = k.dot(d); ky[i] = k.dot(b)
  }
  // media móvil de ~4 u: la curvatura del spline no tiembla
  const box = (a, w) => {
    const pre = new Float64Array(a.length + 1); for (let i = 0; i < a.length; i++) pre[i + 1] = pre[i] + a[i]
    return a.map((_, i) => { const lo = Math.max(0, i - w); const hi = Math.min(a.length - 1, i + w); return (pre[hi + 1] - pre[lo]) / (hi - lo + 1) })
  }
  const w = Math.max(1, Math.round((2 * TK) / ds)); const cx = box(kx, w); const cy = box(ky, w)
  s._curv = { x: cx, y: cy }
  const role = s.route >= 0 ? ROLES[s.route] : 'shared'
  // peralte hacia fuera de la curva, acotado y con ritmo limitado; nulo en los extremos (uniones)
  const g = BANK_GAIN[role]; const bx = cx.map((x) => -x * g); const by = cy.map((y) => -y * g)
  const step = BANK_RATE * ds
  const pinMag = () => {
    const m = bx.map((x, i) => Math.min(BANK_MAX, Math.hypot(x, by[i])))
    m[0] = 0
    for (let i = 1; i <= n; i++) m[i] = Math.min(m[i], m[i - 1] + step)
    m[n] = 0
    for (let i = n - 1; i >= 0; i--) m[i] = Math.min(m[i], m[i + 1] + step)
    for (let i = 0; i <= n; i++) { const h = Math.hypot(bx[i], by[i]); const f = h > 1e-9 ? m[i] / h : 0; bx[i] *= f; by[i] *= f }
  }
  pinMag()
  // también el cambio de dirección del peralte va a ritmo limitado (al salir de hélices gira rápido)
  for (const dir of [1, -1]) {
    for (let i = dir > 0 ? 1 : n - 1; dir > 0 ? i <= n : i >= 0; i += dir) {
      const dx = bx[i] - bx[i - dir]; const dy = by[i] - by[i - dir]; const l = Math.hypot(dx, dy)
      if (l > step) { bx[i] = bx[i - dir] + (dx * step) / l; by[i] = by[i - dir] + (dy * step) / l }
    }
  }
  pinMag()
  s._bank = { x: bx, y: by }
}
// Relieve de un tramo (y, si falta, su curvatura y peralte).
function buildSurface(s, rng) {
  s._relief = null
  if (s.air) { s._curv = s._bank = null; return }
  if (!s._bank) buildBank(s) // buildLanes ya lo calcula antes de buildBraid
  const role = s.route >= 0 ? ROLES[s.route] : 'shared'
  // relieve por carril: lomas, badenes, rampa antes de cada mecanismo y saltos en la ruta espectacular
  const R = RELIEF[role]; const L = s.length; const hMax = 0.45 * (s.radius - BALL_R)
  const nr = clamp(Math.ceil(L / (0.5 * TK)), 32, 8000) // tramos largos (mapa grande) siguen muestreados a ~0.5 u (× TK)
  s._relief = { n: nr, h: new Map() }
  for (const lane of s.lanes) {
    const feats = []; const fila = !!s._braid?.fila // calzada fundida: firme liso, los carriles quedan coplanares
    for (let j = ri(rng, R.n[0], R.n[1]); j > 0; j--) {
      feats.push({ c: (0.12 + rng() * 0.76) * L, w: (4 + rng() * 5) * TK, h: (R.h[0] + rng() * (R.h[1] - R.h[0])) * TK * (rng() < 0.35 ? -1 : 1) })
    }
    // [cresta, altura, subida]: una rampa por estación (varios mecanismos en la misma u comparten rampa)
    const kicks = [...new Set((s.switchesByLane?.get(lane.id) || []).filter((sw) => sw.kind === 'rampa').map((sw) => sw.u))].map((u) => [u * L, 0.3 * TK, 5 * TK])
    for (let j = 0; j < R.jumps; j++) {
      let p = (0.2 + rng() * 0.6) * L
      while (kicks.some(([q]) => Math.abs(q - p) < 2.5 * KICK_DROP)) p += 2.5 * KICK_DROP // sus caídas no se apilan (pendiente máx. del relieve)
      kicks.push([Math.min(p, L - 8 * TK), 0.5 * TK, 7 * TK])
    }
    if (fila) { feats.length = 0; kicks.length = 0 }
    const arr = new Float32Array(nr + 1)
    for (let i = 0; i <= nr; i++) {
      const x = (i / nr) * L; let h = RELIEF_BASE
      for (const f of feats) { const q = Math.abs(x - f.c) / f.w; if (q < 1) h += f.h * Math.cos((q * Math.PI) / 2) ** 2 }
      for (const [p, kh, up] of kicks) {
        if (x > p - up && x <= p) h += kh * smooth01((x - p + up) / up)
        else if (x > p && x < p + KICK_DROP) h += kh * (1 - (x - p) / KICK_DROP)
      }
      // donde los carriles van fundidos o a medio abrir (a menos de ~RIBBON_CLEAR del vecino) el firme es liso: la calzada
      // única es coplanar (con relieve propio, un carril asomaba sobre el de al lado)
      const e = s._braid ? lerpArr(s._braid.env, x / L) : 1; const liso = smooth01((e - 0.55) / 0.25)
      arr[i] = clamp(RELIEF_BASE + (h - RELIEF_BASE) * liso, 0, hMax) * smooth01(x / (6 * TK)) * smooth01((L - x) / (6 * TK))
    }
    s._relief.h.set(lane.id, arr)
  }
}

// Cota del radio de la trenza por proximidad del eje a sí mismo (hélices, rizos, embudos): dos tramos del mismo camino
// separados por más de LANE_SELF de arco deben dejar LANE_GAP entre sus carriles más cercanos.
const LANE_SELF = 25 * TK
const LANE_GAP = LANE_W * (1 + MIN_GAP_K / 2) // centro a centro mínimo entre carriles: su ancho + 1.5 radios de pista (radio de carril = LANE_W / 2)
const RING_MIN = (RIBBON_CLEAR + 1.5 * TK) / (2 * Math.sin(Math.PI / 5))
const LANE_MARGIN = LANE_W * 0.6 // holgura extra sobre LANE_GAP: el muestreo y el suavizado de la cota no dejan los carriles al ras
function braidCap(C, N, step) {
  const CELL = 13 * TK; const grid = new Map(); const key = (x, y, z) => `${x},${y},${z}`
  for (let i = 0; i <= N; i++) {
    const k = key(Math.floor(C[i * 3] / CELL), Math.floor(C[i * 3 + 1] / CELL), Math.floor(C[i * 3 + 2] / CELL)); let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(i)
  }
  const cap = new Float32Array(N + 1).fill(Infinity); const minJ = Math.ceil(LANE_SELF / step)
  for (let i = 0; i <= N; i++) {
    const x = Math.floor(C[i * 3] / CELL); const y = Math.floor(C[i * 3 + 1] / CELL); const z = Math.floor(C[i * 3 + 2] / CELL)
    let d2 = Infinity
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const b = grid.get(key(x + dx, y + dy, z + dz)); if (!b) continue
      for (const j of b) {
        if (Math.abs(j - i) < minJ) continue
        const e = (C[i * 3] - C[j * 3]) ** 2 + (C[i * 3 + 1] - C[j * 3 + 1]) ** 2 + (C[i * 3 + 2] - C[j * 3 + 2]) ** 2
        if (e < d2) d2 = e
      }
    }
    if (d2 < Infinity) cap[i] = (Math.sqrt(d2) - LANE_GAP - LANE_MARGIN) / 2
  }
  // curvatura: el carril exterior no puede pasar de 0.8 veces el radio de curvatura del eje
  for (let i = 1; i < N; i++) {
    const ax = C[i * 3] - C[i * 3 - 3]; const ay = C[i * 3 + 1] - C[i * 3 - 2]; const az = C[i * 3 + 2] - C[i * 3 - 1]
    const bx = C[i * 3 + 3] - C[i * 3]; const by = C[i * 3 + 4] - C[i * 3 + 1]; const bz = C[i * 3 + 5] - C[i * 3 + 2]
    const la = Math.hypot(ax, ay, az); const lb = Math.hypot(bx, by, bz)
    if (la < 1e-6 || lb < 1e-6) continue
    const ang = Math.acos(clamp((ax * bx + ay * by + az * bz) / (la * lb), -1, 1))
    // sin bajar del mínimo que separa carriles (central contra anillo): en codos muy cerrados manda la separación
    // (RING_MIN: con todos los caminos en el anillo, la cuerda entre vecinos no baja de RIBBON_CLEAR + 1.5·TK)
    if (ang > 1e-4) cap[i] = Math.min(cap[i], Math.max(RING_MIN, 0.8 * ((la + lb) / 2 / ang)))
  }
  // el mínimo se extiende y se suaviza: el radio de la trenza no da saltos
  const w = Math.max(2, Math.ceil((6 * TK) / step)); const lo = new Float32Array(N + 1); const out = new Float32Array(N + 1)
  for (let i = 0; i <= N; i++) { let m = Infinity; for (let j = Math.max(0, i - w); j <= Math.min(N, i + w); j++) m = Math.min(m, cap[j]); lo[i] = m }
  for (let i = 0; i <= N; i++) { let t = 0; let n = 0; for (let j = Math.max(0, i - w); j <= Math.min(N, i + w); j++) { t += Math.min(lo[j], 1e3 * TK); n++ } out[i] = t / n }
  return out
}

// Carriles y mecanismos de un way (rng propio: no altera la generación de las rutas).
const NO_ROW_BANK = !!globalThis.process?.env?.NO_ROW_BANK // diagnóstico (Node): fila paralela sin el peralte
function buildBraid(s) {
  const N = clamp(Math.ceil(s.length / (1.5 * TK)), 48, 1200)
  const lanes = s.lanes; const P = lanes.map(() => new Float32Array((N + 1) * 3)); const env = new Float32Array(N + 1)
  const tangent = new THREE.Vector3(); const ref = new THREE.Vector3(); const priorRef = new THREE.Vector3(); const side = new THREE.Vector3(); const center = new THREE.Vector3()
  const C = new Float32Array((N + 1) * 3); const R = new Float32Array((N + 1) * 3); const S = new Float32Array((N + 1) * 3); const Tn = new Float32Array((N + 1) * 3)
  const angDiffSigned = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return d }
  for (let i = 0; i <= N; i++) {
    const u = i / N; const f = wallFrame(s, 0, u, 0, {})
    center.copy(f.axis); segmentTangent(s, u, tangent)
    if (i) ref.copy(priorRef).addScaledVector(tangent, -priorRef.dot(tangent))
    else ref.crossVectors(tangent, Y)
    if (ref.lengthSq() < 1e-8) ref.set(1, 0, 0).addScaledVector(tangent, -tangent.x)
    ref.normalize(); side.crossVectors(tangent, ref).normalize()
    priorRef.copy(ref)
    env[i] = braidEnv(s, u) // (la fila lo recalcula: su zona cerrada es más larga)
    center.toArray(C, i * 3); ref.toArray(R, i * 3); side.toArray(S, i * 3); tangent.toArray(Tn, i * 3)
  }
  const step = s.length / N
  // (braidCap ya no se calcula: la fila no se estrecha con él y costaba ~6 % de la generación)
  const rad = new Float32Array(N + 1); const nl = lanes.length; const ringR = ringRadius(nl)
  // fila (calzada fundida) según el tipo de tramo; en los demás el anillo se estrecha con cap donde no cabe
  let fila = FILA_KINDS.has(s.kind) && !s.air

  let ang = null; let roll = null
  if (fila) {
    s.fila = true; for (let i = 0; i <= N; i++) env[i] = braidEnv(s, i / N)
    // binormal cruda (T[i-w] × T[i+w], módulo ~ curvatura), promediada; se recorre con transporte paralelo, signo
    // continuo y giro limitado: en las rectas conserva la dirección y nunca da un vuelco.
    const V = (a, i) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2])
    // La dirección de la fila es el promedio de la binormal en una ventana de ~una vuelta: en una hélice eso es su EJE
    // (constante), así la fila es una banda de cilindro sin torsión; la binormal local la retorcería como una hélice.
    const w = Math.max(1, Math.round((6 * TK) / step)); const w2 = Math.max(1, Math.round((24 * TK) / step))
    const raw = []; for (let i = 0; i <= N; i++) raw.push(V(Tn, Math.max(0, i - w)).cross(V(Tn, Math.min(N, i + w))))
    const pre = [new THREE.Vector3()]; for (let i = 0; i <= N; i++) pre.push(pre[i].clone().add(raw[i]))
    const avg = raw.map((_, i) => { const lo = Math.max(0, i - w2); const hi = Math.min(N, i + w2); return pre[hi + 1].clone().sub(pre[lo]).divideScalar(hi - lo + 1) })
    // Donde la hélice es delgada (avanza casi recta: |media de T| alto) su eje casi coincide con el avance y no sirve de
    // fila: ahí se conserva una dirección fija perpendicular al avance medio (los carriles son copias trasladadas del
    // eje). El paso de una a otra es lento (FILA_TURN rad/u): un giro rápido de la fila la retorcería como una hélice.
    const preT = [new THREE.Vector3()]; for (let i = 0; i <= N; i++) preT.push(preT[i].clone().add(V(Tn, i)))
    const avgT = raw.map((_, i) => { const lo = Math.max(0, i - w2); const hi = Math.min(N, i + w2); return preT[hi + 1].clone().sub(preT[lo]).divideScalar(hi - lo + 1) })
    const B = []; const v = new THREE.Vector3(); const tg = new THREE.Vector3(); const wv = new THREE.Vector3(); const mt = new THREE.Vector3(); const maxStep = FILA_TURN * step; let vote = 0
    const EPS = 0.02
    // no paralela al avance: se le quita la parte a lo largo de T que pase de SH_MAX (cizalla máxima de la fila)
    const SH_MAX = 0.6; const fit = (x, T) => { const d = x.dot(T); if (Math.abs(d) > SH_MAX) x.addScaledVector(T, -(d - Math.sign(d) * SH_MAX)); return x.lengthSq() < 1e-8 ? x.copy(V(R, 0)) : x.normalize() }
    const target = (i) => {
      const a = avg[i]; const m = avgT[i].length(); const k = a.length() > EPS ? smooth01((0.6 - m) / 0.3) : 0 // 1: hélice gruesa (eje); 0: delgada o recta. Tope 0.6 = SH_MAX: con el eje a más de SH_MAX del avance, `fit` recortaba la fila en cada vuelta y la plegaba
      mt.copy(avgT[i]); if (m > 1e-6) mt.divideScalar(m)
      wv.copy(v).addScaledVector(mt, -v.dot(mt)); if (wv.lengthSq() < 1e-6) wv.copy(V(R, i)).addScaledVector(mt, -V(R, i).dot(mt)); wv.normalize()
      tg.copy(a); if (tg.lengthSq() > 1e-12) tg.normalize(); if (tg.dot(v) < 0) tg.negate()
      return tg.multiplyScalar(k).addScaledVector(wv, 1 - k).normalize()
    }
    // HELICOIDE (espiral y sacacorchos): la fila va a lo largo del RADIO de la hélice (del eje = cuerda del tramo hacia
    // el carril central), como una rampa helicoidal: todos los carriles están sobre la misma recta que pasa por el eje,
    // así el hueco entre vecinos es FILA_GAP en toda la vuelta y las vueltas quedan separadas por el paso (PITCH). La
    // fila paralela al eje (banda de cilindro) no cabe: con el avance a más de SH_MAX del eje se recortaba y los
    // carriles se pellizcaban en cada vuelta (aire 5 u de 11.7).
    // SESIÓN 7: la rampa helicoidal queda APAGADA (solo diagnóstico, HELI=1 en Node). Donde el radio de la hélice nace o
    // muere el rumbo radial gira hasta HELI_TURN rad/u y los carriles de fuera barren de lado más de lo que avanzan:
    // cintas retorcidas 59-67° entre muestras (tools/torsion.mjs). La fila trasladada con calzada estrecha (HELI_GAP)
    // queda en ~32°, al nivel del propio eje.
    const heli = !!globalThis.process?.env?.HELI && HELI_KINDS.has(s.kind)
    if (heli) {
      const A0 = V(C, 0); const c = V(C, N).sub(A0); const cl = c.length()
      if (cl > 1e-6) c.divideScalar(cl)
      const rad0 = []; let first = -1
      for (let i = 0; i <= N; i++) { const p = V(C, i).sub(A0); p.addScaledVector(c, -p.dot(c)); const l = p.length(); if (l > HELI_MINR) { rad0.push(p.divideScalar(l)); if (first < 0) first = i } else rad0.push(null) }
      if (first < 0) { for (let i = 0; i <= N; i++) B.push(fit(V(R, i), V(Tn, i))) } else {
        // junto a las puntas el radio nace de cero (rumbo sin definir): se arrastra el más cercano y el giro va a ritmo limitado
        const lim = HELI_TURN * step; let prev = rad0[first].clone()
        const out = new Array(N + 1)
        for (let i = first; i <= N; i++) { const t = rad0[i] || prev; const an = Math.acos(clamp(t.dot(prev), -1, 1)); prev = an > lim ? prev.clone().lerp(t, lim / an).normalize() : t.clone(); out[i] = prev }
        for (let i = first - 1; i >= 0; i--) out[i] = out[first]
        for (let i = 0; i <= N; i++) { const T = V(Tn, i); const b = fit(out[i].clone(), T); B.push(b); vote += v.crossVectors(b, T).y }
        if (Math.abs(vote) < 1e-6) vote = 1 // la calzada mira hacia arriba (B × T con Y positiva) en la mayor parte del tramo
      }
    } else for (let i = 0; i <= N; i++) {
      const T = V(Tn, i)
      if (i === 0) { v.copy(V(R, 0)); const j = avg.findIndex((a, q) => a.length() > EPS && avgT[q].length() < 0.65); if (j >= 0) v.copy(avg[j]).normalize(); v.copy(target(0)) }
      else {
        target(i)
        const an = Math.acos(clamp(tg.dot(v), -1, 1))
        if (an > maxStep) v.lerp(tg, maxStep / an).normalize(); else v.copy(tg)
      }
      vote += avg[i].dot(v); B.push(fit(v.clone(), T))
    }
    if (vote < 0) for (const b of B) b.negate() // la normal de la fila mira al centro de la curva en la mayor parte del tramo
    // ángulo (convención de wallFrame) cuya normal es B × T; desenrollado para que sea continuo
    ang = new Float32Array(N + 1); const WF = { soloDir: true }; const up = new THREE.Vector3(); const cr = new THREE.Vector3(); const row = new THREE.Vector3()
    for (let i = 0; i <= N; i++) {
      const T = V(Tn, i); const d0 = wallFrame(s, 0, i / N, 0, WF).dir
      up.crossVectors(B[i], T).normalize().negate() // -up: la dirección eje -> firme que debe dar wallFrame
      let a = Math.atan2(T.dot(cr.crossVectors(d0, up)), d0.dot(up))
      if (i) a = ang[i - 1] + angDiffSigned(a, ang[i - 1])
      ang[i] = a
    }
    // giro real: 0 (mod 2π) en las puntas; el resto se deshace dentro de la zona cerrada de cada punta (FILA_TWIST)
    roll = new Float32Array(N + 1); const [za, zb] = braidDelay(s); const r0 = ang[0]; const r1 = ang[N] - TAU * Math.round(ang[N] / TAU)
    for (let i = 0; i <= N; i++) { const x = (i / N) * s.length; roll[i] = ang[i] - r0 * (1 - smooth01(x / za)) - r1 * (1 - smooth01((s.length - x) / zb)) }
    const heliK = HELI_KINDS.has(s.kind); const gapF = heliK ?+(globalThis.process?.env?.HELI_GAP || HELI_GAP) : FILA_GAP
    // posiciones: fila a lo largo de T × up REAL (con el giro ya atenuado por la apertura: coplanar también en las
    // rampas) más la cizalla a lo largo de T que la alinea con el eje de la hélice
    for (let i = 0; i <= N; i++) {
      const T = V(Tn, i); const d = wallFrame(s, roll[i], i / N, 0, WF).dir
      row.crossVectors(d, T).normalize() // T × up, con up = -d
      // traslación pura a lo largo de B (con su parte a lo largo de T): los carriles son copias desplazadas del eje y no se
      // pellizcan en las curvas cerradas; se escala para que la separación perpendicular al avance sea FILA_GAP
      // (hélices, sesión 7: SIN cizalla. La fila va perpendicular al avance dentro del plano de la calzada: los carriles
      // son paralelos sobre la misma superficie, coplanares de verdad. Con la cizalla, donde `fit` recorta B, quedaban
      // escalonados hasta 16 u; tramo:libre lateral 3 878 -> 94 en la semilla 369. SHEAR=1 la repone para diagnóstico.)
      const bt = B[i].dot(T); if (!heliK || globalThis.process?.env?.SHEAR) row.addScaledVector(T, (bt / Math.sqrt(1 - bt * bt)) * env[i])
      rad[i] = ((nl - 1) / 2) * gapF * env[i]
      for (let j = 0; j < nl; j++) {
        const id = lanes[j].id; const dst = P[id] || (P[id] = new Float32Array((N + 1) * 3)); const off = (j - (nl - 1) / 2) * gapF * env[i]
        dst[i * 3] = C[i * 3] + row.x * off; dst[i * 3 + 1] = C[i * 3 + 1] + row.y * off; dst[i * 3 + 2] = C[i * 3 + 2] + row.z * off
      }
    }
  } else {
    // fila paralela: carriles lado a lado a lo largo de la lateral de la calzada (T × up del suelo, ángulo 0), todos con
    // la misma normal; la apertura (env) escala el hueco de 0 (una sola calzada en las puntas) a ROW_GAP.
    const gap = rowGap(nl); const half = ((nl - 1) / 2) * gap; const WF = { soloDir: true }; const row = new THREE.Vector3(); const T = new THREE.Vector3()
    for (let i = 0; i <= N; i++) {
      rad[i] = half * env[i]
      T.set(Tn[i * 3], Tn[i * 3 + 1], Tn[i * 3 + 2]); row.crossVectors(wallFrame(s, NO_ROW_BANK ? 0 : laneAngle(s, lanes[0].id, i / N), i / N, 0, WF).dir, T).normalize() // lateral CON el peralte común: los carriles quedan coplanares también donde el eje gira (eje ondulado); sin él se escalonaban (tramo:libre lateral)
      for (let j = 0; j < nl; j++) {
        const id = lanes[j].id; const dst = P[id] || (P[id] = new Float32Array((N + 1) * 3)); const off = (j - (nl - 1) / 2) * gap * env[i]
        dst[i * 3] = C[i * 3] + row.x * off; dst[i * 3 + 1] = C[i * 3 + 1] + row.y * off; dst[i * 3 + 2] = C[i * 3 + 2] + row.z * off
      }
    }
  }
  const [da, db] = braidDelay(s); const [qa, qb] = braidRamps(s)
  s._braid = { N, P, env, rad, fila, row: !fila, ang, roll, full: [Math.min(0.45, (da + qa) / s.length), Math.max(0.55, 1 - (db + qb) / s.length)], len: [], curves: [] }
}

function buildLanes(way) {
  const rng = mulberry32(90000 + way.idx * 131)
  const laneCount = 3 + Math.floor(rng() * 3)
  const theme = way.theme.id
  const mechs = Object.keys(THEME_MECHS[theme])
  const width = LANE_W
  const extra = THEME_CAMBIOS[theme] || {}
  const mk = (s, u, from, to, kind, carril) => {
    const M = MECHANISMS[kind]; const sk = s.speedK ?? 1; const via = CAMBIOS[kind]
    const duration = +((M.dur / Math.sqrt(sk)) * (s.drag > 2 ? 1.25 : 1)).toFixed(2)
    const span = via === 'portal' ? 0 : (duration * (14 * TK * sk + (s.boost || 0) * 0.4)) / s.length
    const uLand = +Math.min(0.96, u + Math.max(via === 'portal' ? 0.05 : 0.08, span)).toFixed(4)
    return {
      u: +u.toFixed(4), uLand, uEnd: uLand, from, to, carril, kind, via, apex: +((kind === 'botado' ? 5.5 : 3.5) + Math.abs(to - from) * 0.6).toFixed(2) * TK,
      name: THEME_MECHS[theme][kind] || M.name, emoji: M.emoji, style: via, duration,
      risk: M.risk, fail: M.fail, reward: { ...M.reward }, boost: M.boost,
    }
  }
  const fA = {}; const fB = {}
  // kind por geometría (desnivel vertical y distancia entre caminos en u) y por tema; `pref`: el del obstáculo si encaja
  const pickKind = (s, from, to, u, pref) => {
    const a = laneFrame(s, from, u, fA).pos; const b = laneFrame(s, to, u, fB).pos
    const dy = b.y - a.y; const dist = a.distanceTo(b)
    let opts
    if (dy < -0.45 * dist) opts = ['caida', 'caida', 'salto', ...(extra.abajo || [])]
    else if (dy > 0.45 * dist) opts = ['elevador', 'elevador', 'rampa', ...(extra.arriba || [])]
    else if (dist > 1.3 * ROW_GAP) opts = ['portal'] // vecinos del anillo o de la fila: salto; más lejos: portal
    else opts = ['salto', 'rampa', 'botado', 'laberinto', ...(extra.nivel || [])]
    return pref && opts.includes(pref) ? pref : opts[Math.floor(rng() * opts.length)]
  }
  way.segments.forEach((s) => {
    const ids = Array.from({ length: laneCount }, (_, id) => id)
    s.lanes = ids.map((id) => ({ id, roll: id === 0 ? 'plano' : ROLL_KINDS[1 + ((id - 1 + way.idx) % (ROLL_KINDS.length - 1))], angle: 0, offset: 0, width, name: LANE_NAMES[id] || `camino ${id + 1}` }))
    s._braid = null; buildBank(s) // peralte ANTES de la trenza (y sin trenza vieja: laneAngle da solo el peralte del eje)
    buildBraid(s)
    s.switches = []
    // tramo abierto de la trenza (los caminos separados): ahí van los eventos, uno por carril de cada camino
    const [fa, fb] = s._braid.full
    let a = fa + 0.02; let b = Math.min(fb - 0.02, 0.9)
    if (b - a < 0.15) { a = 0.2; b = 0.8 }
    const pref = CAMBIOS[s.kind] ? s.kind : CAMBIOS[s.event] ? s.event : null
    for (const id of ids) {
      const others = ids.filter((x) => x !== id); const shift = Math.floor(rng() * others.length)
      for (let c = 0; c < CARRILES; c++) {
        const u = a + ((c + 0.15 + rng() * 0.7) / CARRILES) * (b - a)
        const to = others[(c + shift) % others.length]
        s.switches.push(mk(s, u, id, to, pickKind(s, id, to, u, pref), (c * 2 + id) % CARRILES)) // carriles barajados entre caminos
      }
    }
    // Índice de eventos por camino origen para que cada tick consulte sólo los de ese camino, ordenados por posición.
    s.switchesByLane = new Map(ids.map((id) => [id, s.switches.filter((sw) => sw.from === id).sort((x, y) => x.u - y.u)]))
  })
  const srng = mulberry32(91000 + way.idx * 37)
  for (const s of way.segments) buildSurface(s, srng)
  for (const s of way.segments) for (const sw of s.switches) delete sw._arc
}

// ───────────────────────── caminos sinuosos (pieza SINUOSO) ─────────────────────────
// Pasada global tras colocar todos los caminos (ways) y antes de la relajación. En el tramo abierto de cada tramo en fila
// paralela, cada camino deja la fila y toma un recorrido propio: una hélice ancha alrededor del eje (radio SIN_R, todos
// los caminos del tramo giran con el mismo paso y repartidos en ángulo: quedan a ~1.2-1.9 radios unos de otros) más un
// tirabuzón corto propio (SIN_WA, SIN_WL) que mantiene curvatura en los tres ejes en todo el recorrido. La normal de la
// calzada mira al eje del tramo (la ballita rueda por dentro de un tubo imaginario): la «abajo» da la vuelta completa con
// cada vuelta de la hélice y se mece con el tirabuzón. Pendientes acotadas (SIN_SLOPE) para que la cinta no se pliegue.
// Choques: cada vértice se comprueba contra una rejilla con TODAS las cintas del mundo (posiciones originales de las que
// aún no se han movido y finales de las ya movidas), los nodos y la cáscara radial; donde choca, el desvío se reduce con
// rampas largas (SIN_BLEND) hasta volver, como mucho, a la fila original, que el reparto ya garantizó libre.
export const SINUOSO = { off: !!globalThis.process?.env?.NO_SINUOSO }
const SIN_R = +(globalThis.process?.env?.SIN_R ?? 240) // (u) radio de la hélice ancha
const SIN_SLOPE = 0.4 // pendiente máxima (desvío lateral por u de avance) de la hélice ancha
const SIN_WA = 24 // (u) radio del tirabuzón corto
const SIN_WL = 330 // (u) paso del tirabuzón corto: pendiente 2π·24/330 = 0.46, radio de curvatura ~115 u
const SIN_CLEAR = 6 * TK + 2 * RIBBON_HALF + 0.75 + 1.5 * TK // (u) centro a centro: gálibo + cintas + quilla + margen = 47.7
const SIN_LAT = 2 * RIBBON_HALF + 0.2 // (u) hermanos con la normal de la fila: suma de semianchos de las dos cintas (+ margen) por la lateral
const SIN_ALTO = 0.75 + 0.25 // (u) ... y canto de la cinta (quilla + margen) por la normal
const SIN_AIRE = 2 * RIBBON_HALF + 0.25 // (u) aire exigido entre bordes (AIRE_LAT + margen); la fila (ROW_GAP) lo cumple
const SIN_PRISMA = LANE_W / 2 + RIBBON_CURB + RIBBON_HALF + 2.5 // (u) semiancho del prisma de gálibo (calzada + cinta ajena + margen)
const SIN_GALIBO = 6 * TK + 0.75 + 4 // (u) alto del prisma (gálibo + quilla + margen)
const SIN_ROLLD = SIN_CLEAR + 4 // (u) con un hermano más cerca que esto, el camino conserva la normal de la fila
const SIN_ALISA = +(globalThis.process?.env?.SIN_ALISA ?? 6) // pasadas de alisado (laplaciano, 0.5) del camino ya desviado
const SIN_BLEND = 210 // (u) semilargo de la rampa con que se reduce el desvío junto a un choque
const SIN_MIN = 260 // (u) tramo abierto mínimo para desviar
const SIN_ROLL = 0.035 // (rad/u) ritmo máximo del giro de la normal (9.4° por muestra de 4.7 u)
const SIN_FLY = 120 // (u/s) velocidad de vuelo de un evento entre caminos lejanos
function* sinuarCaminosGen(world) {
  if (SINUOSO.off) return
  const tt = performance.now(); const TT = world.sinuosoT = { rejilla: 0, marco: 0, intenta: 0, giro: 0, eventos: 0 }; let tq = tt; const lap = (k) => { const n = performance.now(); TT[k] += n - tq; tq = n }
  const st = world.sinuoso = { caminos: 0, completos: 0, reducidos: 0, nulos: 0, reintentos: 0, revertidos: 0 }
  const segs = world.ways.flatMap((w) => w.segments.filter((s) => !s.air && s.lanes && s._braid)); const wayOf = new Map(); for (const w of world.ways) for (const s of w.segments) wayOf.set(s, w)
  // rejilla de obstáculos (clave entera < 2^30): [x, y, z, tramo, camino, vértice] por punto; fijos = posiciones originales
  const CELL = SIN_CLEAR; const key = (x, y, z) => ((Math.floor(x / CELL) + 512) * 1024 + (Math.floor(y / CELL) + 512)) * 1024 + (Math.floor(z / CELL) + 512)
  const OX = []; const OY = []; const OZ = []; const OS = []; const OL = []; const OI = []; const OD = [] // OD: 1 = posición final (ya movida)
  const grid = new Map(); let rLo = Infinity; let rHi = 0
  const add = (x, y, z, sg, ln, i, dyn) => { const k = key(x, y, z); let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(OX.length); OX.push(x); OY.push(y); OZ.push(z); OS.push(sg); OL.push(ln); OI.push(i); OD.push(dyn) }
  segs.forEach((s, sg) => {
    const br = s._braid
    for (const l of s.lanes) { const P = br.P[l.id]; for (let i = 0; i <= br.N; i += 2) { const x = P[i * 3]; const y = P[i * 3 + 1]; const z = P[i * 3 + 2]; add(x, y, z, sg, l.id, i, 0); const r = Math.hypot(x, y, z); if (r < rLo) rLo = r; if (r > rHi) rHi = r } }
  })
  const tmp = new THREE.Vector3(); let airN = -1
  for (const w of world.ways) for (const s of w.segments) if (s.air || !s.lanes) { const n = Math.max(2, Math.ceil(s.length / 14)); airN--; for (let i = 0; i <= n; i++) { s.curve.getPoint(i / n, tmp); add(tmp.x, tmp.y, tmp.z, airN, 0, i, 1) } }
  rHi += 100
  lap('rejilla')
  const movido = new Set() // tramo * 8 + camino ya procesado: sus puntos fijos dejan de contar (cuentan los finales)
  const nodes = world.nodes.map((n) => [n.pos.x, n.pos.y, n.pos.z, (NODE_R + 150) ** 2])
  // ¿choca el punto (x, y, z) del camino `ln` del tramo `sg`? `near`: distancia mínima exigida a sus hermanos ya movidos
  const choca = (x, y, z, sg) => {
    const r2 = x * x + y * y + z * z; if (r2 < rLo * rLo || r2 > rHi * rHi) return true
    for (const n of nodes) if ((x - n[0]) ** 2 + (y - n[1]) ** 2 + (z - n[2]) ** 2 < n[3]) return true
    const C2 = SIN_CLEAR * SIN_CLEAR; const x0 = Math.floor((x - SIN_CLEAR) / CELL) + 512; const x1 = Math.floor((x + SIN_CLEAR) / CELL) + 512; const y0 = Math.floor((y - SIN_CLEAR) / CELL) + 512; const y1 = Math.floor((y + SIN_CLEAR) / CELL) + 512; const z0 = Math.floor((z - SIN_CLEAR) / CELL) + 512; const z1 = Math.floor((z + SIN_CLEAR) / CELL) + 512
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) {
      const b = grid.get((cx * 1024 + cy) * 1024 + cz); if (!b) continue
      for (let q = 0; q < b.length; q++) {
        const j = b[q]; const d2 = (x - OX[j]) ** 2 + (y - OY[j]) ** 2 + (z - OZ[j]) ** 2
        if (d2 >= C2) continue
        if (OS[j] === sg) continue // hermanos: aparte, en el marco común de la fila (`hermano`)
        if (!OD[j] && movido.has(OS[j] * 8 + OL[j])) continue
        return true
      }
    }
    return false
  }
  // ¿hay alguna cinta ajena (ni el camino la ni el lb del tramo sg) a menos de r del punto? (misma rejilla; para los eventos)
  const cerca = (x, y, z, r, sg, la, lb) => {
    const x0 = Math.floor((x - r) / CELL) + 512; const x1 = Math.floor((x + r) / CELL) + 512; const y0 = Math.floor((y - r) / CELL) + 512; const y1 = Math.floor((y + r) / CELL) + 512; const z0 = Math.floor((z - r) / CELL) + 512; const z1 = Math.floor((z + r) / CELL) + 512; const r2 = r * r
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) {
      const b = grid.get((cx * 1024 + cy) * 1024 + cz); if (!b) continue
      for (let q = 0; q < b.length; q++) {
        const j = b[q]; if ((x - OX[j]) ** 2 + (y - OY[j]) ** 2 + (z - OZ[j]) ** 2 >= r2) continue
        if (OS[j] === sg && (OL[j] === la || OL[j] === lb)) continue
        if (!OD[j] && movido.has(OS[j] * 8 + OL[j])) continue
        return true
      }
    }
    return false
  }
  const WF = {}; const T = new THREE.Vector3(); const s0 = new THREE.Vector3(); const v1 = new THREE.Vector3(); const v2 = new THREE.Vector3()
  const paso = (s, sg) => {
    const br = s._braid; if (!br.row) return
    const N = br.N; const L = s.length; const step = L / N; const nl = s.lanes.length; tq = performance.now()
    const [da, db] = braidDelay(s); const [qa, qb] = braidRamps(s); const a0 = da + qa; const b0 = L - db - qb; const Lu = b0 - a0
    if (Lu < SIN_MIN) return
    const rng = mulberry32(77000 + wayOf.get(s).idx * 977 + wayOf.get(s).segments.indexOf(s) * 131)
    const rw = clamp(Lu * 0.3, 110, 540); const R = Math.min(SIN_R, 0.45 * rw)
    const mir = rng() < 0.5 ? -1 : 1; const pref = rng() < 0.5 ? -1 : 1
    // marco del eje SIN torsión (transporte paralelo: el de wallFrame gira alrededor del avance y, a 200 u del eje, plegaba
    // la cinta), marco COMÚN de la fila (U0: normal con el peralte; RW: lateral) y ángulo de la fila en el marco del eje (FI)
    const C = new Float32Array((N + 1) * 3); const D0 = new Float32Array((N + 1) * 3); const S0 = new Float32Array((N + 1) * 3); const Tn = new Float32Array((N + 1) * 3); const AW = new Float32Array(N + 1); const ref = new THREE.Vector3()
    const U0 = new Float32Array((N + 1) * 3); const RW = new Float32Array((N + 1) * 3); const FI = new Float32Array(N + 1); const l0 = s.lanes[0].id; br.sroll = null
    for (let i = 0; i <= N; i++) {
      const f = wallFrame(s, 0, i / N, 0, WF); T.copy(f.tangent)
      if (i) ref.addScaledVector(T, -ref.dot(T)); else ref.copy(f.dir)
      if (ref.lengthSq() < 1e-8) ref.copy(f.dir)
      ref.normalize(); s0.crossVectors(T, ref).normalize()
      f.axis.toArray(C, i * 3); ref.toArray(D0, i * 3); s0.toArray(S0, i * 3); T.toArray(Tn, i * 3)
      const cs = f.dir.dot(ref); const sn = T.dot(v1.crossVectors(f.dir, ref)); let a = Math.atan2(sn, cs); if (i) { let d = (a - AW[i - 1]) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; a = AW[i - 1] + d }
      AW[i] = a // ángulo (convención de wallFrame) del marco transportado respecto del marco del eje
      v1.crossVectors(f.dir, T).normalize(); let fi = Math.atan2(v1.dot(s0), v1.dot(ref)); if (i) { let d = (fi - FI[i - 1]) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; fi = FI[i - 1] + d }
      FI[i] = fi // dirección de la fila (del primer camino al último) en el marco transportado
      v2.copy(f.dir).applyAxisAngle(T, laneAngle(s, l0, i / N)) // normal común de la fila (peralte incluido; aún sin giro propio)
      v1.crossVectors(v2, T).normalize(); v1.toArray(RW, i * 3); v2.negate().toArray(U0, i * 3)
    }
    lap('marco')
    const w2 = Math.max(2, Math.round(28 / step)); const rho = new Float32Array(N + 1)
    for (let i = 0; i <= N; i++) {
      const p = Math.max(0, i - w2) * 3; const q = Math.min(N, i + w2) * 3
      const an = Math.acos(clamp(Tn[p] * Tn[q] + Tn[p + 1] * Tn[q + 1] + Tn[p + 2] * Tn[q + 2], -1, 1)); rho[i] = an > 1e-4 ? ((q - p) / 3 * step) / an : 1e6
    }
    const w = Math.max(3, Math.ceil(SIN_BLEND / step)); const h = Math.max(2, Math.round(w / 3))
    const lo = new Float32Array(N + 1); const pre = new Float64Array(N + 2)
    const suave = (a, out) => { // mínimo extendido y luego media móvil: baja antes del choque y nunca sube de golpe
      for (let i = 0; i <= N; i++) { let m = 1; const j1 = Math.min(N, i + 2 * h); for (let j = Math.max(0, i - 2 * h); j <= j1; j++) if (a[j] < m) m = a[j]; lo[i] = m } // mínimo en ±2h: las dos medias de ±h quedan por debajo del dato
      for (let i = 0; i <= N; i++) pre[i + 1] = pre[i] + lo[i]
      for (let i = 0; i <= N; i++) { const p = Math.max(0, i - h); const q = Math.min(N, i + h); out[i] = (pre[q + 1] - pre[p]) / (q - p + 1) }
      return out
    }
    // estaciones del tramo abierto (peso base > 0) y de los centros de las rampas de entrada y salida
    const xA = a0 + rw / 2; const xB = b0 - rw / 2; const iA = clamp(Math.round(xA / step), 0, N); const iB = clamp(Math.round(xB / step), 0, N)
    const i0 = Math.max(0, Math.ceil(a0 / step)); const i1 = Math.min(N, Math.floor(b0 / step))
    const C2 = SIN_CLEAR * SIN_CLEAR; const ks2 = []; const LEJ2 = (SIN_ROLLD + 7 * step * 2) ** 2
    // Hermanos (caminos del mismo tramo ya colocados en este intento), en el MARCO COMÚN de la fila en la estación i: a
    // menos de SIN_CLEAR los dos conservan la normal de la fila (el giro propio se anula ahí, ver `giro`), así que basta
    // la cruz «caja lateral ∪ prisma de gálibo» medida por la lateral (RW) y la normal (U0) comunes.
    const hermano = (i, x, y, z, hechos, ki) => {
      const q = i * 3; const j0 = Math.max(i0, i - 5); const j1 = Math.min(i1, i + 5)
      for (let b = 0; b < hechos.length; b++) {
        const Q = hechos[b]; const kb = ks2[b]
        if ((Q[q] - x) ** 2 + (Q[q + 1] - y) ** 2 + (Q[q + 2] - z) ** 2 > LEJ2) continue // lejos en la misma estación: tampoco cabe a ±5
        for (let j = j0; j <= j1; j++) {
          if (ki < 0.02 && kb[j] < 0.02) continue // los dos en su sitio de la fila: el reparto ya la dio por buena
          const dx = Q[j * 3] - x; const dy = Q[j * 3 + 1] - y; const dz = Q[j * 3 + 2] - z
          if (dx * dx + dy * dy + dz * dz >= C2) continue
          if (Math.abs(dx * Tn[q] + dy * Tn[q + 1] + dz * Tn[q + 2]) > 0.8 * step + 1.5) continue // solo lo que va a la par (como el medidor)
          const lat = Math.abs(dx * RW[q] + dy * RW[q + 1] + dz * RW[q + 2]); const alto = Math.abs(dx * U0[q] + dy * U0[q + 1] + dz * U0[q + 2])
          if (lat < SIN_PRISMA && alto < SIN_GALIBO) return true
          const gx = Math.max(0, lat - SIN_LAT); const gy = Math.max(0, alto - SIN_ALTO); if (gx * gx + gy * gy < SIN_AIRE * SIN_AIRE) return true // aire entre bordes (la fila con peralte queda escalonada: cuenta la diagonal)
        }
      }
      return false
    }
    // un intento con radio Rr: caminos colocados { id, Q (posiciones), k, base, th, ph, nu } o null si dos hermanos no caben
    const intenta = (Rr) => {
      // giro de la hélice entre los centros de las rampas: en los dos el reparto de ángulos conserva el ORDEN de la fila
      // (zigzag: ángulos ±α_j con cos α_j creciente con j), así al pasar de la fila a la hélice ningún camino cruza a otro
      const omMax = Math.min(SIN_SLOPE / (1.2 * Rr), TAU / 500); const dfi = FI[iB] - FI[iA]; const Dx = Math.max(1, xB - xA); let om = null
      for (let m = -3; m <= 3; m++) { const o = (dfi + TAU * m) / Dx; if (Math.abs(o) <= omMax && (om == null || Math.abs(o) > Math.abs(om) + 1e-9 || (Math.abs(Math.abs(o) - Math.abs(om)) <= 1e-9 && o * pref > 0))) om = o }
      if (om == null) { for (let m = -1; m <= 1; m++) { const o = (dfi + TAU * m) / Dx; if (om == null || Math.abs(o) < Math.abs(om)) om = o }; Rr = Math.max(0.55 * Rr, SIN_SLOPE / (1.2 * Math.abs(om))); om = clamp(om, -SIN_SLOPE / (1.2 * Rr), SIN_SLOPE / (1.2 * Rr)) }
      const hechos = []; const res = []; ks2.length = 0
      for (let j = 0; j < nl; j++) {
        const id = s.lanes[j].id; const P = br.P[id]
        const Rj = Rr * (0.8 + 0.45 * rng()); const aj = Math.min(SIN_WA * (0.8 + 0.4 * rng()), 0.3 * rw)
        const nu = (rng() < 0.5 ? -1 : 1) * TAU / (SIN_WL * (0.8 + 0.5 * rng())); const ph = rng() * TAU
        const thj = FI[iA] + mir * (j & 1 ? -1 : 1) * Math.PI * (1 - (j + 0.5) / nl)
        // objetivo (posición sobre la hélice) y peso base (rampa de entrada/salida y tope por curvatura)
        const O = new Float32Array((N + 1) * 3); const base = new Float32Array(N + 1); const th = new Float32Array(N + 1); const Q = new Float32Array(P)
        for (let i = 0; i <= N; i++) {
          const x = i * step; const t = thj + om * (x - xA); const ps = ph + nu * x; th[i] = t
          const c = Rj * Math.cos(t) + aj * Math.cos(ps); const sn = Rj * Math.sin(t) + aj * Math.sin(ps); const q = i * 3
          O[q] = C[q] + D0[q] * c + S0[q] * sn - P[q]; O[q + 1] = C[q + 1] + D0[q + 1] * c + S0[q + 1] * sn - P[q + 1]; O[q + 2] = C[q + 2] + D0[q + 2] * c + S0[q + 2] * sn - P[q + 2]
          base[i] = smooth01((x - a0) / rw) * smooth01((b0 - x) / rw)
        }
        const cap = new Float32Array(N + 1); for (let i = 0; i <= N; i++) cap[i] = Math.min(1, (0.6 * rho[i]) / (Rj + aj))
        const ks = suave(cap, new Float32Array(N + 1)); const k = new Float32Array(N + 1); for (let i = 0; i <= N; i++) k[i] = base[i] * ks[i]
        let ok = false; let red = false
        for (let it = 0; it < 7 && !ok; it++) {
          ok = true
          for (let i = i0; i <= i1; i++) {
            const ki = k[i]; if (ki < 0.02 && !hechos.length) continue
            const q = i * 3; const x = P[q] + O[q] * ki; const y = P[q + 1] + O[q + 1] * ki; const z = P[q + 2] + O[q + 2] * ki
            if (hermano(i, x, y, z, hechos, ki) || (ki >= 0.02 && !(i & 1) && choca(x, y, z, sg))) {
              if (ki < 0.02) return null // en su sitio de la fila y aun así pegado a un hermano ya desviado: el intento no vale
              ok = false; red = true; cap[i] = it < 4 ? ks[i] * 0.5 : 0; if (i < N && cap[i + 1] > cap[i]) cap[i + 1] = cap[i]; if (i && cap[i - 1] > cap[i]) cap[i - 1] = cap[i]
            }
          }
          if (!ok) { suave(cap, ks); for (let i = 0; i <= N; i++) k[i] = base[i] * ks[i] }
        }
        if (!ok) { // sin desvío: vuelve a la fila; vale solo si ningún hermano ya desviado pasa por ahí
          k.fill(0)
          for (let i = i0; i <= i1; i++) if (hermano(i, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], hechos, 0)) return null
        }
        for (let i = 0; i <= N; i++) { const q = i * 3; Q[q] += O[q] * k[i]; Q[q + 1] += O[q + 1] * k[i]; Q[q + 2] += O[q + 2] * k[i] }
        // alisado: un quiebro pequeño del eje, a Rj del eje, se amplifica (Rj / paso) y plegaba la cinta hasta 55° en un vértice
        for (let it = 0; it < SIN_ALISA; it++) {
          let px = Q[i0 * 3]; let py = Q[i0 * 3 + 1]; let pz = Q[i0 * 3 + 2]
          for (let i = i0 + 1; i < i1; i++) {
            const q = i * 3; const wt = 0.5 * Math.min(1, k[i] * 8); const x = Q[q]; const y = Q[q + 1]; const z = Q[q + 2]
            Q[q] += wt * ((px + Q[q + 3]) / 2 - x); Q[q + 1] += wt * ((py + Q[q + 4]) / 2 - y); Q[q + 2] += wt * ((pz + Q[q + 5]) / 2 - z); px = x; py = y; pz = z
          }
        }
        hechos.push(Q); ks2.push(k); res.push({ id, Q, k, base, th, ph, nu, est: !ok ? 0 : red ? 1 : 2 })
      }
      return res
    }
    tq = performance.now(); let res = null
    for (const f of [1, 0.6, 0.35]) { res = intenta(R * f); if (res) break; st.reintentos++ }
    lap('intenta')
    if (!res) { st.caminos += nl; st.nulos += nl; st.revertidos++; return }
    // giro de la normal: la calzada mira al eje (dir = hacia fuera) y se mece con el tirabuzón. Se anula donde un hermano
    // queda a menos de SIN_CLEAR (ahí mandan la normal común y la cruz de `hermano`) y crece desde ahí a ritmo limitado.
    const lim = SIN_ROLL * step; br.sroll = []
    const giro = (L) => {
      const M = new Float32Array(N + 1).fill(1e6); M[0] = 0; M[N] = 0
      for (let i = i0; i <= i1; i++) {
        const q = i * 3; const x = L.Q[q]; const y = L.Q[q + 1]; const z = L.Q[q + 2]; const j0 = Math.max(i0, i - 7); const j1 = Math.min(i1, i + 7)
        cerca: for (const o of res) { if (o === L || (o.Q[q] - x) ** 2 + (o.Q[q + 1] - y) ** 2 + (o.Q[q + 2] - z) ** 2 > LEJ2) continue; for (let j = j0; j <= j1; j++) if ((o.Q[j * 3] - x) ** 2 + (o.Q[j * 3 + 1] - y) ** 2 + (o.Q[j * 3 + 2] - z) ** 2 < SIN_ROLLD * SIN_ROLLD) { M[i] = 0; break cerca } }
      }
      for (let i = 0; i <= N; i++) if (i < i0 || i > i1) M[i] = 0
      for (let i = 1; i <= N; i++) if (M[i] > M[i - 1] + lim) M[i] = M[i - 1] + lim
      for (let i = N - 1; i >= 0; i--) if (M[i] > M[i + 1] + lim) M[i] = M[i + 1] + lim
      const roll = new Float32Array(N + 1); const t0 = TAU * Math.round((L.th[iA] + AW[iA]) / TAU)
      for (let i = 0; i <= N; i++) { const k = L.k[i]; roll[i] = k > 0 ? clamp(Math.min(1, k / Math.max(0.05, L.base[i])) * smooth01(k * 3) * (L.th[i] + AW[i] - t0 + 0.45 * Math.sin(L.ph + L.nu * i * step)), -M[i], M[i]) : 0 }
      for (let i = 1; i <= N; i++) roll[i] = clamp(roll[i], roll[i - 1] - lim, roll[i - 1] + lim)
      for (let i = N - 1; i >= 0; i--) roll[i] = clamp(roll[i], roll[i + 1] - lim, roll[i + 1] + lim)
      return roll
    }
    const rolls = res.map(giro)
    res.forEach((L, j) => {
      st.caminos++; if (L.est === 2) st.completos++; else if (L.est === 1) st.reducidos++; else st.nulos++
      br.P[L.id].set(L.Q); br.sroll[L.id] = rolls[j]; movido.add(sg * 8 + L.id)
      for (let i = 0; i <= N; i += 2) add(L.Q[i * 3], L.Q[i * 3 + 1], L.Q[i * 3 + 2], sg, L.id, i, 1)
    })
    lap('giro'); const hecho = true
    if (hecho) { br.len = []; br.curves = []; br.sin = true }
  }
  // un tramo por paso: la versión asíncrona cede el hilo entre tramos (mismo orden, mismo resultado)
  for (let sg = 0; sg < segs.length; sg++) { paso(segs[sg], sg); yield 'sinuoso' }
  tq = performance.now(); ajustarEventos(world, segs, wayOf, cerca); lap('eventos'); TT.total = performance.now() - tt; for (const k in TT) TT[k] = Math.round(TT[k])
}
// Eventos de cambio de camino entre caminos lejanos: vía según distancia y desnivel, apex y duración proporcionales a
// la distancia y trayectoria comprobada contra todas las cintas (si atraviesa alguna, prueba la siguiente vía; el portal
// no vuela y siempre es válido).
const ARCO_KINDS = ['salto', 'tirolina', 'geiser', 'erupcion', 'rampa']
function ajustarEventos(world, segs, wayOf, cerca) {
  // la rejilla guarda un vértice de cada dos (~14 u): el radio cubre la flecha entre dos muestras
  const EV = Math.hypot(RIBBON_HALF + 3.2, 7.5); const out = {}; const fA = {}; const fB = {}; const fC = {}
  const libre = (s, sw, sg) => {
    for (let q = 0; q <= 24; q++) {
      const r = switchPath(s, sw, q / 24, out); if (sw.via === 'portal' && r.vis < 1) continue
      if (cerca(r.pos.x, r.pos.y, r.pos.z, EV, sg, sw.from, sw.to)) return false
    }
    return true
  }
  const st = world.sinuoso
  segs.forEach((s, sg) => {
    if (!s._braid.sin || !s.switches) return
    const theme = wayOf.get(s).theme.id; const rng = mulberry32(78000 + sg * 53); const mechs = THEME_MECHS[theme] || {}
    const arcos = ARCO_KINDS.filter((k) => mechs[k]); if (!arcos.length) arcos.push('salto')
    for (const sw of s.switches) {
      delete sw._arc
      const a = laneFrame(s, sw.from, sw.u, fA).pos; const b = laneFrame(s, sw.to, sw.uLand, fB).pos; const dy0 = laneFrame(s, sw.to, sw.u, fC).pos.y - a.y
      const dy = b.y - a.y; const dist = a.distanceTo(b); const base = sw.duration; const lejos = dist > 1.6 * ROW_GAP
      const pone = (via) => {
        const kind = via === 'arco' ? arcos[Math.floor(rng() * arcos.length)] : via; const M = MECHANISMS[kind]
        Object.assign(sw, { kind, via, style: via, name: mechs[kind] || M.name, emoji: M.emoji, risk: M.risk, fail: M.fail, reward: { ...M.reward }, boost: M.boost, lejos: lejos && via !== 'portal', dist: +dist.toFixed(1) })
        if (lejos) sw.apex = +((3.5 * TK + 0.22 * dist)).toFixed(2)
        sw.duration = via === 'portal' ? Math.min(base, M.dur) : lejos ? +clamp(dist / SIN_FLY, 0.9, 4.5).toFixed(2) : base
        delete sw._arc
      }
      // desnivel: el del vuelo (origen en u, destino en uLand) y el de los dos caminos a la misma altura del recorrido (u)
      const cae = dy < -0.45 * dist && dy0 < -1.5 * TK; const sube = dy > 0.45 * dist && dy0 > 1.5 * TK
      if (!lejos) { // vecinos: se conserva el evento salvo que la geometría nueva lo contradiga o su vuelo corte una cinta
        if ((sw.kind === 'caida' && !cae) || (sw.kind === 'elevador' && !sube)) pone('arco')
        if (sw.via !== 'portal' && !libre(s, sw, sg)) pone('portal')
        delete sw._arc; continue
      }
      const vias = cae ? ['caida', 'arco', 'portal'] : sube ? ['elevador', 'arco', 'portal'] : rng() < 0.3 ? ['portal'] : ['arco', 'portal']
      for (const via of vias) { pone(via); if (via === 'portal' || libre(s, sw, sg)) break }
      delete sw._arc
    }
    s.switchesByLane = new Map(s.lanes.map((l) => [l.id, s.switches.filter((sw) => sw.from === l.id).sort((x, y) => x.u - y.u)]))
  })
  if (st) st.eventos = segs.reduce((n, s) => n + (s._braid.sin ? s.switches.length : 0), 0)
}

const TERM_MIN_ANG = 0.58 // fallback de separación angular entre terminales si la distribución no admite 0.82

// Elecciones de la búsqueda de huecos ({theta, bowExtra, salt} por camino), calculadas aparte (worker/caché):
// con ellas buildWorld se salta la búsqueda cara y produce el mismo mundo.
const PICKS = new Map()
// shortcut: la caché de elecciones se invalida a mano; sube WORLD_GEN al cambiar cualquier cosa de la generación
export const WORLD_GEN = 10
// Si llegan elecciones distintas de las que usó un mundo ya preparado (p. ej. las del servidor en `hola`), ese
// preparado no vale: se descarta y buildWorld lo rehace con las nuevas.
export const setWorldPicks = (seed, picks) => {
  const antes = PICKS.get(seed)
  if (antes && antes !== picks && LISTOS.has(seed) && JSON.stringify(antes) !== JSON.stringify(picks)) LISTOS.delete(seed)
  PICKS.set(seed, picks)
}
// Si algún camino no encuentra hueco, se rehace el mundo con otra semilla de reparto (determinista).
const MAX_ATTEMPTS = 6
// Mundos ya construidos por buildWorldAsync (navegador): buildWorld(seed) entrega el preparado una sola vez, así la
// sim/remoto no lo rehacen en el hilo principal. Una segunda llamada construye uno nuevo como siempre.
const LISTOS = new Map()
// soloPicks: el worker solo necesita las elecciones; se salta el ajuste final (sinuoso y colisiones), que no las cambia.
export function buildWorld(seed = 369, onProgress = null, { soloPicks = false } = {}) {
  const listo = !onProgress && !soloPicks && LISTOS.get(seed)
  if (listo) { LISTOS.delete(seed); return listo }
  const g = buildWorldGen(seed, onProgress, soloPicks)
  let r = g.next(); while (!r.done) r = g.next()
  return r.value
}
// Misma construcción que buildWorld, cediendo el hilo cuando la porción supera `presupuesto` ms; `onEtapa(nombre)`
// informa del avance real. Deja el resultado preparado para el siguiente buildWorld(seed).
const cederHilo = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((ok) => setTimeout(ok, 0)))
export async function buildWorldAsync(seed = 369, { presupuesto = 12, ceder = cederHilo, onEtapa } = {}) {
  const g = buildWorldGen(seed, null, false)
  let t0 = performance.now(); let r = g.next()
  while (!r.done) {
    if (performance.now() - t0 > presupuesto) { onEtapa?.(r.value); await ceder(); t0 = performance.now() }
    r = g.next()
  }
  LISTOS.set(seed, r.value)
  return r.value
}
function* buildWorldGen(seed, onProgress, soloPicks) {
  const known = PICKS.get(seed)
  if (known) return yield* buildWorldAttempt(seed, onProgress, known[0]?.attempt ?? 0, soloPicks) // las elecciones guardan el intento con que se calcularon
  let world; const failLog = []
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    world = yield* buildWorldAttempt(seed, onProgress, attempt, soloPicks)
    if (world.failLog) failLog.push(...world.failLog.map((f) => ({ attempt, ...f })))
    if (!world.failed) break
  }
  world.failLog = failLog
  return world
}
function* buildWorldAttempt(seed, onProgress, attempt, soloPicks = false) {
  const rng = mulberry32(seed + attempt * 7919)
  const world = { attempt, failed: false,  nodes: [], destinos: [], circuits: [], ways: [], waysFrom: [], routes: [], segments: [], picks: [] }
  const known = PICKS.get(seed)
  const placeWay = (w, c, a, b, placed) => {
    const way = placeWayAt(w, c, a, b, placed, known?.[world.picks.length])
    world.picks.push(way.pick)
    onProgress?.(world.picks.length)
    return way
  }
  const dirs = sphereDirs(NODE_DEFS.length)
  NODE_DEFS.forEach((d, idx) => world.nodes.push({ idx, name: d.name, color: d.color, pos: dirs[idx].clone().multiplyScalar(SPHERE_R), radius: NODE_R }))
  for (const node of world.nodes) { buildCity(world, node, NODE_DEFS[node.idx], rng); yield 'planetas' }
  world.waysFrom = world.nodes.map(() => [])
  const placed = []
  for (let a = 0; a < world.nodes.length; a++) {
    for (let b = a + 1; b < world.nodes.length; b++) {
      const c = { idx: world.circuits.length, a, b, theme: THEMES[world.circuits.length % THEMES.length], ways: [] }
      world.circuits.push(c)
      const w0 = placeWay(world, c, a, b, placed); yield 'caminos'
      c.ways.push(w0, placeWay(world, c, b, a, placed)); yield 'caminos'
      c.mid = c.ways[0].junctions[1].pos.clone().lerp(c.ways[1].junctions[1].pos, 0.5)
      if (world.failed && !known && attempt < MAX_ATTEMPTS - 1) return world // se rehará con otro reparto: no gastar en el resto
    }
  }
  if (soloPicks) return world
  // carriles: repulsión de cintas visibles y luego el índice de colisión (world.colision)
  yield* sinuarCaminosGen(world)
  const cintas = relaxRibbons(world); yield 'colisiones'
  indexarColisiones(world, cintas)
  return world
}

// ───────────────────────── ciudad sobre la esfera ─────────────────────────
function buildCity(world, node, def, rng) {
  const dirs = []
  node.ports = []; node.portTo = []; node.terminals = []
  // Piscina de direcciones Fibonacci sobre toda la esfera para repartir terminales
  const M = 36; const rot0 = rng() * TAU; const pool = []
  for (let i = 0; i < M; i++) {
    const y = 1 - (2 * (i + 0.5)) / M; const r = Math.sqrt(1 - y * y); const a = i * Math.PI * (3 - Math.sqrt(5)) + rot0
    pool.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r))
  }
  const pickTerminal = (biasDir) => {
    for (const minAng of [0.82, TERM_MIN_ANG]) {
      const minDot = Math.cos(minAng)
      const cands = pool.filter((d) => dirs.every((u) => u.dot(d) < minDot))
      if (!cands.length) continue
      const weights = cands.map((d) => {
        const dot = d.dot(biasDir)
        return Math.pow(Math.max(0.05, (dot + 1) * 0.5), 3) * (dot > -0.25 ? 4 : 1)
      })
      const total = weights.reduce((s, w) => s + w, 0)
      let r = rng() * total
      for (let i = 0; i < cands.length; i++) {
        r -= weights[i]
        if (r <= 0) return dirs.push(cands[i].clone()) - 1
      }
      return dirs.push(cands[cands.length - 1].clone()) - 1
    }
    return dirs.push(biasDir.clone()) - 1
  }
  const pendingTerms = []
  for (const o of world.nodes) {
    if (o === node) continue
    // hacia el otro nodo siguiendo la superficie de la esfera grande (tangente) y un poco hacia fuera
    const up = node.pos.clone().normalize()
    const tan = o.pos.clone().normalize().addScaledVector(up, -o.pos.clone().normalize().dot(up)).normalize()
    const side = new THREE.Vector3().crossVectors(up, tan) // salida y llegada del mismo par abren a lados opuestos
    const base = tan.multiplyScalar(0.85).addScaledVector(up, 0.5)
    const dir = base.clone().normalize()
    const out = pickTerminal(base.clone().addScaledVector(side, 0.45).normalize())
    const inn = pickTerminal(base.clone().addScaledVector(side, -0.45).normalize())
    node.portTo[o.idx] = { to: o.idx, dir, in: inn, out, wayIn: null, wayOut: null }
    node.ports.push(node.portTo[o.idx])
    pendingTerms.push({ vert: out, kind: 'out', to: o.idx }, { vert: inn, kind: 'in', to: o.idx })
  }
  const nPort = dirs.length
  // resto de cruces: espiral de Fibonacci (reparto uniforme), sin pisar los terminales
  const N = 28; const rot = rng() * TAU
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N; const r = Math.sqrt(1 - y * y); const a = i * Math.PI * (3 - Math.sqrt(5)) + rot
    const d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
    if (dirs.every((q) => q.dot(d) < 0.94)) dirs.push(d)
  }
  node.verts = dirs.map((dir) => ({ dir, pos: node.pos.clone().addScaledVector(dir, NODE_R) }))
  node.terminals = pendingTerms.map((t) => ({
    vert: t.vert, kind: t.kind, way: null, to: t.to,
    dir: node.verts[t.vert].dir, pos: node.verts[t.vert].pos,
  }))

  node.roads = []
  const adj = dirs.map(() => [])
  const link = (a, b) => {
    if (a === b || adj[a].includes(b)) return
    adj[a].push(b); adj[b].push(a)
    const ang = dirs[a].angleTo(dirs[b]); const k = Math.max(2, Math.ceil(ang / 0.1)); const points = []
    for (let i = 0; i <= k; i++) points.push(slerpDir(dirs[a], dirs[b], i / k).multiplyScalar(NODE_R).add(node.pos))
    node.roads.push({ a, b, length: ang * NODE_R, points })
  }
  dirs.forEach((d, i) => dirs.map((q, j) => [d.dot(q), j]).filter((x) => x[1] !== i)
    .sort((x, y) => y[0] - x[0]).slice(0, 3).forEach(([, j]) => link(i, j)))
  // los 3 vecinos más cercanos pueden dejar islas: se cosen por el par más próximo
  for (;;) {
    const seen = new Set([0]); const q = [0]
    while (q.length) for (const j of adj[q.pop()]) if (!seen.has(j)) { seen.add(j); q.push(j) }
    if (seen.size === dirs.length) break
    let best = null
    for (const i of seen) dirs.forEach((d, j) => { if (!seen.has(j) && (!best || d.dot(dirs[i]) > best[0])) best = [d.dot(dirs[i]), i, j] })
    link(best[1], best[2])
  }
  // Floyd-Warshall: la red es diminuta y así elegir camino es una consulta
  const dist = dirs.map((_, i) => dirs.map((_, j) => (i === j ? 0 : Infinity)))
  node.hop = dirs.map(() => dirs.map((_, j) => j))
  for (const r of node.roads) dist[r.a][r.b] = dist[r.b][r.a] = r.length
  for (let k = 0; k < dirs.length; k++) for (let i = 0; i < dirs.length; i++) for (let j = 0; j < dirs.length; j++) {
    if (dist[i][k] + dist[k][j] < dist[i][j]) { dist[i][j] = dist[i][k] + dist[k][j]; node.hop[i][j] = node.hop[i][k] }
  }

  node.destinos = []
  const spots = shuffle(dirs.map((_, i) => i).slice(nPort), rng)
  const names = { puntos: [...DEST_NAMES.puntos], energia: [...DEST_NAMES.energia] }
  for (let j = 0; j < def.n; j++) {
    // al menos uno de cada tipo; el resto según el sesgo del nodo
    const kind = j === 0 ? 'puntos' : j === 1 ? 'energia' : rng() < def.bias ? 'puntos' : 'energia'
    const vert = spots[j]
    const d = {
      idx: world.destinos.length, node: node.idx, kind,
      name: names[kind].splice(Math.floor(rng() * names[kind].length), 1)[0],
      // puntos dan puntos y cuestan energía; energía al revés
      dp: kind === 'puntos' ? ri(rng, 10, 25) : -ri(rng, 4, 10),
      de: kind === 'energia' ? ri(rng, 14, 32) : -ri(rng, 5, 12),
      vert, dir: node.verts[vert].dir, pos: node.verts[vert].pos,
    }
    node.destinos.push(d); world.destinos.push(d)
  }
}

// ───────────────────────── formas de los obstáculos ─────────────────────────
// Cada forma devuelve los puntos de paso entre A y B. Ta/Tb: tangente pactada con el tramo vecino.
const basis = (A, B) => {
  const C = B.clone().sub(A); const L = C.length()
  const c = L < 1e-6 ? new THREE.Vector3(0, 0, 1) : C.clone().divideScalar(L)
  const u = new THREE.Vector3().crossVectors(c, Math.abs(c.y) > 0.95 ? X : Y).normalize()
  return { C, L, c, u, v: new THREE.Vector3().crossVectors(u, c) } // v apunta "arriba" respecto a la cuerda
}
// A + C*t + suma de (vector, escala)
const at = (A, C, t, ...offs) => {
  const p = A.clone().addScaledVector(C, t)
  for (let i = 0; i < offs.length; i += 2) p.addScaledVector(offs[i], offs[i + 1])
  return p
}
// Hélice alrededor de la cuerda A0->B con radio variable rad(t). Con `spin`, el giro avanza en
// proporción al radio: entra y sale abriéndose suave, sin tornillo de radio cero.
const coil = (A, B, turns, rad, A0 = A, ease = (t) => t, spin = false) => {
  const { u, v } = basis(A, B); const C = B.clone().sub(A0); const n = Math.ceil(turns * 16); const pts = []
  const cum = [0]
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + (spin ? rad((i - 0.5) / n) : 1))
  for (let i = 1; i < n; i++) {
    const t = i / n; const a = (cum[i] / cum[n]) * turns * TAU
    pts.push(at(A0, C, ease(t), u, Math.cos(a) * rad(t), v, Math.sin(a) * rad(t)))
  }
  return pts
}
const PITCH = FILA_W + 2 * RIBBON_HALF + 3 * TK // paso mínimo (u) entre vueltas de hélices y rizos: dos calzadas fundidas (fila de 5) con un ancho de cinta de aire entre bordes
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x) }
const bump = (t) => smooth01(Math.min(1, 2.2 * t, 2.2 * (1 - t))) // el radio nace y muere en la cuerda, sin quiebros
// Con `spin` el giro avanza en proporción al radio: en el centro (radio máximo) las vueltas van 1 / BUMP_MEAN veces más
// juntas que la media. Las vueltas se cuentan con ese factor para que el paso REAL nunca baje de PITCH; con una sola
// vuelta (mínimo) no hay vuelta vecina que pisar.
const BUMP_MEAN = (() => { let s = 0; for (let i = 0; i < 64; i++) s += bump((i + 0.5) / 64); return s / 64 })()

// ───────────────────────── piezas de pista (trazado tipo circuito) ─────────────────────────
// Plan de un obstáculo "de pista": lista de piezas [giro (rad, + a la izquierda), largo relativo];
// giro 0 = recta. Cada curva tiene radio constante con rampas de curvatura de entrada y salida
// (clotoide): nunca hay cambios de dirección cortos y alternados.
const PLANS = {
  rampa: [[0, 1.4], [0.45, 1.3], [0, 0.6], [-0.45, 1.3], [0, 1.4]], // curva y contracurva abiertas
  horquilla: [[0, 0.7], [0.9, 0.8], [0, 0.3], [-1.8, 1.5], [0, 0.3], [0.9, 0.8], [0, 0.7]], // vuelta cerrada
  turbina: [[0, 2.2], [0.5, 2.4], [0, 0.4], [-0.5, 2.4], [0, 2.2]], // recta larga y barrido rápido
  hielo_resbaloso: [[0, 3], [0.4, 2], [0, 1], [-0.4, 2], [0, 3]], // rectas largas y curva peraltada
  pantano: [[0, 0.6], [0.8, 1], [0, 0.5], [-1.6, 1.6], [0, 0.5], [0.8, 1], [0, 0.6]], // curvas lentas
  cascada: [[0, 1], [0.6, 3], [0, 0.6], [-0.6, 3], [0, 1]], // gran curva en bajada
}
const ROLE_TURN = { rapida: 0.7, lenta: 1.25, media: 1 } // rápida: curvas abiertas; lenta: cerradas
const ROLE_HILL = { rapida: 0.015, lenta: 0.05, media: 0.035 } // subidas/bajadas suaves (× cuerda)

// Puntos de paso de un obstáculo de pista entre A y B. El rumbo arranca en Ta y acaba en Tb; el
// trazado se escala para caer justo en B y se limita su desvío lateral (no invade otras rutas).
function trackPts(kind, A, B, Ta, Tb, opt) {
  const rng = opt.rng || Math.random
  const { L, c, u, v } = basis(A, B)
  const roll = (rng() - 0.5) * 0.7 // parte de la curva se vuelve subida/bajada
  const side = u.clone().multiplyScalar(Math.cos(roll)).addScaledVector(v, Math.sin(roll))
  const up = new THREE.Vector3().crossVectors(side, c)
  const kT = (ROLE_TURN[opt.role] ?? 1) * (0.85 + rng() * 0.3) * (rng() < 0.5 ? -1 : 1)
  const pieces = PLANS[kind].map(([turn, len]) => [turn * kT, len * (0.8 + rng() * 0.4)])
  const head = (T) => (T ? clamp(Math.atan2(T.dot(side), T.dot(c)), -1.2, 1.2) : 0)
  const psi0 = head(Ta); const psi1 = head(Tb)
  const S = pieces.reduce((s, p) => s + p[1], 0)
  const kappa = (s) => {
    let acc = 0
    for (const [turn, len] of pieces) {
      if (s < acc + len) { const x = (s - acc) / len; return turn ? (turn / (0.75 * len)) * Math.min(1, x / 0.25, (1 - x) / 0.25) : 0 }
      acc += len
    }
    return 0
  }
  const M = 240; const ds = S / M; const xs = new Float32Array(M + 1); const ys = new Float32Array(M + 1)
  const hill = (ROLE_HILL[opt.role] ?? 0.02) * L * (rng() < 0.5 ? -1 : 1)
  let scale = 1; let kx = 1
  for (let pass = 0; pass < 4; pass++) {
    let psiPlan = 0; let x = 0; let y = 0
    for (let i = 0; i <= M; i++) {
      xs[i] = x; ys[i] = y
      const psi = psiPlan * scale + psi0 + (psi1 - psi0) * smooth01(i / M)
      psiPlan += kappa((i + 0.5) * ds) * ds
      x += Math.cos(psi) * ds; y += Math.sin(psi) * ds
    }
    kx = L / Math.max(xs[M], 1e-3)
    let ymax = 0
    for (let i = 0; i <= M; i++) ymax = Math.max(ymax, Math.abs((ys[i] - ys[M] * smooth01(i / M)) * kx))
    const lim = 0.12 * L
    if (xs[M] > 0.35 * S && ymax <= lim) break
    scale *= Math.min(0.8, lim / Math.max(ymax, 1e-3))
  }
  // pendiente vertical de los extremos: la tangente 3D casa con Ta/Tb sin puntos de enlace; la
  // transición sólo ocupa el 18% de cada punta (no infla el tramo entero)
  const TAUE = 0.18; const G = (x) => (x < 1 ? x - (x * x) / 2 : 0.5) // curvatura de un solo signo en cada punta
  const slope = (T) => (T ? clamp(T.dot(up) / Math.max(0.2, Math.hypot(T.dot(c), T.dot(side))), -2, 2) : 0)
  const m0 = slope(Ta); const m1 = slope(Tb)
  const n = clamp(Math.round(L / (2.5 * TK)), 12, 120); const pts = []
  for (let j = 1; j < n; j++) {
    const i = Math.round((j / n) * M); const t = i / M; const along = xs[i] * kx; const tx = along / L
    const y = (ys[i] - ys[M] * smooth01(t)) * kx
    const z = hill * Math.sin(Math.PI * t) + L * TAUE * (m0 * G(tx / TAUE) - m1 * G((1 - tx) / TAUE) - (m0 * tx - m1 * (1 - tx)) / 2)
    pts.push(A.clone().addScaledVector(c, along).addScaledVector(side, y).addScaledVector(up, z))
  }
  return pts
}

// Puntos interiores de una Bézier cúbica de P0 (rumbo T0) a P1 (rumbo T1): una sola curva amplia.
function bezierPts(P0, T0, P1, T1, kf = 0.42) {
  const d = P0.distanceTo(P1); const k = d * kf; const n = clamp(Math.round(d / (2.5 * TK)), 4, 80); const pts = []
  const c1 = at(P0, T0, k); const c2 = at(P1, T1, -k)
  for (let i = 1; i < n; i++) {
    const t = i / n; const s = 1 - t
    pts.push(P0.clone().multiplyScalar(s * s * s).addScaledVector(c1, 3 * s * s * t).addScaledVector(c2, 3 * s * t * t).addScaledVector(P1, t * t * t))
  }
  return pts
}

// Radio mínimo (u) de espiral y sacacorchos (GEO2): por debajo, los carriles de la fila (18.2 u entre vecinos) suben con
// pendientes muy distintas y dejan de leerse como una sola calzada (tramo:libre lateral)
// Barrido en 10 semillas (369-378), tramo:libre lateral / mundos fallidos: sin mínimo 1 514 / 0; 60 u -> 793 / 0;
// 75 u -> 482 / 1 (semilla 377: dos caminos distintos solapados 23 u); 88 u -> 138 / 1; 100 u -> 285 / 1 y rutas:libre con
// 9 pares. Se toma 60 u: el mayor radio con los 10 mundos válidos (un camino sin hueco es peor que carriles a 6.5 u).
const HELI_RMIN = +(globalThis.process?.env?.HELI_RMIN ?? 60)
// [radio, factor de vueltas]: al agrandar el radio se quitan vueltas en la misma proporción (misma longitud de cinta y
// mismos triángulos; sin esto la cinta del mundo crecía un 8.8 %) y las vueltas quedan más abiertas
const heliR = (r0) => (r0 >= HELI_RMIN ? [r0, 1] : [HELI_RMIN, r0 / HELI_RMIN])
const SHAPES = {
  // las vueltas guardan un paso mínimo (PITCH): entre dos vueltas caben los carriles de la trenza
  espiral: (A, B, P) => { const [R, k] = heliR(3.2 * WS * AK * P.coil); return coil(A, B, Math.max(1, k * Math.min(2 + P.turns, Math.max(1, (A.distanceTo(B) * BUMP_MEAN) / PITCH))), (t) => R * bump(t), A, undefined, true) },
  sacacorchos: (A, B, P) => { const [R, k] = heliR((P.radius * 1.85 + 4.7 * TK) * AK); return coil(A, B, Math.max(1, k * Math.min(3 + P.turns, Math.max(1, (A.distanceTo(B) * BUMP_MEAN) / PITCH))), (t) => R * bump(t), A, undefined, true) },
  // remolino que se cierra: empieza en el borde del cono (A) y acaba en su vértice (B)
  embudo: (A, B, P) => { const R = 4.0 * WS * AK * P.coil; return coil(A, B, Math.min(3, Math.max(1, A.distanceTo(B) / (2 * PITCH))), (t) => R * (1 - t), at(A, basis(A, B).u, -R), (t) => 0.5 * t + 0.5 * t * t) },
  // tiro horizontal: parábola de caída libre
  caida: (A, B) => { const { C } = basis(A, B); return [1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(A.x + C.x * (i / 8), A.y + C.y * (i / 8) ** 2, A.z + C.z * (i / 8))) },
  // un salto largo (un solo arco: sin botes alternados)
  trampolin: (A, B) => { const { C, L } = basis(A, B); const h = 2.5 * WS + L * 0.15; return Array.from({ length: 11 }, (_, i) => at(A, C, (i + 1) / 12, Y, h * Math.sin(((i + 1) / 12) * Math.PI))) },
  canon: (A, B) => { const { C, L } = basis(A, B); return Array.from({ length: 9 }, (_, i) => at(A, C, (i + 1) / 10, Y, L * 1.0 * ((i + 1) / 10) * (1 - (i + 1) / 10))) },
  portal: (A, B) => {
    const { C, v } = basis(A, B)
    return [at(A, C, 0.35, v, 0.9 * WS), at(A, C, 0.65, v, 0.9 * WS)]
  },
  geiser: (A, B) => {
    const { C, L } = basis(A, B); const h = Math.min(9.5 * WS, 3.8 * WS + L * 0.22)
    return Array.from({ length: 9 }, (_, i) => { const t = (i + 1) / 10; return at(A, C, Math.pow(t, 1.15), Y, h * Math.sin(Math.PI * Math.pow(t, 0.8))) })
  },
  erupcion: (A, B) => {
    const { C, L, u } = basis(A, B); const h = Math.min(11 * WS, 4.5 * WS + L * 0.26)
    return Array.from({ length: 9 }, (_, i) => { const t = (i + 1) / 10; return at(A, C, t, Y, h * 4 * t * (1 - t), u, Math.sin(t * Math.PI) * 1.4 * WS) })
  },
}
SHAPES.salida = SHAPES.llegada = () => []

export const OUT_GATES = ['arco_salida', 'parrilla_semaforo', 'tunel_rampa', 'lanzadera_aros', 'puente_banderas']
export const IN_GATES = ['meta_cuadros', 'embudo_llegada', 'portal_llegada', 'arco_meta', 'tunel_frenado']
const ownsStart = (k) => KINDS[k].air || k === 'embudo' // su arranque lo dicta la forma, no el vecino
export const GRID_LEN = 14 * TK // recta de parrilla de la salida, en unidades de mundo
// radio (desde el centro de un nodo) de la zona de puerto, donde los caminos que llegan a él se unen
export const PORT_ZONE = NODE_R + GRID_LEN + BRAID_OPEN + BRAID_PAD
export const FINISH_LEN = 10 * TK // recta final de meta de la llegada

// ───────────────────────── eje ondulado (ningún camino directo) ─────────────────────────
// Los trozos rectos del EJE de salidas, llegadas, horquillas y rizos se convierten en un tirabuzón suave (desvío lateral
// y en altura a la vez: curvatura casi constante 1 / OND_RC, sin puntos de inflexión rectos). Se hace sobre el eje, ANTES
// del reparto y de buildBraid: la búsqueda de huecos valida ya la curva ondulada y la fila/calzada fundida se construye
// sobre ella (ondular la calzada ya abierta escalonaba los carriles, ver REPORTE_SINUOSO). El peso es 0 en las puntas de
// unión (posición y rumbo intactos), en la parrilla/meta, donde el eje ya gira (radio < ~150 u: no se pliega) y, en
// salidas/llegadas, donde empieza la hélice ancha de sinuarCaminos (que limita su desvío por el radio del eje).
export const ONDULA = { off: !!globalThis.process?.env?.NO_ONDULA }
const OND_L = +(globalThis.process?.env?.OND_L ?? 160) // (u) paso del tirabuzón del eje
const OND_RC = +(globalThis.process?.env?.OND_RC ?? 120) // (u) radio de curvatura que aporta (amplitud = paso² / (4π²·radio) = 5.4 u; con paso 220 (10.2 u) el reparto necesitaba 18 intentos en 10 semillas en vez de 13)
const OND_PUERTO = +(globalThis.process?.env?.OND_PUERTO ?? 1.6) // factor del radio en salidas/llegadas (con 1: semilla 2 a 0.30 u de las dos calzadas entre llegadas vecinas y tramo:libre lateral 204 en la semilla 1)
const OND_KINDS = new Set(['horquilla', 'rizo', 'salida', 'llegada'])
const OND_STEP = 12 // (u) paso del remuestreo del eje
function ondula(curve, kind) {
  if (ONDULA.off || !OND_KINDS.has(kind)) return curve
  const src = curve.points; let Lc = 0; for (let i = 1; i < src.length; i++) Lc += src[i].distanceTo(src[i - 1])
  const M = Math.max(src.length - 1, Math.ceil(Lc / OND_STEP)); const pts = new Array(M + 1); const s = new Float32Array(M + 1)
  for (let i = 0; i <= M; i++) { pts[i] = curve.getPoint(i / M); if (i) s[i] = s[i - 1] + pts[i].distanceTo(pts[i - 1]) }
  const L = s[M]
  // zona ondulada [z0, z1] con rampas r0 y r1
  let z0 = 0; let z1 = L; let r0 = 40; let r1 = 40; let rc = OND_RC
  if (kind === 'salida' || kind === 'llegada') {
    const a0 = NODE_OPEN + Math.max(4 * TK, Math.min(BRAID_RAMP, (L - GRID_LEN - 2 * TK - BRAID_OPEN) * 0.3)); const Lu = L - a0 - HUB_OPEN - OPEN_RAMP
    z0 = (kind === 'salida' ? GRID_LEN : FINISH_LEN) + 2 * TK
    rc = OND_RC * OND_PUERTO // junto al nodo las salidas y llegadas vecinas van muy juntas: menos amplitud (3.4 u)
    if (Lu >= SIN_MIN) { z1 = a0 + 0.35 * clamp(Lu * 0.3, 110, 540); r1 = 120 }
  }
  const Z = z1 - z0; if (Z < 150) return curve
  const lam = clamp(Z / 1.5, 110, OND_L); const k = TAU / lam; const amp = 1 / (k * k * rc)
  const rev = kind === 'llegada'; const x = (i) => (rev ? L - s[i] : s[i])
  // rumbo por diferencias centradas, curvatura local (±2 muestras) y peso
  const T = new Array(M + 1); for (let i = 0; i <= M; i++) T[i] = pts[Math.min(M, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize()
  const w0 = new Float32Array(M + 1); const w = new Float32Array(M + 1)
  for (let i = 0; i <= M; i++) { const p = Math.max(0, i - 2); const q = Math.min(M, i + 2); const kap = T[p].angleTo(T[q]) / Math.max(1e-3, s[q] - s[p]); w0[i] = clamp(1.3 - kap * 200, 0, 1) }
  let any = false
  for (let i = 0; i <= M; i++) { let m = 0; let n = 0; for (let j = Math.max(0, i - 3); j <= Math.min(M, i + 3); j++) { m += w0[j]; n++ } const xi = x(i); w[i] = (m / n) * smooth01((xi - z0) / r0) * smooth01((z1 - xi) / r1); if (w[i] > 0.05) any = true }
  if (!any) return curve
  const h = Math.abs(Math.round(src[0].x * 7.3 + src[0].y * 3.1 + src[0].z * 5.7 + src[src.length - 1].x * 1.9)); const ph = (h % 628) / 100; const sg = h & 1 ? 1 : -1
  const n1 = new THREE.Vector3().crossVectors(T[0], Math.abs(T[0].y) < 0.9 ? Y : X).normalize(); const n2 = new THREE.Vector3()
  for (let i = 0; i <= M; i++) {
    n1.addScaledVector(T[i], -n1.dot(T[i])).normalize(); n2.crossVectors(T[i], n1)
    const a = ph + sg * k * s[i]; const g = w[i] * amp
    if (g > 0) pts[i].addScaledVector(n1, g * Math.cos(a)).addScaledVector(n2, g * Math.sin(a))
  }
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal')
}
const LINK_K = 1 / (9 * TK) // (rad/u) curvatura admisible del enlace: 6.4° por muestra del medidor (4.7 u)
const LINK_KS = [0.42, 0.62] // manija de la Bézier, fracción de la cuerda
export const EMPALME = { off: !!globalThis.process?.env?.NO_LINK_FIX } // interruptor de diagnóstico y de la prueba negativa (layout.test.js)
function shape(kind, A, B, P, Ta, Tb, midPt = null, opt = {}) {
  const lead = Math.min(2.5 * WS, A.distanceTo(B) * 0.15); const air = KINDS[kind].air
  const cr = (pts) => new THREE.CatmullRomCurve3(pts, false, 'centripetal')
  if (PLANS[kind]) return ondula(cr([A, ...trackPts(kind, A, B, Ta, Tb, opt), B]), kind)
  if (kind === 'rizo') {
    // curva de entrada, círculo vertical (desplazado de lado lo justo para no cortarse) y curva de salida
    const { C, L, c, u, v } = basis(A, B); const r = Math.min(Math.max(3.4 * WS * AK * P.coil, 13 * TK * AK), L * 0.3); const sh = Math.max(P.radius * 2.4, PITCH) // el paso del rizo deja pasar los carriles de la trenza
    const loop = []
    for (let k = 0; k <= 24; k++) { const a = (k / 24) * TAU; loop.push(at(A, C, 0.5, c, r * Math.sin(a), v, r * (1 - Math.cos(a)), u, sh * (k / 24 - 0.5))) }
    const tIn = c.clone().addScaledVector(u, sh / (TAU * r)).normalize()
    return ondula(cr([A, ...bezierPts(A, Ta || c, loop[0], tIn), ...loop, ...bezierPts(loop[24], tIn, B, Tb || c), B]), kind)
  }
  if (kind === 'salida' || kind === 'llegada') {
    // salida: recta de parrilla que sale del planeta y una sola curva amplia hasta la unión;
    // llegada: curva amplia y recta final de meta que entra al planeta
    const out = kind === 'salida'
    const G0 = out ? at(A, Ta, GRID_LEN) : A; const G1 = out ? B : at(B, Tb, -FINISH_LEN)
    const T0 = out ? Ta : Ta.clone().normalize(); const T1 = Tb.clone().normalize()
    const pts = out ? [A, at(A, Ta, GRID_LEN * 0.5), G0] : [A]
    let P0 = G0; let D0 = T0
    for (const W of midPt ? [midPt, G1] : [G1]) {
      const D1 = W === G1 ? T1 : G1.clone().sub(P0).normalize()
      pts.push(...bezierPts(P0, D0, W, D1)); pts.push(W.clone()); P0 = W; D0 = D1
    }
    if (!out) pts.push(at(B, Tb, -FINISH_LEN * 0.5), B)
    return ondula(cr(pts), kind)
  }
  const leadA = Ta && !ownsStart(kind); const leadB = Tb && !air
  // la forma sin sus puntas (dentro del enlace); se une a A y B con una curva Bézier que respeta Ta/Tb
  let body = SHAPES[kind](A, B, P).filter((p) => !(leadA && p.distanceTo(A) < lead * 1.1) && !(leadB && p.distanceTo(B) < lead * 1.1))
  const dirOf = (p, q) => q.clone().sub(p).normalize()
  // Empalme sin retroceso (GEO2): el enlace Bézier va de la última muestra de la forma (con SU rumbo) a la punta (con el
  // rumbo del tramo vecino). Si los rumbos van contra la cuerda del enlace, la curva rebasa la punta y vuelve: un giro
  // de 80-130° en 5 u (la «torsión en la punta» de espirales y embudos; alargar el enlace no lo quita, el rumbo de la
  // hélice sigue opuesto). Se MIDE la curvatura del enlace (giro entre cuerdas / paso, rad/u) recortando la forma muestra
  // a muestra (hasta la mitad) y con dos largos de manija; se toma el primer enlace bajo LINK_K o, si ninguno, el mejor.
  let kA = 0.42; let kB = 0.42
  if (!EMPALME.off && body.length >= 4) {
    const va = new THREE.Vector3(); const vb = new THREE.Vector3()
    const curv = (seq) => { let m = 0; for (let i = 1; i < seq.length - 1; i++) { va.subVectors(seq[i], seq[i - 1]); vb.subVectors(seq[i + 1], seq[i]); const l = (va.length() + vb.length()) / 2; if (l > 1e-6) m = Math.max(m, va.angleTo(vb) / l) } return m }
    if (leadB) {
      const max = Math.floor(body.length * 0.5); let best = Infinity; let bi = body.length - 1
      busca: for (let c = 0; c <= max; c++) {
        const i = body.length - 1 - c; if (i < 2) break
        for (const k of LINK_KS) {
          const bz = bezierPts(body[i], dirOf(body[i - 1], body[i]), B, Tb, k); const v = curv([body[i - 1], body[i], ...bz, B, at(B, Tb, B.distanceTo(bz[bz.length - 1]))])
          if (v < best) { best = v; bi = i; kB = k }
          if (v < LINK_K) break busca
        }
      }
      body = body.slice(0, bi + 1)
    }
    if (leadA) {
      const max = Math.floor(body.length * 0.5); let best = Infinity; let bi = 0
      busca: for (let c = 0; c <= max; c++) {
        const i = c; if (i > body.length - 3) break
        for (const k of LINK_KS) {
          const bz = bezierPts(A, Ta, body[i], dirOf(body[i], body[i + 1]), k); const v = curv([at(A, Ta, -A.distanceTo(bz[0])), A, ...bz, body[i], body[i + 1]])
          if (v < best) { best = v; bi = i; kA = k }
          if (v < LINK_K) break busca
        }
      }
      body = body.slice(bi)
    }
  }
  const pts = [A]
  if (midPt) pts.push(midPt)
  if (leadA && body.length >= 2) pts.push(...bezierPts(A, Ta, body[0], dirOf(body[0], body[1]), kA))
  else if (leadA) pts.push(at(A, Ta, lead))
  pts.push(...body)
  const nb = body.length
  if (leadB && nb >= 2) pts.push(...bezierPts(body[nb - 1], dirOf(body[nb - 2], body[nb - 1]), B, Tb, kB))
  else if (leadB) pts.push(at(B, Tb, -lead))
  pts.push(B)
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal')
}

// Punto de rodeo para salida/llegada si la normal del terminal apunta lejos del hub.
function wrapMid(node, dir, target) {
  const toTarget = target.clone().sub(node.pos).normalize()
  if (dir.dot(toTarget) >= 0.35) return null
  return node.pos.clone().addScaledVector(slerpDir(dir, toTarget, 0.55), NODE_R + GRID_LEN + 3 * TK)
}

// Extensión real de la ruta en `u` (carriles abiertos de la trenza + ancho de pista), para medir rutas de un mismo sentido.
export const routeExtent = (seg, u) => Math.max(seg.radius, BRAID_A * braidEnv(seg, u, false) + LANE_W / 2 + 0.5 * TK)
export const ROUTE_JOIN = 56 * TK * AK // radio (u, euclidiano) alrededor de fork/cross/merge donde las rutas aún se abren en abanico por diseño
export const SPREAD_K = 1.3 // separación lateral entre rutas de un mismo sentido, sobre P.spread
// Si dos rutas de una mitad se tocan (routeSlack < ROUTE_MARGIN) se prueba otra fila: otro orden de las rutas (PERMS) y luego más apertura.
const SPREAD_STEPS = [1, 1.4, 1.9]
const PERMS = { 2: [[0, 1], [1, 0]], 3: [[0, 1, 2], [2, 1, 0], [1, 0, 2], [0, 2, 1], [1, 2, 0], [2, 0, 1]] }
const ROUTE_MARGIN = 1.5 * TK * AK // × ANCHO_K: los pasos de muestreo de la búsqueda crecieron en esa proporción (semilla 27: faltaban 1.42 u) // (u) el muestreo de la búsqueda (cada ~5 u) es más grueso que el de tools/overlap.mjs
const FAN_ANG = 0.2 // (rad, × ANCHO_K) giro del rumbo entre rutas vecinas al salir de una unión fork/cross/merge
const FAN_D = 105 * TK * AK // distancia (u) del hub a los puntos de paso Q0/Q1: las rutas se abren en abanico en ese tramo

// Par en zona de puerto: uno de los dos puntos está a menos de PORT_ZONE de un nodo al que también llega (o del que sale) el otro camino.
// Misma regla en tools/overlap.mjs.
export const inPort = (p, q) => (p.zn >= 0 && (q.f === p.zn || q.t === p.zn)) || (q.zn >= 0 && (p.f === q.zn || p.t === q.zn))
// Cruces dentro de la zona de puerto (GEO2). Allí los caminos de un mismo nodo no se miden por envolvente (salen juntos
// del planeta), pero una salida no puede pasar POR ENCIMA de la llegada de otro camino a menos del gálibo: es lo que el
// medidor cuenta como ways:union gálibo (2 cruces por mundo, a 23 u de 28). Prueba en el marco de la calzada: el otro eje
// cae dentro del ancho de la cinta (PORT_X_LAT) y entre PORT_X_MIN y PORT_X_H a lo largo de la normal.
const PORT_X_R0 = NODE_R + 0.5 * 14 * TK // (u, desde el centro del nodo) más cerca las bocas vecinas aún van lado a lado
const PORT_X_LAT = 2 * RIBBON_HALF + 1.5 * TK * AK / 2 // dos semicintas + medio paso del muestreo fino
const PORT_X_MIN = 1.5 * TK // por debajo las dos calzadas van a la par (no una sobre otra)
const PORT_X_H = 6 * TK + 0.75 + 1 * TK // GALIBO_H + QUILLA + margen
const PORT_X_SCORE = 0.6 * TK + 0.01 // = CLEAR de placeWay + un pelo: admisible, pero por debajo de TARGET_LOW
const PORT_X_TRIES = 2 // intentos de reparto (world.attempt) en que la regla está activa
const PORT_WF = {}
const NO_PORT_X = !!globalThis.process?.env?.NO_PORT_X // diagnóstico (Node)
const NO_PORT_PODA = !!globalThis.process?.env?.NO_PORT_PODA // diagnóstico (Node): apaga la poda (el mundo debe salir idéntico)
const portCross = (a, b) => {
  const dx = b.p.x - a.p.x; const dy = b.p.y - a.p.y; const dz = b.p.z - a.p.z; const d2 = dx * dx + dy * dy + dz * dz
  if (d2 > PORT_X_H * PORT_X_H + PORT_X_LAT * PORT_X_LAT) return false
  for (const u of [a.up, b.up]) {
    const h = Math.abs(dx * u.x + dy * u.y + dz * u.z)
    if (h > PORT_X_MIN && h < PORT_X_H && d2 - h * h < PORT_X_LAT * PORT_X_LAT) return true
  }
  return false
}
function sampleWayPoints(way, steps = 14, soloPuerto = false) {
  const pts = []
  // arranque (head) o remate (tail) de cada mitad de ruta: ahí las rutas confluyen en la unión
  for (const s of way.segments) {
    if (soloPuerto && s.kind !== 'salida' && s.kind !== 'llegada') continue // poda de cruces en puerto: solo las rectas de parrilla/meta
    // fino (28): un punto cada ~1.5 u para no saltarse cruces entre tubos; grueso (14): descarte rápido
    const n = steps === 28 ? Math.max(12, Math.ceil(s.length / (1.5 * TK * AK))) : steps
    for (let k = 0; k <= n; k++) {
      const u = k / n
      const p = s.curve.getPointAt(u)
      // zona de puerto: cerca del centro de uno de sus dos nodos los caminos se unen y no se mide separación entre ellos
      const zn = way.ends.findIndex((n) => p.distanceToSquared(n.pos) < PORT_ZONE * PORT_ZONE)
      let hubD2 = Infinity
      for (const j of way.junctions) hubD2 = Math.min(hubD2, j.pos.distanceToSquared(p))
      const hubD = Math.sqrt(hubD2)
      const pt = { p, r: braidRadius(s, u), kind: s.kind, zn: zn < 0 ? -1 : way.ends[zn].idx, f: way.from, t: way.to, c: way.circuit.idx, route: s.route, hubD, ext: routeExtent(s, u), tube: s.radius }
      // cruce en zona de puerto (GEO2): pasada la mitad de la recta de parrilla/meta se guarda la normal de la calzada
      // para que evalCand rechace una salida que pase por encima de la llegada de otro camino del mismo nodo
      if (steps === 28 && zn >= 0 && !NO_PORT_X && p.distanceToSquared(way.ends[zn].pos) > PORT_X_R0 ** 2) pt.up = wallFrame(s, 0, u, 0, PORT_WF).up.clone()
      pts.push(pt)
    }
  }
  return pts
}

// Huelgo mínimo entre rutas distintas de un mismo sentido (fuera de las uniones), menos 1.5 radios de pista.
// `only` (mitad 0/1): sólo pares en que al menos un punto es de esa mitad.
// Celda ROUTE_CELL: todo par a menos de ROUTE_CELL se mide; más lejos la holgura ya pasa de ROUTE_CELL - 2·ext - 1.5·radio (> ROUTE_MARGIN).
const ROUTE_CELL = 20 * TK * AK
const SELF_ARC = 40 * TK * AK // (u de recorrido) por debajo, dos tramos de una misma ruta aún se están separando de su punta común
const NO_FIX_PTS = !!globalThis.process?.env?.NO_FIX_PTS // diagnóstico (Node)
const NO_SELF = !!globalThis.process?.env?.NO_SELF // diagnóstico (Node): apaga la comparación entre tramos de una misma ruta
function routeSlack(pts, only = -1) {
  // borde de la unión medido 6 u antes: allí las rutas convergen y el muestreo grueso (~5 u) se saltaba el punto más cercano
  const grid = new Map(); const pool = pts.filter((q) => (q.route >= 0 || q.fix) && q.hubD >= ROUTE_JOIN - 6 * TK * AK)
  const cell = (v) => Math.floor(v / ROUTE_CELL)
  for (const q of pool) { const key = cellKey(cell(q.p.x), cell(q.p.y), cell(q.p.z)); let b = grid.get(key); if (!b) grid.set(key, b = []); b.push(q) }
  let min = ROUTE_CELL
  for (const q of pool) {
    if (q.fix) continue // salida/llegada: obstáculo fijo, solo se mide contra él
    if (only >= 0 && q.h !== only) continue // con `only`, q recorre esa mitad y o todas
    const x = cell(q.p.x); const y = cell(q.p.y); const z = cell(q.p.z)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const bucket = grid.get(cellKey(x + dx, y + dy, z + dz)); if (!bucket) continue
      for (const o of bucket) {
        if (o.fix) { /* tramo compartido de salida/llegada (GEO2): cuenta como otra ruta */ } else if (o.route === q.route) {
          // misma ruta (sesión 7): tramos DISTINTOS a más de SELF_ARC de recorrido (un rizo contra la espiral siguiente);
          // los vecinos comparten punta y un tramo consigo mismo (rizo, hélice) se cruza por diseño
          if (NO_SELF || only < 0 || q.g == null || o.g == null || (o.m === q.m && o.h === q.h) || Math.abs(o.g - q.g) < SELF_ARC) continue
        } else if (only < 0 && o.route < q.route) continue
        const r = q.ext + o.ext + MIN_GAP_K * Math.max(q.tube, o.tube); const d2 = q.p.distanceToSquared(o.p)
        const lim = r + min
        if (lim > 0 && d2 < lim * lim) min = Math.sqrt(d2) - r
      }
    }
  }
  return min
}

const SPATIAL_CELL = 32 * TK * AK // >= 2 * (BRAID_A + BRAID_PAD) + TARGET: el vecindario ±1 cubre toda la holgura medida
const CAND_ARC_DIV = 48
// clave numérica de celda (sin cadenas): coordenadas de celda en ±1024
const cellKey = (x, y, z) => ((x + 1024) * 2048 + (y + 1024)) * 2048 + (z + 1024)
const pointCell = (p) => cellKey(Math.floor(p.x / SPATIAL_CELL), Math.floor(p.y / SPATIAL_CELL), Math.floor(p.z / SPATIAL_CELL))
function indexPlacedWay(placed, entry) {
  placed.push(entry)
  const grid = placed.grid || (placed.grid = new Map())
  const gridC = placed.gridC || (placed.gridC = new Map()) // rejilla rala (1 de cada 4 puntos): sólo la usa la criba gruesa, que únicamente poda
  entry.pts.forEach((q, i) => {
    const key = pointCell(q.p)
    for (const g of i % 4 === 0 ? [grid, gridC] : [grid]) { let bucket = g.get(key); if (!bucket) g.set(key, bucket = []); bucket.push(q) }
  })
}

function placeWayAt(world, circuit, from, to, placed, pick) {
  if (pick) {
    const w = buildWay(world, circuit, from, to, pick.theta, pick.bowExtra, true, pick.salt)
    w.pick = pick
    return w
  }
  return placeWay(world, circuit, from, to, placed)
}

// holgura que se busca primero: los primeros caminos no deben agotar el espacio de los demás
const TARGET = 6 * TK // holgura (u) sobre los 1.5 radios de pista
const HUB_MIN = 24 * TK * AK // distancia mínima (u) entre uniones de caminos distintos
const TARGET_LOW = 3 * TK // holgura que se acepta al cerrar una pasada completa de la búsqueda
const SPINE_MAX = 1.6 * SPHERE_R // radio máximo de la espina (sobre ella van rizos, saltos y arcos; la cáscara llega a 1.8 R)
const LAYER_K = 0.42 // grosor de la cáscara de altitud de los caminos (fracción de SPHERE_R): los cruces se resuelven por altura
function placeWay(world, circuit, from, to, placed) {
  const a = world.nodes[from]; const b = world.nodes[to]
  const others = world.nodes.filter((o) => o !== a && o !== b)
  const baseTheta = ((circuit.idx * 0.6180339887 + (from < to ? 0 : 0.5) + (world.attempt || 0) * 0.137) % 1) * TAU
  const N_ANG = 12
  let best = null; let bestScore = -Infinity

  // floor: puntaje a superar. Se corta en cuanto el resultado ya no puede superarlo NI cumplir okRes (mismo desenlace en tryCand).
  const evalCand = (cand, steps, floor = -Infinity) => {
    const pts = sampleWayPoints(cand, steps)
    let minNode = Infinity
    const nodeMargin = PORT_ZONE // un camino ajeno no debe pasar por la zona de puertos de un nodo
    const nodeAcceptSq = (nodeMargin + BRAID_A + BRAID_PAD + 2.5 * TK) ** 2
    for (const pt of pts) {
      for (const o of others) {
        const d2 = pt.p.distanceToSquared(o.pos)
        if (d2 < nodeAcceptSq) minNode = Math.min(minNode, Math.sqrt(d2) - pt.r - nodeMargin)
      }
      if (pt.kind !== 'salida' && pt.p.distanceToSquared(a.pos) <= (NODE_R + pt.r) ** 2) return rej('nulo:roza_nodo_origen:' + pt.kind)
      if (pt.kind !== 'llegada' && pt.p.distanceToSquared(b.pos) <= (NODE_R + pt.r) ** 2) return rej('nulo:roza_nodo_destino:' + pt.kind)
      if (pt.kind === 'salida' && pt.p.distanceToSquared(a.pos) <= (NODE_R - 0.005 * TK) ** 2) return rej('nulo:salida_dentro_nodo')
      if (pt.kind === 'llegada' && pt.p.distanceToSquared(b.pos) <= (NODE_R - 0.005 * TK) ** 2) return rej('nulo:llegada_dentro_nodo')
    }
    if (minNode === Infinity) minNode = 1.5 * TK
    let minTube = Infinity; let minHub = Infinity; let minAt = null
    for (const prev of placed) {
      for (const h1 of cand.junctions) for (const h2 of prev.hubs) minHub = Math.min(minHub, h1.pos.distanceTo(h2.pos))
    }
    if ((minNode < 1.5 * TK || minHub < HUB_MIN) && Math.min(TARGET, minNode + TK, minHub * 0.2) <= floor) return { minTube: -Infinity, minNode, minHub, minAt: null }
    const grid = steps === 14 ? placed.gridC : placed.grid
    let lastKey = NaN; let near = null // puntos consecutivos comparten celda: se reúnen sus 27 cubetas una sola vez
    if (grid) for (const pt of pts) {
      const x = Math.floor(pt.p.x / SPATIAL_CELL); const y = Math.floor(pt.p.y / SPATIAL_CELL); const z = Math.floor(pt.p.z / SPATIAL_CELL)
      const ck = cellKey(x, y, z)
      if (ck !== lastKey) {
        lastKey = ck; near = []
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(cellKey(x + dx, y + dy, z + dz)); if (bucket) near.push(bucket)
        }
      }
      for (const bucket of near) {
        for (const q of bucket) {
          if (inPort(pt, q)) { // puerto común (la ida y la vuelta de un circuito también deben guardar huelgo entre sí fuera de él)
            // ...salvo que una calzada pase por encima de la otra a menos del gálibo (GEO2): el candidato queda con la
            // holgura mínima admisible (CLEAR): cualquier otro sin cruce le gana y solo se toma si no hay ninguno (como
            // rechazo duro dejaba mundos sin hueco: la vuelta de un circuito cruza a veces su ida en todos los candidatos)
            // (solo en los PORT_X_TRIES primeros intentos de reparto: en semillas difíciles la regla agotaba los huecos
            // y el mundo quedaba fallido, semilla 27; los reintentos la sueltan y se comportan como antes)
            if (pt.up && q.up && (world.attempt || 0) < PORT_X_TRIES && minTube > PORT_X_SCORE && portCross(pt, q)) {
              rej('cruce_en_puerto'); minTube = PORT_X_SCORE; minAt = ['puerto:' + pt.kind, q.kind, pt.c === q.c]
              if (minTube <= floor) return { minTube, minNode, minHub, minAt }
            }
            continue
          }
          const r = pt.r + q.r + MIN_GAP_K * Math.max(pt.tube, q.tube); const d2 = pt.p.distanceToSquared(q.p) // holgura sobre 1.5 radios de pista (igual que tools/overlap.mjs)
          if (d2 < (r + TARGET) ** 2 && Math.sqrt(d2) - r < minTube) {
            minTube = Math.sqrt(d2) - r; minAt = [pt.kind, q.kind, pt.c === q.c]
            if ((minTube < CLEAR ? minTube - 10 * TK : minTube) <= floor) return { minTube, minNode, minHub, minAt } // minTube < TARGET: okRes ya es falso
          }
        }
      }
    }
    return { minTube, minNode, minHub, minAt }
  }

  // diagnóstico (DIAG.on): motivo que limita a cada candidato rechazado
  const rejRes = (fase, r) => { if (DIAG.on) rej(fase + ':' + (r.minNode < 1.5 * TK ? 'nodo_ajeno' : r.minHub < HUB_MIN ? 'uniones_cerca' : r.minTube < CLEAR ? 'tubo<CLEAR:' + (r.minAt ? r.minAt.join('/') : '?') : r.minTube < TARGET ? 'tubo<TARGET' : 'peor_que_el_mejor')) }
  const CLEAR = 0.6 * TK // holgura mínima (u) sobre los 1.5 radios de pista entre envolventes de caminos distintos (margen del muestreo)
  const okRes = (r, thr) => r.minTube >= thr && r.minNode >= 1.5 * TK && r.minHub >= HUB_MIN
  const scoreOf = (r) => Math.min(TARGET, r.minTube < CLEAR ? r.minTube - 10 * TK : Math.min(r.minTube, r.minNode + TK, r.minHub * 0.2))
  const commit = (c) => {
    const w = buildWay(world, circuit, from, to, c.theta, c.bowExtra, true, c.salt)
    w.pick = { theta: c.theta, bowExtra: c.bowExtra, salt: c.salt, attempt: world.attempt }
    indexPlacedWay(placed, { pts: sampleWayPoints(w, 28), hubs: w.junctions })
    return w
  }
  let bestRes = null
  const portCrossWay = (cand) => {
    const grid = placed.grid; if (!grid) return false
    for (const pt of sampleWayPoints(cand, 28, true)) {
      if (!pt.up) continue
      const x = Math.floor(pt.p.x / SPATIAL_CELL); const y = Math.floor(pt.p.y / SPATIAL_CELL); const z = Math.floor(pt.p.z / SPATIAL_CELL)
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const bucket = grid.get(cellKey(x + dx, y + dy, z + dz)); if (!bucket) continue
        for (const q of bucket) if (q.up && inPort(pt, q) && portCross(pt, q)) return true
      }
    }
    return false
  }
  // Evalúa un candidato y anota el mejor. La malla gruesa sólo sobreestima el huelgo: sirve de cota para saltarse la fina.
  // Cota rápida sin construir el camino: sus tres uniones son puntos por los que pasan todas sus rutas.
  const P = PARAMS[circuit.theme.id]; const hubR = Math.max(P.radius, BRAID_PAD) // envolvente en una punta de tramo (trenza cerrada)
  const bounds = new Map()
  const hubBound = (theta, bowExtra) => {
    const key = `${theta},${bowExtra}`; if (bounds.has(key)) return bounds.get(key) // no depende de la sal
    const { J } = waySpine(world, circuit, from, to, theta, bowExtra); const hs = HUB_STOPS.map(J)
    let minTube = Infinity; let minNode = Infinity; let minHub = Infinity
    for (const prev of placed) for (const h2 of prev.hubs) for (const h of hs) minHub = Math.min(minHub, h.distanceTo(h2.pos))
    for (const h of hs) {
      for (const o of others) { const d = h.distanceTo(o.pos); if (d < PORT_ZONE + BRAID_A + BRAID_PAD + 2.5 * TK) minNode = Math.min(minNode, d - hubR - PORT_ZONE) }
      if (!placed.grid) continue
      const x = Math.floor(h.x / SPATIAL_CELL); const y = Math.floor(h.y / SPATIAL_CELL); const z = Math.floor(h.z / SPATIAL_CELL)
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const bucket = placed.grid.get(cellKey(x + dx, y + dy, z + dz)); if (!bucket) continue
        for (const q of bucket) { const g = h.distanceTo(q.p) - hubR - q.r - MIN_GAP_K * Math.max(P.radius, q.tube); if (g < minTube) minTube = g }
      }
    }
    const s = scoreOf({ minTube, minNode, minHub }); bounds.set(key, s); return s
  }
  const tryCand = (theta, bowExtra, salt) => {
    if (hubBound(theta, bowExtra) <= bestScore) { rej('poda:cota_uniones'); return false } // ponytail: cota heurística (minNode puede sesgarla), basta para podar
    // criba gruesa sin búsqueda de fila de rutas (sólo cota para podar); la fina mide el camino exacto que se colocaría
    const cw = buildWay(world, circuit, from, to, theta, bowExtra, false, salt, false)
    const coarse = evalCand(cw, 14, bestScore)
    if (!coarse || scoreOf(coarse) <= bestScore) { if (coarse) rejRes('gruesa', coarse); return false }
    // Poda exacta del cruce en puerto (GEO2, coste): la salida y la llegada no dependen de la fila de rutas, así que el
    // cruce se mide ya en el candidato grueso con el muestreo fino de esos dos tramos. Si cruza, la medida fina daría
    // como mucho PORT_X_SCORE: cuando el mejor ya lo iguala no puede ganarle y se ahorra construir el camino con su
    // búsqueda de fila (era el 1.36 × de la generación: 8.7 s frente a 6.4 s de main en 10 semillas).
    if (!NO_PORT_PODA && bestScore >= PORT_X_SCORE && (world.attempt || 0) < PORT_X_TRIES && portCrossWay(cw)) { rej('poda:cruce_en_puerto'); return false }
    const res = evalCand(buildWay(world, circuit, from, to, theta, bowExtra, false, salt), 28, bestScore)
    if (!res) return false
    const score = scoreOf(res)
    if (!okRes(res, TARGET)) rejRes('fina', res)
    if (score > bestScore) { bestScore = score; best = { theta, bowExtra, salt }; bestRes = res }
    return okRes(res, TARGET)
  }
  const BOWS = [-12, 0, 10, 20, 32, 46, 62, 80, 100].map((x) => x * WS * SIZE_K)
  const search = () => {
    for (const [half, salt] of [[0, 0], [0.5, 1], [0.25, 2]]) {
      for (const bowExtra of BOWS) {
        for (let k = 0; k < N_ANG; k++) {
          if (tryCand((baseTheta + ((k + half) / N_ANG) * TAU) % TAU, bowExtra, salt)) return true
        }
        if (bestRes && okRes(bestRes, TARGET_LOW)) return true // holgura cómoda tras cada panza: no recorrer las demás
      }
      if (bestRes && okRes(bestRes, TARGET_LOW)) return true // tras cada pasada completa basta una holgura cómoda: no agotar las demás
    }
    return false
  }
  if (!search() && !(bestRes && okRes(bestRes, CLEAR))) {
    // fases intermedias y más apertura de panza
    extra: for (const salt of [3, 4]) for (const bow of [-30, 0, 40, 120, 200, 300]) for (let k = 0; k < N_ANG; k += 2) {
      if (tryCand((baseTheta + ((k + 0.375) / N_ANG) * TAU) % TAU, bow * WS * SIZE_K, salt) || (bestRes && okRes(bestRes, CLEAR))) break extra
    }
  }
  if (best && bestRes && okRes(bestRes, CLEAR)) return commit(best)
  world.failed = true; rej('FALLO_camino')
  ;(world.failLog ||= []).push({ way: world.ways.length, circuit: circuit.idx, ...bestRes })
  return commit(best || { theta: baseTheta, bowExtra: 0, salt: 0 })
}

const FLEX_PLAIN = FLEX.filter((k) => !KINDS[k].event)
const GRAV_PLAIN = GRAV.filter((k) => !KINDS[k].event)
const EVENT_FLEX = FLEX.filter((k) => KINDS[k].event)
const EVENT_ALL = OBSTACLES.filter((k) => KINDS[k].event)

// Espina del sentido: J(s) de la boca de salida (s=0) a la de llegada (s=1); las uniones están en HUB_STOPS.
const HUB_STOPS = [0.16, 0.5, 0.84]
function waySpine(world, circuit, from, to, theta, bowExtra) {
  const a = world.nodes[from]; const b = world.nodes[to]; const P = PARAMS[circuit.theme.id]
  const S = a.verts[a.portTo[to].out].pos; const E = b.verts[b.portTo[from].in].pos
  // geodésica: círculo máximo de S a E sobre la esfera; n1 = lateral sobre la superficie, n2 = radial hacia fuera
  const dS = S.clone().normalize(); const dE = E.clone().normalize()
  let axis = new THREE.Vector3().crossVectors(dS, dE)
  if (axis.lengthSq() < 1e-6) axis = new THREE.Vector3().crossVectors(dS, Math.abs(dS.y) > 0.9 ? X : Y)
  axis.normalize()
  const arcA = dS.angleTo(dE); const rS = S.length(); const rE = E.length()
  const radial = (s) => dS.clone().applyAxisAngle(axis, arcA * s)
  const ct = Math.cos(theta); const st = Math.sin(theta) // capa de altitud del camino: ±LAYER_K del radio (el grosor de la cáscara)
  const bow = P.bow + bowExtra
  const J = (s) => {
    const f = Math.pow(Math.sin(Math.PI * s), 0.72)
    const r = radial(s)
    const lat = new THREE.Vector3().crossVectors(axis, r)
    const p = r.clone().multiplyScalar(rS + (rE - rS) * s + SPHERE_R * LAYER_K * f * st + P.arch * f * 0.5).addScaledVector(lat, (from < to ? 1 : -1) * bow * f * ct * 0.7) // el sentido contrario ya trae el eje invertido: se compensa para que ida y vuelta queden en lados opuestos
    return p.lengthSq() > SPINE_MAX ** 2 ? p.setLength(SPINE_MAX) : p // panzas de reserva enormes: se quedan dentro de la cáscara
  }
  return { J, axis }
}

// ───────────────────────── un sentido de un circuito ─────────────────────────
function buildWay(world, circuit, from, to, theta = 0, bowExtra = 0, commit = true, salt = 0, rowSearch = true) {
  const { nodes } = world
  const a = nodes[from]; const b = nodes[to]; const theme = circuit.theme; const P = PARAMS[theme.id]
  const rng = mulberry32(7000 + circuit.idx * 31 + (from < to ? 0 : 1))
  const pOut = a.portTo[to]; const pIn = b.portTo[from]
  const S = a.verts[pOut.out].pos; const nS = a.verts[pOut.out].dir
  const E = b.verts[pIn.in].pos; const nE = b.verts[pIn.in].dir
  const { J, axis } = waySpine(world, circuit, from, to, theta, bowExtra)
  const n1 = axis.clone() // lateral de respaldo para la fila de rutas
  const stops = HUB_STOPS
  const hubs = stops.map(J)
  const hubT = stops.map((s) => J(s + 0.02).sub(J(s - 0.02)).normalize())

  const way = {
    idx: world.ways.length, id: `${from}>${to}`, circuit, from, to, ends: [a, b], theme, params: P, segments: [], routes: [],
    junctions: hubs.map((pos, i) => ({ pos, kind: ['fork', 'cross', 'merge'][i] })), length: 0,
  }
  const seg = (kind, curve, route, tramo) => {
    const K = KINDS[kind]
    if (!commit) curve.arcLengthDivisions = CAND_ARC_DIV // candidato: longitudes aproximadas bastan para medir holguras (el elegido se reconstruye fino)
    const s = {
      idx: commit ? world.segments.length : -1, i: way.segments.length, way, route, kind, name: K.name, emoji: K.emoji,
      curve, length: curve.getLength(), radius: P.radius, air: !!K.air, boost: K.boost * TK, drag: K.drag, // boost en u/s: escala con el trazado
      speedK: K.speedK ?? 1, event: K.event ? kind : null, risk: K.risk,
      next: [], tramo,
    }
    way.segments.push(s)
    if (commit) world.segments.push(s)
    return s
  }
  // rectas de parrilla/meta: salen del planeta inclinadas hacia su unión (las bocas vecinas divergen)
  const gridDir = (n, target, from, k) => { const t = target.clone().sub(from); t.addScaledVector(n, -t.dot(n)); return n.clone().addScaledVector(t.normalize(), k).normalize() }
  const tilt = [0.12, 0.04, 0.22][salt % 3] // casi radial: las bocas vecinas divergen en vez de cruzarse
  const gOut = gridDir(nS, hubs[0], S, tilt); const gIn = gridDir(nE, hubs[2], E, tilt)
  const launch = seg('salida', shape('salida', S, hubs[0], P, gOut, hubT[0], wrapMid(a, nS, hubs[0])), -1, [])

  // Reparto por identidad de ruta (A rápida/arriesgada, B lenta/segura, C espectacular) y tema.
  // Cada mitad sigue el ritmo: [tramo de entrada, evento, salida].
  const usedInWay = new Set()
  const usedEventMixes = new Set()
  const pickKind = (pool, role, usedInRoute, needEvent = false, rot = 0) => {
    const cands = pool.filter((k) => !usedInRoute.has(k))
    const list = cands.length ? cands : pool
    let best = list[0]; let bestScore = -Infinity
    for (let idx = 0; idx < list.length; idx++) {
      const k = list[(idx + rot) % list.length]
      const K = KINDS[k]; const sk = K.speedK ?? 1
      let sc = (P.fav.includes(k) ? 0.9 : 0) + (usedInWay.has(k) ? -1.8 : 0.8) + rng() * 0.9
      if (needEvent && K.event) sc += 2.2
      if (role === 'rapida') sc += (sk - 1) * 2.5 + K.risk * 1.1 + (sk < 0.9 ? -2.5 : 0)
      else if (role === 'lenta') sc += (1.15 - sk) * 2.6 + (0.6 - K.risk) * 1.3 + (sk > 1.45 ? -2.5 : 0)
      else sc += (K.event ? 0.7 : 0.4) + K.risk * 0.7 + (K.air ? 0.5 : 0)
      if (sc > bestScore) { bestScore = sc; best = k }
    }
    usedInRoute.add(best); usedInWay.add(best)
    return best
  }

  const heads = [[], []]; const tails = [[], []]; const plans = []
  for (let r = 0; r < P.n; r++) {
    const role = r === 0 ? 'rapida' : r === 1 ? 'lenta' : 'media'
    const usedInRoute = new Set()
    const halves = []
    for (let h = 0; h < 2; h++) {
      const evPool = h === 0 && (role === 'media' || P.fav.includes('cascada')) ? EVENT_ALL : EVENT_FLEX
      const ev = pickKind(evPool, role, usedInRoute, true, circuit.idx * 3 + r + h)
      if (KINDS[ev].drop) {
        const f1 = pickKind(FLEX_PLAIN, role, usedInRoute, false, circuit.idx + r + h)
        const f2 = pickKind(FLEX_PLAIN, role, usedInRoute, false, circuit.idx * 2 + r + h + 1)
        halves.push([f1, ev, f2])
      } else {
        const g = pickKind(GRAV_PLAIN, role, usedInRoute, false, circuit.idx + r + h)
        const f = pickKind(FLEX_PLAIN, role, usedInRoute, false, circuit.idx * 2 + r + h)
        halves.push(rng() < 0.5 ? [g, ev, f] : [f, ev, g])
      }
    }
    // Garantizar que las rutas de un mismo way no repitan exactamente la misma mezcla de eventos
    const mixKey = () => halves.map((t) => t[1]).sort().join(',')
    if (usedEventMixes.has(mixKey())) {
      const alt = EVENT_FLEX.find((k) => !usedInRoute.has(k))
      if (alt) {
        if (KINDS[halves[1][1]].drop) halves[1][0] = pickKind(GRAV_PLAIN, role, usedInRoute, false, r)
        halves[1][1] = alt; usedInRoute.add(alt); usedInWay.add(alt)
      }
    }
    usedEventMixes.add(mixKey())

    plans.push({ role, halves })
  }
  // Curvas de cada mitad: primero los puntos de paso de TODAS las rutas (para separarlos), luego sus formas.
  const curves = plans.map(() => [])
  const fixDrop = (Q, A, B, kinds) => {
    const [Q0, Q1] = Q; const [k0, k1, k2] = kinds
    const gIdx = kinds.findIndex((k) => KINDS[k].drop)
    if (gIdx === 0) {
      const drop = Math.max(KINDS[k0].drop, 0.7 * Math.hypot(Q0.x - A.x, Q0.z - A.z))
      Q0.y = Math.min(Q0.y, A.y - drop)
    } else if (gIdx === 1) {
      const drop = Math.max(KINDS[k1].drop, 0.7 * Math.hypot(Q1.x - Q0.x, Q1.z - Q0.z))
      const midY = (Q0.y + Q1.y) * 0.5
      Q0.y = Math.max(Q0.y, midY + drop * 0.55)
      Q1.y = Math.min(Q1.y, Q0.y - drop)
    } else if (gIdx === 2) {
      const drop = Math.max(KINDS[k2].drop, 0.7 * Math.hypot(Q1.x - B.x, Q1.z - B.z))
      Q1.y = Math.max(Q1.y, B.y + drop)
    }
  }
  // muestras de las rutas de cada mitad (u por cuerda acumulada: no depende de la tabla de longitudes del candidato)
  const halfPts = [[], []]; const arcEnd = [[], []]
  // tramo compartido de salida y de llegada como obstáculo fijo de la fila de rutas (GEO2): un embudo o una hélice de una
  // ruta se metía en la salida de su propio camino (semilla 371) y nada lo medía (route = -1 quedaba fuera de routeSlack)
  const landingCurve = shape('llegada', hubs[2], E, P, hubT[2], gIn.clone().negate(), wrapMid(b, nE, hubs[2]))
  const fixPts = []
  if (rowSearch && !NO_FIX_PTS) for (const [cv, kind] of [[launch.curve, 'salida'], [landingCurve, 'llegada']]) {
    let L0 = 0; let q0 = cv.getPoint(0)
    for (let k = 1; k <= 24; k++) { const q = cv.getPoint(k / 24); L0 += q.distanceTo(q0); q0 = q }
    const n = clamp(Math.ceil(L0 / (5 * TK * AK)), 8, 200); const ps = []; const accs = []; let acc = 0; let prev = null
    for (let k = 0; k <= n; k++) { const p = cv.getPoint(k / n); if (prev) acc += p.distanceTo(prev); prev = p; ps.push(p); accs.push(acc) }
    const pseudo = { length: acc, kind, radius: P.radius }
    for (let k = 0; k <= n; k++) { const p = ps[k]; fixPts.push({ p, fix: true, route: -1, hubD: Math.min(p.distanceTo(hubs[0]), p.distanceTo(hubs[1]), p.distanceTo(hubs[2])), ext: routeExtent(pseudo, accs[k] / acc), tube: P.radius }) }
  }
  const sampleHalf = (h) => {
    const out = []
    plans.forEach(({ halves }, r) => curves[r][h].forEach((cv, m) => {
      let L0 = 0; let q0 = cv.getPoint(0)
      for (let k = 1; k <= 24; k++) { const q = cv.getPoint(k / 24); L0 += q.distanceTo(q0); q0 = q }
      // 24 cuerdas subestiman el largo de hélices y rizos: u se normaliza con el acumulado fino (si no, acc/L > 1 cierra la trenza y la extensión sale corta)
      const n = clamp(Math.ceil(L0 / (5 * TK * AK)), 8, 200); const ps = []; const accs = []; let acc = 0; let prev = null
      for (let k = 0; k <= n; k++) { const p = cv.getPoint(k / n); if (prev) acc += p.distanceTo(prev); prev = p; ps.push(p); accs.push(acc) }
      const pseudo = { length: acc, kind: halves[h][m], radius: P.radius }
      const g0 = m ? arcEnd[h][r] : h ? arcEnd[0][r] || 0 : 0 // recorrido acumulado de la ruta hasta el inicio de este tramo
      for (let k = 0; k <= n; k++) {
        const p = ps[k]
        const hubD = Math.min(p.distanceTo(hubs[0]), p.distanceTo(hubs[1]), p.distanceTo(hubs[2]))
        out.push({ p, h, m, g: g0 + accs[k], route: r, hubD, ext: routeExtent(pseudo, accs[k] / acc), tube: P.radius })
      }
      arcEnd[h][r] = g0 + acc
    }))
    halfPts[h] = out
  }
  // Por mitad: la primera apertura/orientación de la fila sin roces entre rutas; si ninguna, la de mayor holgura (layout.test lo detecta).
  const perms = PERMS[P.n]
  for (let h = 0; h < 2; h++) {
    if (!rowSearch) { buildHalf(h, SPREAD_STEPS[0], perms[0]); continue }
    let best = null; let last = null
    search: for (const mul of SPREAD_STEPS) for (const perm of perms) {
      buildHalf(h, mul, perm); sampleHalf(h); last = { mul, perm }
      const rs = routeSlack(h ? halfPts[0].concat(halfPts[1], fixPts) : halfPts[0].concat(fixPts), h)
      if (rs >= ROUTE_MARGIN) { best = null; break search }
      if (commit) rej('fila_rutas:intento_con_roce')
      if (!best || rs > best.rs) best = { mul, perm, rs }
    }
    if (best && commit) rej('fila_rutas:SIN_HUECO(mejor ' + Math.round(best.rs) + ')')
    if (best && (best.mul !== last.mul || best.perm !== last.perm)) { buildHalf(h, best.mul, best.perm); sampleHalf(h) }
  }
  // perm[r]: puesto de la ruta r en la fila (0 = un lado, n-1 = el otro)
  function buildHalf(h, mul, perm) {
    const spread = P.spread * SPREAD_K * mul
    const A = hubs[h]; const B = hubs[h + 1]; const chord = B.clone().sub(A)
    // Las rutas van en fila a los lados de la cuerda, en horizontal: el desnivel (eje Y) de cada una no puede hacer que se crucen,
    // y en la segunda mitad la fila gira (cada ruta cambia de lado, se trenza) sólo en la unión.
    const side = new THREE.Vector3().crossVectors(Y, chord)
    if (side.length() < 0.05 * chord.length()) side.copy(n1) // cuerda casi vertical: cualquier horizontal sirve (n1 lo es si el eje del way lo es)
    side.normalize()
    const Qs = plans.map(({ halves }, r) => {
      const [k0, k1, k2] = halves[h]
      const w0 = KINDS[k0].w; const w1 = KINDS[k1].w; const w2 = KINDS[k2].w
      const wSum = w0 + w1 + w2
      const f0 = Math.min(clamp(w0 / wSum, 0.24, 0.38), FAN_D / chord.length())
      const f1 = Math.max(clamp((w0 + w1) / wSum, 0.62, 0.78), 1 - FAN_D / chord.length())
      // fila centrada en la cuerda (como mucho una ruta por lado): con la cuerda empinada, dos rutas del mismo lado que bajan
      // (gravedad) quedarían alineadas con la unión y se pisarían por mucho que se abra la fila. Cada ruta sigue de su lado en
      // ambas mitades: en la unión cross la cola y la cabeza de un mismo lado son de la misma ruta, nunca de dos distintas.
      const off = (perm[r] - (P.n - 1) / 2) * spread
      return [at(A, chord, f0, side, off), at(A, chord, f1, side, off)]
    })
    plans.forEach(({ halves }, r) => fixDrop(Qs[r], A, B, halves[h])) // el obstáculo de gravedad baja de verdad: se fuerza su desnivel
    plans.forEach(({ role, halves }, r) => {
      const kinds = halves[h]
      const [Q0, Q1] = Qs[r]
      // las paradas intermedias tampoco se hunden por dentro de la esfera
      for (const Q of [Q0, Q1]) if (Q.length() < SPHERE_R * 0.53) Q.setLength(SPHERE_R * 0.53)
      const Tbase = [Q1.clone().sub(A).normalize(), B.clone().sub(Q0).normalize()]
      // abanico: cada ruta sale de la unión (y llega a la siguiente) girada hacia su lado de la fila, FAN_ANG·ANCHO_K entre
      // vecinas: los ejes se separan en proporción al arco desde la propia unión (con el mismo rumbo solo lo hacían al cuadrado)
      const fk = perm[r] - (P.n - 1) / 2
      const fanT = (T, k) => { if (!k) return T; const s = side.clone().addScaledVector(T, -side.dot(T)); if (s.lengthSq() < 1e-6) return T; s.normalize(); const a = k * FAN_ANG * AK; return T.clone().multiplyScalar(Math.cos(a)).addScaledVector(s, Math.sin(a)).normalize() }
      const pts = [A, Q0, Q1, B]
      const cs = [null, null, null]
      for (let pass = 0; pass < 3; pass++) {
        for (let m = 0; m < 3; m++) {
          if (cs[m]) continue
          const needPrev = m > 0 && !ownsStart(kinds[m]) && KINDS[kinds[m - 1]].air
          const needNext = m < 2 && ownsStart(kinds[m + 1])
          if ((needPrev && !cs[m - 1]) || (needNext && !cs[m + 1])) continue
          const Ta = m === 0 ? fanT(hubT[h], fk) : ownsStart(kinds[m]) ? null : (KINDS[kinds[m - 1]].air ? cs[m - 1].getTangent(1) : Tbase[m - 1])
          const Tb = m === 2 ? fanT(hubT[h + 1], -fk) : ownsStart(kinds[m + 1]) ? cs[m + 1].getTangent(0) : Tbase[m]
          // semilla propia por way, ruta y tramo: cada camino traza sus curvas a su manera
          const trk = { role, rng: mulberry32(7700 + salt * 1009 + circuit.idx * 97 + (from < to ? 0 : 53) + r * 11 + h * 5 + m) }
          cs[m] = shape(kinds[m], pts[m], pts[m + 1], P, Ta, Tb, null, trk)
        }
      }
      curves[r][h] = cs
    })
  }
  plans.forEach(({ role, halves }, r) => {
    const own = []
    for (let h = 0; h < 2; h++) {
      const kinds = halves[h]; const cs = curves[r][h]
      const [k0, k1, k2] = kinds
      const s0 = seg(k0, cs[0], r, kinds)
      const s1 = seg(k1, cs[1], r, kinds)
      const s2 = seg(k2, cs[2], r, kinds)
      s0.hubA = true; s2.hubB = true // nacen/mueren en una unión de rutas (braidDelay)
      s0.next = [s1.i]; s1.next = [s2.i]
      heads[h].push(s0); tails[h].push(s2); own.push(s0, s1, s2)
    }
    const avgSpeedK = own.reduce((sum, s) => sum + s.speedK, 0) / own.length
    const avgRisk = own.reduce((sum, s) => sum + s.risk, 0) / own.length
    const hasAir = own.some((s) => s.air)
    const thrill = clamp(Number((avgRisk * 0.65 + (hasAir ? 0.18 : 0) + Math.max(0, avgSpeedK - 1) * 0.3).toFixed(2)), 0, 1)
    const speed = role === 'rapida' ? 'rapida' : role === 'lenta' ? 'lenta' : (avgSpeedK >= 1.18 ? 'rapida' : avgSpeedK <= 0.96 ? 'lenta' : 'media')
    const label = speed === 'rapida' ? (thrill >= 0.55 ? 'Veloz y arriesgada' : 'Rápida')
      : speed === 'lenta' ? (thrill <= 0.42 ? 'Lenta y segura' : 'Tranquila')
      : (thrill >= 0.45 ? 'Espectacular' : 'Equilibrada')
    way.routes.push({
      idx: world.routes.length + r, r, name: 'ABC'[r], way, segments: own, kinds: own.map((s) => s.kind),
      length: 0, profile: { speed, thrill, label },
    })
  })
  launch.hubB = true
  const landing = seg('llegada', landingCurve, -1, [])
  landing.hubA = true
  launch.next = heads[0].map((s) => s.i)
  tails[0].forEach((s) => { s.next = heads[1].map((x) => x.i) })
  tails[1].forEach((s) => { s.next = [landing.i] })
  for (const rt of way.routes) {
    rt.segments = [launch, ...rt.segments, landing]
    rt.length = rt.segments.reduce((sum, s) => sum + s.length, 0)
    if (commit) world.routes.push(rt)
  }
  way.length = way.routes.reduce((sum, rt) => sum + rt.length, 0) / way.routes.length
  if (commit) {
    // marcos de pared: salida -> fork, cada medio-recorrido de ruta entre uniones, merge -> llegada
    sampleChain([launch], true)
    for (const rt of way.routes) {
      const own = rt.segments.slice(1, -1)
      sampleChain(own.slice(0, 3), true); sampleChain(own.slice(3, 6), true)
    }
    sampleChain([landing], false)
    abanicoDeRutas(way)
    buildLanes(way)
    pOut.wayOut = way; pIn.wayIn = way
    const tOut = a.terminals.find((t) => t.kind === 'out' && t.to === to)
    const tIn = b.terminals.find((t) => t.kind === 'in' && t.to === from)
    // bocas: tipo de puerta distinto en salida y llegada, y variado entre caminos
    way.gates = { out: OUT_GATES[(way.idx + from) % OUT_GATES.length], in: IN_GATES[(way.idx * 2 + to) % IN_GATES.length] }
    launch.gate = way.gates.out; landing.gate = way.gates.in
    if (tOut) Object.assign(tOut, { way, gate: way.gates.out, approach: { kind: 'parrilla', len: GRID_LEN, dir: gOut } })
    if (tIn) Object.assign(tIn, { way, gate: way.gates.in, approach: { kind: 'recta_meta', len: FINISH_LEN, dir: gIn } })
    world.ways.push(way); world.waysFrom[from].push(way)
  }
  return way
}


// ───────────────────────── abanico de rutas (apertura medida) ─────────────────────────
// Las rutas de un camino nacen y mueren en un mismo punto (fork/cross/merge) y se abren en abanico. Cada una es una
// fila de carriles de hasta 2·BRAID_A de ancho: si la fila se abre con una rampa fija (HUB_OPEN + OPEN_RAMP, ~80 u)
// mientras los ejes de las rutas aún no se han separado, los carriles de una ruta se meten entre los de la vecina (y la
// relajación no puede deshacerlo: no hay sitio). Aquí la apertura de cada tramo de ruta se MIDE: en cada punto la fila
// solo puede abrirse lo que deja la distancia real al eje de la ruta vecina más cercana,
//   tope(x) = (d(x) − FAN_NEED) / (2·BRAID_A)   (dos semifilas + dos cintas + un ancho de aire + margen)
// y se elige por punta el retardo y la rampa más cortos cuya apertura smooth01 queda bajo ese tope. Vale para todos los
// tramos de la ruta (no solo el que toca la unión: el siguiente volvería a juntarlas). Si en ninguna parte de su mitad
// hay sitio, esa punta no se abre (calzada única). El resultado va en seg.fan = { a, ra, b, rb } y lo leen braidDelay y
// braidRamps: zona cerrada, fundido coplanar, giro de la fila y reparto de eventos salen de ahí sin más cambios.
const FAN_STEP = 3 * TK
const FAN_NEED = 2 * RIBBON_HALF + 2 * RIBBON_HALF + 2.5 * TK + FAN_STEP / 2 // cintas de borde + aire lateral (AIRE_LAT) + margen + medio paso de muestreo
// rampas cortas: con una rampa larga los carriles pasan mucho arco ni fundidos ni separados (a menos de RIBBON_CLEAR más allá de JOINT_MAX)
const FAN_RAMPS = [1, 1.5, 2]
const FAN_MIN = 0.8 // apertura mínima útil: por debajo los carriles vecinos quedan a menos de RIBBON_CLEAR + margen
function abanicoDeRutas(way) {
  if (globalThis.process?.env?.NO_FAN) return
  const segs = way.segments.filter((s) => s.route >= 0 && !s.air)
  const P = new THREE.Vector3()
  const sam = segs.map((s) => {
    const n = Math.max(4, Math.ceil(s.length / FAN_STEP)); const xs = new Float64Array((n + 1) * 3)
    for (let i = 0; i <= n; i++) { s.curve.getPointAt(i / n, P); xs[i * 3] = P.x; xs[i * 3 + 1] = P.y; xs[i * 3 + 2] = P.z }
    // esfera envolvente: descarta de golpe los tramos lejanos
    let cx = 0; let cy = 0; let cz = 0; for (let i = 0; i <= n; i++) { cx += xs[i * 3]; cy += xs[i * 3 + 1]; cz += xs[i * 3 + 2] }
    cx /= n + 1; cy /= n + 1; cz /= n + 1; let r = 0
    for (let i = 0; i <= n; i++) r = Math.max(r, Math.hypot(xs[i * 3] - cx, xs[i * 3 + 1] - cy, xs[i * 3 + 2] - cz))
    return { s, n, xs, cx, cy, cz, r }
  })
  const FULL = FAN_NEED + 2 * BRAID_A // a esta distancia la fila ya cabe abierta del todo
  for (const A of sam) {
    const { s, n, xs } = A; const cap = new Float32Array(n + 1).fill(1)
    for (const B of sam) {
      if (B.s.route === s.route) continue
      if (Math.hypot(A.cx - B.cx, A.cy - B.cy, A.cz - B.cz) > A.r + B.r + FULL) continue
      for (let i = 0; i <= n; i++) {
        const x = xs[i * 3]; const y = xs[i * 3 + 1]; const z = xs[i * 3 + 2]; let d2 = Infinity
        for (let j = 0; j <= B.n; j++) { const e = (x - B.xs[j * 3]) ** 2 + (y - B.xs[j * 3 + 1]) ** 2 + (z - B.xs[j * 3 + 2]) ** 2; if (e < d2) d2 = e }
        const c = (Math.sqrt(d2) - FAN_NEED) / (2 * BRAID_A); if (c < cap[i]) cap[i] = Math.max(0, c)
      }
    }
    let libre = true; for (let i = 0; i <= n; i++) if (cap[i] < 1) { libre = false; break }
    if (libre) continue // sin vecinas cerca: apertura de siempre
    const L = s.length; const dx = L / n; const [a0, b0] = braidDelay(s); const [r0a, r0b] = braidRamps(s)
    // punta e (0: inicio, 1: fin): menor (retardo + media rampa) con smooth01((x − a) / r) <= tope en su mitad del tramo
    const fit = (e, a0, r0) => {
      const h = Math.floor(n / 2); let best = null
      for (const k of FAN_RAMPS) {
        const r = r0 * k
        for (let a = a0; a <= L / 2; a += FAN_STEP) {
          if (best && a + r / 2 >= best.a + best.r / 2) break
          let ok = true
          for (let i = 0; i <= h; i++) { const q = e ? n - i : i; if (cap[q] < 1 && smooth01((i * dx - a) / r) > cap[q] + 0.01) { ok = false; break } }
          if (ok) { best = { a, r }; break }
        }
      }
      return best || { a: L, r: r0 } // no cabe en su mitad: esa punta se queda en calzada única
    }
    const fa = fit(0, a0, r0a); const fb = fit(1, b0, r0b)
    // las dos rampas se pisan: si la fila no llega a abrirse lo bastante para que sus carriles se separen (RIBBON_CLEAR),
    // el tramo entero va en calzada única (fundido coplanar, firme liso) en vez de a medio abrir
    if (fa.a + fa.r + fb.a + fb.r > L) {
      let pico = 0; for (let i = 0; i <= n; i++) pico = Math.max(pico, smooth01((i * dx - fa.a) / fa.r) * smooth01((L - fb.a - i * dx) / fb.r))
      if (pico < FAN_MIN) { fa.a = L; fb.a = L }
    }
    if (fa.a > a0 || fa.r > r0a || fb.a > b0 || fb.r > r0b) s.fan = { a: fa.a, ra: fa.r, b: fb.a, rb: fb.r }
  }
}

// ───────────────────────── colisión de cintas visibles ─────────────────────────
// Cada carril se ve como una cinta (calzada + bordillo + berma, pista.jsx) de semiancho RIBBON_HALF, centrada en la
// superficie del carril (relieve incluido). Dos cintas chocan si dos muestras (paso <= 1.5 u) quedan a menos de
// RIBBON_CLEAR: que una ballita quepa entre ambas, también si una pasa por encima de otra. Una cinta contra sí misma
// sólo cuenta a más de RIB_SELF de arco. Única excepción, las uniones diseñadas: dos cintas que nacen en un mismo punto
// (punta de tramo donde los carriles convergen, fork/cross/merge, nodo) pueden tocarse sólo en el tramo contiguo a ese
// punto mientras aún no se separan JOINT_SEP (prefijo contiguo desde la unión), y como mucho hasta que la trenza termina de abrirse:
// braidDelay + BRAID_RAMP en esa punta. En la zona cerrada (braidDelay: parrilla, recta de meta y junto a las uniones de
// rutas) los carriles de un mismo tramo van juntos, coinciden por diseño y ni se comparan.
// Margen que sobresale de la berma para cubrir los anillos neón y la decoración lateral.
// El anillo de anillos.jsx usa escala (H + CURB + TERR * 0.55) * 2.15; se toma su
// envolvente completa respecto del centro del carril para medir el espacio que ve la cámara.
export const VISUAL_PAD = Math.max(0, (LANE_W / 2 + RIBBON_CURB + RIBBON_TERR * 0.55) * 2.15 - RIBBON_HALF)
const RIB_STEP = 1.5 * TK
const RIB_SELF = 12 * TK
// histéresis de la unión: dos cintas que nacen juntas quedan exentas hasta separarse esto (una ballita y un margen);
// desde ahí ya no pueden volver a bajar de RIBBON_CLEAR
export const JOINT_SEP = RIBBON_CLEAR + 0.4 * TK
// tope (u de arco desde la punta) de la zona exenta de una unión: más allá, todo par a menos de RIBBON_CLEAR es choque
export const JOINT_MAX = 25 * TK

function ribbonEndKey(world, x, y, z) {
  for (const n of world.nodes) if ((x - n.pos.x) ** 2 + (y - n.pos.y) ** 2 + (z - n.pos.z) ** 2 < (NODE_R + TK) ** 2) return 'n' + n.idx
  const q = 20 / TK
  return `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`
}
const ribbonsOf = (world) => world.ways.flatMap((way) => way.segments.filter((s) => !s.air && s.lanes).flatMap((seg) => seg.lanes.map((l) => [way, seg, l.id])))
// Índices de muestra de la zona cerrada de la trenza y del tope de unión en cada punta.
function ribMeta(r) {
  const k = r.n / r.seg.length; const [a, b] = braidDelay(r.seg)
  r.closed = [Math.floor(a * k), Math.floor(b * k)]; r.capI = [JOINT_MAX / r.ds, JOINT_MAX / r.ds]
  return r
}
function packRibbons(ribs, xs, rs) {
  const N = rs.length; const X = new Float64Array(N); const Yy = new Float64Array(N); const Z = new Float64Array(N)
  for (let i = 0; i < N; i++) { X[i] = xs[i * 3]; Yy[i] = xs[i * 3 + 1]; Z[i] = xs[i * 3 + 2] }
  return { ribs, X, Y: Yy, Z, R: Int32Array.from(rs) }
}

// Muestras exactas de lo que dibuja la pista (laneFrame(...).surface), para medir: { ribs[], X, Y, Z, R }.
export function ribbonSamples(world) {
  const ribs = []; const xs = []; const rs = []; const F = {}
  for (const [way, seg, id] of ribbonsOf(world)) {
    const L = laneLength(seg, id); const n = Math.max(4, Math.ceil(Math.max(seg.length, L) / RIB_STEP))
    const r = { idx: ribs.length, way, seg, lane: id, start: rs.length, n, ds: L / n, ends: [] }
    for (let i = 0; i <= n; i++) {
      const p = laneFrame(seg, id, i / n, F).surface
      xs.push(p.x, p.y, p.z); rs.push(r.idx)
      if (i === 0 || i === n) r.ends.push(ribbonEndKey(world, p.x, p.y, p.z))
    }
    ribs.push(ribMeta(r))
  }
  return packRibbons(ribs, xs, rs)
}

// Muestras sobre los vértices de la trenza (surface = P + O, O = relieve a lo largo de la normal): baratas y movibles.
function braidRibbons(world) {
  const ribs = []; const xs = []; const rs = []; const W = {}
  for (const [way, seg, id] of ribbonsOf(world)) {
    const br = seg._braid; const N = br.N; const P = br.P[id]; const O = new Float32Array((N + 1) * 3)
    const r = { idx: ribs.length, way, seg, lane: id, start: rs.length, n: N, ds: laneLength(seg, id) / N, ends: [], P, O }
    for (let i = 0; i <= N; i++) {
      const u = i / N; const d = wallFrame(seg, laneAngle(seg, id, u), u, 0, W).dir; const h = -laneRelief(seg, id, u)
      O[i * 3] = d.x * h; O[i * 3 + 1] = d.y * h; O[i * 3 + 2] = d.z * h
      const x = P[i * 3] + O[i * 3]; const y = P[i * 3 + 1] + O[i * 3 + 1]; const z = P[i * 3 + 2] + O[i * 3 + 2]
      xs.push(x, y, z); rs.push(r.idx)
      if (i === 0 || i === N) r.ends.push(ribbonEndKey(world, x, y, z))
    }
    ribs.push(ribMeta(r))
  }
  return packRibbons(ribs, xs, rs)
}

// Par de muestras i < j a menos de sqrt(L2): se anota en out (Map(cintaA * 65536 + cintaB -> [i, j, d, ...])). Se saltan la
// misma cinta a menos de RIB_SELF de arco y los carriles de un mismo tramo dentro de su zona cerrada (coinciden por diseño).
function testPair(S, i, j, L2, out) {
  const { ribs, X, Y: Yy, Z, R } = S; const ri = R[i]; const rj = R[j]; const A = ribs[ri]; const B = ribs[rj]
  if (ri === rj && (j - i) * A.ds < RIB_SELF) return
  if (A.seg === B.seg && ((i - A.start < A.closed[0] && j - B.start < B.closed[0]) || (A.start + A.n - i < A.closed[1] && B.start + B.n - j < B.closed[1]))) return
  const d2 = (X[i] - X[j]) ** 2 + (Yy[i] - Yy[j]) ** 2 + (Z[i] - Z[j]) ** 2
  if (d2 >= L2) return
  const key = ri * 65536 + rj; let l = out.get(key); if (!l) out.set(key, l = []); l.push(i, j, Math.sqrt(d2))
}
// Rejilla de celdas de lado `lim` con las muestras que pasan `keep` (o las de la lista `ids`). Tabla hash de arreglos
// tipados con sondeo lineal: las claves de celda no caben en 31 bits y un Map con ellas (números de coma flotante en el
// montón) costaba ~150 ns por consulta (278 ms de 1.85 M de comparaciones en la primera pasada de la relajación).
// { lim, n (celdas), off/items (muestras de la celda c: items[off[c] .. off[c + 1])), cx, cy, cz, find(x, y, z) -> c | -1 }.
function sampleGrid(S, lim, keep, ids = null) {
  const { X, Y: Yy, Z } = S; const N = ids ? ids.length : X.length; const inv = 1 / lim
  let size = 1024; while (size < N) size <<= 1 // como mucho una celda por muestra: carga <= 0.5 tras doblar
  size <<= 1; const mask = size - 1
  const tab = new Int32Array(size).fill(-1); const of = new Int32Array(N)
  let cx = new Int32Array(1024); let cy = new Int32Array(1024); let cz = new Int32Array(1024); let cnt = new Int32Array(1024); let n = 0
  let lx = 0; let ly = 0; let lz = 0; let lc = -1
  for (let q = 0; q < N; q++) {
    const i = ids ? ids[q] : q
    if (keep && !keep(i)) { of[q] = -1; continue }
    const x = Math.floor(X[i] * inv); const y = Math.floor(Yy[i] * inv); const z = Math.floor(Z[i] * inv)
    if (lc >= 0 && x === lx && y === ly && z === lz) { of[q] = lc; cnt[lc]++; continue } // muestras consecutivas: misma celda
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask; let c
    for (;;) {
      c = tab[h]
      if (c < 0) {
        if (n === cx.length) { const g = (a) => { const b = new Int32Array(n * 2); b.set(a); return b }; cx = g(cx); cy = g(cy); cz = g(cz); cnt = g(cnt) }
        c = n++; tab[h] = c; cx[c] = x; cy[c] = y; cz[c] = z; break
      }
      if (cx[c] === x && cy[c] === y && cz[c] === z) break
      h = (h + 1) & mask
    }
    of[q] = c; cnt[c]++; lx = x; ly = y; lz = z; lc = c
  }
  const off = new Int32Array(n + 1); for (let c = 0; c < n; c++) off[c + 1] = off[c] + cnt[c]
  const items = new Int32Array(off[n]); const fill = off.slice(0, n)
  for (let q = 0; q < N; q++) { const c = of[q]; if (c >= 0) items[fill[c]++] = ids ? ids[q] : q }
  const find = (x, y, z) => {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
    for (;;) { const c = tab[h]; if (c < 0) return -1; if (cx[c] === x && cy[c] === y && cz[c] === z) return c; h = (h + 1) & mask }
  }
  return { lim, inv, n, off, items, cx, cy, cz, find }
}
// Visita las muestras de las 27 celdas alrededor de la muestra i.
function nearCells(S, grid, i, fn) {
  const { inv, off, items } = grid
  const x = Math.floor(S.X[i] * inv); const y = Math.floor(S.Y[i] * inv); const z = Math.floor(S.Z[i] * inv)
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
    const c = grid.find(x + dx, y + dy, z + dz); if (c < 0) continue
    for (let q = off[c], e = off[c + 1]; q < e; q++) fn(items[q])
  }
}
// Todos los pares de muestras a menos de `lim`. Recorre celda a celda: cada celda contra sí misma y contra sus 13 vecinas
// «hacia delante» (cada par de celdas una sola vez; 14 consultas por celda en vez de 27 por muestra). `grid` opcional:
// rejilla ya hecha con el mismo `lim` y filtro.
const FWD_CELLS = (() => { const o = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (dx > 0 || (dx === 0 && (dy > 0 || (dy === 0 && dz > 0)))) o.push(dx, dy, dz); return o })()
function gatherPairs(S, lim, grid = null) {
  const sh = S.shadow; const out = new Map(); const L2 = lim * lim
  const { ribs, X, Y: Yy, Z, R } = S
  grid ||= sampleGrid(S, lim, sh ? (i) => !sh[i] : null)
  const { off, items } = grid
  // misma prueba que testPair, en línea y con el descarte por distancia primero (es el que casi siempre corta)
  const par = (a, b) => {
    const d2 = (X[a] - X[b]) ** 2 + (Yy[a] - Yy[b]) ** 2 + (Z[a] - Z[b]) ** 2
    if (d2 >= L2) return
    const i = a < b ? a : b; const j = a < b ? b : a; const ri = R[i]; const rj = R[j]; const A = ribs[ri]; const B = ribs[rj]
    if (ri === rj && (j - i) * A.ds < RIB_SELF) return
    if (A.seg === B.seg && ((i - A.start < A.closed[0] && j - B.start < B.closed[0]) || (A.start + A.n - i < A.closed[1] && B.start + B.n - j < B.closed[1]))) return
    const key = ri * 65536 + rj; let l = out.get(key); if (!l) out.set(key, l = []); l.push(i, j, Math.sqrt(d2))
  }
  for (let c = 0; c < grid.n; c++) {
    const b0 = off[c]; const b1 = off[c + 1]
    for (let p = b0; p < b1; p++) { const i = items[p]; for (let q = p + 1; q < b1; q++) par(i, items[q]) }
    for (let f = 0; f < 39; f += 3) {
      const d = grid.find(grid.cx[c] + FWD_CELLS[f], grid.cy[c] + FWD_CELLS[f + 1], grid.cz[c] + FWD_CELLS[f + 2]); if (d < 0) continue
      const d0 = off[d]; const d1 = off[d + 1]
      for (let p = b0; p < b1; p++) { const i = items[p]; for (let q = d0; q < d1; q++) par(i, items[q]) }
    }
  }
  return out
}

// Juzga pares (d < hitD choca) con la excepción de uniones (prefijo: pares a menos de JOINT_SEP). { hits: [i, j, d, ...], slack (peor d - RIBBON_CLEAR fuera
// de uniones; Infinity si no hubo pares), joint (arco máximo exento desde una unión, u) }.
function judgePairs(S, pairs, hitD) {
  const { ribs, R } = S; const hits = []; let slack = Infinity; let joint = 0
  // desglose de la zona exenta por tipo de punta: nodo (puerto), unión de rutas (fork/cross/merge) y carriles de un mismo tramo
  const jointBy = { nodo: 0, union: 0, carril: 0 }
  // prefijo contiguo desde la punta e que sigue chocando con la otra cinta (la zona cerrada cuenta si es el mismo tramo)
  // Carriles de un mismo tramo: el tope JOINT_MAX se cuenta desde el FIN de la calzada fundida (zona cerrada), no desde
  // la punta: en salida/llegada la calzada única dura toda la zona de puerto (más que JOINT_MAX) y la apertura empieza
  // después. Entre tramos distintos el tope sigue contando desde la punta.
  const pre = (set, r, e, ss) => { const c0 = ss ? r.closed[e] : 0; let c = c0; while (c <= r.n && c < r.capI[e] + c0 && set.has(e ? r.n - c : c)) c++; return c }
  for (const l of pairs.values()) {
    const A = ribs[R[l[0]]]; const B = ribs[R[l[1]]]
    let zones = null
    if (A !== B) {
      for (let ea = 0; ea < 2; ea++) for (let eb = 0; eb < 2; eb++) if (A.ends[ea] === B.ends[eb]) (zones ||= []).push([ea, eb, A.seg === B.seg])
      if (zones) {
        const inA = new Set(); const inB = new Set()
        for (let k = 0; k < l.length; k += 3) if (l[k + 2] < JOINT_SEP) { inA.add(l[k] - A.start); inB.add(l[k + 1] - B.start) }
        zones = zones.map(([ea, eb, ss]) => [ea, pre(inA, A, ea, ss), eb, pre(inB, B, eb, ss), ss])
      }
    }
    for (let k = 0; k < l.length; k += 3) {
      const ia = l[k] - A.start; const ib = l[k + 1] - B.start; const d = l[k + 2]
      const z = zones && zones.find(([ea, ca, eb, cb]) => (ea ? A.n - ia : ia) < ca && (eb ? B.n - ib : ib) < cb)
      if (z) {
        if (d < hitD) {
          // arco exento: desde la punta, o desde el fin de la calzada fundida si son carriles del mismo tramo
          const ja = Math.max(((z[0] ? A.n - ia : ia) - (z[4] ? A.closed[z[0]] : 0)) * A.ds, ((z[2] ? B.n - ib : ib) - (z[4] ? B.closed[z[2]] : 0)) * B.ds)
          joint = Math.max(joint, ja)
          const t = A.ends[z[0]][0] === 'n' ? 'nodo' : A.seg === B.seg ? 'carril' : 'union'
          if (ja > jointBy[t]) jointBy[t] = ja
        }
        continue
      }
      slack = Math.min(slack, d - RIBBON_CLEAR)
      if (d < hitD) hits.push(l[k], l[k + 1], d)
    }
  }
  return { hits, slack, joint, jointBy }
}

// Choques reales entre cintas visibles (ver arriba). { hits: [i, j, d, ...] (índices de muestra en S), slack, joint, S }.
export function ribbonHits(world, S = ribbonSamples(world)) {
  return { ...judgePairs(S, gatherPairs(S, JOINT_SEP + 0.6 * TK), RIBBON_CLEAR), S }
}

// ───────────────────────── espacio visible entre cintas (medidor en el marco local) ─────────────────────────
// Lo que ve la cámara de seguimiento, medido en el marco real de cada carril (laneFrame: up/side/tangent con relieve,
// giro y peralte). Para cada muestra de la cinta A y cada trozo cercano de la cinta B (rectángulo de semiancho
// RIBBON_HALF, largo de su paso y grosor de quilla QUILLA, expresado en los ejes de A):
//   galibo : B entra en el prisma libre sobre la calzada de A (ancho CALZADA_HALF·2, alto GALIBO_H a lo largo de up).
//   lateral: el aire entre los bordes visibles (bermas incluidas) de A y B es menor que AIRE_LAT.
//   union  : en la zona de unión (prefijo contiguo desde una punta común) dos cintas sólo pueden solaparse si son
//            coplanares (normales con dot >= COPLANAR_DOT y desnivel <= COPLANAR_Y): se leen como una calzada que se
//            ensancha o bifurca. Mientras se separan sin solaparse (aire < AIRE_LAT) quedan exentas; el largo de esa
//            zona se reporta (unionSep). Un solape no coplanar dentro de la unión es choque.
// La prueba es asimétrica (B sobre A no es A sobre B): se evalúan los dos sentidos. Una cinta contra sí misma cuenta a
// más de RIB_SELF de arco (rizos, hélices).
export const GALIBO_H = 6 * TK
export const AIRE_LAT = 2 * RIBBON_HALF
export const CALZADA_HALF = LANE_W / 2 + RIBBON_CURB
export const QUILLA = 0.75 // quilla de la cinta bajo el firme (pista.jsx profile: 0.48 · k, k <= 1.55)
export const COPLANAR_DOT = 0.98
export const COPLANAR_Y = 0.25
// Calzada fundida (carriles de un mismo tramo en fila sobre una banda de cilindro): normales casi paralelas y desnivel
// menor que un bordillo ancho; la banda es curva, por eso admite más que COPLANAR_*.
export const FUNDIDA_DOT = 0.88
export const FUNDIDA_Y = 0.75 * TK
const CLR_STEP = 1 * TK
const CLR_LIM = GALIBO_H + 2 * RIBBON_HALF + QUILLA + 2 * CLR_STEP

// Muestras densas con marco: { ribs[], X,Y,Z, UX..,SX..,TX.., H (semipaso), R }.
export function clearanceSamples(world) {
  const ribs = []; const F = {}; const cols = { X: [], Y: [], Z: [], UX: [], UY: [], UZ: [], SX: [], SY: [], SZ: [], TX: [], TY: [], TZ: [], R: [] }
  for (const [way, seg, id] of ribbonsOf(world)) {
    const L = laneLength(seg, id); const n = Math.max(4, Math.ceil(Math.max(seg.length, L) / CLR_STEP))
    const r = { idx: ribs.length, way, seg, lane: id, start: cols.X.length, n, ds: L / n, ends: [] }
    for (let i = 0; i <= n; i++) {
      const f = laneFrame(seg, id, i / n, F); const p = f.surface
      cols.X.push(p.x); cols.Y.push(p.y); cols.Z.push(p.z)
      cols.UX.push(f.up.x); cols.UY.push(f.up.y); cols.UZ.push(f.up.z)
      cols.SX.push(f.side.x); cols.SY.push(f.side.y); cols.SZ.push(f.side.z)
      cols.TX.push(f.tangent.x); cols.TY.push(f.tangent.y); cols.TZ.push(f.tangent.z)
      cols.R.push(r.idx)
      if (i === 0 || i === n) r.ends.push(ribbonEndKey(world, p.x, p.y, p.z))
    }
    ribs.push(r)
  }
  const S = { ribs }
  for (const k in cols) S[k] = k === 'R' ? Int32Array.from(cols.R) : Float64Array.from(cols[k])
  return S
}

// Relación de la muestra j (trozo de B) vista desde la muestra i (marco de A). Devuelve en `o`: gal (B en el prisma de
// A), dist (aire entre bordes, u; 0 si se solapan), over (las cintas se solapan), cop (coplanares), abreast (B a la
// altura de i a lo largo de A). hA/hB: semipaso a lo largo de cada cinta.
function relate(S, i, j, hA, hB, o) {
  const H = RIBBON_HALF; const q = QUILLA / 2
  const ux = S.UX[i]; const uy = S.UY[i]; const uz = S.UZ[i]; const sx = S.SX[i]; const sy = S.SY[i]; const sz = S.SZ[i]
  const tx = S.TX[i]; const ty = S.TY[i]; const tz = S.TZ[i]
  const bux = S.UX[j]; const buy = S.UY[j]; const buz = S.UZ[j]
  // centro del trozo de B (a media quilla bajo su firme), en ejes de A
  const dx = S.X[j] - bux * q - S.X[i]; const dy = S.Y[j] - buy * q - S.Y[i]; const dz = S.Z[j] - buz * q - S.Z[i]
  const cx = dx * sx + dy * sy + dz * sz; const cy = dx * ux + dy * uy + dz * uz; const cz = dx * tx + dy * ty + dz * tz
  const bsx = S.SX[j]; const bsy = S.SY[j]; const bsz = S.SZ[j]; const btx = S.TX[j]; const bty = S.TY[j]; const btz = S.TZ[j]
  // semiextensión del trozo de B a lo largo de cada eje de A (caja orientada -> caja en ejes de A)
  const ext = (ax, ay, az) => H * Math.abs(bsx * ax + bsy * ay + bsz * az) + hB * Math.abs(btx * ax + bty * ay + btz * az) + q * Math.abs(bux * ax + buy * ay + buz * az)
  const ex = ext(sx, sy, sz); const ey = ext(ux, uy, uz); const ez = ext(tx, ty, tz)
  o.abreast = Math.abs(cz) - ez <= hA
  o.gal = o.abreast && Math.abs(cx) - ex < CALZADA_HALF && cy - ey < GALIBO_H && cy + ey > 0
  // cinta de A: x en ±H, y en [-QUILLA, 0.03]
  const gx = Math.abs(cx) - ex - H; const gy = cy >= 0 ? cy - ey - 0.03 : -cy - ey - QUILLA
  o.over = gx < 0 && gy < 0
  o.dist = Math.hypot(Math.max(gx, 0), Math.max(gy, 0))
  const dot = ux * bux + uy * buy + uz * buz
  o.cop = dot >= COPLANAR_DOT && Math.abs(cy + q) <= COPLANAR_Y
  o.fun = dot >= FUNDIDA_DOT && Math.abs(cy + q) <= FUNDIDA_Y
  o.fc = dot >= COPLANAR_DOT && Math.abs(cy + q) <= FUNDIDA_Y // mismas normales; desnivel solo el del relieve propio de cada carril
  return o
}

// Medidor de espacio entre cintas (ver arriba). { galibo, lateral, union: { n, worst, at }, unionSep (u máx. de una zona
// de unión sin aire), hits: [{ cat, a, b, ... }] (los primeros), S }. worst: galibo -> mínima altura libre sobre la
// calzada; lateral -> mínimo aire entre bordes.
export function ribbonClearance(world, S = clearanceSamples(world), { maxList = 400, clase = null } = {}) {
  const { ribs, X, Y: Yy, Z, R } = S; const N = X.length; const lim = CLR_LIM; const L2 = lim * lim
  const cell = (v) => Math.floor(v / lim); const grid = new Map()
  for (let i = 0; i < N; i++) { const k = cellKey(cell(X[i]), cell(Yy[i]), cell(Z[i])); let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(i) }
  const half = (i) => { const r = ribs[R[i]]; return r.ds * 0.5 + 0.05 }
  // pares por par de cintas: [i, j, flags] con flags bit0 gal(A<-B) bit1 gal(B<-A) bit2 over bit3 cop; dist aparte
  const pairs = new Map(); const o1 = {}; const o2 = {}
  for (let i = 0; i < N; i++) {
    const x = cell(X[i]); const y = cell(Yy[i]); const z = cell(Z[i]); const ri = R[i]; const A = ribs[ri]
    for (let ddx = -1; ddx <= 1; ddx++) for (let ddy = -1; ddy <= 1; ddy++) for (let ddz = -1; ddz <= 1; ddz++) {
      const b = grid.get(cellKey(x + ddx, y + ddy, z + ddz)); if (!b) continue
      for (const j of b) {
        if (j <= i) continue
        const rj = R[j]
        if (ri === rj && (j - i) * A.ds < RIB_SELF) continue
        const d2 = (X[i] - X[j]) ** 2 + (Yy[i] - Yy[j]) ** 2 + (Z[i] - Z[j]) ** 2; if (d2 >= L2) continue
        const hA = half(i); const hB = half(j)
        relate(S, i, j, hA, hB, o1); relate(S, j, i, hB, hA, o2)
        if (!o1.abreast && !o2.abreast) continue
        const dist = Math.min(o1.abreast ? o1.dist : Infinity, o2.abreast ? o2.dist : Infinity)
        const gal = (o1.gal ? 1 : 0) | (o2.gal ? 2 : 0)
        if (!gal && dist >= AIRE_LAT) continue
        const key = ri * 65536 + rj; let l = pairs.get(key); if (!l) pairs.set(key, l = [])
        l.push(i, j, gal | ((o1.over || o2.over) ? 4 : 0) | ((o1.cop && o2.cop) ? 8 : 0) | ((o1.fun && o2.fun) ? 16 : 0) | ((o1.fc && o2.fc) ? 32 : 0), dist)
      }
    }
  }
  const out = { galibo: { n: 0, worst: Infinity, at: '' }, lateral: { n: 0, worst: Infinity, at: '' }, union: { n: 0, worst: 0, at: '' }, unionSep: 0, unionSepAt: '', fundido: 0, hits: [], S }
  const tag = (i) => { const r = ribs[R[i]]; return `w${r.way.idx} ${r.seg.kind}/r${r.seg.route} L${r.lane}@${((i - r.start) / r.n).toFixed(2)}` }
  // desglose opcional (tools/separacion.mjs): clase(i, j, A, B) -> clave; por clave, casos y peor valor de cada categoría
  const anota = (cat, i, j, v) => {
    if (!clase) return
    const k = clase(i, j, ribs[R[i]], ribs[R[j]]); const c = (out.clases ||= {})[k] ||= { galibo: 0, lateral: 0, union: 0, minH: Infinity, minD: Infinity, maxU: 0, atH: '', atD: '', atU: '', pares: new Set() }
    c[cat]++; c.pares.add(R[i] < R[j] ? R[i] * 65536 + R[j] : R[j] * 65536 + R[i])
    if (cat === 'galibo' && v < c.minH) { c.minH = v; c.atH = `${tag(i)} bajo ${tag(j)}` } else if (cat === 'lateral' && v < c.minD) { c.minD = v; c.atD = `${tag(i)} vs ${tag(j)}` } else if (cat === 'union' && v > c.maxU) { c.maxU = v; c.atU = `${tag(i)} vs ${tag(j)}` }
  }
  const cap = JOINT_MAX
  for (const l of pairs.values()) {
    const A = ribs[R[l[0]]]; const B = ribs[R[l[1]]]
    // zonas de unión: puntas comunes; prefijo contiguo (desde la punta) de muestras con algún par cercano
    let zones = null
    if (A !== B) {
      for (let ea = 0; ea < 2; ea++) for (let eb = 0; eb < 2; eb++) if (A.ends[ea] === B.ends[eb]) (zones ||= []).push([ea, eb])
      if (zones) {
        const inA = new Set(); const inB = new Set()
        for (let k = 0; k < l.length; k += 4) { inA.add(l[k] - A.start); inB.add(l[k + 1] - B.start) }
        const pre = (set, r, e) => { let c = 0; while (c <= r.n && c * r.ds < cap && (set.has(e ? r.n - c : c) || set.has(e ? r.n - c - 1 : c + 1))) c++; return c }
        zones = zones.map(([ea, eb]) => [ea, pre(inA, A, ea), eb, pre(inB, B, eb)])
      }
    }
    for (let k = 0; k < l.length; k += 4) {
      const i = l[k]; const j = l[k + 1]; const fl = l[k + 2]; const dist = l[k + 3]
      const ia = i - A.start; const ib = j - B.start
      // FUNDIDO COPLANAR (excluido de union, galibo y lateral; se cuenta aparte en out.fundido): carriles del MISMO tramo,
      // a la misma altura del recorrido (cintas contiguas), con la misma normal (dot >= COPLANAR_DOT) y sin más desnivel
      // que el relieve (FUNDIDA_Y), dentro de la calzada única de una punta o de su rampa de apertura (braidDelay +
      // braidRamps). Se lee como una sola calzada que se ensancha. Todo lo demás de la zona de unión cuenta.
      if (A.seg === B.seg && A !== B && (fl & 32)) {
        const sg = A.seg; const L = sg.length; const xa = (ia / A.n) * L; const xb = (ib / B.n) * L
        const zf = sg._zf ||= (() => { const [da, db] = braidDelay(sg); const [qa, qb] = braidRamps(sg); return [da + qa, db + qb] })()
        if (Math.abs(xa - xb) < 3 * ROW_GAP && (Math.max(xa, xb) < zf[0] || L - Math.min(xa, xb) < zf[1])) { out.fundido++; continue }
      }
      const z = zones && zones.find(([ea, ca, eb, cb]) => (ea ? A.n - ia : ia) < ca && (eb ? B.n - ib : ib) < cb)
      if (z) {
        const s = Math.max((z[0] ? A.n - ia : ia) * A.ds, (z[2] ? B.n - ib : ib) * B.ds)
        if ((fl & 7) && !(fl & 8)) {
          out.union.n++
          if (s > out.union.worst) Object.assign(out.union, { worst: s, at: `${tag(i)} vs ${tag(j)}` })
          if (out.hits.length < maxList) out.hits.push({ cat: 'union', a: i, b: j, s })
          anota('union', i, j, s)
        } else if (s > out.unionSep) { out.unionSep = s; out.unionSepAt = `${tag(i)} vs ${tag(j)}` }
        continue
      }
      // calzada fundida: carriles del mismo tramo, coplanares y a la misma altura del recorrido, se leen como una sola
      // calzada de varios carriles (no cuenta contra otra vuelta de la hélice: ahí la distancia de arco es grande)
      if (A.seg === B.seg && A.seg.fila && (fl & 16) && !(fl & 3) && Math.abs(ia / A.n - ib / B.n) * A.seg.length < 3 * FILA_GAP) continue
      if (fl & 3) {
        out.galibo.n++
        // altura libre aproximada: distancia vertical del firme de A al punto más bajo de B (o al revés)
        const ii = fl & 1 ? i : j; const jj = fl & 1 ? j : i
        const hy = (X[jj] - X[ii]) * S.UX[ii] + (Yy[jj] - Yy[ii]) * S.UY[ii] + (Z[jj] - Z[ii]) * S.UZ[ii]
        if (hy < out.galibo.worst) Object.assign(out.galibo, { worst: hy, at: `${tag(ii)} bajo ${tag(jj)}` })
        if (out.hits.length < maxList) out.hits.push({ cat: 'galibo', a: ii, b: jj, h: hy })
        anota('galibo', ii, jj, hy)
      } else if (dist < AIRE_LAT) {
        out.lateral.n++
        if (dist < out.lateral.worst) Object.assign(out.lateral, { worst: dist, at: `${tag(i)} vs ${tag(j)}` })
        if (out.hits.length < maxList) out.hits.push({ cat: 'lateral', a: i, b: j, d: dist })
        anota('lateral', i, j, dist)
      }
    }
  }
  return out
}

// Estructuras (esferas { center, r, way, seg, lane }) que invaden el prisma de gálibo o cortan la calzada de una cinta
// AJENA a su carril. { n, worst (máx. penetración, u), at, list }.
// Rejilla de muestras con marco para consultas de estructuras (celda CLR_LIM).
function clearanceGrid(S) {
  const { X, Y: Yy, Z } = S; const lim = CLR_LIM; const cell = (v) => Math.floor(v / lim); const grid = new Map()
  for (let i = 0; i < X.length; i++) { const k = cellKey(cell(X[i]), cell(Yy[i]), cell(Z[i])); let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(i) }
  return grid
}
// Penetración máxima (u) de una esfera (c, r) en el prisma [±CALZADA_HALF] x [-QUILLA, GALIBO_H] de cualquier cinta que no
// sea la suya (own = { way (objeto o índice), seg, lane }). { p, i } con i = -1 si no invade.
function prismInvasion(S, grid, c, r, own) {
  const { ribs, X, Y: Yy, Z, R } = S; const lim = CLR_LIM; const cell = (v) => Math.floor(v / lim)
  const rings = Math.ceil((r + lim) / lim); const ow = own?.way?.idx ?? own?.way
  const x0 = cell(c.x); const y0 = cell(c.y); const z0 = cell(c.z); let worst = 0; let wi = -1
  for (let dx = -rings; dx <= rings; dx++) for (let dy = -rings; dy <= rings; dy++) for (let dz = -rings; dz <= rings; dz++) {
    const b = grid.get(cellKey(x0 + dx, y0 + dy, z0 + dz)); if (!b) continue
    for (const i of b) {
      const rb = ribs[R[i]]
      // propia: su carril; lane '*' = todos los carriles del tramo (arco sobre el haz); seg '*' = todo el camino (pórtico de unión)
      if (own && rb.way.idx === ow && (own.seg === '*' || rb.seg === own.seg) && (own.lane === '*' || rb.lane === own.lane)) continue
      const ex = c.x - X[i]; const ey = c.y - Yy[i]; const ez = c.z - Z[i]
      const cz = ex * S.TX[i] + ey * S.TY[i] + ez * S.TZ[i]; if (Math.abs(cz) > r + rb.ds * 0.5) continue
      const cx = Math.abs(ex * S.SX[i] + ey * S.SY[i] + ez * S.SZ[i]); const cy = ex * S.UX[i] + ey * S.UY[i] + ez * S.UZ[i]
      const p = Math.min(CALZADA_HALF - (cx - r), (cy + r) + QUILLA, GALIBO_H - (cy - r))
      if (p > worst) { worst = p; wi = i }
    }
  }
  return { p: worst, i: wi }
}
// Consulta para la colocación de estructuras (vida/colocacion.js): true si la esfera (c, r) de una pieza de `own` no
// invade el gálibo ni la calzada de otra cinta. Rejilla PEREZOSA por camino: las muestras de un camino solo se calculan
// cuando una consulta cae cerca de su caja (o cuando la etapa «prisma» de la precarga lo adelanta por porciones con
// prismaPaso). Mismo veredicto que la rejilla global: una muestra solo puede invadir si está a menos de
// 3r + CALZADA_HALF + GALIBO_H + QUILLA + paso de la esfera, y todo camino cuya caja corta esa esfera ya está preparado.
const PRISMA_PAD = 3 * TK // (u) holgura de la caja estimada (vértices de la trenza) sobre las muestras reales
const CLR_CACHE = new WeakMap()
export const PRISMA_STATS = { sincronos: 0, msSincrono: 0, maxSincrono: 0, fueraCaja: 0, muestras: 0 }
function prismaCache(world) {
  let k = CLR_CACHE.get(world)
  if (k) return k
  const S = { ribs: [], X: [], Y: [], Z: [], UX: [], UY: [], UZ: [], SX: [], SY: [], SZ: [], TX: [], TY: [], TZ: [], R: [] }
  // unidades = tramos con cintas; caja de cada una a partir de los vértices de su trenza (barato: sin laneFrame)
  const units = []; const porSeg = new Map()
  for (const way of world.ways) for (const seg of way.segments) {
    if (seg.air || !seg.lanes) continue
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    const add = (x, y, z, m) => { b[0] = Math.min(b[0], x - m); b[1] = Math.min(b[1], y - m); b[2] = Math.min(b[2], z - m); b[3] = Math.max(b[3], x + m); b[4] = Math.max(b[4], y + m); b[5] = Math.max(b[5], z + m) }
    const br = seg._braid
    if (br) { for (const P of Object.values(br.P)) if (P) for (let i = 0; i < P.length; i += 3) add(P[i], P[i + 1], P[i + 2], PRISMA_PAD) }
    else for (let i = 0; i <= 32; i++) { const p = seg.curve.getPointAt(i / 32); add(p.x, p.y, p.z, PRISMA_PAD + 4 * (seg.radius ?? TK)) }
    porSeg.set(seg, units.length); units.push({ way, seg, b })
  }
  k = { S, grid: new Map(), units, porSeg, hechos: new Uint8Array(units.length), gens: new Map() }
  CLR_CACHE.set(world, k)
  return k
}
// Generador: añade las muestras de la unidad (tramo) `ui` a la rejilla, una cinta (carril) por porción.
function* prismaUnitGen(k, ui) {
  const { way, seg, b } = k.units[ui]; const S = k.S; const F = {}; const lim = CLR_LIM; const cell = (v) => Math.floor(v / lim)
  for (const l of seg.lanes) {
    const id = l.id; const L = laneLength(seg, id); const n = Math.max(4, Math.ceil(Math.max(seg.length, L) / CLR_STEP))
    const r = { idx: S.ribs.length, way, seg, lane: id, start: S.X.length, n, ds: L / n }
    for (let i = 0; i <= n; i++) {
      const f = laneFrame(seg, id, i / n, F); const p = f.surface; const j = S.X.length
      S.X.push(p.x); S.Y.push(p.y); S.Z.push(p.z)
      S.UX.push(f.up.x); S.UY.push(f.up.y); S.UZ.push(f.up.z)
      S.SX.push(f.side.x); S.SY.push(f.side.y); S.SZ.push(f.side.z)
      S.TX.push(f.tangent.x); S.TY.push(f.tangent.y); S.TZ.push(f.tangent.z)
      S.R.push(r.idx)
      if (p.x < b[0] || p.y < b[1] || p.z < b[2] || p.x > b[3] || p.y > b[4] || p.z > b[5]) PRISMA_STATS.fueraCaja++
      const key = cellKey(cell(p.x), cell(p.y), cell(p.z)); let bk = k.grid.get(key); if (!bk) k.grid.set(key, bk = []); bk.push(j)
    }
    S.ribs.push(r); PRISMA_STATS.muestras += n + 1
    yield
  }
}
function prismaUnitPaso(k, ui, agotado) {
  if (k.hechos[ui]) return true
  let g = k.gens.get(ui)
  if (!g) { g = prismaUnitGen(k, ui); k.gens.set(ui, g) }
  for (;;) {
    if (g.next().done) { k.gens.delete(ui); k.hechos[ui] = 1; return true }
    if (agotado()) return false
  }
}
const cajaCorta = (b, x0, y0, z0, x1, y1, z1) => b[0] <= x1 && b[3] >= x0 && b[1] <= y1 && b[4] >= y0 && b[2] <= z1 && b[5] >= z0
const PRISMA_ALCANCE = 15 * TK // (u) alcance de una consulta típica (pieza + gálibo); las mayores se completan en el acto
/** Etapa «prisma» de la precarga: prepara por porciones las cintas de todo tramo cuya caja corta la de algún tramo de
 *  `way` crecida en PRISMA_ALCANCE; true cuando están todas. */
export function prismaPaso(world, way, agotado) {
  const k = prismaCache(world); const m = PRISMA_ALCANCE
  for (const seg of way.segments) {
    const ua = k.porSeg.get(seg); if (ua == null) continue
    const a = k.units[ua].b
    for (let ui = 0; ui < k.units.length; ui++) {
      if (k.hechos[ui] || !cajaCorta(k.units[ui].b, a[0] - m, a[1] - m, a[2] - m, a[3] + m, a[4] + m, a[5] + m)) continue
      if (!prismaUnitPaso(k, ui, agotado)) return false
      if (agotado()) return false
    }
  }
  return true
}
const NUNCA_P = () => false
export function prismaLibre(world, c, r, own) {
  const k = prismaCache(world)
  const d = 3 * r + CALZADA_HALF + GALIBO_H + QUILLA + 2 * CLR_STEP + PRISMA_PAD
  for (let ui = 0; ui < k.units.length; ui++) {
    if (k.hechos[ui] || !cajaCorta(k.units[ui].b, c.x - d, c.y - d, c.z - d, c.x + d, c.y + d, c.z + d)) continue
    const t0 = performance.now(); prismaUnitPaso(k, ui, NUNCA_P); const dt = performance.now() - t0
    PRISMA_STATS.sincronos++; PRISMA_STATS.msSincrono += dt; PRISMA_STATS.maxSincrono = Math.max(PRISMA_STATS.maxSincrono, dt)
  }
  return prismInvasion(k.S, k.grid, c, r, own).i < 0
}/** Diagnóstico: cinta invadida por la esfera (o null). */
export function prismaQuien(world, c, r, own) {
  prismaLibre(world, c, r, own); const k = prismaCache(world); const { i, p } = prismInvasion(k.S, k.grid, c, r, own)
  return i < 0 ? null : { rib: k.S.ribs[k.S.R[i]], p }
}
// ─────────────────────────── recorte de berma (cuñas) ───────────────────────────
// La berma (terreno) y el bordillo de una cinta van 0.02-0.06 u POR ENCIMA del firme: donde dos carriles van fundidos o a
// medio abrir, la berma de uno se dibujaba sobre la calzada del vecino (cuñas del color del terreno sobre el firme).
// pista.jsx registra aquí el marco de cada muestra de cada carril del camino (bermaAdd) y, al emitir la malla, pregunta
// cuánto sitio hay a cada lado (bermaLibre) y con qué perfil dibujar (bermaPerfil): la berma se queda con la MITAD del
// hueco hasta el bordillo vecino (las dos se encuentran en medio, sin huecos) y, si las calzadas se solapan, el bordillo
// y el borde del firme se hunden bajo el firme vecino. tools/cunas.mjs lo mide con una prueba independiente.
export const BERMA = { off: false } // diagnóstico (Node): sin recorte, para medir el «antes»
const BERMA_CELL = 6 * TK // 28 u: claves de celda por debajo de 31 bits (un Map con claves mayores es lento)
const bermaKey = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512)
const BERMA_Y = 1.5 // (u) desnivel máximo entre firmes para que la berma de uno pueda verse sobre el otro
const BERMA_LAT = 0.05 // (0.3 dejaba una cuña en la primera muestra de cada apertura) (u) por debajo, el otro carril va sobre el mío (calzada única o continuación): no recorta
export function bermaIndice() { return { n: 0, V: [], rib: [], half: [], grid: new Map() } }
/** Registra la muestra (marco de superficie: pos, side, up, tangent) de la cinta `rib` (entero por carril y tramo). */
export function bermaAdd(ix, rib, pos, side, up, tangent, half) {
  const k = ix.n++
  ix.V.push(pos.x, pos.y, pos.z, side.x, side.y, side.z, up.x, up.y, up.z, tangent.x, tangent.y, tangent.z)
  ix.rib.push(rib); ix.half.push(half)
  const c = BERMA_CELL; const key = bermaKey(Math.floor(pos.x / c), Math.floor(pos.y / c), Math.floor(pos.z / c))
  let b = ix.grid.get(key); if (!b) ix.grid.set(key, b = []); b.push(k)
  return k
}
/** Sitio libre (u) a la izquierda (out[0]) y a la derecha (out[1]) de la muestra `k`: del borde de su bordillo al del
 *  bordillo de la cinta más cercana de otro carril que vaya a su altura (negativo: las calzadas se solapan). */
export function bermaLibre(ix, k, out = [Infinity, Infinity]) {
  out[0] = out[1] = Infinity
  if (BERMA.off) return out
  const V = ix.V; const o = k * 12; const c = BERMA_CELL; const E = CALZADA_HALF
  const px = V[o]; const py = V[o + 1]; const pz = V[o + 2]; const sx = V[o + 3]; const sy = V[o + 4]; const sz = V[o + 5]
  const ux = V[o + 6]; const uy = V[o + 7]; const uz = V[o + 8]; const rk = ix.rib[k]; const hk = ix.half[k]
  const x0 = Math.floor(px / c); const y0 = Math.floor(py / c); const z0 = Math.floor(pz / c)
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
    const b = ix.grid.get(bermaKey(x0 + dx, y0 + dy, z0 + dz)); if (!b) continue
    for (let q = 0; q < b.length; q++) {
      const j = b[q]; if (ix.rib[j] === rk) continue
      const p = j * 12; const ex = V[p] - px; const ey = V[p + 1] - py; const ez = V[p + 2] - pz
      const win = ix.half[j] + 0.5 * hk
      if (Math.abs(ex * V[p + 9] + ey * V[p + 10] + ez * V[p + 11]) > win) continue // no va a mi altura del recorrido
      const sS = Math.abs(V[p + 3] * sx + V[p + 4] * sy + V[p + 5] * sz); const tS = Math.abs(V[p + 9] * sx + V[p + 10] * sy + V[p + 11] * sz)
      const sU = Math.abs(V[p + 3] * ux + V[p + 4] * uy + V[p + 5] * uz); const tU = Math.abs(V[p + 9] * ux + V[p + 10] * uy + V[p + 11] * uz)
      if (Math.abs(ex * ux + ey * uy + ez * uz) > BERMA_Y + E * sU + win * tU) continue // a otro nivel: no es la misma superficie
      const lat = ex * sx + ey * sy + ez * sz
      const free = Math.abs(lat) - E * sS - win * tS - E
      if (Math.abs(lat) < BERMA_LAT) {
        // sobre mi eje: calzada única o continuación (no recorta), salvo que cruce en ángulo (empalme con quiebre)
        if (sS > 0.94) continue
        if (free < out[0]) out[0] = free
        if (free < out[1]) out[1] = free
        continue
      }
      const s = lat > 0 ? 1 : 0; if (free < out[s]) out[s] = free
    }
  }
  return out
}
/** Sitio libre de las muestras k0..k0+n de una tira, en L (izquierda) y R (derecha), tomando en cada muestra el mínimo
 *  con sus dos vecinas: la malla interpola entre muestras y la apertura empieza entre dos de ellas. */
export function bermaLibres(ix, k0, n, L, R) {
  const o = [0, 0]; const a = new Float32Array(n + 1); const b = new Float32Array(n + 1)
  for (let i = 0; i <= n; i++) { bermaLibre(ix, k0 + i, o); a[i] = Math.min(o[0], 99); b[i] = Math.min(o[1], 99) }
  for (let i = 0; i <= n; i++) {
    const p = Math.max(0, i - 1); const q = Math.min(n, i + 1)
    L[i] = Math.min(a[p], a[i], a[q]); R[i] = Math.min(b[p], b[i], b[q])
  }
}
/** Perfil de un lado de la cinta según su sitio libre: { w (ancho de berma), yH (borde del firme), yE (borde del
 *  bordillo), yM / yO (berma a media anchura y en su borde) }, alturas relativas al eje del firme. */
export function bermaPerfil(free, o = {}) {
  const T = RIBBON_TERR; const C = RIBBON_CURB
  const w = free >= 2 * T ? T : Math.max(0, free / 2); const q = Math.min(1, w / 0.4)
  const k1 = clamp(-free / C, 0, 1); const k2 = clamp((-free - C) / C, 0, 1)
  o.w = w; o.yH = 0.02 - 0.07 * k2; o.yE = 0.025 - 0.13 * k1 - 0.07 * k2
  o.yM = o.yE - 0.1 * (1 - q); o.yO = (o.yE - 0.2) + (-0.08 - (o.yE - 0.2)) * q
  return o
}
export const clearanceGridDe = (S) => clearanceGrid(S)
/** Solo pruebas: veredicto con la rejilla global de todo el mundo (referencia para la perezosa). */
export function prismaLibreGlobal(world, c, r, own, S = clearanceSamples(world), grid = clearanceGrid(S)) {
  return prismInvasion(S, grid, c, r, own).i < 0
}
export function structureIntrusions(S, items, { maxList = 200, envolvente = false } = {}) {
  const { ribs, R } = S; const grid = clearanceGrid(S)
  const out = { n: 0, worst: 0, at: '', list: [] }
  const tag = (i) => { const r = ribs[R[i]]; return `w${r.way.idx} ${r.seg.kind}/r${r.seg.route} L${r.lane}@${((i - r.start) / r.n).toFixed(2)}` }
  for (const it of items) {
    // piezas con volumen detallado (arcos: cadena de esferas sobre la U): invade si invade alguna parte
    let worst = 0; let wi = -1
    for (const q of (envolvente || !it.partes) ? [{ c: it.center, r: it.r }] : it.partes) { const v = prismInvasion(S, grid, q.c, q.r, it); if (v.i >= 0 && (wi < 0 || v.p > worst)) { worst = v.p; wi = v.i } }
    if (wi >= 0) {
      out.n++
      if (worst > out.worst) Object.assign(out, { worst, at: `${it.kind} w${it.way?.idx ?? it.way} L${it.lane} en ${tag(wi)}` })
      if (out.list.length < maxList) out.list.push({ kind: it.kind, item: it, i: wi, p: worst })
    }
  }
  return out
}

// Repulsión: cada par de muestras en choque empuja sus cintas en direcciones opuestas, sobre los vértices de la trenza.
// Entre tramos distintos se mueve el haz entero (todos los carriles del tramo a la vez: no se aprietan contra sus
// hermanos); entre carriles del mismo tramo, o una cinta consigo misma, sólo esos carriles. Cada desplazamiento se suaviza
// a lo largo del tramo (curva continua y transitable), se ancla a 0 en las puntas (las uniones no se mueven) y un resorte
// lo devuelve hacia la forma original. Se repite hasta 0 choques o RELAX_IT pasadas.
const RELAX_IT = 60
const RELAX_MARGIN = JOINT_SEP - RIBBON_CLEAR // (u) se separa un poco más de RIBBON_CLEAR: el dibujo interpola entre vértices
const RELAX_DONE = 0.3 * TK // (u) se para cuando ningún par fuera de uniones queda a menos de RIBBON_CLEAR + esto
const RELAX_PIN = 12 * TK // (4·TK: las cintas empujadas volvían a su punta en 19 u y quebraban 47-72° en salida/llegada; con 12·TK, < 5°) (u) rampa de anclaje en cada punta
const RELAX_SPRING = 0.004
const RELAX_SIG = 6 // (vértices, ~1.5 u cada uno) ancho de la campana con que se reparte cada empuje
const RELAX_K = 18
// empuje de cada par en choque, sobre su déficit: más que el déficit porque el suavizado gaussiano lo reparte y lo diluye
// (con la trenza abierta cerca de las uniones hay más pares; 3.5 converge en la mitad de pasadas que 1.5)
const RELAX_PUSH = 3.5
const RELAX_EPS = 0.03 * TK // (u) una muestra desplazada menos que esto desde su última búsqueda conserva sus pares
function relaxRibbons(world) {
  const t0 = performance.now()
  const S = braidRibbons(world); const { ribs, X, Y: Yy, Z, R } = S; const N = X.length
  const TT = { braid: performance.now() - t0, pre: 0, g0: 0, carry: 0, movgrid: 0, gather: 0, judge: 0, force: 0, push: 0 }; let tq = performance.now(); const lap = (k) => { const n = performance.now(); TT[k] += n - tq; tq = n }
  // tramos: desplazamiento común del haz (G) y lista de sus cintas; la zona cerrada la representa el primer carril
  const segs = new Map(); const shadow = S.shadow = new Uint8Array(N)
  for (const r of ribs) {
    let g = segs.get(r.seg)
    if (!g) {
      segs.set(r.seg, g = { ribs: [], n: r.n, ds: r.seg.length / r.n, D: new Float32Array((r.n + 1) * 3), F: new Float32Array((r.n + 1) * 3), c: new Uint16Array(r.n + 1), on: false })
    } else for (let i = 0; i <= r.n; i++) if (i < r.closed[0] || r.n - i < r.closed[1]) shadow[r.start + i] = 1
    g.ribs.push(r); r.g = g
  }
  const D = new Float32Array(N * 3); const F = new Float32Array(N * 3); const cnt = new Uint16Array(N)
  const pinOf = (i, n, ds) => smooth01((Math.min(i, n - i) * ds) / RELAX_PIN)
  const G = Array.from({ length: RELAX_K + 1 }, (_, d) => Math.exp(-(d * d) / (2 * RELAX_SIG * RELAX_SIG)))
  // reparte los empujes (F, promediados por c) en campanas gaussianas de amplitud completa sobre A (desde el índice o):
  // cerca de un choque manda la media de los empujes vecinos; lejos, decae. Luego ancla las puntas y aplica el resorte.
  const push = (A, Fv, c, fo, o, n, ds) => {
    for (let j = 0; j <= n; j++) {
      let sx = 0; let sy = 0; let sz = 0; let sw = 0
      for (let i = Math.max(0, j - RELAX_K); i <= Math.min(n, j + RELAX_K); i++) {
        const q = fo + i; if (!c[q]) continue
        const w = G[Math.abs(i - j)] / c[q]; sw += G[Math.abs(i - j)]; sx += w * Fv[q * 3]; sy += w * Fv[q * 3 + 1]; sz += w * Fv[q * 3 + 2]
      }
      const k = sw > 0 ? Math.min(1, sw) / sw : 0; const t = (o + j) * 3; const pw = pinOf(j, n, ds) * (1 - RELAX_SPRING)
      A[t] = (A[t] + sx * k) * pw; A[t + 1] = (A[t + 1] + sy * k) * pw; A[t + 2] = (A[t + 2] + sz * k) * pw
    }
  }
  const hitD = RIBBON_CLEAR + RELAX_MARGIN; const L2 = hitD * hitD; const act = new Uint8Array(ribs.length); const live = new Set()
  // cada pasada busca los pares de las muestras de tramos que se mueven contra las demás que se mueven (posición actual)
  // y contra las quietas (rejilla fija de la posición inicial)
  const still = sampleGrid(S, hitD, (i) => !shadow[i])
  // muestras ya desplazadas (moved) y, de ellas, las sucias (dirty): se movieron más de RELAX_EPS desde su última búsqueda
  // de vecinos. Sólo las sucias buscan vecinos de nuevo; los pares de las demás se arrastran de la pasada anterior con la
  // distancia recalculada (un par nuevo entre dos limpias se pierde a lo sumo por 2·RELAX_EPS, dentro de RELAX_MARGIN).
  const moved = new Uint8Array(N); const dirty = new Uint8Array(N); let prev = null
  const LX = Float64Array.from(X); const LY = Float64Array.from(Yy); const LZ = Float64Array.from(Z); const E2 = RELAX_EPS * RELAX_EPS
  // muestras (no fundidas) de los tramos que se mueven: la rejilla de las movidas solo las recorre a ellas
  const liveIds = []
  const wake = (g) => { g.on = true; live.add(g); for (const x of g.ribs) { act[x.idx] = 1; for (let i = 0; i <= x.n; i++) if (!shadow[x.start + i]) liveIds.push(x.start + i) } }
  let it = 0; let left = 0
  for (; it < RELAX_IT; it++) {
    let pairs
    if (!it) { lap('pre'); pairs = gatherPairs(S, hitD, still); lap('g0') }
    else {
      pairs = new Map()
      for (const [k, l] of prev) {
        let a = null
        for (let q = 0; q < l.length; q += 3) {
          const i = l[q]; const j = l[q + 1]; if (dirty[i] || dirty[j]) continue
          let d = l[q + 2]
          if (moved[i] || moved[j]) { const d2 = (X[i] - X[j]) ** 2 + (Yy[i] - Yy[j]) ** 2 + (Z[i] - Z[j]) ** 2; if (d2 >= L2) continue; d = Math.sqrt(d2) }
          (a ||= []).push(i, j, d)
        }
        if (a) pairs.set(k, a)
      }
      lap('carry')
      const mov = sampleGrid(S, hitD, (i) => moved[i], liveIds)
      lap('movgrid')
      for (let q = 0; q < mov.items.length; q++) {
        const i = mov.items[q]; if (!dirty[i]) continue
        nearCells(S, mov, i, (j) => { if (j > i || !dirty[j]) testPair(S, Math.min(i, j), Math.max(i, j), L2, pairs) })
        nearCells(S, still, i, (j) => { if (!moved[j]) testPair(S, Math.min(i, j), Math.max(i, j), L2, pairs) })
      }
    }
    prev = pairs; lap('gather')
    const { hits } = judgePairs(S, pairs, hitD); lap('judge')
    left = hits.length / 3
    if (globalThis.__RELAX_DBG) globalThis.__RELAX_DBG.push({ it, left, hits: hits.slice(0, 3000), t: performance.now() - t0, S })
    let deep = 0; for (let q = 2; q < hits.length; q += 3) if (hits[q] < RIBBON_CLEAR + RELAX_DONE) deep++
    if (!deep || globalThis.process?.env?.NO_RELAX) break // lo que queda ya pasa la medida con holgura: no se gastan más pasadas en el margen
    F.fill(0); cnt.fill(0)
    for (const g of live) { g.F.fill(0); g.c.fill(0) }
    for (let q = 0; q < hits.length; q += 3) {
      const a = hits[q]; const b = hits[q + 1]; const d = hits[q + 2]; const m = (hitD - d) * RELAX_PUSH
      const A = ribs[R[a]]; const B = ribs[R[b]]
      let nx = X[a] - X[b]; let ny = Yy[a] - Yy[b]; let nz = Z[a] - Z[b]
      if (d > 1e-3) { nx /= d; ny /= d; nz /= d } else { const o = (a - A.start) * 3; nx = A.O[o]; ny = A.O[o + 1]; nz = A.O[o + 2]; const l = Math.hypot(nx, ny, nz); if (l > 1e-6) { nx /= l; ny /= l; nz /= l } else { nx = 0; ny = 1; nz = 0 } }
      for (const [r, s, sg, o] of [[A, a, 1, b], [B, b, -1, a]]) {
        if (A.seg !== B.seg) {
          // el haz se aparta desde la muestra ajena hacia su propio eje (carril central): si la otra cinta lo atraviesa
          // por dentro, sus carriles empujarían en sentidos opuestos y se anularían
          const g = r.g; const i = s - r.start; const c = g.ribs[0].start + i
          let ex = X[c] - X[o]; let ey = Yy[c] - Yy[o]; let ez = Z[c] - Z[o]; const el = Math.hypot(ex, ey, ez)
          if (el > 0.3 * TK) { ex /= el; ey /= el; ez /= el } else { ex = sg * nx; ey = sg * ny; ez = sg * nz }
          g.F[i * 3] += ex * m; g.F[i * 3 + 1] += ey * m; g.F[i * 3 + 2] += ez * m; g.c[i]++
          if (!g.on) wake(g)
        } else {
          F[s * 3] += sg * nx * m; F[s * 3 + 1] += sg * ny * m; F[s * 3 + 2] += sg * nz * m; cnt[s]++
          if (!r.g.on) wake(r.g)
        }
      }
    }
    lap('force')
    for (const g of live) {
      push(g.D, g.F, g.c, 0, 0, g.n, g.ds)

      const rep = g.ribs[0]
      for (const r of g.ribs) {
        const s0 = r.start
        push(D, F, cnt, s0, s0, r.n, g.ds)

        for (let i = 0; i <= r.n; i++) {
          const s = s0 + i; const o = i * 3
          if (shadow[s]) { const t = rep.start + i; D[s * 3] = D[t * 3]; D[s * 3 + 1] = D[t * 3 + 1]; D[s * 3 + 2] = D[t * 3 + 2] }
          X[s] = r.P[o] + r.O[o] + g.D[o] + D[s * 3]; Yy[s] = r.P[o + 1] + r.O[o + 1] + g.D[o + 1] + D[s * 3 + 1]; Z[s] = r.P[o + 2] + r.O[o + 2] + g.D[o + 2] + D[s * 3 + 2]
          if (!moved[s] && Math.abs(g.D[o]) + Math.abs(g.D[o + 1]) + Math.abs(g.D[o + 2]) + Math.abs(D[s * 3]) + Math.abs(D[s * 3 + 1]) + Math.abs(D[s * 3 + 2]) > 1e-3) moved[s] = 1
          dirty[s] = 0
          if (moved[s] && (X[s] - LX[s]) ** 2 + (Yy[s] - LY[s]) ** 2 + (Z[s] - LZ[s]) ** 2 > E2) { dirty[s] = 1; LX[s] = X[s]; LY[s] = Yy[s]; LZ[s] = Z[s] }
        }
      }
    }
    lap('push')
  }
  // se fija el desplazamiento en la trenza: laneFrame, la sim y la pista lo leen de ahí
  for (const g of live) {
    for (const r of g.ribs) for (let i = 0; i <= r.n; i++) for (let k = 0; k < 3; k++) r.P[i * 3 + k] += g.D[i * 3 + k] + D[(r.start + i) * 3 + k]
    const seg = g.ribs[0].seg; seg._braid.len = []; seg._braid.curves = []
    for (const sw of seg.switches || []) delete sw._arc
  }
  world.relax = { it, left, segs: live.size, ms: Math.round(performance.now() - t0) }; world.relaxT = Object.fromEntries(Object.entries(TT).map(([k, v]) => [k, Math.round(v)])); world.relaxT.N = N; world.relaxT.pares = [...prev.values()].reduce((a, l) => a + l.length / 3, 0); world.relaxT.listas = prev.size
  return S
}
// ───────────────────────── contrato world.colision ─────────────────────────
// world.colision = { libre(p, r, ignora), cercano(p) } (p: THREE.Vector3). libre: true si una esfera de radio r en p no toca
// ninguna cinta visible (semiancho RIBBON_HALF) ni ningún tubo (seg.radius alrededor del eje de los tramos con tubo).
// ignora = { way, seg, lane } (objetos o índices; los que se den deben coincidir todos): no choca con esa cinta; el tubo
// de un tramo se ignora si coinciden way/seg. ignora = { way, si, lane } (si = índice del tramo en el camino): se ignoran
// los tubos de los tramos si-1..si+1 y, si se da lane, ese carril en ellos (sin lane, las cintas sí cuentan). cercano(p): { d, way, seg, lane } de la cinta más cercana (d = distancia a
// la línea de su superficie), o null a más de COL_FAR. Índice por celdas: cada consulta mira un vecindario fijo, O(1).
const COL_CELL = 4 * TK
const COL_FAR = 24 * TK
export function indexarColisiones(world, S = braidRibbons(world)) {
  const { ribs, X, Y: Yy, Z, R } = S
  // tubos: ejes de los tramos sin vuelo, como una "cinta" más de radio seg.radius
  const tubes = []; const tx = []; const P = new THREE.Vector3()
  for (const way of world.ways) for (const seg of way.segments) {
    if (seg.air) continue
    const n = Math.max(4, Math.ceil(seg.length / RIB_STEP)); const t = { way, seg, start: tx.length / 3, n }
    for (let i = 0; i <= n; i++) { seg.curve.getPointAt(i / n, P); tx.push(P.x, P.y, P.z) }
    tubes.push(t)
  }
  const cell = (v) => Math.floor(v / COL_CELL)
  const grid = new Map(); const tgrid = new Map()
  const add = (g, x, y, z, i) => { const k = cellKey(cell(x), cell(y), cell(z)); let b = g.get(k); if (!b) g.set(k, b = []); b.push(i) }
  for (let i = 0; i < R.length; i++) add(grid, X[i], Yy[i], Z[i], i)
  const tR = new Int32Array(tx.length / 3)
  tubes.forEach((t, ti) => { for (let i = 0; i <= t.n; i++) { tR[t.start + i] = ti; add(tgrid, tx[(t.start + i) * 3], tx[(t.start + i) * 3 + 1], tx[(t.start + i) * 3 + 2], t.start + i) } })
  const same = (a, b) => b == null || a === b || a?.idx === b
  // con `si` (índice del tramo en su camino) cuentan también los tramos vecinos (si ± 1): el objeto vive en la unión
  const near = (o, ig) => same(o.way, ig.way) && Math.abs(o.way.segments.indexOf(o.seg) - ig.si) <= 1
  const skip = (o, ig) => ig && (ig.si != null ? ig.lane != null && o.lane === ig.lane && near(o, ig)
    : (ig.way != null || ig.seg != null || ig.lane != null) && same(o.way, ig.way) && same(o.seg, ig.seg) && (ig.lane == null || o.lane === ig.lane))
  // distancia de p al trozo de polilínea [i, i+1] (o al punto si es el último)
  const segDist = (px, py, pz, A, i, last) => {
    const ax = A(i, 0); const ay = A(i, 1); const az = A(i, 2)
    if (last) return Math.hypot(px - ax, py - ay, pz - az)
    const bx = A(i + 1, 0) - ax; const by = A(i + 1, 1) - ay; const bz = A(i + 1, 2) - az
    const l2 = bx * bx + by * by + bz * bz; const t = l2 > 0 ? clamp(((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / l2, 0, 1) : 0
    return Math.hypot(px - ax - bx * t, py - ay - by * t, pz - az - bz * t)
  }
  const RA = (i, k) => (k === 0 ? X[i] : k === 1 ? Yy[i] : Z[i]); const TA = (i, k) => tx[i * 3 + k]
  const ribLast = (i) => i === ribs[R[i]].start + ribs[R[i]].n
  // visita las muestras de celdas a distancia de Chebyshev `ring` (ring 0 = la propia celda)
  const visitRing = (g, p, ring, fn) => {
    const x = cell(p.x); const y = cell(p.y); const z = cell(p.z)
    for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) for (let dz = -ring; dz <= ring; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== ring) continue
      const b = g.get(cellKey(x + dx, y + dy, z + dz)); if (b) for (const i of b) fn(i)
    }
  }
  const maxTube = Math.max(0, ...world.ways.map((w) => w.params.radius))
  function libre(p, r = 0, ignora = null) {
    const lim = r + RIBBON_HALF; const rings = Math.ceil((lim + RIB_STEP) / COL_CELL)
    for (let g = 0; g <= rings; g++) {
      let hit = false
      visitRing(grid, p, g, (i) => {
        if (hit) return
        const rb = ribs[R[i]]; if (skip(rb, ignora)) return
        if (segDist(p.x, p.y, p.z, RA, i, ribLast(i)) < lim || (i > rb.start && segDist(p.x, p.y, p.z, RA, i - 1, false) < lim)) hit = true
      })
      if (hit) return false
    }
    const tr = Math.ceil((r + maxTube + RIB_STEP) / COL_CELL)
    for (let g = 0; g <= tr; g++) {
      let hit = false
      visitRing(tgrid, p, g, (i) => {
        if (hit) return
        const t = tubes[tR[i]]; if (ignora && (ignora.si != null ? near(t, ignora) : same(t.way, ignora.way) && same(t.seg, ignora.seg) && (ignora.way != null || ignora.seg != null))) return
        const last = i === t.start + t.n
        if (segDist(p.x, p.y, p.z, TA, i, last) < r + t.seg.radius) hit = true
      })
      if (hit) return false
    }
    return true
  }
  function cercano(p) {
    let best = null
    for (let g = 0; g * COL_CELL <= COL_FAR; g++) {
      if (best && (g - 1) * COL_CELL > best.d + RIB_STEP) break
      visitRing(grid, p, g, (i) => {
        const d = segDist(p.x, p.y, p.z, RA, i, ribLast(i))
        if (!best || d < best.d) { const rb = ribs[R[i]]; best = { d, way: rb.way, seg: rb.seg, lane: rb.lane } }
      })
    }
    return best && best.d <= COL_FAR ? best : null
  }
  world.colision = { libre, cercano }
  return world.colision
}

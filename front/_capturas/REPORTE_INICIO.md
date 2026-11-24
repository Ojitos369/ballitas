# REPORTE INICIO — arranque progresivo de la pantalla principal

Pedido: «Tarda mucho al iniciar en la pantalla principal. Puedes hacer que cargue poco a poco para que no se sienta lento y que se vea que carga desde el inicio?»

## Qué cambió
- `index.html`: indicador `#carga` (bolita, giro, barra con brillo) visible antes de que cargue el JS; anima solo transform/opacity (compositor), sigue vivo durante trabajo síncrono.
- `Panels/Carga.jsx`: maneja el indicador sin React (`avanceCarga`, `terminarCarga`), etapas reales (mapa, planetas, caminos, curvas, carriles, conexión, estrellas, planetas, caminos, ballitas, detalles), barra que nunca retrocede, baja al pie al aparecer la escena y se retira con fundido; tope de 45 s.
- `Core/world.js`: `buildWorld` pasa a generador interno (`buildWorldGen`) con la misma secuencia; `buildWorldAsync` cede el hilo cada 12 ms y deja el mundo preparado para el siguiente `buildWorld(seed)` (la sim/remoto no lo rehacen). `soloPicks` para el worker (se salta sinuoso y colisiones, que no cambian las elecciones). La versión síncrona sigue igual para Node/servidor. Prueba `mundoAsync.test.js`: misma huella y mismos picks, >50 cesiones, entrega única.
- `Pages/Main/index.jsx`: `Main` encadena cargarMundo → buildWorldAsync → crearMundo con avance continuo (sin pantallas de texto congeladas).
- `World3D/arranque.js` (`useEscalonado`) + `Scene.jsx`/`Nodes.jsx`/`Paths.jsx`: escena por etapas; fondo primero, luego un planeta por cuadro, un camino por cuadro (puertas y Precalentar al final), ballitas una por cuadro. Si el cuadro previo pasó de 50 ms se espera un cuadro.
- `Scene.jsx`: PostFX montado desde el primer cuadro (montarlo al final recompilaba todos los materiales en un cuadro: 14,8 s con caché de sombreadores fría); el calentado global (`calentar`) empieza al terminar el arranque, para que cubra todo lo montado.
- Probado y descartado: montar 3 unidades por cuadro con holgura (<25 ms): longtasks 1,0-1,2 s y escena completa más tarde (rama3 en la tabla). Revertido.

## Sonda
`_capturas/inicio_sonda.mjs` (Edge real, build de producción, `vite preview` 4311, candado, cierre en finally) y `_capturas/inicio_medir.ps1`. Datos crudos: `_capturas/inicio/inicio.jsonl` (primera sesión, equipo con memoria al límite) y `_capturas/inicio/t2/inicio.jsonl` (tanda final). main construido desde `main` (a161d84) en `dist_main`.

Nota de método: cada corrida abre un perfil nuevo; r0 es siempre con caché de sombreadores fría (primera visita real), r1-r2 con caché tibia. La captura «500 ms» sale cuando el hilo la deja (columna `caps`).

## Tabla (escritorio 1366×768, `?local=1`, caché de picks; tanda t2, misma sesión de equipo)
| métrica | main r1 / r2 | rama (final, rama2) r1 / r2 | meta |
|---|---|---|---|
| t_avance_visible | 342 / 327 ms | 97 / 78 ms | ≤ 300 ms ✔ |
| FCP | 364 / 340 ms | 124 / 112 ms | — |
| t_primer_cuadro_3d | 4905 / 5029 ms | 3625 / 3599 ms (73 %) | ≤ 40 % y ≤ 2,5 s ✘ |
| mayor longtask 0-20 s | 2425 / 2621 ms | 688 / 692 ms (27 %) | ≤ 30 % ✔ |
| mayor intervalo sin cuadro | 2427 / 2623 ms | 762 / 746 ms | ≤ 400 ms ✘ |
| t_escena_completa (sonda) | 5436 / 5543 ms | 6628 / 6732 ms (+22 %) | ≤ +15 % ✘ |
| a 25 s: mallas / triángulos | 149 / 165788, 149 / 160508 | 149 / 155036, 149 / 162236 | ±5 % ✔ (−3 a +1 %) |
| FPS 30-40 s | 104,6 / 96,0 | 94,9 / 92,4 | ≥ −3 % ✘ (−7 %; ruido entre corridas ±15 %) |

Caché de sombreadores fría (r0, primera visita):
| | main | rama2 | rama3 |
|---|---|---|---|
| mayor longtask | 16 696 ms (primer cuadro con todo el mundo) | 13 362 ms (al montar el primer planeta) | 9 319 ms |
| t_primer_cuadro_3d | 27 967 ms | 12 630 ms | 12 030 ms |
| intervalo sin cuadro | 2 270 ms | 2 427 ms | 2 035 ms |

Móvil 390×844, CPU ×4 (solo rama3; main solo tiene r0 de la primera sesión): rama r1: avance 107 ms, primer cuadro 3D 12,2 s, longtask máx 2,4 s, escena completa 24,2 s; main r0 (sesión 1): avance 1692 ms, primer cuadro 3D 45,8 s, longtask 11,6 s.

## Capturas (abiertas y juzgadas)
- `t2/rama2L_desk_cache_r1_500ms.png` (tomada a 3,3 s): HUD, indicador «Encendiendo las estrellas…» con barra al 65 %.
- `t2/rama2L_desk_cache_r1_5000ms.png`: planetas y caminos ya dibujados, indicador discreto al pie «Tendiendo los caminos…».
- `t2/rama2L_desk_cache_r1_25000ms.png`: escena completa, sin indicador; equivalente a main (149 mallas, 155 k triángulos).
- También 2 s, 10 s y 20 s en la misma carpeta, y las de main (`mainL_*`).

## No cumplido / pendientes
- Primer cuadro 3D ≤ 2,5 s: no. Lo limita la construcción del mundo (~2,5-3 s de CPU en el hilo, ahora a trozos sin congelar). Bajarlo exige montar el Canvas antes de tener el mundo o construir el mundo completo en el worker y transferirlo.
- Intervalo sin cuadro ≤ 400 ms: queda ~750 ms (cálculos de un solo bloque: un camino o ballita con su primer enlace de programas).
- Con caché de sombreadores fría siguen bloques de 9-13 s al compilar los primeros planetas (traducción ANGLE síncrona); envolver Planet en `Precompilado` (compilación paralela) es el siguiente paso propuesto, sin medir.
- Escena completa +22 % (ballitas reveladas por Precompilado una por cuadro); el indicador cubre ese tramo.
- FPS a 30-40 s −7 % frente a main en la tanda; dentro del ruido observado, sin confirmar.

Conocimiento consultado: rendimiento_web/precarga_por_etapas_con_presupuesto, rendimiento_web/revelado_urgente_frente_a_calentado_de_fondo, rendimiento_web/aparicion_gradual_en_el_borde_de_recorte, medicion_y_pruebas/sondas_de_navegador_con_candado, medicion_y_pruebas/rendimiento_con_evidencia_de_lo_dibujado.

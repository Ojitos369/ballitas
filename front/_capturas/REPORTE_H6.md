# REPORTE H6 — detalles del planeta, primer cuadro, salida (2026-11-19, 01:31-)

## Bitácora
- 01:40 Causa del horizonte negro: no era el foco sino el casco de contorno del planeta (`outlineMat`, BackSide a 1.045 R, Nodes.jsx `Planet`): visto rasante desde la calle es una franja negra entre el limbo y el cielo. Se oculta con k ≥ 0.5 (solo en el planeta enfocado; mapa y camino sin cambio).
- 01:45 Detalles del bioma (mundos/detallesBioma.js): dos InstancedMesh por planeta («alto»: árbol, abeto, cactus, poste, cristal; «bajo»: arbusto, roca, boya, brasa), un único material conFoco compartido, a 1.5-4 u del eje de la calle. 77-90 piezas por planeta. Visibles solo con k > 0.02.
- 01:45 Salida (`toPort`): el foco quita entero lo que está a < 1.6 u de la cámara y lo del primer tramo del cono cámara→ballita; la trama queda solo junto a la ballita (mundos/foco.js).
- 01:50 Precalentado: FOCO.llegada = planeta al que viaja la seguida; su calle y sus detalles se dibujan durante el viaje encogidos (escala 1e-3) dentro de la esfera, para subir programas y búferes antes de entrar.
- 02:02 r3: los detalles salían casi negros (color lineal sin luz en el lado nocturno) y muy pocos junto a la ruta (el despeje de la ciudad crece con el planeta: 15-21 u alrededor de destinos y puertos). Arreglo: relleno 1.0 y despeje propio a escala de ballita (3.2-4.5 u).

## Primer cuadro al entrar (primer_cuadro.mjs, escritorio, 3×)
- Rama r3 (01:56): 4 entradas, peor cuadro en ±3 s: 42, 33, 83, 50 ms; mallas visibles 1 s antes / 2 s después: 805/628, 781/636, 697/563, 743/705.
- Nota: la captura de 975 ms (movil_00 de r3m) es el arranque de la app (123 texturas, vida 0), no una entrada a planeta.
- Main (02:09, con pnpm test corriendo a la vez durante parte de la tanda): 4 entradas, peor cuadro 67, 50, 75, 67 ms; mallas visibles 644/553, 679/669, 631/585, 811/786.
- Las dos ramas están por debajo de 150 ms. El cuadro de 900 ms de la sesión 5 no se reproduce en entradas reales: es el arranque de la app.

## No regresión (vistas_cap.mjs, 1400×900)
- Mapa: rama 271-275 llamadas y 213 742-214 606 triángulos; referencia 97c26a7: 272-277 y 213 958-215 038. Abrí h6_vistas/rama_mapa1.jpg y ref_mapa1.jpg: son idénticas (mismos planetas, rótulos y caminos).
- Vista camino: rama 321/321 llamadas, 786 930/786 716 triángulos; referencia 334/321 y 786 868/786 716. Iguales en cifras; las capturas camino1 y camino2 no las abrí.

## Capturas finales (h6_r4m, móvil)
- movil_00_Alba_toDest_600: la ballita está en la plaza beige del destino y hay un rótulo arriba. Detrás se ven las pistas neón de camino y el cielo; no se ve la franja negra. No hay detalles del bioma a la vista y el mar solo se reconoce por el suelo azul.
- movil_04_Brasa_toPort_600: calle, lava y la ballita grande. A la derecha, en el horizonte, se ven los postes del bioma neón, pero salen oscuros. La trama del casco del puerto todavía vela unos 30 % de la parte superior.
- liso: 16.3, 24.9, 29.8, 28.5 y 10.6 % (2 de 5 por encima del 25 %).

## Sesión 2 (2026-11-19, 03:08-03:48)

### Causa del negro y arreglo
- El material de detalles era blanco y dependía de `instanceColor` (setColorAt en el useLayoutEffect de `Instanced`), compartido por todos los planetas. Con la sonda negro2.mjs las dos InstancedMesh de detalles enfocadas tienen 55-85 instancias (más de 48, así que el InstanceCuller las compacta), un solo programa y escala 1. No reproduje el fallo exacto del atributo; quité la dependencia entera.
- Ahora el color es por VÉRTICE: cada malla de detalles lleva su propia geometría clonada con `color` (tono A) y `aTonoB` (tono B + emisión). El material compartido (vertexColors, un programa, clave `detalle-v2|foco-v2`) elige A o B por instancia con un hash de la traslación de `instanceMatrix`. Emisión en neón bajo (rosa/cian, 0.7), volcán bajo (0.55) y cristal (0.15). Tonos subidos: poste neón #7d8bc4, cono volcán #8a5f52, bosque #3f8f4c, sombrío #8473a8. Hay además una guarda NaN al final del fragmento.
- Resultado: los conos del bosque se ven verdes (s2a/movil_02_Delta_toPort_600.jpg). En capturas siguen apareciendo manchas redondas oscuras: en Brasa (neón, sin piezas redondas) no pueden ser detalles; en Delta (bosque, bola baja) no está confirmado. La sonda A/B quedó invalidada porque el escenario se movió entre A y B (la evaluación congeló un cuadro, FPS 1.4).

### Cámara en toPort (Scene.jsx)
- Solo en la fase toPort con destKind «puerto»: cabeceo extra de 0.5 rad, que entra con smoothstep entre 10 y 3.5 u del puerto, con resorte. Las fases toDest y at no cambian.
- s2f: en las 5 capturas toPort de móvil el casco no vela la pantalla (0 % a ojo) y la ballita queda en cuadro (5/5).

### Medición final (CPU a 49 % por otro delegado durante la tanda de rendimiento)
- planeta_vista móvil (s2f, 9 capturas, 3 planetas): FPS 64-98, llamadas 137-337, triángulos 0.39-1.31 M, liso 11.1/19.4/29.9/23.8/37.3/22.1/33.5/39.1/18.1 % (6 de 9 por debajo del 30 %).
- entrada.mjs 3: peor cuadro 171 ms en la rep. 0 (carga en frío) y 46-53 ms en las reps. 1-2. estable.mjs 2: ballita 60 y 66 FPS.
- ocl.mjs móvil (s2o): ocluida 0 %, útil 100 %, tapada 22 %.
- pnpm test: 67/67. vite build: código de salida 0.
- No hubo tanda de escritorio ni comparación con main en esta sesión por falta de tiempo.

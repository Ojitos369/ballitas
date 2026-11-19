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

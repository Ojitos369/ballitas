---
color: "#7E57C2"
---

# Reporte PIEZA VEL

Conocimiento consultado: ninguno aplica (módulos revisados: rendimiento_web, geometria_procedural, ui_visual, grafica_3d, medicion_y_pruebas, video_por_codigo). Leída `medicion_y_pruebas/mds/sondas_de_navegador_con_candado.md` antes de navegador.

## Cambios y verificaciones

- La velocidad acotada, control `ritmo`, vacíos acelerados, protocolo y UI están en `a88d37e`; `main` integrado en `47fbafc`.
- Afiné ETA por velocidad armónica ponderada por longitud y permití usar W/S y flechas sobre el deslizador. El bundle del servidor se regeneró.
- `npx vite build`: correcto, 671 módulos; advertencia existente de chunk >500 kB.
- `node --test src/Core/sim.test.js`: 38/38 correctas (137,153 ms).
- `node --test src/Core/protocolo.test.js src/Components/Control/mundoFalso.test.js`: 7/7 correctas (42,327 ms).
- `pnpm test` se inició dos veces, pero se interrumpió tras largos periodos sin salida; suite completa no verificada.
- No se completaron mediciones posteriores de distribución/duración/muertes/población, pruebas del cliente contra servidor ni validación en navegador. Las métricas de línea base disponibles de la corrida previa: detalle p5/mediana/p95/máx 51,93/139,75/358,67/714,18 u/s; vacío 92,79/305,81/631,99/851,26 u/s; tiempo detalle/vacío 85,38/14,62 %; muertes 0,0133/min; población media 9,98. La duración media previa y todas las métricas posteriores quedan pendientes.

## Pendiente

Completar medición comparativa, suite completa, cliente compartido y sonda de navegador; revisar saltos de cámara, confirmar huella y actualizar tabla con datos medidos. No se presentan como cumplidas las metas que dependen de esas verificaciones.

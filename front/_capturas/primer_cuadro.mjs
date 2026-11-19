// Primer cuadro al entrar a un planeta: sigue a la ballita seleccionada (tecla 3); si está en planeta, cambia a
// otra de la barra inferior que esté en `travel`. En la página, un bucle rAF guarda el tiempo de cada cuadro; en
// cada cambio travel → fase de planeta registra el peor cuadro en ±3 s, y mallas visibles/triángulos 1 s antes
// y 2 s después. Siempre cierra el navegador.
// uso: node primer_cuadro.mjs <url> [segundos=180] [viewport=desk|movil] [carpeta capturas]
import { chromium } from 'file:///C:/Users/ojito/AppData/Local/Temp/claude/16c39c74d688ef56/66ad59e0-d323-4be2-8707-8e648cba3105/scratchpad/pw/node_modules/playwright-core/index.mjs'
import { mkdirSync } from 'node:fs'

const [url, secsArg = '180', vp = 'desk', dir = ''] = process.argv.slice(2)
if (dir) mkdirSync(dir, { recursive: true })
const VPS = {
  desk: { viewport: { width: 1400, height: 900 } },
  movil: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true },
}
const guardia = setTimeout(() => process.exit(2), 10 * 60 * 1000)
const b = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1400,950', '--ignore-gpu-blocklist'] })
try {
  const ctx = await b.newContext(VPS[vp] ?? VPS.desk)
  const p = await ctx.newPage()
  const errs = []
  p.on('pageerror', (e) => errs.push(e.message))
  await p.goto(url)
  await p.waitForFunction(() => window.__ballitasDebug?.gl && window.__ballitasDebug?.cam, null, { timeout: 90000 })
  await p.waitForTimeout(6000)
  await p.keyboard.press('3')
  await p.waitForTimeout(1500)
  // 3x para que lleguen más ballitas en la ventana (igual en main y en la rama)
  await p.locator('.velocidad button', { hasText: '3' }).first().click().catch(() => {})
  await p.evaluate(() => {
    const d = window.__ballitasDebug
    const PL = new Set(['toDest', 'at', 'toPort'])
    const R = (window.__pc = { dts: [], ev: [], snap: null })
    const contar = () => {
      let vis = 0
      d.scene.traverse((o) => {
        if (!o.isMesh) return
        let v = o.visible
        for (let a = o.parent; a && v; a = a.parent) v = a.visible
        if (v) vis++
      })
      const i = d.gl.info.render
      return { vis, tris: i.triangles, calls: i.calls }
    }
    R.contar = contar
    setInterval(() => { R.snap = { t: performance.now(), ...contar() } }, 1000)
    let last = performance.now(), prevPh = null, prevId = null
    const loop = (now) => {
      R.dts.push([now, now - last]); last = now
      if (R.dts.length > 4000) R.dts.splice(0, 1000)
      const s = d.cam?.selected
      if (s) {
        if (s.id === prevId && prevPh === 'travel' && s.phase !== 'travel') {
          const ev = { t: now, id: s.id, node: s.node, antes: R.snap }
          R.ev.push(ev)
          setTimeout(() => { ev.despues = contar() }, 2000)
          setTimeout(() => { const w = R.dts.filter(([t]) => t > ev.t - 3000 && t < ev.t + 3000); ev.peor = Math.round(w.reduce((m, [, dt]) => Math.max(m, dt), 0)); ev.prim = R.dts.filter(([t]) => t >= ev.t && t < ev.t + 600).map(([, dt]) => Math.round(dt)).slice(0, 6) }, 3100)
        }
        if (s.phase !== prevPh) (R.fases ||= []).push(s.phase); prevPh = s.phase; prevId = s.id
      }
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  })
  const t0 = Date.now()
  let i = 0, shots = 0, nEv = 0
  while (Date.now() - t0 < +secsArg * 1000) {
    await p.waitForTimeout(1500)
    const st = await p.evaluate(() => ({ ph: window.__ballitasDebug.cam?.selected?.phase, n: window.__pc.ev.length }))
    if (st.n > nEv) {
      nEv = st.n
      if (dir && shots < 8) { await p.waitForTimeout(300); await p.screenshot({ path: `${dir}/pc_${vp}_${shots++}.jpg`, quality: 70 }) }
      await p.waitForTimeout(3500) // deja pasar la ventana de +3 s antes de cambiar de ballita
      continue
    }
    if (st.ph && st.ph !== 'travel') {
      // cambia de ballita: círculos de la barra inferior
      const dots = await p.$$('nav.puntos button.punto')
      if (dots.length) { await dots[(++i) % dots.length].click().catch(() => {}); await p.waitForTimeout(800) }
    }
  }
  await p.waitForTimeout(3200)
  const res = await p.evaluate(() => {
    const R = window.__pc
    return R.ev.map((e) => {
      const win = R.dts.filter(([t]) => t > e.t - 3000 && t < e.t + 3000)
      const peor = win.reduce((m, [, dt]) => Math.max(m, dt), 0)
      const post = R.dts.filter(([t]) => t >= e.t && t < e.t + 600).map(([, dt]) => Math.round(dt))
      return { id: e.id, node: e.node, peor: e.peor ?? Math.round(peor), primeros: e.prim ?? post.slice(0, 6), antes: e.antes, despues: e.despues }
    })
  })
  for (const r of res) console.log(JSON.stringify(r))
  console.log('fases', await p.evaluate(() => (window.__pc.fases || []).slice(-30).join(',')), 'detalles', await p.evaluate(() => JSON.stringify(window.__detalles || null)))
  const peores = res.filter((r) => r.despues).map((r) => r.peor)
  console.log(`RESUMEN ${vp}: entradas ${res.length}, peor cuadro ${JSON.stringify(peores)}, máx ${Math.max(0, ...peores)} ms; errores ${errs.length} ${errs.slice(0, 2).join(' | ')}`)
} finally {
  clearTimeout(guardia)
  await b.close().catch(() => {})
}

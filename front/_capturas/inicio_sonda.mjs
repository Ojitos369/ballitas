// Sonda INICIO: arranque de la pantalla principal desde navigationStart (base: tareas_largas.mjs).
// Mide: FCP, t_avance_visible (primer indicador de carga: [role=status] o #carga), t_primer_cuadro_3d (primer rAF con
// el canvas montado y >= 1 llamada de dibujo), t_escena_completa (mallas visibles y triángulos estables ±2 % durante
// 2 s), longtasks 0-20 s, mayor intervalo sin cuadro (rAF) 0-20 s, FPS a los 30-40 s y capturas a 0.5/2/5/10/20/25 s.
// Usa el candado de navegador y cierra siempre el navegador (try/finally + guardia).
// uso: node inicio_sonda.mjs <url con ?stats=1> <etiqueta> <desk|movil> <cache|nocache> <reps> <carpeta> <playwright index.mjs> <candado>
import { mkdirSync, writeFileSync, existsSync, statSync, rmSync, appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [url, etq, vp, cacheA, repsA, dir, pw, lock] = process.argv.slice(2)
const { chromium } = await import(pathToFileURL(pw).href)
mkdirSync(dir, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const VPS = { desk: { viewport: { width: 1366, height: 768 } }, movil: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }
const CAPS = [500, 2000, 5000, 10000, 20000, 25000]

for (let i = 0; i < 40 && existsSync(lock) && Date.now() - statSync(lock).mtimeMs < 10 * 60 * 1000; i++) { console.error('candado ocupado, espero 30 s'); await sleep(30000) }
writeFileSync(lock, `inicio ${process.pid} ${new Date().toISOString()}`)
const b = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1400,900', '--ignore-gpu-blocklist'] })
const guardia = setTimeout(() => { b.close().catch(() => {}).finally(() => { try { rmSync(lock) } catch {} process.exit(2) }) }, 9 * 60 * 1000)
try {
  const ctx = await b.newContext(VPS[vp])
  for (let r = 0; r < +repsA; r++) {
    const p = await ctx.newPage(); const errs = []
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)))
    if (vp === 'movil') { const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }) }
    await p.addInitScript((nocache) => {
      if (nocache && !sessionStorage.getItem('__limpio')) { try { localStorage.clear() } catch {} sessionStorage.setItem('__limpio', '1') }
      const S = window.__ini = { lt: [], fcp: null, avance: null, cuadro3d: null, gapMax: 0, gapAt: 0, muestras: [], rafs: [] }
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) S.lt.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ type: 'longtask', buffered: true }) } catch {}
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') S.fcp = Math.round(e.startTime) }).observe({ type: 'paint', buffered: true }) } catch {}
      const visible = () => { const el = document.querySelector('#carga, [role=status]'); return el && el.getBoundingClientRect().width > 0 }
      let prev = performance.now(); let tm = 0
      const tick = (t) => {
        const n = performance.now()
        if (n < 20000 && n - prev > S.gapMax) { S.gapMax = Math.round(n - prev); S.gapAt = Math.round(prev) }
        prev = n
        if (n > 30000 && n < 40000) S.rafs.push(n)
        if (S.avance == null && visible()) S.avance = Math.round(n)
        const d = window.__ballitasDebug
        if (S.cuadro3d == null && d?.gl && d.gl.info.render.calls > 0) S.cuadro3d = Math.round(n)
        if (d?.scene && n - tm > 250 && n < 45000) {
          tm = n; let mallas = 0; let tris = 0
          d.scene.traverse((o) => {
            if (!o.isMesh) return
            let v = o.visible; for (let a = o.parent; a && v; a = a.parent) v = a.visible
            if (!v) return
            mallas++
            const g = o.geometry; const c = g?.index ? g.index.count : g?.attributes?.position?.count ?? 0
            tris += Math.round((c / 3) * (o.isInstancedMesh ? o.count : 1))
          })
          S.muestras.push([Math.round(n), mallas, tris])
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, cacheA === 'nocache' && r === 0)
    const t0 = Date.now()
    await p.goto(url)
    const caps = []
    for (const c of CAPS) {
      const now = await p.evaluate(() => performance.now()).catch(() => 0)
      if (c > now) await sleep(c - now)
      const ta = await p.evaluate(() => Math.round(performance.now())).catch(() => -1)
      const f = `${dir}/${etq}_${vp}_${cacheA}_r${r}_${c}ms.png`
      await p.screenshot({ path: f }).catch(() => {})
      caps.push([c, ta])
    }
    await sleep(Math.max(0, 41000 - (Date.now() - t0)))
    const res = await p.evaluate(() => {
      const S = window.__ini; const m = S.muestras
      let completa = null
      for (let i = 0; i < m.length && completa == null; i++) {
        if (!m[i][1]) continue
        let ok = true; let j = i
        for (; j < m.length && m[j][0] - m[i][0] <= 2000; j++) if (Math.abs(m[j][1] - m[i][1]) > 0.02 * m[i][1] || Math.abs(m[j][2] - m[i][2]) > 0.02 * m[i][2]) { ok = false; break }
        if (ok && j < m.length && j - i >= 6) completa = m[i][0] // al menos 6 muestras: un congelón no cuenta como estable
      }
      const lt = S.lt.filter(([t]) => t < 20000)
      const at = (ms) => { let x = null; for (const s of m) if (s[0] <= ms) x = s; return x }
      const fps = S.rafs.length > 1 ? +(((S.rafs.length - 1) * 1000) / (S.rafs.at(-1) - S.rafs[0])).toFixed(1) : null
      return {
        fcp: S.fcp, avance: S.avance, cuadro3d: S.cuadro3d, completa, ltN: lt.length, ltMax: Math.max(0, ...lt.map((x) => x[1])), ltSum: lt.reduce((a, x) => a + x[1], 0),
        lt5: [...lt].sort((a, b) => b[1] - a[1]).slice(0, 6), enlace: window.__enlace ?? null, etapas: window.__etapas ?? null, cargaFin: window.__carga?.fin ?? null, gapMax: S.gapMax, gapAt: S.gapAt, a25: at(25000), a20: at(20000), fps3040: fps,
      }
    })
    const linea = JSON.stringify({ etq, vp, cache: cacheA, rep: r, ...res, caps, errores: errs })
    console.log(linea); appendFileSync(`${dir}/inicio.jsonl`, linea + '\n')
    await p.close()
  }
} finally {
  clearTimeout(guardia)
  await b.close().catch(() => {})
  try { rmSync(lock) } catch {}
}

// Diagnóstico de piezas negras en planeta: en cada planeta enfocado captura A (normal) y B (material de detalles
// invisible), y anota las InstancedMesh de detalles (count, atributos, programa). Siempre cierra el navegador.
// uso: node negro2.mjs <url> <carpeta> [planetas=3]
import { chromium } from 'file:///C:/Users/ojito/AppData/Local/Temp/claude/16c39c74d688ef56/66ad59e0-d323-4be2-8707-8e648cba3105/scratchpad/pw/node_modules/playwright-core/index.mjs'
import { mkdirSync } from 'node:fs'
const [url, dir, nArg = '3'] = process.argv.slice(2)
mkdirSync(dir, { recursive: true })
const guardia = setTimeout(() => process.exit(2), 9 * 60 * 1000)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1400,950', '--ignore-gpu-blocklist'] })
try {
  const p = await b.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true })
  await p.goto(url)
  await p.waitForFunction(() => window.__ballitasDebug?.gl, null, { timeout: 90000 })
  await sleep(8000)
  await p.keyboard.press('3')
  await sleep(1500)
  const vistos = new Set(); const t0 = Date.now(); let dot = 0
  const dots = await p.locator('.puntos .punto').count()
  while (vistos.size < +nArg && Date.now() - t0 < 300000) {
    const s = await p.evaluate(() => {
      const c = window.__ballitasDebug?.cam; const bb = c?.selected; const F = window.__ballitasFoco
      if (!bb || !['toDest', 'at', 'toPort'].includes(bb.phase) || !F || F.k.value < 0.95) return null
      return { node: bb.node, phase: bb.phase, name: c.nodes?.[bb.node]?.name }
    })
    if (s && !vistos.has(s.node)) {
      vistos.add(s.node)
      const tag = `${s.name}_${s.phase}`
      await p.screenshot({ path: `${dir}/${tag}_A.jpg`, quality: 75 })
      const info = await p.evaluate(() => {
        const { scene, gl } = window.__ballitasDebug
        const out = []; let mat = null
        scene.traverse((o) => {
          if (o.isInstancedMesh && o.geometry.attributes.aTonoB) {
            mat = o.material
            let vis = true; for (let q = o; q; q = q.parent) if (!q.visible) vis = false
            if (vis) {
              const props = gl.properties.get(o.material)
              out.push({ count: o.count, ic: !!o.instanceColor, col: Array.from(o.geometry.attributes.color.array.slice(0, 3)).map((v) => +v.toFixed(2)), b: Array.from(o.geometry.attributes.aTonoB.array.slice(0, 4)).map((v) => +v.toFixed(2)), scale: o.parent.scale.x, prog: props?.currentProgram?.name, nProg: props?.programs?.size })
            }
          }
        })
        if (mat) mat.visible = false
        return out
      })
      await sleep(250)
      await p.screenshot({ path: `${dir}/${tag}_B.jpg`, quality: 75 })
      await p.evaluate(() => { window.__ballitasDebug.scene.traverse((o) => { if (o.isInstancedMesh && o.geometry.attributes.aTonoB) o.material.visible = true }) })
      console.log(tag, JSON.stringify(info))
      continue
    }
    dot = (dot + 1) % Math.max(1, dots)
    try { await p.locator('.puntos .punto').nth(dot).click({ timeout: 2000 }) } catch {}
    await sleep(2500)
  }
} finally {
  clearTimeout(guardia)
  await b.close().catch(() => {})
}

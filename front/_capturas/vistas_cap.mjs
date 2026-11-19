// Capturas de no regresión: 2 de mapa y 2 de vista camino (tecla 2), con calls/tris. Siempre cierra el navegador.
// uso: node vistas_cap.mjs <url> <carpeta> <prefijo>
import { chromium } from 'file:///C:/Users/ojito/AppData/Local/Temp/claude/16c39c74d688ef56/66ad59e0-d323-4be2-8707-8e648cba3105/scratchpad/pw/node_modules/playwright-core/index.mjs'
import { mkdirSync } from 'node:fs'
const [url, dir, pre = 'x'] = process.argv.slice(2)
mkdirSync(dir, { recursive: true })
const guardia = setTimeout(() => process.exit(2), 10 * 60 * 1000)
const b = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1400,950', '--ignore-gpu-blocklist'] })
try {
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
  await p.goto(url)
  await p.waitForFunction(() => window.__ballitasDebug?.gl, null, { timeout: 90000 })
  await p.waitForTimeout(12000)
  const info = () => p.evaluate(() => { const i = window.__ballitasDebug.gl.info.render; return `calls=${i.calls} tris=${i.triangles}` })
  const shot = async (n) => { await p.screenshot({ path: `${dir}/${pre}_${n}.jpg`, quality: 72 }); console.log(pre, n, await info()) }
  await shot('mapa1'); await p.waitForTimeout(4000); await shot('mapa2')
  await p.keyboard.press('2'); await p.waitForTimeout(6000); await shot('camino1'); await p.waitForTimeout(5000); await shot('camino2')
} finally {
  clearTimeout(guardia)
  await b.close().catch(() => {})
}

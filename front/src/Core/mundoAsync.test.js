import test from 'node:test'
import assert from 'node:assert/strict'
import { buildWorld, buildWorldAsync, setWorldPicks } from './world.js'

// Huella del mundo sin los diagnósticos de tiempo (relaxT, sinuosoT, relax: medidas de ms que varían entre corridas).
const SALTA = new Set(['sinuosoT', 'relaxT', 'relax', 'uuid', 'id'])
function huella(o0) {
  let h = 0; const seen = new WeakSet()
  const mete = (s) => { for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0 }
  const rec = (o, d) => {
    if (d > 8 || o == null) return mete(String(o))
    if (typeof o === 'number') return mete(o.toFixed(5))
    if (typeof o !== 'object') return mete(typeof o === 'function' ? 'f' : String(o))
    if (seen.has(o)) return mete('#')
    seen.add(o)
    if (ArrayBuffer.isView(o)) { let s = 0; for (let i = 0; i < o.length; i++) s += o[i] * ((i % 7) + 1); return mete(s.toFixed(3) + ':' + o.length) }
    for (const k of Object.keys(o).sort()) { if (SALTA.has(k)) continue; mete(k); rec(o[k], d + 1) }
  }
  rec(o0, 0); return h
}

test('buildWorldAsync construye el mismo mundo que buildWorld y lo entrega una sola vez', { timeout: 120000 }, async () => {
    const picks = buildWorld(369, null, { soloPicks: true }).picks
    setWorldPicks(369, picks)
    const a = buildWorld(369)
    let cedidas = 0
    const b = await buildWorldAsync(369, { presupuesto: 0, ceder: async () => { cedidas++ } })
    assert.ok(cedidas > 50) // de verdad se parte en porciones
    assert.deepEqual(b.picks, picks)
    assert.equal(huella(b), huella(a))
    assert.equal(buildWorld(369), b) // el preparado se entrega al siguiente buildWorld
    assert.notEqual(buildWorld(369), b) // y solo una vez
})

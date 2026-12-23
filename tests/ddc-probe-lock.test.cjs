const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const vm = require('node:vm')
const path = require('node:path')
const pick = require('./pick-source.cjs')

test('quitting during a DDC/CI read is not left behind as crash evidence', (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-lock-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    const lock = path.join(folder, 'ddc-probe.lock')
    fs.writeFileSync(lock, '{}')
    let killed = 0
    const context = {
        fs, ddcProbeLockPath: lock, console: { log() {} }, gammaBrightnessTimeout: false, gammaBrightnessQueue: {}, monitors: {},
        monitorsThreadReal: { exitCode: null, kill() { killed++; assert.ok(fs.existsSync(lock)) } }
    }
    vm.createContext(context)
    vm.runInContext(pick('src/electron.js', ['restoreGammaRampsOnQuit', 'clearDDCProbeLock']), context)
    context.restoreGammaRampsOnQuit()
    assert.equal(killed, 1)
    assert.equal(fs.existsSync(lock), false)
    context.restoreGammaRampsOnQuit() // Nothing left to clear
})

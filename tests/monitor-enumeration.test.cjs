const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const root = path.resolve(__dirname, '..')

// Execute the actual functions with only the native modules and timers stubbed.
const source = fs.readFileSync(path.join(root, 'src/Monitors.js'), 'utf8')
const ast = require('@babel/parser').parse(source, { sourceType: 'script', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true })
const names = ['getMonitorsWin32', 'getHDRDisplays', 'updateDisplay', 'deepCopy']
const code = ast.program.body.filter(n => names.includes(n.id?.name ?? n.expression?.left?.name)).map(n => source.slice(n.start, n.end)).join('\n')

function createContext(globals) {
    const timers = new Map()
    let nextTimer = 1
    const context = {
        win32Failed: false, lastWin32: null, lastHDR: null, console: { log() {} },
        setTimeout: (callback) => { timers.set(nextTimer, callback); return nextTimer++ },
        clearTimeout: (id) => timers.delete(id),
        ...globals
    }
    vm.createContext(context)
    vm.runInContext(code, context)
    context.elapse = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback() } }
    return context
}
const plain = (value) => JSON.parse(JSON.stringify(value))
const target = { inUse: true, devicePath: '\\\\?\\DISPLAY#TEST#ONE#{guid}', displayName: 'Test display', outputTechnology: 'displayport_external' }

test('a failed Win32 listing is tried again on the next refresh', async () => {
    let fail = true
    const context = createContext({ w32disp: { extractDisplayConfig: async () => { if (fail) throw new Error('Win32 error code 87'); return [target] } } })
    assert.deepEqual(plain(await context.getMonitorsWin32()), {})
    context.elapse()
    assert.equal(context.win32Failed, false)
    fail = false
    assert.equal((await context.getMonitorsWin32()).ONE.name, 'Test display')
    context.elapse()
    assert.equal(context.win32Failed, false)
})

test('a Win32 listing that never answers is still given up on', async () => {
    const context = createContext({ w32disp: { extractDisplayConfig: () => new Promise(() => {}) } })
    const listing = context.getMonitorsWin32()
    context.elapse()
    await assert.rejects(listing, () => true)
    assert.equal(context.win32Failed, true)
})

test('HDR targets without a device path are not added as displays', async () => {
    const displays = [{ path: '', name: '', nits: 80 }, { path: '\\\\?\\DISPLAY#TEST#ONE', name: 'Test display', nits: 80 }]
    const context = createContext({ hdr: { getDisplays: () => displays } })
    const monitors = await context.getHDRDisplays({})
    assert.deepEqual(Object.keys(monitors), ['ONE'])
    assert.equal(monitors.ONE.name, 'Test display')
})

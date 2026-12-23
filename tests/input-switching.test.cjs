const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const pick = require('./pick-source.cjs')

const id = '\\\\?\\DISPLAY#TEST#ONE'
const gone = () => Object.assign(new Error('Failed to set VCP code value'), { win32Code: 0xC026258D })

function createWorker(errors) {
    const calls = { writes: [], refreshes: 0, loads: 0, waits: 0 }
    const ddcci = {
        _setVCP(monitor, code, value) { const error = errors.shift(); if (error) throw error; calls.writes.push([code, value]) },
        _refresh() { calls.refreshes++ }
    }
    const context = {
        ddcci: false, busyLevel: 0, vcpCache: {}, settings: {}, console: { log() {} }, calls,
        monitors: { ONE: { features: { '0x60': [15, [15, 17]] } } },
        getDDCCI() { if (context.ddcci) return false; calls.loads++; context.ddcci = ddcci; return true },
        isDDCBlocked: () => false, getDDCBlockedKeys: () => [], withDDCSentinel: (stage, monitor, run) => run(),
        saveFeatureSnapshot() {}, classifyDDCError: e => e, vcpStr: code => `0x${code.toString(16).toUpperCase()}`,
        wait: async () => { calls.waits++; await context.onWait?.() }
    }
    vm.createContext(context)
    vm.runInContext(pick('src/Monitors.js', ['setVCP', 'latestInputSwitch', 'INPUT_SWITCH_ATTEMPTS', 'isStaleMonitorError']), context)
    return context
}

test('an input switch right after the worker started loads DDC/CI first', async () => {
    const worker = createWorker([new Error('Monitor not found')])
    await worker.setVCP(id, 0x60, 17)
    assert.equal(worker.calls.loads, 1)
    assert.deepEqual(worker.calls.writes, [[0x60, 17]])
})

test('an input switch right after waking is retried with new handles', async () => {
    const worker = createWorker([gone(), gone(), gone()])
    await worker.setVCP(id, 0x60, 17)
    assert.deepEqual(worker.calls.writes, [[0x60, 17]])
    assert.equal(worker.calls.refreshes, 3)
    assert.equal(worker.monitors.ONE.features['0x60'][0], 17)
})

test('an input switch is given up on when the display stays away', async () => {
    const worker = createWorker(Array.from({ length: 50 }, gone))
    assert.equal(await worker.setVCP(id, 0x60, 17), false)
    assert.deepEqual(worker.calls.writes, [])
    assert.ok(worker.calls.waits < 10)
    assert.equal(worker.monitors.ONE.features['0x60'][0], 15)
})

test('a newer input switch replaces one that is still being retried', async () => {
    const worker = createWorker([gone(), gone()])
    let second
    worker.onWait = () => { worker.onWait = null; second = worker.setVCP(id, 0x60, 18) }
    await worker.setVCP(id, 0x60, 17)
    await second
    assert.deepEqual(worker.calls.writes, [[0x60, 18]])
})

test('other errors and other features are not retried', async () => {
    const unsupported = createWorker([Object.assign(new Error('no'), { win32Code: 0xC0262584 })])
    assert.equal(await unsupported.setVCP(id, 0x60, 17), false)
    const contrast = createWorker([gone()])
    assert.equal(await contrast.setVCP(id, 0x12, 40), false)
    for (const { calls } of [unsupported, contrast]) assert.deepEqual([calls.writes, calls.refreshes], [[], 0])
})

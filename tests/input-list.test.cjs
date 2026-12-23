const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const vm = require('node:vm')
const path = require('node:path')
const pick = require('./pick-source.cjs')

const id = '\\\\?\\DISPLAY#TEST#ONE'

function createInputReader(folder) {
    const context = {
        sentinelFs: fs, sentinelPathModule: path, sentinelDir: folder, console: { log() {} }, settings: {}, vcpCache: {}, list: [],
        ddcci: { _getVCP: () => [17, 3], getMonitorInputs: (monitor, current) => (context.list.length ? [current, context.list] : []) },
        isDDCBlocked: () => false, vcpStr: code => `0x${code.toString(16).toUpperCase()}`, wait: async () => {}, classifyDDCError: e => e
    }
    vm.createContext(context)
    vm.runInContext(pick('src/Monitors.js', ['checkVCP', 'getMonitorInputs', 'withKnownInputs', 'getInputLists', 'inputLists', 'inputListsPath']), context)
    context.read = async (monitor = id) => JSON.parse(JSON.stringify(await context.checkVCP(monitor, 0x60)))
    return context
}

test('the list of inputs is remembered for when a display does not report it', async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-inputs-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    const first = createInputReader(folder)
    assert.deepEqual(await first.read(), [])
    first.list = [15, 17]
    assert.deepEqual(await first.read(), [17, [15, 17]])

    // After a restart, also on another port, but not for other models
    const second = createInputReader(folder)
    assert.deepEqual(await second.read(), [17, [15, 17]])
    assert.deepEqual(await second.read('\\\\?\\DISPLAY#TEST#OTHERPORT'), [17, [15, 17]])
    assert.deepEqual(await second.read('\\\\?\\DISPLAY#OTHER#ONE'), [])

    // What the display reports wins
    second.list = [15, 16, 17]
    assert.deepEqual(await second.read(), [17, [15, 16, 17]])
    assert.deepEqual(await createInputReader(folder).read(), [17, [15, 16, 17]])
})

test('a damaged list of remembered inputs is ignored', async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-inputs-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    for (const content of ['{', 'null', '{"TEST":"x"}', '{"TEST":[]}']) {
        fs.writeFileSync(path.join(folder, 'input-sources.json'), content)
        assert.deepEqual(await createInputReader(folder).read(), [])
    }
})

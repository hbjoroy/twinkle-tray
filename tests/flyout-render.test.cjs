const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')
const babel = require('@babel/core')
const root = path.resolve(__dirname, '..')

// Compile the real components on the fly
const compile = (module, filename) => module._compile(babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false,
    presets: [[require.resolve('@babel/preset-env'), { targets: { node: 'current' } }], require.resolve('@babel/preset-react')]
}).code, filename)
const loadJS = require.extensions['.js']
require.extensions['.jsx'] = compile
require.extensions['.js'] = (module, filename) => filename.startsWith(path.join(root, 'src') + path.sep) ? compile(module, filename) : loadJS(module, filename)

const { window } = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true })
Object.assign(globalThis, { window, document: window.document, Event: window.Event, CustomEvent: window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, {
    micaState: { visibility: 'hidden' }, ipc: { send() {} }, requestSettings() {}, requestMonitors() {}, sendHeight() {}, pauseMonitorUpdates() {}, updateBrightness() {}
})

const React = require('react')
const { createRoot } = require('react-dom/client')
const { act } = require('react-dom/test-utils')
const BrightnessPanel = require(path.join(root, 'src/components/BrightnessPanel.jsx')).default

const enabled = { '0x60': true, '0xD6': true }
const display = (features) => ({
    ONE: { id: 'DISPLAY#TEST#ONE', key: 'ONE', hwid: ['DISPLAY', 'TEST', 'ONE'], name: 'Test display', num: 0, type: 'ddcci', brightnessType: 0x10, brightness: 50, min: 0, max: 100, features }
})

// Show each monitor update in turn, like the flyout receives them
function render(t, updates, monitorFeatures = enabled) {
    window.settings = {
        monitorFeatures: { TEST: monitorFeatures },
        monitorFeaturesSettings: { TEST: Object.fromEntries(Object.keys(monitorFeatures).map(vcp => [vcp, { linked: false }])) }
    }
    window.allMonitors = display(updates[0])
    const element = document.getElementById('root')
    const reactRoot = createRoot(element)
    t.mock.method(console, 'error', () => {})
    t.after(() => { try { act(() => reactRoot.unmount()) } catch (e) {} })
    act(() => reactRoot.render(React.createElement(BrightnessPanel)))
    for (const features of updates.slice(1)) {
        act(() => window.dispatchEvent(new window.CustomEvent('monitorsUpdated', { detail: display(features) })))
    }
    assert.ok(element.querySelector('#panel'), 'the flyout is still drawn')
    assert.ok(element.querySelector('.feature-brightness'), 'the brightness slider is still drawn')
    return element
}

test('the flyout survives a display whose power state has not been read yet', (t) => {
    const element = render(t, [{ '0x10': [50, 100] }])
    assert.ok(element.querySelector('.feature-power-icon'))
})

test('the flyout survives input sources without a list of inputs', (t) => {
    for (const inputs of [[], [undefined], [null], [15, 3]]) {
        const element = render(t, [{ '0xD6': [1, 5], '0x60': inputs }])
        assert.equal(element.querySelector('.feature-inputs'), null)
    }
})

test('input sources found after the first draw are shown', (t) => {
    const element = render(t, [{ '0xD6': [1, 5] }, { '0xD6': [1, 5], '0x60': [15, [15, 17]] }])
    const buttons = [...element.querySelectorAll('.feature-inputs button')]
    assert.deepEqual(buttons.map(b => [b.textContent, b.disabled]), [['DisplayPort-1', true], ['HDMI-1', false]])
})

test('losing the list of inputs hides them', (t) => {
    const element = render(t, [{ '0xD6': [1, 5], '0x60': [15, [15, 17]] }, { '0xD6': [1, 5], '0x60': [] }])
    assert.equal(element.querySelector('.feature-inputs'), null)
})

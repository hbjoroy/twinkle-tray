const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const { parse } = require('@babel/parser')

// Take the named functions and constants from the actual source
function pick(file, names) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    return parse(source, { sourceType: 'script', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true }).program.body
        .filter(n => names.includes(n.id?.name ?? n.declarations?.[0].id.name))
        .map(n => source.slice(n.start, n.end).replace(/^(const|let) /, 'var ')).join('\n')
}

module.exports = pick

#!/usr/bin/env node
/**
 * Repository contract linter for glyph.
 *
 * Enforces the mechanical part of AGENTS.md without external tools:
 * banned constructs, layer boundaries, the React/Node confinement rules,
 * file naming, and comment markers. It complements the type checker; it
 * does not replace behavior tests or review.
 *
 * Usage: node scripts/lint.mjs [--json] [--list-rules]
 *
 * Invariants:
 * - Pure read of the source tree; never writes files.
 * - One diagnostic per (file, line, rule); exit code 1 when any diagnostic.
 * - A clean tree passes with exit code 0 and a single summary line.
 */

import {readFileSync, readdirSync, statSync} from 'node:fs'
import {dirname, join, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'src')
const TEST = join(ROOT, 'test')

/** Layer order, lowest first, mirroring the architecture diagram in AGENTS.md. */
const LAYERS = ['termio', 'text', 'layout', 'dom', 'renderer', 'screen', 'frame', 'input', 'components', 'hooks']
const REACT_LAYERS = new Set(['renderer', 'components', 'hooks', 'session'])
/** Directories that may use timers and microtasks. */
const TIMER_LAYERS = new Set(['renderer', 'input', 'session'])

/** Test files allowed to deep-import an implementation file (the API is not re-exported). */
const DEEP_IMPORT_EXEMPT = new Set([
  'test/layout/geometry.test.ts',
  'test/layout/style.test.ts',
  'test/renderer/flush.test.ts',
  'test/termio/csi.test.ts',
  'test/termio/esc.test.ts',
  'test/termio/osc.test.ts',
  'test/termio/sgr.test.ts',
  'test/termio/tokenize.test.ts',
])

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.git' || entry === '.DS_Store') continue
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) out.push(full)
  }
  return out
}

const files = [...walk(SRC), ...walk(TEST)]

/**
 * Replace comments with spaces while preserving offsets and line numbers,
 * so word checks never fire on prose. String literals are respected: `//`
 * inside a string is not a comment.
 */
function stripComments(text) {
  let out = ''
  let i = 0
  let state = 'code'
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line-comment'
        out += '  '
        i += 2
        continue
      }
      if (ch === '/' && next === '*') {
        state = 'block-comment'
        out += '  '
        i += 2
        continue
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        state = ch === "'" ? 'single' : ch === '"' ? 'double' : 'template'
        out += ch
        i++
        continue
      }
      out += ch
      i++
      continue
    }
    if (state === 'line-comment') {
      if (ch === '\n') {
        state = 'code'
        out += '\n'
      } else {
        out += ' '
      }
      i++
      continue
    }
    if (state === 'block-comment') {
      if (ch === '*' && next === '/') {
        state = 'code'
        out += '  '
        i += 2
      } else {
        out += ch === '\n' ? '\n' : ' '
        i++
      }
      continue
    }
    out += ch
    if (ch === '\\') {
      out += next ?? ''
      i += 2
      continue
    }
    if ((state === 'single' && ch === "'") || (state === 'double' && ch === '"') || (state === 'template' && ch === '`')) {
      state = 'code'
    }
    i++
  }
  return out
}

/** Map a character offset to a 1-based line number. */
function lineAt(text, index) {
  let line = 1
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

const problems = []

function report(rule, file, line, message) {
  problems.push({rule, file: relative(ROOT, file).split(sep).join('/'), line, message})
}

/** 'src/<layer>' for a source directory, 'session' for top-level src files, null for tests/scripts. */
function layerOf(relPosix) {
  const parts = relPosix.split('/')
  if (parts[0] !== 'src') return null
  if (parts.length === 2) return 'session'
  return parts[1]
}

/** Resolve a relative import from `relPosix` to `{layer, rest}` inside src, or null. */
function resolveImport(relPosix, spec) {
  if (!spec.startsWith('.')) return null
  const stack = relPosix.split('/').slice(0, -1)
  for (const part of spec.split('/')) {
    if (part === '.') continue
    if (part === '..') {
      if (stack.length === 0) return null
      stack.pop()
    } else {
      stack.push(part)
    }
  }
  const match = stack.join('/').match(/^src\/([a-z]+)\/(.+)$/)
  if (match === null) return null
  return {layer: match[1], rest: match[2]}
}

const IMPORT_RE = /(?:^|\n)[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^'"\n]*?\s+from\s+)?'([^']+)'/g

for (const file of files) {
  const relPosix = relative(ROOT, file).split(sep).join('/')
  const text = readFileSync(file, 'utf8')
  const code = stripComments(text)
  const layer = layerOf(relPosix)
  const test = relPosix.startsWith('test/')
  const base = relPosix.split('/').pop()

  // naming: kebab-case.ts, PascalCase.tsx for components
  if (base.endsWith('.tsx')) {
    if (!/^[A-Z][A-Za-z0-9]*\.tsx$/.test(base)) report('naming', file, 1, `component files must be PascalCase.tsx: ${base}`)
  } else if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.test)?\.ts$/.test(base)) {
    report('naming', file, 1, `file names must be kebab-case.ts: ${base}`)
  }

  // banned type escapes and markers in src only (tests may use deliberate casts in fixtures)
  if (!test) {
    const banned = [
      [/[A-Za-z0-9_)\]]\s+as\s+unknown\b/, 'as unknown'],
      [/[A-Za-z0-9_)\]]\s+as\s+any\b/, 'as any'],
      [/:\s*any\b/, ': any'],
      [/<any>/, '<any>'],
      [/@ts-(?:expect-error|ignore)\b/, '@ts-expect-error/@ts-ignore'],
    ]
    for (const [pattern, label] of banned) {
      for (const match of code.matchAll(new RegExp(pattern.source, 'g'))) {
        report('banned-type', file, lineAt(code, match.index ?? 0), `banned type escape: ${label}: ${match[0].trim()}`)
      }
    }
    for (const match of code.matchAll(/[A-Za-z0-9_)\]]!(?!=)(?=[.)\];,\[])/g)) {
      report('non-null', file, lineAt(code, match.index ?? 0), 'non-null assertion used to silence the type checker')
    }
    for (const match of code.matchAll(/^(?:export\s+)?let\s+/gm)) {
      report('module-let', file, lineAt(code, match.index ?? 0), 'module-level let is forbidden; keep state in an explicit object')
    }
    // Markers apply to comments as well: they mark a design that is not finished.
    for (const match of text.matchAll(/\b(hack|workaround|fixme|todo)\b|for now/gi)) {
      report('marker', file, lineAt(text, match.index ?? 0), `banned marker word: ${match[0]}`)
    }
    for (const match of code.matchAll(/catch\s*(?:\([^)]*\))?\s*\{\s*\}/g)) {
      report('empty-catch', file, lineAt(code, match.index ?? 0), 'empty catch block swallows errors')
    }
  }

  // console is only acceptable in tests and the React-facing layers; the
  // renderer forwards React's console replay hooks and has no other output.
  for (const match of code.matchAll(/\bconsole\s*\./g)) {
    if (!test && layer !== 'session' && layer !== 'renderer') report('no-console', file, lineAt(code, match.index ?? 0), 'console is not allowed in this layer')
  }
  if (!test && layer !== 'session') {
    for (const match of code.matchAll(/\bprocess\s*\./g)) {
      report('no-process', file, lineAt(code, match.index ?? 0), 'process access is confined to session')
    }
  }
  if (!test && layer !== null && !TIMER_LAYERS.has(layer)) {
    for (const match of code.matchAll(/\b(?:set|clear)(?:Timeout|Interval|Immediate)\s*\(|\bqueueMicrotask\s*\(/g)) {
      report('no-timers', file, lineAt(code, match.index ?? 0), 'timers and microtasks are confined to renderer/input/session')
    }
  }

  // imports
  const seen = new Set()
  for (const match of text.matchAll(IMPORT_RE)) {
    const spec = match[1]
    const line = lineAt(text, match.index ?? 0)
    if (seen.has(`${line}:${spec}`)) continue
    seen.add(`${line}:${spec}`)
    const isReact = /^react(?:-reconciler)?(?:\/|$)/.test(spec)
    const isNode = spec.startsWith('node:')
    if (isReact && !test && !REACT_LAYERS.has(layer)) {
      report('react-boundary', file, line, `React import outside React-facing layers: ${spec}`)
    }
    if (isNode && !test && layer !== 'session') {
      report('node-boundary', file, line, `node builtin import outside session: ${spec}`)
    }
    const resolved = resolveImport(relPosix, spec)
    if (resolved !== null && !test && layer !== null) {
      if (resolved.layer !== layer) {
        if (!/^index\.tsx?$/.test(resolved.rest)) {
          report('layer-boundary', file, line, `cross-layer import must target ${resolved.layer}/index.ts: ${spec}`)
        }
        const from = LAYERS.indexOf(layer)
        const to = LAYERS.indexOf(resolved.layer)
        if (from !== -1 && to !== -1 && to >= from) {
          report('layer-order', file, line, `${layer} may not depend on ${resolved.layer} (${spec})`)
        }
      }
    }
    if (spec.startsWith('.')) {
      if (test && resolved !== null && !DEEP_IMPORT_EXEMPT.has(relPosix) && !/^index\.tsx?$/.test(resolved.rest)) {
        report('test-deep-import', file, line, `tests import through the layer index: ${spec}`)
      }
      if (!test && layer !== null && !/\.tsx?$/.test(spec)) {
        report('import-extension', file, line, `relative import must carry the .ts/.tsx extension: ${spec}`)
      }
    } else if (!isReact && !isNode) {
      report('external-import', file, line, `unexpected external import: ${spec}`)
    }
  }
}

const byRule = new Map()
for (const problem of problems) byRule.set(problem.rule, (byRule.get(problem.rule) ?? 0) + 1)

problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule))
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(problems, null, 2))
} else {
  for (const problem of problems) {
    console.error(`${problem.file}:${problem.line}: ${problem.rule}: ${problem.message}`)
  }
  if (problems.length > 0) {
    const summary = [...byRule.entries()].sort((a, b) => b[1] - a[1]).map(([rule, count]) => `${rule}=${count}`).join(' ')
    console.error(`lint failed: ${problems.length} problem(s) across ${new Set(problems.map((p) => p.file)).size} file(s): ${summary}`)
  } else {
    console.log(`lint passed: ${files.length} files checked, no problems`)
  }
}
if (problems.length > 0) process.exit(1)

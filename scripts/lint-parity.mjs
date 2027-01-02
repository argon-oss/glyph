#!/usr/bin/env node
/**
 * Parity check between the local contract linter and spinel.
 *
 * The contract rules now live in argon-oss/spinel and spinel.config.json is
 * the authoritative configuration. spinel is not published to npm yet (the
 * registry name is taken by an unrelated package), and scripts/audit-deps.mjs
 * only allows registry-pinned packages, so scripts/lint.mjs stays the CI
 * runner. This script proves the two agree whenever a sibling spinel
 * checkout is available:
 *
 * - spinel reports no problems on src/ and test/ under spinel.config.json;
 * - spinel's rule set covers every invariant class scripts/lint.mjs enforces.
 *
 * When no spinel checkout is found (a plain CI checkout), the check prints
 * one line and exits 0. Set SPINEL_BIN to override the location; the default
 * is ../spinel/bin/spinel.js relative to this repository root.
 *
 * Deliberate gaps, kept visible here rather than papered over:
 * - scripts/lint.mjs has a test-deep-import rule with DEEP_IMPORT_EXEMPT
 *   (eight test files import implementation modules directly, e.g.
 *   test/termio/csi.test.ts importing ../../src/termio/csi.ts). spinel has
 *   no equivalent rule: it exempts test files from boundary rules, so spinel
 *   does not flag those imports. The local runner remains stricter here.
 * - scripts/lint.mjs confines console to renderer and session; the spinel
 *   config sets the same allowedLayers, so the two agree (only
 *   renderer/host-config.ts uses console, forwarding React's replay hooks).
 */

import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG = join(ROOT, 'spinel.config.json')

/** Local invariant class in scripts/lint.mjs -> spinel rule ids that cover it. */
const COVERAGE = {
  'banned-type': ['banned-cast', 'no-any', 'no-ts-suppress'],
  'non-null': ['no-non-null-assertion'],
  'module-let': ['no-module-let'],
  marker: ['no-marker'],
  'empty-catch': ['no-empty-catch'],
  'no-console': ['no-console'],
  'no-process': ['no-process'],
  'no-timers': ['no-timers'],
  'react-boundary': ['react-boundary'],
  'node-boundary': ['node-boundary'],
  'layer-boundary': ['layer-boundary'],
  'layer-order': ['layer-order'],
  'import-extension': ['import-extension'],
  'external-import': ['external-import'],
  naming: ['file-naming'],
}

const bin = process.env.SPINEL_BIN ? resolve(process.env.SPINEL_BIN) : join(ROOT, '..', 'spinel', 'bin', 'spinel.js')
if (!existsSync(bin)) {
  console.log('lint parity: skipped (spinel checkout not found)')
  process.exit(0)
}

function run(args) {
  const result = spawnSync(process.execPath, [bin, ...args], {cwd: ROOT, encoding: 'utf8'})
  if (result.error) throw result.error
  return result
}

let failed = false

const list = run(['--list-rules'])
if (list.status !== 0) {
  console.error(`lint parity: spinel --list-rules failed (exit ${list.status}): ${list.stderr.trim()}`)
  process.exit(1)
}
const available = new Set(list.stdout.trim().split('\n').map((line) => line.split('\t')[0]))
for (const [localRule, spinelRules] of Object.entries(COVERAGE)) {
  for (const rule of spinelRules) {
    if (!available.has(rule)) {
      console.error(`lint parity: spinel rule '${rule}' missing; cannot cover local '${localRule}'`)
      failed = true
    }
  }
}

const lint = run(['src', 'test', '--config', CONFIG, '--json'])
if (lint.status !== 0 && lint.status !== 1) {
  console.error(`lint parity: spinel failed (exit ${lint.status}): ${lint.stderr.trim()}`)
  process.exit(1)
}
let report
try {
  report = JSON.parse(lint.stdout)
} catch {
  console.error(`lint parity: cannot parse spinel output: ${lint.stdout.trim()}`)
  process.exit(1)
}
const diagnostics = report.diagnostics ?? []
for (const diag of diagnostics) {
  console.error(`${diag.file}:${diag.line}:${diag.column}: ${diag.rule}: ${diag.message}`)
}
if (diagnostics.length > 0) failed = true

if (failed) {
  console.error(`lint parity: failed (${diagnostics.length} diagnostic(s) from spinel on src+test)`)
  process.exit(1)
}
console.log(`lint parity: passed (spinel checked ${report.filesChecked} files, no problems; rule coverage matches scripts/lint.mjs)`)

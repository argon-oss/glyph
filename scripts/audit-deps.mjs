/**
 * Supply-chain invariant for glyph: the dependency graph is closed and pinned.
 *
 * The package ships with zero runtime dependencies (react and react-reconciler
 * are peers) and a small dev-only graph. Every package in the lockfile must be one of
 * the reviewed entries below, come from the public npm registry with an
 * integrity hash, and carry no install scripts or optional/nested deps.
 * Adding a package therefore requires editing this allowlist in the same
 * commit — that is the intended friction.
 */
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))

// name -> why it is allowed
const ALLOWED = new Map([
	['react', 'peer dependency; React runtime'],
	['react-reconciler', 'peer dependency; React host-config reconciler'],
	['scheduler', 'transitive dependency of react-reconciler'],
	['typescript', 'dev: compiler'],
	['@types/node', 'dev: Node type definitions'],
	['@types/react', 'dev: React type definitions'],
	['@types/react-reconciler', 'dev: react-reconciler type definitions'],
	['csstype', 'dev: transitive @types/react'],
	['undici-types', 'dev: transitive @types/node'],
])

const REQUIRED_PEERS = new Set(['react', 'react-reconciler'])
const REGISTRY = 'https://registry.npmjs.org/'
const violations = []

if (pkg.dependencies !== undefined && Object.keys(pkg.dependencies).length > 0) {
	violations.push(`runtime dependencies are forbidden, found: ${Object.keys(pkg.dependencies).join(', ')}`)
}
for (const peer of Object.keys(pkg.peerDependencies ?? {})) {
	if (!REQUIRED_PEERS.has(peer)) violations.push(`unexpected peer dependency: ${peer}`)
}
for (const peer of REQUIRED_PEERS) {
	if (pkg.peerDependencies?.[peer] === undefined) violations.push(`missing peer dependency: ${peer}`)
}
for (const dev of Object.keys(pkg.devDependencies ?? {})) {
	if (!ALLOWED.has(dev)) violations.push(`dev dependency not in allowlist: ${dev}`)
}

for (const [key, entry] of Object.entries(lock.packages ?? {})) {
	if (key === '') continue
	const name = key.replace(/^node_modules\//, '')
	if (!ALLOWED.has(name)) violations.push(`lockfile package not in allowlist: ${name}`)
	if (key.includes('node_modules/', 1)) violations.push(`nested node_modules entry: ${key}`)
	if (typeof entry.resolved !== 'string' || !entry.resolved.startsWith(REGISTRY)) {
		violations.push(`${name}: resolved URL is not the public registry: ${String(entry.resolved)}`)
	}
	if (typeof entry.integrity !== 'string' || !entry.integrity.startsWith('sha512-')) {
		violations.push(`${name}: missing sha512 integrity`)
	}
	if (entry.hasInstallScript === true) violations.push(`${name}: has an install script`)
	if (entry.optionalDependencies && Object.keys(entry.optionalDependencies).length > 0) {
		violations.push(`${name}: optional dependencies are forbidden`)
	}
	if (entry.bundleDependencies ?? entry.bundledDependencies) {
		violations.push(`${name}: bundled dependencies are forbidden`)
	}
	if (entry.dependencies) {
		for (const dep of Object.keys(entry.dependencies)) {
			if (!ALLOWED.has(dep)) violations.push(`${name}: depends on non-allowlisted ${dep}`)
		}
	}
	if (!lock.packages[`node_modules/${name}`]) violations.push(`${name}: not installed at top level`)
}

if (violations.length > 0) {
	console.error('Dependency audit failed:')
	for (const v of violations) console.error(`  - ${v}`)
	process.exit(1)
}

const count = Object.keys(lock.packages ?? {}).length - 1
console.log(`Dependency audit passed: ${count} locked packages, all allowlisted, registry-pinned with sha512, no install scripts.`)

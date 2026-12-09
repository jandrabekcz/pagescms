import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { build } from 'esbuild'

// Test the manager handlers against SQLite while replacing only the upstream
// GitHub invitation service. HTTP admission is exercised by the D1 test.
const bundle = await build({
  entryPoints: ['plugins/password-collaborators/server.ts'],
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'test-boundaries',
    setup(builder) {
      builder.onResolve({ filter: /^(better-auth\/api|pagescms\/server\/collaborators\/collaborators)$/ }, (args) => ({ path: args.path, namespace: 'test' }))
      builder.onLoad({ filter: /.*/, namespace: 'test' }, (args) => ({
        contents: args.path === 'better-auth/api'
          ? 'export class APIError extends Error {}; export const createAuthEndpoint = () => {}'
          : 'export const inviteCollaborators = (...args) => globalThis.__testInvite(...args); export const repositoryInstallationLookup = () => () => {}',
        loader: 'js',
      }))
    },
  }],
})
const source = Buffer.from(bundle.outputFiles[0].contents).toString('base64')
const { createInvitation, createReset, listInvitations } = await import(`data:text/javascript;base64,${source}`)
const sqlite = new DatabaseSync(':memory:')
sqlite.exec(`
  CREATE TABLE user(id TEXT PRIMARY KEY, email TEXT NOT NULL, email_verified INTEGER NOT NULL);
  CREATE TABLE account(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, account_id TEXT NOT NULL, provider_id TEXT NOT NULL);
  CREATE TABLE collaborator(id INTEGER PRIMARY KEY, repo_id INTEGER NOT NULL, email TEXT NOT NULL, user_id TEXT, pending INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE password_collaborator_invite(token_hash TEXT PRIMARY KEY, collaborator_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE password_collaborator_reset(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, collaborator_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
`)
const database = {
  prepare(sql) {
    return { bind(...args) {
      return {
        first: async () => sqlite.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
        execute: () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
      }
    } }
  },
  async batch(statements) {
    sqlite.exec('BEGIN')
    try { const result = statements.map((statement) => statement.execute()); sqlite.exec('COMMIT'); return result }
    catch (error) { sqlite.exec('ROLLBACK'); throw error }
  },
}
globalThis.__testInvite = async (input) => {
  sqlite.prepare('INSERT INTO collaborator(repo_id,email,pending) VALUES(?,?,1)').run(101, input.emails[0])
  const member = sqlite.prepare('SELECT id FROM collaborator WHERE email = ?').get(input.emails[0])
  await input.afterCreate({ id: Number(member.id), userId: null })
  sqlite.prepare('UPDATE collaborator SET pending = 0 WHERE id = ?').run(member.id)
  await input.emailProvider.send({ to: input.emails[0] })
}
const context = {
  user: { id: 'manager', email: 'admin@example.test', emailVerified: true },
  repository: { owner: 'owner', repo: 'project', branch: 'main', repoId: '101' },
  services: { configuration: { auth: { baseUrl: 'https://cms.example.test' }, adminEmails: ['admin@example.test'] } },
}
const request = (email) => new Request('https://cms.example.test/api/plugins/password-collaborators/invite', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
})
const hash = (token) => createHash('sha256').update(token).digest('hex')
const tokenOf = (url) => new URLSearchParams(new URL(url).hash.slice(1)).get('token')

let response = await createInvitation(request('new@example.test'), context, database)
assert.equal(response.status, 200)
const initialToken = tokenOf((await response.json()).url)
assert.ok(initialToken)
assert.ok(sqlite.prepare('SELECT 1 FROM password_collaborator_invite WHERE token_hash = ?').get(hash(initialToken)))
assert.equal(sqlite.prepare('SELECT 1 FROM password_collaborator_invite WHERE token_hash = ?').get(initialToken), undefined)
sqlite.prepare('INSERT INTO collaborator(repo_id,email,pending) VALUES(?,?,0)').run(999, 'other@example.test')
const otherId = sqlite.prepare('SELECT id FROM collaborator WHERE email = ?').get('other@example.test').id
sqlite.prepare('INSERT INTO password_collaborator_invite VALUES(?,?,?,?)').run('other-hash', otherId, Date.now() - 1, Date.now())
let listed = await (await listInvitations(context, database)).json()
assert.deepEqual(listed.map((item) => item.email), ['new@example.test'])
assert.equal(JSON.stringify(listed).includes(hash(initialToken)), false)

response = await createInvitation(request('new@example.test'), context, database)
assert.equal(response.status, 200)
const renewedToken = tokenOf((await response.json()).url)
assert.notEqual(renewedToken, initialToken)
assert.equal(sqlite.prepare('SELECT 1 FROM password_collaborator_invite WHERE token_hash = ?').get(hash(initialToken)), undefined)
assert.ok(sqlite.prepare('SELECT 1 FROM password_collaborator_invite WHERE token_hash = ?').get(hash(renewedToken)))
sqlite.prepare('UPDATE password_collaborator_invite SET expires_at = 1 WHERE token_hash = ?').run(hash(renewedToken))
listed = await (await listInvitations(context, database)).json()
assert.equal(listed[0].expiresAt, 1, 'expired invitations remain recoverable')

sqlite.prepare('INSERT INTO user VALUES(?,?,1)').run('member', 'member@example.test')
sqlite.prepare('INSERT INTO account VALUES(?,?,?,?)').run('cred', 'member', 'member', 'credential')
sqlite.prepare('INSERT INTO collaborator(repo_id,email,user_id) VALUES(?,?,?)').run(101, 'member@example.test', 'member')
response = await createReset(request('member@example.test'), { ...context, user: { ...context.user, email: 'manager@example.test' } }, database)
assert.equal(response.status, 403)
response = await createReset(request('member@example.test'), { ...context, user: { ...context.user, emailVerified: false } }, database)
assert.equal(response.status, 403)
response = await createReset(request('member@example.test'), { ...context, repository: { ...context.repository, repoId: '999' } }, database)
assert.equal(response.status, 404)
response = await createReset(request('member@example.test'), context, database)
assert.equal(response.status, 200)
const firstReset = tokenOf((await response.json()).url)
assert.ok(sqlite.prepare('SELECT 1 FROM password_collaborator_reset WHERE token_hash = ?').get(hash(firstReset)))
response = await createReset(request('member@example.test'), context, database)
assert.equal(response.status, 200)
const secondReset = tokenOf((await response.json()).url)
assert.notEqual(firstReset, secondReset)
assert.equal(sqlite.prepare('SELECT 1 FROM password_collaborator_reset WHERE token_hash = ?').get(hash(firstReset)), undefined)
console.log('manager invitation, reissue, reset authorization and reset rotation passed')

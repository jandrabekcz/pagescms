import { APIError, createAuthEndpoint } from 'better-auth/api'
import { z } from 'zod'
import {
  inviteCollaborators,
  repositoryInstallationLookup,
} from 'pagescms/server/collaborators/collaborators'
import type { PluginRequestContext, ServerPlugin } from 'pagescms/plugins/server'

const id = 'password-collaborators'
const lifetimeMs = 24 * 60 * 60 * 1000

type D1 = {
  prepare(sql: string): { bind(...args: unknown[]): any }
  batch(statements: unknown[]): Promise<Array<{ meta: { changes: number } }>>
}

async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

function passwordAuth(database: D1, baseUrl: string) {
  return {
    id: 'password-collaborators-auth',
    init: () => ({ options: { emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    } } }),
    endpoints: {
      activatePasswordCollaborator: createAuthEndpoint('/password-collaborators/activate', {
        method: 'POST',
        requireHeaders: true,
        body: z.object({
          token: z.string().regex(/^[a-f0-9]{64}$/),
          name: z.string().trim().min(1).max(120),
          password: z.string().min(12).max(128),
        }),
      }, async (ctx) => {
        const origin = ctx.headers?.get('origin')
        if (!origin || origin !== new URL(baseUrl).origin)
          throw new APIError('FORBIDDEN', { message: 'Invalid request origin' })

        const tokenHash = await digest(ctx.body.token)
        const valid = await database.prepare(`SELECT 1 FROM password_collaborator_invite i
          JOIN collaborator c ON c.id = i.collaborator_id
          WHERE i.token_hash = ? AND i.expires_at > ? AND c.user_id IS NULL AND c.pending = 0`)
          .bind(tokenHash, Date.now()).first()
        if (!valid) throw new APIError('BAD_REQUEST', { message: 'The invitation is invalid or expired.' })
        const userId = crypto.randomUUID()
        const accountId = crypto.randomUUID()
        const now = Date.now()
        const password = await ctx.context.password.hash(ctx.body.password)
        // D1 batch is atomic. The first INSERT also enforces that a link cannot
        // attach a password to an existing account, including an OAuth account.
        const statements = [
          database.prepare(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
            SELECT ?, ?, lower(c.email), 1, ?, ?
            FROM password_collaborator_invite i JOIN collaborator c ON c.id = i.collaborator_id
            WHERE i.token_hash = ? AND i.expires_at > ? AND c.user_id IS NULL AND c.pending = 0
              AND NOT EXISTS (SELECT 1 FROM user u WHERE lower(u.email) = lower(c.email))`)
            .bind(userId, ctx.body.name, now, now, tokenHash, now),
          database.prepare(`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
            SELECT ?, ?, 'credential', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM user WHERE id = ?)`)
            .bind(accountId, userId, userId, password, now, now, userId),
          database.prepare(`UPDATE collaborator SET user_id = ? WHERE id =
            (SELECT collaborator_id FROM password_collaborator_invite WHERE token_hash = ?)
            AND EXISTS (SELECT 1 FROM user WHERE id = ?)`)
            .bind(userId, tokenHash, userId),
          database.prepare(`DELETE FROM password_collaborator_invite
            WHERE token_hash = ? AND EXISTS (SELECT 1 FROM user WHERE id = ?)`)
            .bind(tokenHash, userId),
        ]
        const result = await database.batch(statements)
        if (result[0].meta.changes !== 1)
          throw new APIError('BAD_REQUEST', { message: 'The invitation is invalid, expired or cannot be used.' })
        return ctx.json({ success: true })
      }),
      resetPasswordCollaborator: createAuthEndpoint('/password-collaborators/reset', {
        method: 'POST',
        requireHeaders: true,
        body: z.object({
          token: z.string().regex(/^[a-f0-9]{64}$/),
          password: z.string().min(12).max(128),
        }),
      }, async (ctx) => {
        if (ctx.headers?.get('origin') !== new URL(baseUrl).origin)
          throw new APIError('FORBIDDEN', { message: 'Invalid request origin' })
        const tokenHash = await digest(ctx.body.token)
        const now = Date.now()
        const eligible = `SELECT r.user_id FROM password_collaborator_reset r
          JOIN collaborator c ON c.id = r.collaborator_id AND c.user_id = r.user_id AND c.pending = 0
          JOIN account a ON a.user_id = r.user_id AND a.provider_id = 'credential' AND a.account_id = r.user_id
          WHERE r.token_hash = ? AND r.expires_at > ?`
        if (!await database.prepare(eligible).bind(tokenHash, now).first())
          throw new APIError('BAD_REQUEST', { message: 'The reset link is invalid or expired.' })
        const password = await ctx.context.password.hash(ctx.body.password)
        const results = await database.batch([
          database.prepare(`UPDATE account SET password = ?, updated_at = ? WHERE provider_id = 'credential'
            AND account_id = user_id AND user_id = (${eligible})`).bind(password, now, tokenHash, now),
          database.prepare(`DELETE FROM session WHERE user_id = (${eligible})`).bind(tokenHash, now),
          database.prepare(`DELETE FROM password_collaborator_reset WHERE token_hash = ?
            AND user_id = (${eligible})`).bind(tokenHash, tokenHash, now),
        ])
        if (results[0].meta.changes !== 1)
          throw new APIError('BAD_REQUEST', { message: 'The reset link is invalid or expired.' })
        return ctx.json({ success: true })
      }),
    },
  }
}

export async function createReset(request: Request, context: PluginRequestContext, database: D1) {
  const { services, user, repository } = context
  if (!user || !repository || !user.emailVerified || !services.configuration.adminEmails.some(
    (email) => email.toLowerCase() === user.email.toLowerCase(),
  )) return new Response('Reset hesla může vytvořit pouze správce instance.', { status: 403 })
  let email: string
  try {
    const body = await request.json() as { email?: unknown }
    email = z.email().max(254).parse(body.email).trim().toLowerCase()
  } catch { return new Response('Zadej platnou e-mailovou adresu.', { status: 400 }) }
  const member = await database.prepare(`SELECT c.id, c.user_id AS userId FROM collaborator c
    JOIN user u ON u.id = c.user_id AND u.email_verified = 1
    JOIN account a ON a.user_id = u.id AND a.provider_id = 'credential' AND a.account_id = u.id
    WHERE c.repo_id = ? AND c.pending = 0 AND lower(c.email) = ? LIMIT 1`)
    .bind(repository.repoId, email).first() as { id: number; userId: string } | null
  if (!member) return Response.json({ error: 'Spolupracovník s heslem v tomto projektu neexistuje.' }, { status: 404 })
  const token = randomToken()
  const hash = await digest(token)
  const now = Date.now()
  await database.batch([
    database.prepare('DELETE FROM password_collaborator_reset WHERE user_id = ?').bind(member.userId),
    database.prepare('INSERT INTO password_collaborator_reset (token_hash, user_id, collaborator_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(hash, member.userId, member.id, now + 60 * 60 * 1000, now),
  ])
  const url = new URL('/password-access/reset', services.configuration.auth.baseUrl)
  url.hash = `token=${token}`
  return Response.json({ url: url.toString() }, { headers: { 'cache-control': 'no-store' } })
}

export async function createInvitation(request: Request, context: PluginRequestContext, database: D1) {
  const { services, user, repository } = context
  if (!user || !repository) return new Response('Access denied', { status: 403 })
  let email: string
  try {
    const body = await request.json() as { email?: unknown }
    email = z.email().max(254).parse(body.email).trim().toLowerCase()
  } catch {
    return new Response('Zadej platnou e-mailovou adresu.', { status: 400 })
  }
  const token = randomToken()
  const hash = await digest(token)
  const now = Date.now()
  const member = await database.prepare(`SELECT id, user_id AS userId FROM collaborator
    WHERE repo_id = ? AND lower(email) = ? AND pending = 0 LIMIT 1`)
    .bind(repository.repoId, email).first() as { id: number; userId: string | null } | null
  if (member) {
    if (member.userId) {
      const url = new URL(`/github/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`, services.configuration.auth.baseUrl)
      return Response.json({ url: url.toString(), alreadyRegistered: true, expiresAt: null }, { headers: { 'cache-control': 'no-store' } })
    }
    const existing = await database.prepare('SELECT id FROM user WHERE lower(email) = ? LIMIT 1').bind(email).first()
    if (existing) return Response.json({ error: 'Účet s tímto e-mailem již existuje. Přihlas jej existující metodou.' }, { status: 409 })
    const updated = await database.batch([
      database.prepare('DELETE FROM password_collaborator_invite WHERE collaborator_id = ?').bind(member.id),
      database.prepare(`INSERT INTO password_collaborator_invite(token_hash, collaborator_id, expires_at, created_at)
        SELECT ?, id, ?, ? FROM collaborator WHERE id = ? AND user_id IS NULL AND pending = 0`)
        .bind(hash, now + lifetimeMs, now, member.id),
    ])
    if (updated[1].meta.changes !== 1)
      return Response.json({ error: 'Pozvánku už nelze obnovit. Obnov stránku a zkus to znovu.' }, { status: 409 })
    const url = new URL('/password-access/activate', services.configuration.auth.baseUrl)
    url.hash = `token=${token}`
    return Response.json({ url: url.toString(), alreadyRegistered: false, expiresAt: now + lifetimeMs }, { headers: { 'cache-control': 'no-store' } })
  }
  let alreadyRegistered = false
  try {
    await inviteCollaborators({
      database: services.database,
      // Manual delivery is intentionally scoped to this request. It does not
      // replace the deployment's real email provider or capture login codes.
      emailProvider: { send: async () => {} },
      baseUrl: services.configuration.auth.baseUrl,
      defaultLanguage: services.configuration.defaultLanguage,
      inviteLimits: services.configuration.inviteLimits,
      user,
      owner: repository.owner,
      repo: repository.repo,
      repoId: repository.repoId,
      emails: [email],
      repositoryAccess: services.repositoryAccess,
      installationLookup: repositoryInstallationLookup(services.configuration.githubApp),
      afterCreate: async (membership) => {
        if (membership.userId) { alreadyRegistered = true; return }
        // Never allow an invitation link to set a password on an account that
        // already exists, even if its email is not yet verified.
        const existing = await database.prepare('SELECT id FROM user WHERE lower(email) = ? LIMIT 1').bind(email).first()
        if (existing) throw new Error('Účet s tímto e-mailem již existuje. Přihlas jej existující metodou.')
        await database.prepare('INSERT INTO password_collaborator_invite(token_hash, collaborator_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
          .bind(hash, membership.id, now + lifetimeMs, now).run()
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Pozvánku se nepodařilo vytvořit.'
    const status = typeof error === 'object' && error && 'status' in error && typeof error.status === 'number' ? error.status : 400
    return Response.json({ error: message }, { status: status >= 400 && status < 600 ? status : 400 })
  }
  const url = alreadyRegistered
    ? new URL(`/github/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`, services.configuration.auth.baseUrl)
    : new URL('/password-access/activate', services.configuration.auth.baseUrl)
  if (!alreadyRegistered) url.hash = `token=${token}`
  return Response.json({ url: url.toString(), alreadyRegistered, expiresAt: alreadyRegistered ? null : now + lifetimeMs }, {
    headers: { 'cache-control': 'no-store' },
  })
}

export async function listInvitations(context: PluginRequestContext, database: D1) {
  if (!context.user || !context.repository) return new Response('Access denied', { status: 403 })
  const result = await database.prepare(`SELECT c.email, max(i.expires_at) AS expiresAt
    FROM collaborator c JOIN password_collaborator_invite i ON i.collaborator_id = c.id
    WHERE c.repo_id = ? AND c.user_id IS NULL AND c.pending = 0
    GROUP BY c.id, c.email ORDER BY lower(c.email)`)
    .bind(context.repository.repoId).all()
  return Response.json(result.results, { headers: { 'cache-control': 'no-store' } })
}

export default function passwordCollaboratorsServer(): ServerPlugin {
  return {
    id,
    create(environment) {
      const env = environment as { DATABASE: D1; BETTER_AUTH_URL: string }
      return {
        auth: { plugins: [passwordAuth(env.DATABASE, env.BETTER_AUTH_URL)] },
        routes: [{
          method: 'GET', path: 'invitations', access: 'manager',
          handle: (_request, context) => listInvitations(context, env.DATABASE),
        }, {
          method: 'POST', path: 'invite', access: 'manager',
          handle: (request, context) => createInvitation(request, context, env.DATABASE),
        }, {
          method: 'POST', path: 'reset', access: 'manager',
          handle: (request, context) => createReset(request, context, env.DATABASE),
        }],
      }
    },
  }
}

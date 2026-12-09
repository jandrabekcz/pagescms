# Pages CMS on Cloudflare

Self-hosted Pages CMS 3.2.0 using the official Cloudflare Workers starter. Site content remains in GitHub; application data is stored in Cloudflare D1.

The previous Pages CMS 2.x application remains in Git history and the `feature/manual-password-collaborators` branch. This deployment includes a separately maintained 3.x plugin for manual collaborator invitations and password resets.

## Manual collaborator access

In a repository's Admin menu, open **Pozvánky heslem**. Enter the collaborator's email and copy the one-time invitation link. Share it directly with the intended recipient; no email provider is required. The link expires after 24 hours. Unused and expired invitations are listed on the same page; use **Vytvořit nový odkaz** to replace a lost or expired link. The previous link stops working. Existing accounts keep their existing sign-in method and receive a project link instead; an invitation never sets or replaces their password.

For a collaborator who already has a password account, an instance administrator listed in `ADMIN_EMAILS` can create a manual reset link on the same page. This requires both instance-administrator status and manager access to the repository. The newest reset link expires after one hour and invalidates earlier reset links for that account. Resetting the password deletes existing sessions; the core's signed session cache can continue to accept an already cached session for up to `SESSION_CACHE_SECONDS` (60 seconds by default).

Public password signup is disabled. Invitation and reset tokens are stored as hashes, expire and can be used once; passwords are hashed with Better Auth. Collaborator removal remains available on the original Collaborators page. Treat links as credentials and share them only with the intended recipient.

The plugin has its own D1 migrations. Run them before deploying a version that adds or changes them. Future Pages CMS upgrades require a backup, compatibility review, and testing the plugin with the target version; follow that version's migration order rather than assuming every upgrade migrates before deployment.

## Setup

Use Node.js 22.19 or newer.

```sh
npm ci
npx wrangler login
npx wrangler d1 create pagescms
```

Replace the placeholder `database_id` in `wrangler.jsonc` with the ID returned by Cloudflare. Configure the Worker's canonical URL as `BETTER_AUTH_URL` and create or configure a GitHub App for that URL. Set the required runtime secrets and, if needed, `ADMIN_EMAILS` in Cloudflare; never commit secrets. Consult the [Pages CMS Cloudflare guide](https://pagescms.org/docs/self-hosting/cloudflare/) and [environment variable reference](https://pagescms.org/docs/self-hosting/environment-variables/).

Apply the database migrations separately before the first deployment:

```sh
npm run migrate:remote
npm run build
npm run deploy
```

For Git-based deployment, connect this repository to Cloudflare Workers Builds. Set the build command to `npm run build` and the deploy command to `npm run deploy`. Database migrations are a separate step and do not run automatically during builds. The Wrangler configuration preserves variables managed in the Cloudflare dashboard on deployment; continue to store secrets there, not in Git.

For a local build and a deployment check without uploading:

```sh
npm run build
npm run deploy:dry-run
```

With dependencies installed, `npm run test:password:manager` checks invitation and reset management against isolated SQLite. `npm run test:password:integration` starts a temporary local D1 Worker on port 3000 and checks account activation, sign-in, resets and authorization. It creates only temporary test data.

The D1 database, runtime secrets, GitHub App and public URL must be configured before the deployed app is usable. The build output may include local secrets; do not commit or share `dist/`.

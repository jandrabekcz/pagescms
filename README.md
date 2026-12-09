# Pages CMS on Cloudflare

Self-hosted Pages CMS 3.2.0 using the official Cloudflare Workers starter. Site content remains in GitHub; application data is stored in Cloudflare D1.

The previous Pages CMS 2.x application and its custom collaborator password invitations remain in Git history and the `feature/manual-password-collaborators` branch. The custom invitation flow has not yet been ported to 3.x.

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

The D1 database, runtime secrets, GitHub App and public URL must be configured before the deployed app is usable. The build output may include local secrets; do not commit or share `dist/`.

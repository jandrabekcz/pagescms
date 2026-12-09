import { defineConfig, definePlugin } from 'pagescms'

export default defineConfig({
  target: 'cloudflare',
  plugins: [definePlugin({
    id: 'password-collaborators',
    server: new URL('./plugins/password-collaborators/server.ts', import.meta.url),
    client: new URL('./plugins/password-collaborators/client.ts', import.meta.url),
    migrations: new URL('./plugins/password-collaborators/migrations', import.meta.url),
  })],
})

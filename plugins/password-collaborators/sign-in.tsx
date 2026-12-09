import { useState } from 'react'

export default function PasswordSignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setPending(true)
    try {
      const response = await fetch('/api/auth/sign-in/email', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      })
      if (!response.ok) throw new Error('Přihlášení se nezdařilo. Zkontroluj e-mail a heslo.')
      window.location.assign('/')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Přihlášení se nezdařilo.')
      setPending(false)
    }
  }

  return <main className="mx-auto mt-20 max-w-md px-6">
    <h1 className="text-2xl font-semibold">Přihlášení heslem</h1>
    <form className="mt-6 space-y-4" onSubmit={submit}>
      <label className="block text-sm">E-mail<input className="mt-1 w-full rounded border p-2" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="block text-sm">Heslo<input className="mt-1 w-full rounded border p-2" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button className="rounded bg-black px-4 py-2 text-white disabled:opacity-50" disabled={pending}>{pending ? 'Přihlašuji…' : 'Přihlásit se'}</button>
    </form>
    <p className="mt-5 text-sm"><a href="/sign-in" className="underline">Další možnosti přihlášení</a></p>
  </main>
}

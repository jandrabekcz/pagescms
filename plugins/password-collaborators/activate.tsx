import { useState } from 'react'

export default function ActivatePassword() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [complete, setComplete] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    if (password !== confirm) { setError('Hesla se neshodují.'); return }
    setPending(true)
    try {
      const response = await fetch('/api/auth/password-collaborators/activate', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, name, password }),
      })
      if (!response.ok) throw new Error('Odkaz je neplatný, vypršel nebo už byl použit. Požádej správce o novou pozvánku.')
      history.replaceState(null, '', location.pathname)
      setPassword('')
      setConfirm('')
      setComplete(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Nastavení hesla se nezdařilo.')
    } finally { setPending(false) }
  }

  return <main className="mx-auto mt-20 max-w-md px-6">
    <h1 className="text-2xl font-semibold">Nastavení hesla</h1>
    {complete ? <p className="mt-6">Účet je připravený. <a className="underline" href="/password-access/sign-in">Přihlas se e-mailem a heslem.</a></p> :
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <p className="text-sm">Nastav si jméno a heslo pro přístup k pozvanému projektu.</p>
        <label className="block text-sm">Jméno<input className="mt-1 w-full rounded border p-2" autoComplete="name" maxLength={120} required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block text-sm">Heslo (alespoň 12 znaků)<input className="mt-1 w-full rounded border p-2" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label className="block text-sm">Heslo znovu<input className="mt-1 w-full rounded border p-2" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
        {(!token || error) && <p role="alert" className="text-sm text-red-600">{error || 'V odkazu chybí pozvánka.'}</p>}
        <button className="rounded bg-black px-4 py-2 text-white disabled:opacity-50" disabled={pending || !token}>{pending ? 'Ukládám…' : 'Vytvořit účet'}</button>
      </form>}
  </main>
}

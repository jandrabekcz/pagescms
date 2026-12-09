import { useCallback, useEffect, useState } from 'react'
import type { RepositoryPageProps } from 'pagescms/plugins/client'

export default function PasswordInvitations({ accountId, owner, repo, branch, repoId }: RepositoryPageProps) {
  const [email, setEmail] = useState('')
  const [url, setUrl] = useState('')
  const [existing, setExisting] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [resetEmail, setResetEmail] = useState('')
  const [resetUrl, setResetUrl] = useState('')
  const [resetPending, setResetPending] = useState(false)
  const [resetError, setResetError] = useState('')
  const [invitations, setInvitations] = useState<{ email: string; expiresAt: number }[]>([])
  const [listError, setListError] = useState('')

  const loadInvitations = useCallback(async () => {
    try {
      const params = new URLSearchParams({ owner, repo, branch })
      if (repoId) params.set('repoId', repoId)
      const response = await fetch(`/api/plugins/password-collaborators/invitations?${params}`, {
        credentials: 'same-origin', headers: { 'x-pagescms-account': accountId },
      })
      if (!response.ok) throw new Error()
      setInvitations(await response.json() as { email: string; expiresAt: number }[])
      setListError('')
    } catch { setListError('Přehled pozvánek se nepodařilo načíst.') }
  }, [accountId, owner, repo, branch, repoId])

  useEffect(() => { void loadInvitations() }, [loadInvitations])

  async function createInvitation(targetEmail: string) {
    setError(''); setUrl(''); setCopied(false); setPending(true)
    try {
      const params = new URLSearchParams({ owner, repo, branch })
      if (repoId) params.set('repoId', repoId)
      const response = await fetch(`/api/plugins/password-collaborators/invite?${params}`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-pagescms-account': accountId },
        body: JSON.stringify({ email: targetEmail.trim() }),
      })
      const result = await response.json().catch(() => ({})) as { url?: string; alreadyRegistered?: boolean; error?: string }
      if (!response.ok || !result.url) throw new Error(result.error || 'Pozvánku se nepodařilo vytvořit.')
      setUrl(result.url)
      setExisting(Boolean(result.alreadyRegistered))
      setEmail('')
      await loadInvitations()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Pozvánku se nepodařilo vytvořit.') }
    finally { setPending(false) }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    void createInvitation(email)
  }

  async function reset(event: React.FormEvent) {
    event.preventDefault()
    setResetError(''); setResetUrl(''); setCopied(false); setResetPending(true)
    try {
      const params = new URLSearchParams({ owner, repo, branch })
      if (repoId) params.set('repoId', repoId)
      const response = await fetch(`/api/plugins/password-collaborators/reset?${params}`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-pagescms-account': accountId },
        body: JSON.stringify({ email: resetEmail.trim() }),
      })
      const result = await response.json().catch(() => ({})) as { url?: string; error?: string }
      if (!response.ok || !result.url) throw new Error(result.error || (response.status === 403 ? 'Reset může vytvořit pouze správce instance.' : 'Reset se nepodařilo vytvořit.'))
      setResetUrl(result.url)
      setResetEmail('')
    } catch (cause) { setResetError(cause instanceof Error ? cause.message : 'Reset se nepodařilo vytvořit.') }
    finally { setResetPending(false) }
  }

  return <section className="space-y-5">
    <div><h1 className="text-2xl font-semibold">Pozvánky heslem</h1><p className="mt-2 text-sm text-muted-foreground">Přidej spolupracovníka a pošli mu odkaz vlastní cestou. Pozvánka platí 24 hodin.</p></div>
    <form className="space-y-3" onSubmit={submit}>
      <label className="block text-sm">E-mail spolupracovníka<input className="mt-1 w-full max-w-md rounded border p-2" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button className="rounded bg-black px-4 py-2 text-white disabled:opacity-50" disabled={pending}>{pending ? 'Vytvářím…' : 'Vytvořit pozvánku'}</button>
    </form>
    {url && <div className="space-y-2 rounded border p-4">
      <p className="text-sm">{existing ? 'Tento uživatel už má účet. Pošli mu odkaz na projekt; přihlásí se svou stávající metodou.' : 'Zkopíruj a bezpečně předej tento jednorázový odkaz. Zobrazí se pouze teď.'}</p>
      <input className="w-full rounded border p-2 text-sm" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" className="rounded border px-3 py-2 text-sm" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true) } catch { setError('Odkaz označ a zkopíruj ručně.') } }}>{copied ? 'Zkopírováno' : 'Kopírovat odkaz'}</button>
    </div>}
    <div className="space-y-3 border-t pt-5">
      <h2 className="text-lg font-semibold">Nevyužité pozvánky</h2>
      <p className="text-sm text-muted-foreground">Pokud odkaz ztratíš nebo vyprší, vytvoř nový. Předchozí odkaz tím přestane fungovat.</p>
      {listError && <p role="alert" className="text-sm text-red-600">{listError}</p>}
      {!listError && invitations.length === 0 && <p className="text-sm text-muted-foreground">Zatím tu nejsou žádné nevyužité pozvánky.</p>}
      {invitations.map((invite) => <div key={invite.email} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3">
        <div><p className="text-sm font-medium">{invite.email}</p><p className="text-sm text-muted-foreground">{invite.expiresAt <= Date.now() ? 'Platnost vypršela' : `Platí do ${new Date(invite.expiresAt).toLocaleString('cs-CZ')}`}</p></div>
        <button type="button" className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={pending} onClick={() => void createInvitation(invite.email)}>Vytvořit nový odkaz</button>
      </div>)}
    </div>
    <div className="space-y-3 border-t pt-5">
      <h2 className="text-lg font-semibold">Obnovení hesla</h2>
      <p className="text-sm text-muted-foreground">Správce instance může vytvořit jednorázový odkaz platný hodinu. Změna hesla odhlásí stávající relace účtu.</p>
      <form className="space-y-3" onSubmit={reset}>
        <label className="block text-sm">E-mail spolupracovníka<input className="mt-1 w-full max-w-md rounded border p-2" type="email" required maxLength={254} value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} /></label>
        {resetError && <p role="alert" className="text-sm text-red-600">{resetError}</p>}
        <button className="rounded border px-4 py-2 disabled:opacity-50" disabled={resetPending}>{resetPending ? 'Vytvářím…' : 'Vytvořit resetovací odkaz'}</button>
      </form>
      {resetUrl && <div className="space-y-2 rounded border p-4"><p className="text-sm">Zkopíruj a bezpečně předej odkaz. Zobrazí se pouze teď.</p><input className="w-full rounded border p-2 text-sm" readOnly value={resetUrl} onFocus={(event) => event.currentTarget.select()} /><button type="button" className="rounded border px-3 py-2 text-sm" onClick={async () => { try { await navigator.clipboard.writeText(resetUrl); setCopied(true) } catch { setResetError('Odkaz označ a zkopíruj ručně.') } }}>{copied ? 'Zkopírováno' : 'Kopírovat odkaz'}</button></div>}
    </div>
    <p className="text-sm text-muted-foreground">Stávající spolupracovníky můžeš odebrat na stránce Spolupracovníci.</p>
  </section>
}

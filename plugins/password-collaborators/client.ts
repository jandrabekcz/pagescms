export default function passwordCollaboratorsClient() {
  return {
    pages: {
      'password-sign-in': {
        path: '/password-access/sign-in',
        title: 'Přihlášení heslem',
        load: () => import('./sign-in'),
      },
      'password-activate': {
        path: '/password-access/activate',
        title: 'Nastavení hesla',
        load: () => import('./activate'),
      },
      'password-reset': {
        path: '/password-access/reset',
        title: 'Obnovení hesla',
        load: () => import('./reset'),
      },
    },
    repositoryPages: {
      'password-invitations': {
        path: 'password-invitations',
        label: 'Pozvánky heslem',
        order: 21,
        load: () => import('./invitations'),
      },
    },
    ui: { signInLegal: () => import('./sign-in-link') },
  }
}

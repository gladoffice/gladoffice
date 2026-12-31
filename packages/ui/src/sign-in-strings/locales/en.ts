// SPDX-License-Identifier: Apache-2.0
/** Signing in to publish (docs/spec/publish-sign-in.md, 2); {service} is GitHub or Cloudflare. */
export const en = {
  signInWith: 'Sign in with {service}',
  useToken: 'Use an access token instead',
  signedInAs: 'Signed in as {name}',
  signedIn: 'Signed in',
  signOut: 'Sign out',
  enterCode: 'Enter this code at GitHub:',
  copy: 'Copy',
  copied: 'Copied',
  openService: 'Open {service}',
  waiting: 'Waiting for {service}…',
  cancel: 'Cancel',
  /** in the browser, at the end */
  goBack: 'Go back to GladOffice. You can close this page.',
  session: 'The system keychain is not available: the sign-in is kept until you close GladOffice.',
  failedDenied: 'The sign-in was declined.',
  failedExpired: 'The time for the sign-in ran out. Try again.',
  failedPort:
    'Another program on this computer blocks the sign-in. Close it, or use an access token.',
  failedOffline: '{service} could not be reached. Check your connection.',
  failedBusy: '{service} is busy. Try again later.',
  failed: 'The sign-in failed: {error}',
  signedOut: 'Your sign-in has ended. Sign in again.',
  repository: 'Repository',
  chooseRepository: 'Choose a repository',
  loading: 'Loading…',
  createRepository: 'Create a repository',
  allowRepository: 'Let GladOffice use a repository',
  noRepository:
    'GladOffice may not use a repository yet. Choose one at GitHub, or create one first.',
  repositoryRefused:
    'GladOffice may not write to this repository. Choose it with “Let GladOffice use a repository”.',
  account: 'Account',
  chooseAccount: 'Choose an account',
  accountRefused: 'Cloudflare did not allow this. Sign out, then sign in for the right account.',
  tokenPage: 'Open the token page at GitHub',
  tokenRepository: 'Choose the repository there and create the token.',
  tokenPaste: 'Paste the token here.',
  /** GitHub, Save and Deploy: as Cloudflare’s page has them */
  importSteps: 'Choose GitHub and {repository} there, then press Save and Deploy.',
}

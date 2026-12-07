// Sign-in with the Cognito user pool (deployed app). Loaded only when config.js names a pool.
// SRP: the password itself never leaves the browser. Amplify keeps the tokens and renews them with the refresh token.
import { Amplify } from 'aws-amplify'
import {
  confirmResetPassword, confirmSignIn, fetchAuthSession, resetPassword, signIn, signOut, updateUserAttributes,
} from 'aws-amplify/auth'

export type User = { name: string; email: string }
export type Step = 'done' | 'new-password' | 'reset-password'

export function configure(c: { userPoolId: string; clientId: string }) {
  Amplify.configure({ Auth: { Cognito: { userPoolId: c.userPoolId, userPoolClientId: c.clientId, loginWith: { email: true } } } })
}

/** The signed-in user, or null. */
export async function current(forceRefresh = false): Promise<User | null> {
  try {
    const p = (await fetchAuthSession({ forceRefresh })).tokens?.idToken?.payload
    if (!p) return null
    return { name: String(p.name || ''), email: String(p.email || '') }
  } catch {
    return null
  }
}

/** The ID token for the API (renewed when it has expired); '' when the session is gone. */
export async function idToken() {
  try {
    return (await fetchAuthSession()).tokens?.idToken?.toString() || ''
  } catch {
    return ''
  }
}

function step(s: string): Step {
  if (s === 'DONE') return 'done'
  if (s === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') return 'new-password'
  if (s === 'RESET_PASSWORD') return 'reset-password'
  throw new Error('This account needs a sign-in step the app does not support. Ask an admin to check the account.')
}

export async function login(email: string, password: string): Promise<Step> {
  try {
    return step((await signIn({ username: email.trim(), password })).nextStep.signInStep)
  } catch (e) {
    if ((e as Error).name === 'UserAlreadyAuthenticatedException') return 'done'
    throw friendly(e)
  }
}

/** First sign-in of an invited user: replace the temporary password. */
export async function setNewPassword(password: string): Promise<Step> {
  try {
    return step((await confirmSignIn({ challengeResponse: password })).nextStep.signInStep)
  } catch (e) {
    throw friendly(e)
  }
}

/** Emails a code; false when the account cannot reset (e.g. an invite that was never used). */
export async function sendResetCode(email: string) {
  try {
    await resetPassword({ username: email.trim() })
  } catch (e) {
    throw friendly(e)
  }
}

export async function resetWithCode(email: string, code: string, password: string) {
  try {
    await confirmResetPassword({ username: email.trim(), confirmationCode: code.trim(), newPassword: password })
  } catch (e) {
    throw friendly(e)
  }
}

export async function logout() {
  await signOut().catch(() => {}) // also revokes the refresh token
}

/** Change the name shown in the history; returns the user with the renewed token. */
export async function setName(name: string) {
  try {
    await updateUserAttributes({ userAttributes: { name: name.trim() } })
  } catch (e) {
    throw friendly(e)
  }
  return current(true)
}

function friendly(e: unknown) {
  const err = e as Error
  const msg: Record<string, string> = {
    NotAuthorizedException: /disabled/i.test(err.message) ? 'This account has been switched off.'
      : /temporary password has expired/i.test(err.message) ? 'The temporary password has expired. Ask an admin to invite you again.'
      : /current state/i.test(err.message) ? 'Sign in with the temporary password from your invitation first.'
      : 'Wrong email or password.',
    UserNotFoundException: 'Wrong email or password.',
    CodeMismatchException: 'That code is not right. Check the latest email.',
    ExpiredCodeException: 'That code has expired. Ask for a new one.',
    LimitExceededException: 'Too many attempts. Wait a few minutes and try again.',
    TooManyRequestsException: 'Too many attempts. Wait a few minutes and try again.',
    InvalidPasswordException: 'Choose a password of at least 12 characters with upper- and lowercase letters and a number.',
    InvalidParameterException: /current state/i.test(err.message) ? 'Sign in with the temporary password from your invitation first.' : err.message,
    NetworkError: 'No connection. Check your internet and try again.',
  }
  return new Error(msg[err.name] || err.message || 'Sign-in failed.')
}

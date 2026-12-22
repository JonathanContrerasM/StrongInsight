import { useState } from 'react';
import { backend, enterDemo } from '../backend';
import { MIN_PASSWORD } from '../backend/types';
import { PasskeyCancelled } from '../lib/webauthn';
import { Button, Card, Field, Input, Notice } from '../../../src/ui/primitives';

/** Sign in or create an account. One form; the mode is a toggle, not a second page. */
export function Auth({ onPrivacy, onHow }: { onPrivacy: () => void; onHow: () => void }) {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'reset') {
        await backend.requestPasswordReset(email.trim());
        setSent(true);
      } else if (mode === 'in') await backend.signIn(email.trim(), password);
      else if ((await backend.signUp(email.trim(), password)).needsConfirmation) setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // No email asked for: the passkey itself says whose it is.
  const withPasskey = async () => {
    setBusy(true);
    setError(null);
    try {
      await backend.signInWithPasskey?.();
    } catch (err) {
      // Closing the prompt is a change of mind, not a failure.
      if (!(err instanceof PasskeyCancelled)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const passkeys = backend.passkeysSupported?.() === true;

  return (
    <div className="mx-auto w-full max-w-sm px-4 py-10 sm:py-16">
      <h1 className="text-3xl font-bold tracking-tight text-ink">
        Log the session.
        <br />
        <span className="text-accent-ink">Read it later.</span>
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-dim">
        StrongLog keeps your workouts in your account, and opens them in StrongInsight with one tap
        when you want the analysis.
      </p>

      <div className="mt-6 space-y-4">
        {backend.mode === 'local' && (
          <Notice title="Local demo mode">
            No server is configured, so everything stays in this browser. Any email and a password
            of eight characters or more will do.
          </Notice>
        )}
        {sent ? (
          <Notice tone="good" title="Check your inbox">
            {mode === 'reset'
              ? 'If ' + email.trim() + ' has an account, a link to choose a new password is on its way. Open it on this device.'
              : 'We sent a confirmation link to ' + email.trim() + '. Open it on this device and you will be signed in.'}
          </Notice>
        ) : (
          <Card title={mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create your account' : 'Reset your password'} rail>
            <form onSubmit={(e) => void submit(e)} className="space-y-3">
              <Field label="Email">
                <Input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              {mode !== 'reset' && (
                <Field label="Password" hint={mode === 'up' ? 'At least eight characters.' : undefined}>
                  <Input
                    type="password"
                    autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                    required
                    // Only when choosing one: an existing shorter password must still sign in.
                    minLength={mode === 'up' ? MIN_PASSWORD : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
              )}
              {error && <Notice tone="danger">{error}</Notice>}
              <Button type="submit" variant="primary" disabled={busy} className="w-full py-2">
                {busy ? 'One moment...' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Email me a reset link'}
              </Button>
              {mode === 'in' && passkeys && (
                <div>
                  <Button type="button" disabled={busy} className="w-full py-2" onClick={() => void withPasskey()}>
                    Sign in with a passkey
                  </Button>
                  <p className="mt-1.5 text-center text-xs text-faint">
                    Face ID, fingerprint or your device PIN. Set one up under Profile after signing in once.
                  </p>
                </div>
              )}
              {mode === 'in' && (
                <button
                  type="button"
                  className="block w-full text-center text-xs text-dim underline-offset-2 hover:underline"
                  onClick={() => {
                    setMode('reset');
                    setError(null);
                  }}
                >
                  Forgot your password?
                </button>
              )}
            </form>
          </Card>
        )}
        <p className="text-center text-sm text-dim">
          {mode === 'in' ? 'New here?' : mode === 'up' ? 'Already have an account?' : 'Remembered it?'}{' '}
          <button
            type="button"
            className="font-medium text-accent-ink underline-offset-2 hover:underline"
            onClick={() => {
              setMode(mode === 'in' ? 'up' : 'in');
              setError(null);
              setSent(false);
            }}
          >
            {mode === 'in' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
        <div className="border-t border-line pt-4">
          <Button className="w-full py-2" onClick={enterDemo}>
            Try the demo, no account needed
          </Button>
          <p className="mt-2 text-center text-xs text-faint">
            Opens a made-up eight weeks of training. Log a workout, then send it to StrongInsight.
          </p>
        </div>
        <p className="flex justify-center gap-4 text-xs text-faint">
          <button type="button" className="underline-offset-2 hover:underline" onClick={onHow}>
            How it works
          </button>
          <button type="button" className="underline-offset-2 hover:underline" onClick={onPrivacy}>
            What is stored, and where
          </button>
        </p>
      </div>
    </div>
  );
}

/** Shown after a password-reset link: the user is signed in and picks a new password. */
export function SetPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await backend.updatePassword(password);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-sm px-4 py-10">
      <Card title="Choose a new password" rail>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <Field label="New password" hint="At least eight characters.">
            <Input
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD}
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" variant="primary" disabled={busy} className="w-full py-2">
            {busy ? 'Saving...' : 'Save password'}
          </Button>
          <Button variant="ghost" className="w-full" onClick={onDone}>
            Not now
          </Button>
        </form>
      </Card>
    </div>
  );
}

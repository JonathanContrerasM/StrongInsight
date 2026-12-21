import { useState } from 'react';
import { backend } from '../backend';
import { Button, Card, Field, Input, Notice } from '../../../src/ui/primitives';

/** Sign in or create an account. One form; the mode is a toggle, not a second page. */
export function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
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
      if (mode === 'in') await backend.signIn(email.trim(), password);
      else if ((await backend.signUp(email.trim(), password)).needsConfirmation) setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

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
            of six characters or more will do.
          </Notice>
        )}
        {sent ? (
          <Notice tone="good" title="Check your inbox">
            We sent a confirmation link to {email.trim()}. Open it on this device and you will be
            signed in.
          </Notice>
        ) : (
          <Card title={mode === 'in' ? 'Sign in' : 'Create your account'} rail>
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
              <Field label="Password" hint={mode === 'up' ? 'At least six characters.' : undefined}>
                <Input
                  type="password"
                  autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              {error && <Notice tone="danger">{error}</Notice>}
              <Button type="submit" variant="primary" disabled={busy} className="w-full py-2">
                {busy ? 'One moment...' : mode === 'in' ? 'Sign in' : 'Create account'}
              </Button>
            </form>
          </Card>
        )}
        <p className="text-center text-sm text-dim">
          {mode === 'in' ? 'New here?' : 'Already have an account?'}{' '}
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
      </div>
    </div>
  );
}

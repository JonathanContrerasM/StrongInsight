import { Button, Card } from '../../../src/ui/primitives';

/**
 * The privacy notice. Written to describe what the code actually does, so it
 * has to change when the code does: a new table, a new third party or a new
 * purpose belongs here in the same commit.
 *
 * The operator's name and contact come from build settings because they are
 * facts about a deployment, not about the software.
 */
const OPERATOR = (import.meta.env.VITE_OPERATOR_NAME as string | undefined) ?? 'the operator of this site';
const CONTACT = import.meta.env.VITE_OPERATOR_CONTACT as string | undefined;
export const PRIVACY_UPDATED = '2026-12-26';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      <div className="mt-1 space-y-2 text-sm leading-relaxed text-dim">{children}</div>
    </section>
  );
}

export function Privacy({ onBack }: { onBack: () => void }) {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-6">
      <Button variant="ghost" size="sm" onClick={onBack}>
        ← Back
      </Button>
      <Card title="Privacy" subtitle={'Last updated ' + PRIVACY_UPDATED}>
        <div className="space-y-5">
          <Section title="Who is responsible">
            <p>
              StrongLog is run by {OPERATOR}.{' '}
              {CONTACT ? (
                <>
                  Questions and requests about your data: <span className="text-ink">{CONTACT}</span>.
                </>
              ) : (
                'Use the contact details given on the site you reached this app from.'
              )}
            </p>
          </Section>
          <Section title="What is stored">
            <p>Only what you enter, and only to show it back to you:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Your email address and a password, to sign you in. The password is stored hashed; nobody can read it.</li>
              <li>
                If you add a passkey: its public half, so the server can check that it is you. The secret half never
                leaves your device, and your face or fingerprint is checked by the device itself, not sent anywhere.
              </li>
              <li>Your profile: a display name if you give one, your weight unit and rest-timer setting.</li>
              <li>Your workouts: date and time, exercises, sets, weights, reps, notes.</li>
              <li>Your routines, the exercises you define, and your bodyweight entries.</li>
              <li>
                If you turn on rest notifications: while a rest is running, when it ends and the address your
                browser&rsquo;s maker gave this device for notifications. Both are deleted when the rest is over.
              </li>
            </ul>
            <p>
              Bodyweight and training history can say something about your health. They are stored
              because you choose to log them, and for no other purpose.
            </p>
          </Section>
          <Section title="Where it is stored">
            <p>
              In a database hosted by Supabase, which processes the data on the operator&rsquo;s
              behalf. Every row is tied to your account, and the database itself refuses to show
              one account&rsquo;s rows to another. A copy is also kept in this browser so the app
              works without a connection; signing out of a shared device does not erase that copy,
              so do not use StrongLog on a device you do not trust.
            </p>
          </Section>
          <Section title="Rest notifications">
            <p>
              Off unless you turn them on under Profile. A notification reaches your device through the
              service of whoever makes your browser: Apple, Google, Mozilla or Microsoft. It is sent empty, so
              that service can see that StrongLog notified your device and when, but nothing about your training.
            </p>
          </Section>
          <Section title="What is not done">
            <ul className="list-disc space-y-1 pl-5">
              <li>No analytics, no advertising, no tracking cookies.</li>
              <li>Your data is not sold, shared, or used to train anything.</li>
              <li>The app loads no third-party scripts or fonts.</li>
            </ul>
          </Section>
          <Section title="The demo">
            <p>
              &ldquo;Try the demo&rdquo; needs no account and contacts no database. It fills this browser
              with a made-up training history; exiting the demo removes it.
            </p>
          </Section>
          <Section title="StrongInsight">
            <p>
              &ldquo;Open in StrongInsight&rdquo; passes your history from this tab to a StrongInsight
              tab in the same browser. StrongInsight keeps it in that browser and sends it nowhere.
            </p>
          </Section>
          <Section title="Your choices">
            <ul className="list-disc space-y-1 pl-5">
              <li>Download everything as a file: Profile, &ldquo;Download all my data&rdquo;.</li>
              <li>Correct anything: every workout, routine and entry can be edited or deleted.</li>
              <li>
                Delete all your weigh-ins: Profile, &ldquo;Danger zone&rdquo;, &ldquo;Delete all weigh-ins&rdquo;.
              </li>
              <li>
                Delete all your data and keep the account: Profile, &ldquo;Danger zone&rdquo;, &ldquo;Delete all my
                data&rdquo;. This removes every workout, routine, custom exercise, weigh-in and your settings from
                the database straight away, and the copies kept on this device.
              </li>
              <li>
                Delete your account: Profile, &ldquo;Danger zone&rdquo;, &ldquo;Delete account&rdquo;. This removes the account and
                everything stored under it from the database straight away. Backups kept by the
                hosting provider expire on their own schedule.
              </li>
            </ul>
          </Section>
        </div>
      </Card>
    </div>
  );
}

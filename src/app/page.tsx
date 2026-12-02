import { StackStatus } from "@/components/StackStatus";

export default function HomePage() {
  return (
    <main className="page-shell">
      <header className="hero">
        <p className="eyebrow">CCS-SUMMIT Hackathon</p>
        <h1>Project Backbone Ready.</h1>
        <p className="lead">
          Next.js App Router, Firebase Web SDK, Vercel config, and PWA manifest
          are wired up so you can start building as soon as your hackathon idea
          locks in.
        </p>
      </header>

      <StackStatus />

      <section className="next-steps" aria-labelledby="setup-heading">
        <div className="section-header">
          <h2 id="setup-heading">Finish Connecting</h2>
          <span className="mono-caption">README.md</span>
        </div>

        <ol className="steps-list">
          <li>
            <span>
              <strong>Firebase keys:</strong> Copy <code>.env.example</code> to{" "}
              <code>.env.local</code> and paste your <code>CCS-SUMMIT</code> web
              app config from the Firebase Console.
            </span>
          </li>
          <li>
            <span>
              <strong>Vercel deploy:</strong> Import{" "}
              <code>Seidon08/ccs-summit</code> in Vercel and add the same{" "}
              <code>NEXT_PUBLIC_FIREBASE_*</code> environment variables.
            </span>
          </li>
          <li>
            <span>
              <strong>Start building:</strong> Replace{" "}
              <code>src/app/page.tsx</code> with your hackathon product when
              ready.
            </span>
          </li>
        </ol>
      </section>
    </main>
  );
}

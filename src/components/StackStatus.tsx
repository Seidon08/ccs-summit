"use client";

import { useEffect, useState } from "react";
import { isFirebaseConfigured } from "@/lib/firebase";

type HealthResponse = {
  status: string;
  project: string;
  firebaseConfigured: boolean;
  firebaseProjectId: string | null;
  timestamp: string;
};

export function StackStatus() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiError, setApiError] = useState(false);

  useEffect(() => {
    let active = true;

    fetch("/api/health")
      .then((res) => {
        if (!res.ok) throw new Error("Health check failed");
        return res.json() as Promise<HealthResponse>;
      })
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) setApiError(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const firebaseReady = health?.firebaseConfigured ?? isFirebaseConfigured;

  const items = [
    {
      label: "GitHub Repository",
      value: "Seidon08/ccs-summit",
      state: "ready" as const,
      detail: "CI workflow verifies lint, types, and production builds on every push.",
    },
    {
      label: "Vercel API Runtime",
      value: apiError ? "Unavailable" : health ? "Online (/api/health)" : "Checking...",
      state: apiError ? ("pending" as const) : health ? ("ready" as const) : ("neutral" as const),
      detail: "Import the GitHub repo in Vercel to enable automatic preview and production deploys.",
    },
    {
      label: "Firebase (CCS-SUMMIT)",
      value: firebaseReady ? `Connected (${health?.firebaseProjectId ?? "configured"})` : "Awaiting .env.local keys",
      state: firebaseReady ? ("ready" as const) : ("pending" as const),
      detail: "Auth, Firestore, Storage, and Analytics helpers live in src/lib/firebase.ts.",
    },
    {
      label: "App Readiness",
      value: "PWA Manifest Active",
      state: "ready" as const,
      detail: "Installable web app now; ready to wrap with Capacitor for iOS and Android later.",
    },
  ];

  return (
    <section className="status-section" aria-labelledby="stack-heading">
      <div className="section-header">
        <h2 id="stack-heading">Backbone Status</h2>
        <span className="mono-caption">/api/health</span>
      </div>

      <ul className="status-list">
        {items.map((item) => (
          <li key={item.label} className="status-row">
            <div className="status-row-top">
              <span className="status-label">{item.label}</span>
              <span className={`status-badge status-${item.state}`}>{item.value}</span>
            </div>
            <p className="status-detail">{item.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

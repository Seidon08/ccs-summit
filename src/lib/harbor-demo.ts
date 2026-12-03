export const levels = [
  {
    name: "Pencil",
    severity: "Minor",
    points: 5,
    icon: "pencil",
    description: "A minor inconvenience affecting a few students.",
  },
  {
    name: "Notebook",
    severity: "Low",
    points: 10,
    icon: "notebook",
    description: "A facility issue affecting daily activities.",
  },
  {
    name: "Blackboard",
    severity: "Moderate",
    points: 20,
    icon: "board",
    description: "A major disruption to classes or shared facilities.",
  },
  {
    name: "Classroom",
    severity: "High",
    points: 30,
    icon: "classroom",
    description: "A serious issue affecting multiple rooms or services.",
  },
  {
    name: "School",
    severity: "Critical",
    points: 50,
    icon: "school",
    description: "An urgent hazard affecting the wider school community.",
  },
] as const;

export type Student = {
  id: string;
  name: string;
  program: string;
  year: string;
  proof?: string;
  salt?: string;
};
export type Report = {
  id: string;
  author: string;
  title: string;
  location: string;
  observed: string;
  time: number;
  description: string;
  icon: string;
  issue?: string;
  level?: number;
  media?: File;
};
export type Harbor = {
  students: Student[];
  reports: Report[];
  active: string | null;
};
export const guest = "demo-student";
export const day = 86400000;
export function initialHarbor(now: number): Harbor {
  const entries = [
    [
      "Leaking faucet",
      "Science Building",
      "faucet",
      "Water keeps dripping from the faucet in the ground-floor restroom.",
    ],
    [
      "Flickering hallway light",
      "Main Building",
      "lamp",
      "The light near the second-floor stairs flickers during class hours.",
    ],
    [
      "Broken classroom chair",
      "Room 204",
      "chair",
      "One of the chairs has a loose leg.",
    ],
  ];
  return {
    active: guest,
    students: [
      {
        id: guest,
        name: "Alex Rivera",
        program: "Computer Science",
        year: "2",
      },
    ],
    reports: entries.map(([title, location, icon, description], i) => ({
      id: "sample-" + i,
      author: guest,
      title,
      location,
      icon,
      description,
      time: now - (i + 1) * day,
      observed: new Date(now - (i + 1) * day).toISOString(),
      ...(i ? { level: i === 1 ? 1 : 0, issue: "sample-" + i } : {}),
    })),
  };
}

// Derive awards from validated evidence so review order and retries cannot duplicate bonuses.
export function award(report: Report, reports: Report[]) {
  if (!report.issue || report.level === undefined) return { base: 0, bonus: 0 };
  const group = reports
    .filter((r) => r.issue === report.issue)
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  const firstForStudent = group.find((r) => r.author === report.author);
  const base =
    firstForStudent?.id === report.id ? levels[report.level].points : 0;
  const bonus =
    group[0].id === report.id && group.some((r) => r.author !== report.author)
      ? base / 5
      : 0;
  return { base, bonus };
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ccs-campus-harbor-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("demo");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

export async function saveDemo(
  change: (state: Harbor) => Harbor,
): Promise<Harbor> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("demo", "readwrite");
    const store = tx.objectStore("demo");
    const get = store.get("harbor");
    let next: Harbor;
    get.onsuccess = () => {
      try {
        next = change(get.result ?? initialHarbor(Date.now()));
        store.put(next, "harbor");
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => resolve(next);
    tx.onabort = () =>
      reject(
        tx.error ?? new Error("Could not save this change on this device."),
      );
  });
}

export async function passwordProof(password: string, salt: string) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const proof = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations: 100000,
      salt: bytes.encode(salt),
    },
    key,
    256,
  );
  return Array.from(new Uint8Array(proof), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

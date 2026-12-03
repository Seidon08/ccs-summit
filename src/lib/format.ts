export function formatDateTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return "Just now";
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function formatIsoDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return formatDateTime(parsed);
}

export function getCurrentLocalDateTimeInput(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  const local = new Date(now.getTime() - offsetMs);
  return local.toISOString().slice(0, 16);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getEvidenceViewUrl(mediaUrl: string): string {
  if (!mediaUrl) return "";
  if (mediaUrl.includes(".blob.vercel-storage.com")) {
    return `/api/media/view?url=${encodeURIComponent(mediaUrl)}`;
  }
  return mediaUrl;
}

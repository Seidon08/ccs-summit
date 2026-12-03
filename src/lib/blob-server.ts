export function getBlobStoreId(): string | undefined {
  if (process.env.BLOB_STORE_ID?.trim()) {
    return process.env.BLOB_STORE_ID.trim();
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (key.endsWith("_STORE_ID") && value?.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function getBlobToken(): string | undefined {
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) {
    return process.env.BLOB_READ_WRITE_TOKEN.trim();
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (key.endsWith("_READ_WRITE_TOKEN") && value?.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function isBlobConfigured(): boolean {
  return Boolean(getBlobStoreId() || getBlobToken());
}

export function getBlobAuthMode(): "oidc" | "token" | "none" {
  if (getBlobStoreId()) return "oidc";
  if (getBlobToken()) return "token";
  return "none";
}

export function getBlobCommandOptions(): { storeId?: string; token?: string } {
  const storeId = getBlobStoreId();
  const token = getBlobToken();
  return {
    ...(storeId ? { storeId } : {}),
    ...(token ? { token } : {}),
  };
}

export function isVercelBlobUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".blob.vercel-storage.com")
    );
  } catch {
    return false;
  }
}

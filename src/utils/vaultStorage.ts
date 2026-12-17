export type VaultCategory = 'Streaming' | 'Galleries' | 'Forums' | 'Games' | 'Tools' | 'Other';

export interface VaultLinkItem {
  id: string;
  title: string;
  url: string;
  category: VaultCategory;
  description: string;
  tags: string[];
  isStarred?: boolean;
  dateAdded: string;
}

export interface VaultManifest {
  version: number;
  updatedAt: string;
  links: VaultLinkItem[];
}

const KEY_VAULT_LINKS = 'freebies_hidden_vault_links';
const KEY_VAULT_HIDDEN_IDS = 'freebies_hidden_vault_removed_ids';
const KEY_VAULT_PASSCODE = 'freebies_hidden_vault_passcode';
const KEY_VAULT_SESSION = 'freebies_hidden_vault_unlocked';

export const DEFAULT_VAULT_PASSCODE = 'Vault18+!';

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function getVaultPasscode(): string {
  try {
    return localStorage.getItem(KEY_VAULT_PASSCODE) || DEFAULT_VAULT_PASSCODE;
  } catch {
    return DEFAULT_VAULT_PASSCODE;
  }
}

export function setVaultPasscode(next: string): void {
  try {
    localStorage.setItem(KEY_VAULT_PASSCODE, next);
  } catch {
    // ignore
  }
}

export function isVaultUnlocked(): boolean {
  try {
    return sessionStorage.getItem(KEY_VAULT_SESSION) === 'true';
  } catch {
    return false;
  }
}

export function unlockVault(passcode: string): boolean {
  if (passcode === getVaultPasscode()) {
    try {
      sessionStorage.setItem(KEY_VAULT_SESSION, 'true');
    } catch {
      // ignore
    }
    return true;
  }
  return false;
}

export function lockVault(): void {
  try {
    sessionStorage.removeItem(KEY_VAULT_SESSION);
  } catch {
    // ignore
  }
}

export function getLocalVaultLinks(): VaultLinkItem[] {
  return safeReadJson<VaultLinkItem[]>(KEY_VAULT_LINKS, []);
}

export function saveLocalVaultLinks(links: VaultLinkItem[]): void {
  safeWriteJson(KEY_VAULT_LINKS, links);
}

export function getVaultHiddenIds(): string[] {
  return safeReadJson<string[]>(KEY_VAULT_HIDDEN_IDS, []);
}

export function saveVaultHiddenIds(ids: string[]): void {
  safeWriteJson(KEY_VAULT_HIDDEN_IDS, ids);
}

export async function fetchPublishedVaultManifest(): Promise<VaultManifest | null> {
  try {
    const res = await fetch(`./data/vaultLinks.json?t=${Date.now()}`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = (await res.json()) as VaultManifest;
    return data && Array.isArray(data.links) ? data : null;
  } catch {
    return null;
  }
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

export async function publishVaultManifestToGitHub(
  repoSlug: string,
  token: string,
  links: VaultLinkItem[]
): Promise<{ commitUrl: string }> {
  const cleanRepo = repoSlug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '');
  if (!cleanRepo.includes('/')) {
    throw new Error('Repository must be in owner/repo format.');
  }
  if (!token.trim()) {
    throw new Error('GitHub PAT is required to commit vaultLinks.json.');
  }

  const apiUrl = `https://api.github.com/repos/${cleanRepo}/contents/public/data/vaultLinks.json`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  };

  let existingSha: string | undefined;
  const getRes = await fetch(apiUrl, { headers, cache: 'no-cache' });
  if (getRes.ok) {
    const existing = await getRes.json();
    existingSha = existing.sha;
  } else if (getRes.status !== 404) {
    throw new Error(`GitHub lookup failed (${getRes.status})`);
  }

  const payload: VaultManifest = {
    version: 1,
    updatedAt: new Date().toISOString(),
    links,
  };

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: `chore(vault): update hidden 18+ vault links (${links.length})`,
      content: utf8ToBase64(`${JSON.stringify(payload, null, 2)}\n`),
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    throw new Error(err.message || `GitHub commit failed (${putRes.status})`);
  }

  const result = await putRes.json();
  return {
    commitUrl: result?.commit?.html_url || `https://github.com/${cleanRepo}`,
  };
}

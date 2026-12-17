import { LinkItem } from '../types/fmhy';

export interface AdminLiveManifest {
  version: number;
  updatedAt: string;
  links: LinkItem[];
  hiddenIds: string[];
  starredOverrides: Record<string, boolean>;
  itemEdits: Record<string, Partial<LinkItem>>;
}

export interface PendingSubmission extends LinkItem {
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reason?: string;
}

const KEY_ADMIN_LINKS = 'freebies_admin_live_links';
const KEY_HIDDEN_IDS = 'freebies_admin_hidden_ids';
const KEY_STARRED_OVERRIDES = 'freebies_admin_starred_overrides';
const KEY_ITEM_EDITS = 'freebies_admin_item_edits';
const KEY_SUBMISSIONS = 'freebies_admin_pending_submissions';
const KEY_ADMIN_PASSCODE = 'freebies_admin_passcode';
const KEY_ADMIN_SESSION = 'freebies_admin_session_active';
const KEY_GITHUB_PUBLISH_REPO = 'freebies_admin_publish_repo';
const KEY_GITHUB_PUBLISH_TOKEN = 'freebies_admin_publish_token';

export const DEFAULT_ADMIN_PASSCODE = 'Admin123!';
export const DEFAULT_PUBLISH_REPO = 'dreamtelnew-crypto/freeebies';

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

export function getAdminPasscode(): string {
  try {
    return localStorage.getItem(KEY_ADMIN_PASSCODE) || DEFAULT_ADMIN_PASSCODE;
  } catch {
    return DEFAULT_ADMIN_PASSCODE;
  }
}

export function setAdminPasscode(nextPasscode: string): void {
  try {
    localStorage.setItem(KEY_ADMIN_PASSCODE, nextPasscode);
  } catch {
    // ignore
  }
}

export function isAdminAuthenticated(): boolean {
  try {
    return sessionStorage.getItem(KEY_ADMIN_SESSION) === 'true';
  } catch {
    return false;
  }
}

export function loginAdmin(passcode: string): boolean {
  if (passcode === getAdminPasscode()) {
    try {
      sessionStorage.setItem(KEY_ADMIN_SESSION, 'true');
    } catch {
      // ignore
    }
    return true;
  }
  return false;
}

export function logoutAdmin(): void {
  try {
    sessionStorage.removeItem(KEY_ADMIN_SESSION);
  } catch {
    // ignore
  }
}

export function getAdminLinks(): LinkItem[] {
  return safeReadJson<LinkItem[]>(KEY_ADMIN_LINKS, []);
}

export function saveAdminLinks(links: LinkItem[]): void {
  safeWriteJson(KEY_ADMIN_LINKS, links);
}

export function getHiddenLinkIds(): string[] {
  return safeReadJson<string[]>(KEY_HIDDEN_IDS, []);
}

export function saveHiddenLinkIds(ids: string[]): void {
  safeWriteJson(KEY_HIDDEN_IDS, ids);
}

export function getStarredOverrides(): Record<string, boolean> {
  return safeReadJson<Record<string, boolean>>(KEY_STARRED_OVERRIDES, {});
}

export function saveStarredOverrides(map: Record<string, boolean>): void {
  safeWriteJson(KEY_STARRED_OVERRIDES, map);
}

export function getItemEdits(): Record<string, Partial<LinkItem>> {
  return safeReadJson<Record<string, Partial<LinkItem>>>(KEY_ITEM_EDITS, {});
}

export function saveItemEdits(edits: Record<string, Partial<LinkItem>>): void {
  safeWriteJson(KEY_ITEM_EDITS, edits);
}

export function getPendingSubmissions(): PendingSubmission[] {
  return safeReadJson<PendingSubmission[]>(KEY_SUBMISSIONS, []);
}

export function savePendingSubmissions(submissions: PendingSubmission[]): void {
  safeWriteJson(KEY_SUBMISSIONS, submissions);
}

export function getPublishConfig(): { repo: string; token: string } {
  try {
    return {
      repo: localStorage.getItem(KEY_GITHUB_PUBLISH_REPO) || DEFAULT_PUBLISH_REPO,
      token: localStorage.getItem(KEY_GITHUB_PUBLISH_TOKEN) || '',
    };
  } catch {
    return { repo: DEFAULT_PUBLISH_REPO, token: '' };
  }
}

export function savePublishConfig(repo: string, token: string): void {
  try {
    localStorage.setItem(KEY_GITHUB_PUBLISH_REPO, repo.trim() || DEFAULT_PUBLISH_REPO);
    localStorage.setItem(KEY_GITHUB_PUBLISH_TOKEN, token.trim());
  } catch {
    // ignore
  }
}

/** Fetch published liveLinks.json from the deployed static site (public/data/liveLinks.json). */
export async function fetchPublishedLiveManifest(): Promise<AdminLiveManifest | null> {
  try {
    const res = await fetch(`./data/liveLinks.json?t=${Date.now()}`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = (await res.json()) as AdminLiveManifest;
    return data && Array.isArray(data.links) ? data : null;
  } catch {
    return null;
  }
}

/** Build the unified manifest payload for export or direct GitHub Pages commit. */
export function buildAdminLiveManifest(): AdminLiveManifest {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    links: getAdminLinks(),
    hiddenIds: getHiddenLinkIds(),
    starredOverrides: getStarredOverrides(),
    itemEdits: getItemEdits(),
  };
}

/** Encode UTF-8 string safely to Base64 for GitHub Contents API. */
function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

/** Commit public/data/liveLinks.json directly to GitHub so GitHub Pages updates for all visitors. */
export async function publishManifestToGitHub(
  repoSlug: string,
  token: string,
  manifest: AdminLiveManifest
): Promise<{ commitUrl: string }> {
  const cleanRepo = repoSlug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '');
  if (!cleanRepo.includes('/')) {
    throw new Error('Repository must be in owner/repo format (e.g. dreamtelnew-crypto/freeebies).');
  }
  if (!token.trim()) {
    throw new Error('A GitHub Personal Access Token with repo/contents write access is required.');
  }

  const filePath = 'public/data/liveLinks.json';
  const apiUrl = `https://api.github.com/repos/${cleanRepo}/contents/${filePath}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  };

  let existingSha: string | undefined;
  const getRes = await fetch(apiUrl, { headers, cache: 'no-cache' });
  if (getRes.ok) {
    const existingData = await getRes.json();
    existingSha = existingData.sha;
  } else if (getRes.status !== 404) {
    const errText = await getRes.text();
    throw new Error(`GitHub lookup failed (${getRes.status}): ${errText}`);
  }

  const content = utf8ToBase64(`${JSON.stringify(manifest, null, 2)}\n`);
  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: `chore(admin): publish ${manifest.links.length} live link(s) to directory`,
      content,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  if (!putRes.ok) {
    const errJson = await putRes.json().catch(() => ({}));
    throw new Error(errJson.message || `GitHub commit failed (${putRes.status})`);
  }

  const result = await putRes.json();
  return {
    commitUrl: result?.commit?.html_url || `https://github.com/${cleanRepo}`,
  };
}

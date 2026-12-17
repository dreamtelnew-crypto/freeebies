import { LinkItem } from '../types/fmhy';

export interface GitHubApiRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  homepage: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  fork: boolean;
  archived: boolean;
  pushed_at: string;
  created_at: string;
  owner: {
    login: string;
  };
}

export type ParsedGitHubSource =
  | { mode: 'user'; owner: string; displayLabel: string; profileUrl: string }
  | { mode: 'repo'; owner: string; repo: string; displayLabel: string; profileUrl: string };

interface CategoryMatch {
  category: string;
  subcategory: string;
}

const CATEGORY_RULES: Array<{ pattern: RegExp; resolve: (text: string) => CategoryMatch }> = [
  {
    pattern: /\b(ai|llm|gpt|gemini|claude|ollama|ml|machine[- ]learning|neural|chatbot|agent|mcp|diffusion|rag|openai)\b/i,
    resolve: () => ({ category: 'ai-tools', subcategory: 'free-llms' }),
  },
  {
    pattern: /\b(adblock|ublock|privacy|vpn|dns|adguard|firewall|proxy|pihole|wireguard)\b/i,
    resolve: (text) => ({
      category: 'adblocking',
      subcategory: /\b(vpn|dns|firewall|pihole|wireguard)\b/i.test(text) ? 'dns-vpn' : 'browsers-ext',
    }),
  },
  {
    pattern: /\b(anime|manga|anilist|kitsu|consumet|miru|kaido|kitsune|hianime|anifire|aniwatch|miruro)\b/i,
    resolve: () => ({ category: 'streaming', subcategory: 'anime-cartoons' }),
  },
  {
    pattern: /\b(mpv|vlc|kodi|stremio|media[- ]?player)\b/i,
    resolve: () => ({ category: 'streaming', subcategory: 'media-players' }),
  },
  {
    pattern: /\b(movie|movies|tv|cinema|flix|stream|streaming|sports|football|iptv|torrent|music|jiosaavn|spotify|youtube|video|kicklive)\b/i,
    resolve: () => ({ category: 'streaming', subcategory: 'movies-tv' }),
  },
  {
    pattern: /\b(game|gaming|emulator|rom|aoe2?|minecraft|retro|steam|chess|clicker)\b/i,
    resolve: () => ({ category: 'gaming-emulation', subcategory: 'emulators-clients' }),
  },
  {
    pattern: /\b(book|ebook|docs|documentation|wiki|awesome|course|learn|guide|recipe|meal|mealo)\b/i,
    resolve: () => ({ category: 'books-reading', subcategory: 'ebook-libraries' }),
  },
  {
    pattern: /\b(password|vault|encrypt|security|2fa|totp|pentest|osint)\b/i,
    resolve: () => ({ category: 'utility-tools', subcategory: 'security-passwords' }),
  },
  {
    pattern: /\b(design|ui|ux|icon|svg|font|tailwind|css|theme|figma|editor|canvas|lotusdocs)\b/i,
    resolve: () => ({ category: 'design-assets', subcategory: 'web-editors' }),
  },
  {
    pattern: /\b(android|apk|kotlin|jetpack|compose|flutter)\b/i,
    resolve: () => ({ category: 'software', subcategory: 'android-apps' }),
  },
  {
    pattern: /\b(api|backend|server|docker|laravel|adonis|database|sql|mysql|redis|postgres|auth|deploy|bot|crypto|exchange)\b/i,
    resolve: () => ({ category: 'dev-tools', subcategory: 'hosting-db' }),
  },
];

/** Parse a GitHub username, user URL, or owner/repo URL cleanly. */
export function parseGitHubSourceInput(input: string): ParsedGitHubSource {
  const trimmed = input.trim().replace(/^@/, '');
  if (!trimmed) {
    return {
      mode: 'user',
      owner: 'steveyout',
      displayLabel: '@steveyout',
      profileUrl: 'https://github.com/steveyout?tab=repositories',
    };
  }

  const cleaned = trimmed
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .split(/[?#]/)[0]
    .replace(/^\/+|\/+$/g, '');

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const [owner, repo] = parts;
    return {
      mode: 'repo',
      owner,
      repo,
      displayLabel: `${owner}/${repo}`,
      profileUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  const owner = parts[0] || 'steveyout';
  return {
    mode: 'user',
    owner,
    displayLabel: `@${owner}`,
    profileUrl: `https://github.com/${owner}?tab=repositories`,
  };
}

/** Normalize a GitHub repo homepage field into a valid http(s) URL if present. */
export function normalizeHomepageUrl(homepage: string | null | undefined): string | null {
  if (!homepage) return null;
  const trimmed = homepage.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

/** Classify arbitrary text into an existing directory category and subcategory. */
export function classifyTextToCategory(searchText: string): CategoryMatch {
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(searchText)) {
      return rule.resolve(searchText);
    }
  }
  return { category: 'dev-tools', subcategory: 'coding-utilities' };
}

/** Classify a GitHub repository into an existing directory category and subcategory. */
export function categorizeGitHubRepo(repo: GitHubApiRepo): CategoryMatch {
  const topics = Array.isArray(repo.topics) ? repo.topics.join(' ') : '';
  return classifyTextToCategory(
    `${repo.name} ${repo.description || ''} ${topics} ${repo.language || ''}`
  );
}

/** Format a GitHub repo slug into a readable card title. */
function formatRepoTitle(name: string): string {
  return name
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Convert a GitHub repository payload into a directory LinkItem. */
export function mapGitHubRepoToLinkItem(repo: GitHubApiRepo): LinkItem {
  const liveUrl = normalizeHomepageUrl(repo.homepage);
  const { category, subcategory } = categorizeGitHubRepo(repo);

  const tags = new Set<string>(['GitHub Sync']);
  if (repo.language) tags.add(repo.language);
  if (liveUrl) tags.add('Live App');
  if (Array.isArray(repo.topics)) {
    repo.topics.slice(0, 3).forEach((t) => tags.add(t));
  }

  const description =
    repo.description?.trim() ||
    `Public ${repo.language || 'open-source'} repository from @${repo.owner?.login || 'steveyout'} on GitHub.`;

  return {
    id: `gh-repo-${repo.id}`,
    title: formatRepoTitle(repo.name),
    url: liveUrl || repo.html_url,
    description,
    category,
    subcategory,
    tags: Array.from(tags).slice(0, 5),
    isStarred: repo.stargazers_count > 0 || Boolean(liveUrl),
    isOpenSource: true,
    isNoAds: true,
    isNoReg: true,
    safetyRating: 'Safe',
    badge: liveUrl ? '🔄 Live Repo App' : '📦 GitHub Repo',
    mirrorUrls: liveUrl ? [repo.html_url] : undefined,
    dateAdded: (repo.pushed_at || repo.created_at || '').slice(0, 10) || undefined,
    addedBy: repo.owner?.login || 'steveyout',
    githubFile: `https://github.com/${repo.full_name}`,
  };
}

export interface FetchUserReposResult {
  items: LinkItem[];
  totalFetched: number;
  latestCommitSha: string | null;
  rateLimited: boolean;
  usedFallback?: boolean;
  error?: string;
}

/** Load the bundled @steveyout snapshot when offline or rate-limited by GitHub API. */
export async function fetchSteveyoutSnapshotFallback(
  onlyWithHomepage = false
): Promise<LinkItem[]> {
  try {
    const res = await fetch(`./data/steveyoutRepos.json?t=${Date.now()}`, { cache: 'no-cache' });
    if (!res.ok) return [];
    const repos = (await res.json()) as GitHubApiRepo[];
    if (!Array.isArray(repos)) return [];
    return repos
      .filter((repo) => {
        if (repo.archived) return false;
        if (onlyWithHomepage) return Boolean(normalizeHomepageUrl(repo.homepage));
        return true;
      })
      .map(mapGitHubRepoToLinkItem);
  } catch {
    return [];
  }
}

const REPO_DOC_CANDIDATES: Array<{
  path: string;
  defaultCategory: string;
  defaultSubcategory: string;
}> = [
  { path: 'docs/video.md', defaultCategory: 'streaming', defaultSubcategory: 'movies-tv' },
  { path: 'docs/privacy.md', defaultCategory: 'adblocking', defaultSubcategory: 'browsers-ext' },
  { path: 'docs/ai.md', defaultCategory: 'ai-tools', defaultSubcategory: 'free-llms' },
  { path: 'docs/developer-tools.md', defaultCategory: 'dev-tools', defaultSubcategory: 'coding-utilities' },
  { path: 'docs/audio.md', defaultCategory: 'streaming', defaultSubcategory: 'media-players' },
  { path: 'docs/gaming.md', defaultCategory: 'gaming-emulation', defaultSubcategory: 'emulators-clients' },
  { path: 'docs/reading.md', defaultCategory: 'books-reading', defaultSubcategory: 'ebook-libraries' },
  { path: 'data/streaming.md', defaultCategory: 'streaming', defaultSubcategory: 'movies-tv' },
  { path: 'data/adblocking.md', defaultCategory: 'adblocking', defaultSubcategory: 'browsers-ext' },
  { path: 'data/ai-tools.md', defaultCategory: 'ai-tools', defaultSubcategory: 'free-llms' },
  { path: 'data/software.md', defaultCategory: 'software', defaultSubcategory: 'foss-utilities' },
  { path: 'README.md', defaultCategory: 'dev-tools', defaultSubcategory: 'coding-utilities' },
];

/** Extract up to `limit` clean markdown links from a raw markdown document. */
function parseRawMarkdownLinks(
  markdown: string,
  owner: string,
  repo: string,
  filePath: string,
  fallbackCategory: string,
  fallbackSubcategory: string,
  limit = 25
): LinkItem[] {
  const items: LinkItem[] = [];
  const seenUrls = new Set<string>();
  const lines = markdown.split(/\r?\n/);

  for (const line of lines) {
    if (items.length >= limit) break;
    if (!line.trim().startsWith('*') && !line.trim().startsWith('-') && !line.trim().startsWith('|')) {
      continue;
    }

    const match = line.match(/\[([^\]]{2,70})\]\((https?:\/\/[^\s)]+)\)/);
    if (!match) continue;

    const rawTitle = match[1].replace(/[*_`~]/g, '').trim();
    const url = match[2].trim();
    if (!rawTitle || seenUrls.has(url.toLowerCase())) continue;
    if (url.includes('github.com/fmhy/') || url.includes('rentry.co/FMHYB64')) continue;

    seenUrls.add(url.toLowerCase());
    const afterLink = line
      .slice((match.index ?? 0) + match[0].length)
      .replace(/^[\s\-–—:|*]+/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim();

    const isStarred = line.includes('⭐') || line.includes('🌟');
    const classified =
      fallbackCategory === 'dev-tools' && filePath === 'README.md'
        ? classifyTextToCategory(`${rawTitle} ${afterLink}`)
        : { category: fallbackCategory, subcategory: fallbackSubcategory };

    items.push({
      id: `gh-md-${owner}-${repo}-${items.length}-${rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18)}`,
      title: rawTitle,
      url,
      description: afterLink.slice(0, 220) || `Synced live from ${owner}/${repo} (${filePath}).`,
      category: classified.category,
      subcategory: classified.subcategory,
      tags: ['GitHub Sync', repo],
      isStarred,
      isOpenSource: url.includes('github.com') || url.includes('gitlab.com'),
      isNoAds: true,
      isNoReg: true,
      safetyRating: 'Safe',
      badge: isStarred ? '⭐ Repo Sync' : '🔄 Repo Sync',
      dateAdded: new Date().toISOString().slice(0, 10),
      addedBy: owner,
      githubFile: `https://github.com/${owner}/${repo}/blob/main/${filePath}`,
    });
  }

  return items;
}

/** Sync markdown links directly from a GitHub repository via raw.githubusercontent.com (no 60/hr API cap). */
async function fetchRepoMarkdownLinks(
  owner: string,
  repo: string
): Promise<FetchUserReposResult> {
  const branches = ['main', 'master', 'gh-pages'];
  let activeBranch = 'main';

  for (const branch of branches) {
    try {
      const probe = await fetch(
        `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/README.md`,
        { cache: 'no-cache' }
      );
      if (probe.ok) {
        activeBranch = branch;
        break;
      }
      const docsProbe = await fetch(
        `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/docs/video.md`,
        { cache: 'no-cache' }
      );
      if (docsProbe.ok) {
        activeBranch = branch;
        break;
      }
    } catch {
      // try next branch
    }
  }

  const collected: LinkItem[] = [];
  const seenUrls = new Set<string>();

  await Promise.all(
    REPO_DOC_CANDIDATES.map(async (candidate) => {
      try {
        const res = await fetch(
          `https://raw.githubusercontent.com/${owner}/${repo}/${activeBranch}/${candidate.path}`,
          { cache: 'no-cache' }
        );
        if (!res.ok) return;
        const text = await res.text();
        const parsed = parseRawMarkdownLinks(
          text,
          owner,
          repo,
          candidate.path,
          candidate.defaultCategory,
          candidate.defaultSubcategory,
          20
        );
        parsed.forEach((item) => {
          const norm = item.url.toLowerCase();
          if (!seenUrls.has(norm)) {
            seenUrls.add(norm);
            collected.push(item);
          }
        });
      } catch {
        // ignore missing candidate file
      }
    })
  );

  return {
    items: collected,
    totalFetched: collected.length,
    latestCommitSha: `${repo}-${activeBranch}`,
    rateLimited: false,
  };
}

/**
 * Fetch public repositories for a GitHub username/org (or markdown links from a repo URL)
 * and convert them to LinkItems, falling back to bundled steveyoutRepos.json if rate-limited.
 */
export async function fetchGitHubUserRepositories(
  sourceInput: string,
  options?: { onlyWithHomepage?: boolean; maxPages?: number }
): Promise<FetchUserReposResult> {
  const parsed = parseGitHubSourceInput(sourceInput);
  if (parsed.mode === 'repo') {
    return fetchRepoMarkdownLinks(parsed.owner, parsed.repo);
  }

  const cleanUser = parsed.owner;
  const maxPages = options?.maxPages ?? 2;
  const onlyWithHomepage = options?.onlyWithHomepage ?? false;

  const allRepos: GitHubApiRepo[] = [];
  let rateLimited = false;

  try {
    for (let page = 1; page <= maxPages; page++) {
      const url = `https://api.github.com/users/${encodeURIComponent(
        cleanUser
      )}/repos?sort=updated&direction=desc&per_page=100&page=${page}`;

      const res = await fetch(url, {
        headers: { Accept: 'application/vnd.github.v3+json' },
        cache: 'no-cache',
      });

      if (res.status === 403 || res.status === 429) {
        rateLimited = true;
        break;
      }

      if (!res.ok) {
        throw new Error(`GitHub API error (${res.status}) for "${cleanUser}"`);
      }

      const pageRepos: GitHubApiRepo[] = await res.json();
      if (!Array.isArray(pageRepos) || pageRepos.length === 0) {
        break;
      }

      allRepos.push(...pageRepos);

      if (pageRepos.length < 100) {
        break;
      }
    }
  } catch (err) {
    if (cleanUser.toLowerCase() === 'steveyout') {
      const fallbackItems = await fetchSteveyoutSnapshotFallback(onlyWithHomepage);
      if (fallbackItems.length > 0) {
        return {
          items: fallbackItems,
          totalFetched: fallbackItems.length,
          latestCommitSha: 'snapshot',
          rateLimited: false,
          usedFallback: true,
        };
      }
    }
    throw err;
  }

  if (allRepos.length === 0 && rateLimited && cleanUser.toLowerCase() === 'steveyout') {
    const fallbackItems = await fetchSteveyoutSnapshotFallback(onlyWithHomepage);
    return {
      items: fallbackItems,
      totalFetched: fallbackItems.length,
      latestCommitSha: 'snapshot',
      rateLimited: true,
      usedFallback: true,
    };
  }

  const filtered = allRepos.filter((repo) => {
    if (repo.archived) return false;
    if (onlyWithHomepage) {
      return Boolean(normalizeHomepageUrl(repo.homepage));
    }
    return true;
  });

  const items = filtered.map(mapGitHubRepoToLinkItem);
  const latestPush = allRepos[0]?.pushed_at ? allRepos[0].pushed_at.slice(0, 10) : null;

  return {
    items,
    totalFetched: allRepos.length,
    latestCommitSha: latestPush ? `repo-${latestPush}` : null,
    rateLimited,
  };
}

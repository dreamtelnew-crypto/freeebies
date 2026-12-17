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

/** Classify a GitHub repository into an existing directory category and subcategory. */
export function categorizeGitHubRepo(repo: GitHubApiRepo): CategoryMatch {
  const topics = Array.isArray(repo.topics) ? repo.topics.join(' ') : '';
  const searchText = `${repo.name} ${repo.description || ''} ${topics} ${repo.language || ''}`;

  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(searchText)) {
      return rule.resolve(searchText);
    }
  }

  return { category: 'dev-tools', subcategory: 'coding-utilities' };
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
  error?: string;
}

/**
 * Fetch public repositories for a GitHub username/org and convert them to LinkItems.
 * Fetches up to 200 recently updated repositories (2 API calls max).
 */
export async function fetchGitHubUserRepositories(
  username: string,
  options?: { onlyWithHomepage?: boolean; maxPages?: number }
): Promise<FetchUserReposResult> {
  const cleanUser = username.trim() || 'steveyout';
  const maxPages = options?.maxPages ?? 2;
  const onlyWithHomepage = options?.onlyWithHomepage ?? false;

  const allRepos: GitHubApiRepo[] = [];
  let rateLimited = false;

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
      throw new Error(`GitHub API error (${res.status}) for user "${cleanUser}"`);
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

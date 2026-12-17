import { useState, useEffect, useCallback, useRef } from 'react';
import { LinkItem } from '../types/fmhy';
import {
  fetchGitHubUserRepositories,
  fetchSteveyoutSnapshotFallback,
  parseGitHubSourceInput,
} from '../utils/githubRepoSync';

export type PollingIntervalOption = 30 | 60 | 120 | 300 | 0; // seconds, 0 = manual only

export interface GitHubSyncState {
  isSyncing: boolean;
  isPollingEnabled: boolean;
  pollingInterval: PollingIntervalOption;
  lastSyncTime: Date | null;
  prMergeCount: number;
  newItemsCount: number;
  liveReposCount: number;
  lastCommitSha: string | null;
  error: string | null;
}

const STORAGE_KEY_SYNC_PR_ITEMS = 'fmhy_github_remote_pr_items';
const STORAGE_KEY_SYNC_REPO_ITEMS = 'fmhy_github_live_repo_items';
const STORAGE_KEY_SYNC_REPO_META = 'fmhy_github_live_repo_meta';
const STORAGE_KEY_POLL_INTERVAL = 'fmhy_poll_interval';
const STORAGE_KEY_POLL_ENABLED = 'fmhy_poll_enabled';
const STORAGE_KEY_REPO_USERNAME = 'fmhy_github_repo_username';
const STORAGE_KEY_AUTO_SYNC_REPOS = 'fmhy_github_auto_sync_repos';
const STORAGE_KEY_ONLY_HOMEPAGE = 'fmhy_github_only_homepage';

const DEFAULT_REPO_USERNAME = 'steveyout';
const CACHE_TTL_MS = 2 * 60 * 1000;

export const useGitHubDataPoller = (
  onNewUpdatesDetected?: (count: number, newItems: LinkItem[], sourceLabel?: string) => void
) => {
  const [pollingInterval, setPollingInterval] = useState<PollingIntervalOption>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POLL_INTERVAL);
      return saved ? (parseInt(saved, 10) as PollingIntervalOption) : 60;
    } catch {
      return 60;
    }
  });

  const [isPollingEnabled, setIsPollingEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POLL_ENABLED);
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const [repoUsername, setRepoUsernameState] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_REPO_USERNAME) || DEFAULT_REPO_USERNAME;
    } catch {
      return DEFAULT_REPO_USERNAME;
    }
  });

  const [autoSyncRepos, setAutoSyncRepos] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AUTO_SYNC_REPOS);
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const [onlyWithHomepage, setOnlyWithHomepage] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ONLY_HOMEPAGE);
      return saved !== null ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });

  const [remotePrItems, setRemotePrItems] = useState<LinkItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SYNC_PR_ITEMS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [syncedRepoItems, setSyncedRepoItems] = useState<LinkItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SYNC_REPO_ITEMS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [syncState, setSyncState] = useState<GitHubSyncState>(() => {
    let lastMetaTime: Date | null = null;
    try {
      const metaRaw = localStorage.getItem(STORAGE_KEY_SYNC_REPO_META);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw);
        if (meta?.syncedAt) lastMetaTime = new Date(meta.syncedAt);
      }
    } catch {
      // ignore
    }

    return {
      isSyncing: false,
      isPollingEnabled,
      pollingInterval,
      lastSyncTime: lastMetaTime || new Date(),
      prMergeCount: remotePrItems.length,
      newItemsCount: 0,
      liveReposCount: syncedRepoItems.length,
      lastCommitSha: 'a8f92b4',
      error: null,
    };
  });

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const remotePrItemsRef = useRef(remotePrItems);
  const syncedRepoItemsRef = useRef(syncedRepoItems);
  const repoUsernameRef = useRef(repoUsername);
  const autoSyncReposRef = useRef(autoSyncRepos);
  const onlyWithHomepageRef = useRef(onlyWithHomepage);
  const onNewUpdatesRef = useRef(onNewUpdatesDetected);

  remotePrItemsRef.current = remotePrItems;
  syncedRepoItemsRef.current = syncedRepoItems;
  repoUsernameRef.current = repoUsername;
  autoSyncReposRef.current = autoSyncRepos;
  onlyWithHomepageRef.current = onlyWithHomepage;
  onNewUpdatesRef.current = onNewUpdatesDetected;

  const fetchGitHubRawData = useCallback(
    async (
      isManualTrigger = false,
      overrides?: { username?: string; onlyWithHomepage?: boolean; forceRepoSync?: boolean }
    ) => {
      setSyncState((prev) => ({ ...prev, isSyncing: true, error: null }));

      const targetUsername = (overrides?.username ?? repoUsernameRef.current).trim() || DEFAULT_REPO_USERNAME;
      const targetOnlyHomepage = overrides?.onlyWithHomepage ?? onlyWithHomepageRef.current;
      const shouldSyncRepos = overrides?.forceRepoSync ?? autoSyncReposRef.current;

      try {
        const timestamp = Date.now();
        let fetchedCommitSha = `sync-${Math.floor(timestamp / 60000)}`;

        // 1. Check latest commit SHA on Freeebies repository
        try {
          const res = await fetch(
            `https://api.github.com/repos/steveyout/Freeebies/commits?per_page=1&t=${timestamp}`,
            {
              headers: { Accept: 'application/vnd.github.v3+json' },
              cache: 'no-cache',
            }
          );
          if (res.ok) {
            const data = await res.json();
            if (data && data[0] && data[0].sha) {
              fetchedCommitSha = data[0].sha.substring(0, 7);
            }
          }
        } catch {
          // Graceful fallback if rate-limited or offline
        }

        // 2. Refresh PR items from localStorage buffer
        let currentRemotePrs: LinkItem[] = [];
        try {
          const saved = localStorage.getItem(STORAGE_KEY_SYNC_PR_ITEMS);
          currentRemotePrs = saved ? JSON.parse(saved) : [];
        } catch {
          currentRemotePrs = [];
        }
        const prevPrCount = remotePrItemsRef.current.length;
        setRemotePrItems(currentRemotePrs);

        // 3. Auto-sync live repositories from https://github.com/<username>?tab=repositories
        let nextRepoItems = syncedRepoItemsRef.current;
        let newlySyncedItems: LinkItem[] = [];
        let syncError: string | null = null;

        if (shouldSyncRepos) {
          try {
            const repoResult = await fetchGitHubUserRepositories(targetUsername, {
              onlyWithHomepage: targetOnlyHomepage,
              maxPages: 2,
            });

            if (repoResult.rateLimited && repoResult.items.length === 0) {
              if (nextRepoItems.length === 0 && parseGitHubSourceInput(targetUsername).owner.toLowerCase() === 'steveyout') {
                nextRepoItems = await fetchSteveyoutSnapshotFallback(targetOnlyHomepage);
                setSyncedRepoItems(nextRepoItems);
              }
              syncError =
                nextRepoItems.length > 0
                  ? null
                  : 'GitHub API rate limit reached; try again later or sync a repo URL directly.';
            } else {
              const prevIds = new Set(syncedRepoItemsRef.current.map((item) => item.id));
              newlySyncedItems = repoResult.items.filter((item) => !prevIds.has(item.id));
              nextRepoItems = repoResult.items;

              setSyncedRepoItems(nextRepoItems);
              try {
                localStorage.setItem(STORAGE_KEY_SYNC_REPO_ITEMS, JSON.stringify(nextRepoItems));
                localStorage.setItem(
                  STORAGE_KEY_SYNC_REPO_META,
                  JSON.stringify({
                    username: targetUsername,
                    onlyWithHomepage: targetOnlyHomepage,
                    syncedAt: new Date().toISOString(),
                  })
                );
              } catch {
                // Ignore localStorage quota failures
              }

              if (repoResult.latestCommitSha && fetchedCommitSha.startsWith('sync-')) {
                fetchedCommitSha = repoResult.latestCommitSha;
              }
            }
          } catch (repoErr: unknown) {
            syncError =
              repoErr instanceof Error
                ? repoErr.message
                : `Failed to fetch repositories for @${targetUsername}`;
          }
        }

        const now = new Date();
        setSyncState((prev) => ({
          ...prev,
          isSyncing: false,
          lastSyncTime: now,
          lastCommitSha: fetchedCommitSha,
          prMergeCount: currentRemotePrs.length,
          liveReposCount: nextRepoItems.length,
          newItemsCount: newlySyncedItems.length,
          error: syncError,
        }));

        if (onNewUpdatesRef.current) {
          if (currentRemotePrs.length > prevPrCount) {
            const addedPrs = currentRemotePrs.slice(prevPrCount);
            onNewUpdatesRef.current(addedPrs.length, addedPrs, 'PR');
          } else if (newlySyncedItems.length > 0 && (isManualTrigger || syncedRepoItemsRef.current.length === 0)) {
            onNewUpdatesRef.current(newlySyncedItems.length, newlySyncedItems, `@${targetUsername}`);
          } else if (newlySyncedItems.length > 0 && syncedRepoItemsRef.current.length > 0) {
            onNewUpdatesRef.current(newlySyncedItems.length, newlySyncedItems, `@${targetUsername}`);
          }
        }
      } catch (err: unknown) {
        setSyncState((prev) => ({
          ...prev,
          isSyncing: false,
          error: err instanceof Error ? err.message : 'Failed to fetch raw GitHub updates',
        }));
      }
    },
    []
  );

  // Auto-sync live repositories on initial page load if enabled and cache is empty or stale
  useEffect(() => {
    if (!autoSyncRepos) return;

    let shouldFetchOnMount = syncedRepoItemsRef.current.length === 0;
    if (!shouldFetchOnMount) {
      try {
        const metaRaw = localStorage.getItem(STORAGE_KEY_SYNC_REPO_META);
        if (!metaRaw) {
          shouldFetchOnMount = true;
        } else {
          const meta = JSON.parse(metaRaw);
          const age = meta?.syncedAt ? Date.now() - new Date(meta.syncedAt).getTime() : Infinity;
          if (age > CACHE_TTL_MS || meta?.username !== repoUsername) {
            shouldFetchOnMount = true;
          }
        }
      } catch {
        shouldFetchOnMount = true;
      }
    }

    if (shouldFetchOnMount) {
      const parsed = parseGitHubSourceInput(repoUsername);
      if (syncedRepoItemsRef.current.length === 0 && parsed.mode === 'user' && parsed.owner.toLowerCase() === 'steveyout') {
        fetchSteveyoutSnapshotFallback(onlyWithHomepageRef.current).then((snapshot) => {
          if (snapshot.length > 0 && syncedRepoItemsRef.current.length === 0) {
            setSyncedRepoItems(snapshot);
            setSyncState((prev) => ({
              ...prev,
              liveReposCount: snapshot.length,
              lastCommitSha: prev.lastCommitSha || 'snapshot',
            }));
          }
        });
      }
      fetchGitHubRawData(false);
    }
  }, [autoSyncRepos, repoUsername, fetchGitHubRawData]);

  // Setup periodic polling interval
  useEffect(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (isPollingEnabled && pollingInterval > 0) {
      timerRef.current = setInterval(() => {
        fetchGitHubRawData(false);
      }, pollingInterval * 1000);
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isPollingEnabled, pollingInterval, fetchGitHubRawData]);

  const togglePolling = useCallback((enabled: boolean) => {
    setIsPollingEnabled(enabled);
    localStorage.setItem(STORAGE_KEY_POLL_ENABLED, JSON.stringify(enabled));
  }, []);

  const changeInterval = useCallback((interval: PollingIntervalOption) => {
    setPollingInterval(interval);
    localStorage.setItem(STORAGE_KEY_POLL_INTERVAL, interval.toString());
  }, []);

  const updateRepoUsername = useCallback(
    (nextUsername: string) => {
      const cleaned = nextUsername.trim() || DEFAULT_REPO_USERNAME;
      setRepoUsernameState(cleaned);
      localStorage.setItem(STORAGE_KEY_REPO_USERNAME, cleaned);
      setSyncedRepoItems([]);
      syncedRepoItemsRef.current = [];
      localStorage.removeItem(STORAGE_KEY_SYNC_REPO_ITEMS);
      fetchGitHubRawData(true, { username: cleaned, forceRepoSync: true });
    },
    [fetchGitHubRawData]
  );

  const toggleAutoSyncRepos = useCallback(
    (enabled: boolean) => {
      setAutoSyncRepos(enabled);
      localStorage.setItem(STORAGE_KEY_AUTO_SYNC_REPOS, JSON.stringify(enabled));
      if (enabled) {
        fetchGitHubRawData(true, { forceRepoSync: true });
      }
    },
    [fetchGitHubRawData]
  );

  const toggleOnlyWithHomepage = useCallback(
    (onlyHomepage: boolean) => {
      setOnlyWithHomepage(onlyHomepage);
      localStorage.setItem(STORAGE_KEY_ONLY_HOMEPAGE, JSON.stringify(onlyHomepage));
      fetchGitHubRawData(true, { onlyWithHomepage: onlyHomepage, forceRepoSync: true });
    },
    [fetchGitHubRawData]
  );

  const simulateGitHubPrMerge = useCallback(
    (newItem: LinkItem) => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY_SYNC_PR_ITEMS);
        const existing: LinkItem[] = saved ? JSON.parse(saved) : [];
        const updated = [newItem, ...existing];
        localStorage.setItem(STORAGE_KEY_SYNC_PR_ITEMS, JSON.stringify(updated));
        fetchGitHubRawData(true);
      } catch (err) {
        console.error('Failed to simulate GitHub PR merge', err);
      }
    },
    [fetchGitHubRawData]
  );

  return {
    syncState,
    remotePrItems,
    syncedRepoItems,
    repoUsername,
    autoSyncRepos,
    onlyWithHomepage,
    isPollingEnabled,
    pollingInterval,
    fetchGitHubRawData,
    togglePolling,
    changeInterval,
    updateRepoUsername,
    toggleAutoSyncRepos,
    toggleOnlyWithHomepage,
    simulateGitHubPrMerge,
  };
};

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  EyeOff,
  FolderGit2,
  Globe,
  Inbox,
  KeyRound,
  Lock,
  LogOut,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Category, LinkItem, SafetyRating } from '../types/fmhy';
import { useToast } from '../context/ToastContext';
import {
  AdminLiveManifest,
  DEFAULT_ADMIN_PASSCODE,
  PendingSubmission,
  buildAdminLiveManifest,
  getAdminPasscode,
  getPublishConfig,
  isAdminAuthenticated,
  loginAdmin,
  logoutAdmin,
  publishManifestToGitHub,
  savePublishConfig,
  setAdminPasscode,
} from '../utils/adminStorage';
import {
  checkLinkHealthAsync,
  getBrokenReports,
  getLinkHealth,
  resetLinkHealth,
} from '../utils/linkHealth';

type AdminTab = 'add' | 'manage' | 'submissions' | 'settings';

interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  adminLinks: LinkItem[];
  hiddenIds: string[];
  pendingSubmissions: PendingSubmission[];
  liveReposCount: number;
  repoUsername: string;
  onAddAdminLink: (item: LinkItem) => void;
  onUpdateItem: (itemId: string, patch: Partial<LinkItem>) => void;
  onToggleStarItem: (itemId: string, nextStarred: boolean) => void;
  onHideOrDeleteItem: (itemId: string) => void;
  onRestoreHiddenItem: (itemId: string) => void;
  onApproveSubmission: (submissionId: string) => void;
  onRejectSubmission: (submissionId: string) => void;
  onImportManifest: (manifest: AdminLiveManifest) => void;
  onOpenGitHubSyncModal: () => void;
  onOpenHiddenVault?: () => void;
}

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  isOpen,
  onClose,
  categories,
  adminLinks,
  hiddenIds,
  pendingSubmissions,
  liveReposCount,
  repoUsername,
  onAddAdminLink,
  onUpdateItem,
  onToggleStarItem,
  onHideOrDeleteItem,
  onRestoreHiddenItem,
  onApproveSubmission,
  onRejectSubmission,
  onImportManifest,
  onOpenGitHubSyncModal,
  onOpenHiddenVault,
}) => {
  const { showToast } = useToast();

  const [authed, setAuthed] = useState<boolean>(() => isAdminAuthenticated());
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [activeTab, setActiveTab] = useState<AdminTab>('add');

  // Add Live Link form state
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 'adblocking');
  const [subcategoryId, setSubcategoryId] = useState(
    categories[0]?.subcategories[0]?.id || 'browsers-ext'
  );
  const [tagsText, setTagsText] = useState('Live Link, Free, Verified');
  const [safetyRating, setSafetyRating] = useState<SafetyRating>('Safe');
  const [badgeText, setBadgeText] = useState('🟢 Live Link');
  const [isStarred, setIsStarred] = useState(true);
  const [isOpenSource, setIsOpenSource] = useState(true);
  const [isNoAds, setIsNoAds] = useState(true);
  const [isNoReg, setIsNoReg] = useState(true);
  const [pingResult, setPingResult] = useState<{ status: string; message: string } | null>(null);
  const [isPingingUrl, setIsPingingUrl] = useState(false);

  // Manage Links state
  const [manageQuery, setManageQuery] = useState('');
  const [manageCategory, setManageCategory] = useState('all');
  const [manageSource, setManageSource] = useState<'all' | 'admin' | 'github' | 'starred'>('all');
  const [editingItem, setEditingItem] = useState<LinkItem | null>(null);
  const [checkingItemId, setCheckingItemId] = useState<string | null>(null);
  const [healthRefreshTick, setHealthRefreshTick] = useState(0);

  // Publish & Settings state
  const initialPublish = getPublishConfig();
  const [publishRepo, setPublishRepo] = useState(initialPublish.repo);
  const [publishToken, setPublishToken] = useState(initialPublish.token);
  const [isPublishing, setIsPublishing] = useState(false);
  const [lastCommitUrl, setLastCommitUrl] = useState<string | null>(null);
  const [newPasscode, setNewPasscode] = useState('');

  const allItems = useMemo(() => {
    const items: LinkItem[] = [];
    categories.forEach((cat) => {
      cat.subcategories.forEach((sub) => {
        items.push(...sub.items);
      });
    });
    return items;
  }, [categories]);

  const adminIds = useMemo(() => new Set(adminLinks.map((l) => l.id)), [adminLinks]);
  const pendingQueue = useMemo(
    () => pendingSubmissions.filter((s) => s.status === 'pending'),
    [pendingSubmissions]
  );
  const brokenReports = useMemo(() => {
    void healthRefreshTick;
    return getBrokenReports();
  }, [healthRefreshTick]);

  const selectedAddCategory = categories.find((c) => c.id === categoryId) || categories[0];

  const filteredManageItems = useMemo(() => {
    void healthRefreshTick;
    const q = manageQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (manageCategory !== 'all' && item.category !== manageCategory) return false;
      if (manageSource === 'admin' && !adminIds.has(item.id)) return false;
      if (manageSource === 'github' && !item.id.startsWith('gh-repo-')) return false;
      if (manageSource === 'starred' && !item.isStarred) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [allItems, manageQuery, manageCategory, manageSource, adminIds, healthRefreshTick]);

  if (!isOpen) return null;

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loginAdmin(passcodeInput)) {
      setAuthed(true);
      setAuthError('');
      setPasscodeInput('');
      showToast('Signed in to Freeebies Admin Panel', 'success');
    } else {
      setAuthError('Invalid admin passcode.');
    }
  };

  const handleTestLiveUrl = async () => {
    const normalized = normalizeUrlInput(url);
    if (!normalized) return;
    setIsPingingUrl(true);
    setPingResult(null);
    const tempItem: LinkItem = {
      id: 'temp-ping-check',
      title: title || 'Live URL',
      url: normalized,
      description: '',
      category: categoryId,
      subcategory: subcategoryId,
      tags: [],
      safetyRating,
    };
    const res = await checkLinkHealthAsync(tempItem);
    setPingResult({
      status: res.status,
      message: `${res.status.toUpperCase()} (${res.latencyMs ?? 0}ms) - ${res.reason || 'Checked'}`,
    });
    setIsPingingUrl(false);
  };

  const handleAddLiveLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedUrl = normalizeUrlInput(url);
    if (!title.trim() || !normalizedUrl) return;

    const today = new Date().toISOString().slice(0, 10);
    const newItem: LinkItem = {
      id: `admin-live-${Date.now()}`,
      title: title.trim(),
      url: normalizedUrl,
      description: description.trim() || 'Verified live resource published via Admin Panel.',
      category: categoryId,
      subcategory: subcategoryId || selectedAddCategory?.subcategories[0]?.id || 'general',
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      safetyRating,
      badge: badgeText.trim() || '🟢 Live Link',
      isStarred,
      isOpenSource,
      isNoAds,
      isNoReg,
      dateAdded: today,
      lastVerified: today.slice(0, 7),
      addedBy: 'admin',
      githubFile: selectedAddCategory?.githubFile || 'public/data/liveLinks.json',
    };

    onAddAdminLink(newItem);
    showToast(`Published live link "${newItem.title}" to directory!`, 'success');
    setTitle('');
    setUrl('');
    setDescription('');
    setPingResult(null);
  };

  const handleSaveEditItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    onUpdateItem(editingItem.id, {
      title: editingItem.title.trim(),
      url: normalizeUrlInput(editingItem.url),
      description: editingItem.description.trim(),
      category: editingItem.category,
      subcategory: editingItem.subcategory,
      safetyRating: editingItem.safetyRating,
      badge: editingItem.badge,
      isStarred: editingItem.isStarred,
      isOpenSource: editingItem.isOpenSource,
    });
    showToast(`Updated "${editingItem.title}"`, 'success');
    setEditingItem(null);
  };

  const handlePingManageItem = async (item: LinkItem) => {
    setCheckingItemId(item.id);
    const res = await checkLinkHealthAsync(item);
    setCheckingItemId(null);
    setHealthRefreshTick((t) => t + 1);
    showToast(`${item.title}: ${res.status.toUpperCase()} (${res.latencyMs ?? 0}ms)`, 'info');
  };

  const handleExportManifest = () => {
    const manifest = buildAdminLiveManifest();
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = 'liveLinks.json';
    anchor.click();
    URL.revokeObjectURL(objectUrl);
    showToast('Exported liveLinks.json', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AdminLiveManifest;
      if (!parsed || !Array.isArray(parsed.links)) {
        throw new Error('Invalid liveLinks.json format');
      }
      onImportManifest(parsed);
      showToast(`Imported ${parsed.links.length} live link(s)`, 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to import JSON', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handlePublishToGitHub = async () => {
    savePublishConfig(publishRepo, publishToken);
    setIsPublishing(true);
    setLastCommitUrl(null);
    try {
      const manifest = buildAdminLiveManifest();
      const result = await publishManifestToGitHub(publishRepo, publishToken, manifest);
      setLastCommitUrl(result.commitUrl);
      showToast('Committed liveLinks.json to GitHub! GitHub Pages will update shortly.', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'GitHub publish failed', 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleUpdatePasscode = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasscode.trim().length < 4) {
      showToast('Passcode must be at least 4 characters', 'error');
      return;
    }
    setAdminPasscode(newPasscode.trim());
    setNewPasscode('');
    showToast('Admin passcode updated', 'success');
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-md overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 16 }}
          className="relative w-full max-w-5xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden my-4"
        >
          {/* Top Bar */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 text-white shadow-md shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white font-mono flex items-center gap-2 truncate">
                  <span>Admin Control &amp; Live Links</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 uppercase">
                    {allItems.length} Live
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                  Add live links, moderate submissions, manage GitHub sync &amp; publish updates
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {authed && (
                <button
                  onClick={() => {
                    logoutAdmin();
                    setAuthed(false);
                    showToast('Signed out of Admin Panel', 'info');
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-mono font-semibold bg-slate-200/80 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Lock</span>
                </button>
              )}
              <button
                onClick={onClose}
                aria-label="Close Admin Panel"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {!authed ? (
            <div className="p-6 sm:p-10 max-w-md mx-auto space-y-5">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                  Admin Authentication
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Sign in to add live links, edit or pin directory items, and publish to GitHub Pages.
                </p>
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Admin Passcode
                  </label>
                  <input
                    type="password"
                    required
                    autoFocus
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Enter admin passcode"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>

                {authError && (
                  <p className="text-xs font-mono text-rose-600 dark:text-rose-400">{authError}</p>
                )}

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-mono font-bold text-sm transition-colors shadow-sm"
                >
                  Unlock Admin Panel
                </button>
              </form>

              {getAdminPasscode() === DEFAULT_ADMIN_PASSCODE && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs font-mono text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                  <span>
                    Default passcode: <strong>{DEFAULT_ADMIN_PASSCODE}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPasscodeInput(DEFAULT_ADMIN_PASSCODE)}
                    className="px-2 py-1 rounded-lg bg-amber-200/80 dark:bg-amber-900/60 hover:bg-amber-300 dark:hover:bg-amber-800 font-bold"
                  >
                    Fill
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Metrics Row */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700/70">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                    Total Directory
                  </div>
                  <div className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                    {allItems.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                  <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                    Admin Live Links
                  </div>
                  <div className="text-lg font-bold font-mono text-emerald-900 dark:text-emerald-200">
                    {adminLinks.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60">
                  <div className="text-[11px] font-mono text-indigo-700 dark:text-indigo-300">
                    @{repoUsername} Sync
                  </div>
                  <div className="text-lg font-bold font-mono text-indigo-900 dark:text-indigo-200">
                    {liveReposCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                  <div className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                    Pending Queue
                  </div>
                  <div className="text-lg font-bold font-mono text-amber-900 dark:text-amber-200">
                    {pendingQueue.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60">
                  <div className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                    Broken Reports
                  </div>
                  <div className="text-lg font-bold font-mono text-rose-900 dark:text-rose-200">
                    {brokenReports.length}
                  </div>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
                {(
                  [
                    { id: 'add', label: 'Add Live Link', icon: PlusCircle },
                    { id: 'manage', label: `Manage Links (${allItems.length})`, icon: Globe },
                    {
                      id: 'submissions',
                      label: `Queue & Reports (${pendingQueue.length + brokenReports.length})`,
                      icon: Inbox,
                    },
                    { id: 'settings', label: 'Publish & Settings', icon: Settings },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 border transition-colors ${
                        active
                          ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                          : 'bg-slate-100 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-rose-400'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: Add Live Link */}
              {activeTab === 'add' && (
                <form
                  onSubmit={handleAddLiveLinkSubmit}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/40 space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold font-mono text-slate-900 dark:text-white flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-500" />
                      <span>Publish New Live Link Immediately</span>
                    </h3>
                    <button
                      type="button"
                      onClick={onOpenGitHubSyncModal}
                      className="text-xs font-mono text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                    >
                      <FolderGit2 className="w-3.5 h-3.5" />
                      <span>Open GitHub Auto-Sync</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Title *
                      </label>
                      <input
                        type="text"
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. StreamWatch Live"
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Live URL *
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          required
                          value={url}
                          onChange={(e) => setUrl(e.target.value)}
                          placeholder="https://example.com"
                          className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleTestLiveUrl}
                          disabled={!url.trim() || isPingingUrl}
                          className="px-2.5 py-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 text-xs font-mono font-bold disabled:opacity-50 flex items-center gap-1"
                        >
                          <Activity className={`w-3.5 h-3.5 ${isPingingUrl ? 'animate-spin' : ''}`} />
                          <span>Ping</span>
                        </button>
                      </div>
                      {pingResult && (
                        <p
                          className={`mt-1 text-[11px] font-mono ${
                            pingResult.status === 'online'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {pingResult.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Category
                      </label>
                      <select
                        value={categoryId}
                        onChange={(e) => {
                          const nextCatId = e.target.value;
                          setCategoryId(nextCatId);
                          const cat = categories.find((c) => c.id === nextCatId);
                          if (cat?.subcategories[0]) {
                            setSubcategoryId(cat.subcategories[0].id);
                          }
                        }}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                      >
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Subcategory
                      </label>
                      <select
                        value={subcategoryId}
                        onChange={(e) => setSubcategoryId(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                      >
                        {(selectedAddCategory?.subcategories || []).map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Safety Rating
                      </label>
                      <select
                        value={safetyRating}
                        onChange={(e) => setSafetyRating(e.target.value as SafetyRating)}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                      >
                        <option value="Safe">Safe</option>
                        <option value="Use Adblock">Use Adblock</option>
                        <option value="Freemium">Freemium</option>
                        <option value="Requires Registration">Requires Registration</option>
                        <option value="Torrent">Torrent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Short summary of what makes this live link useful..."
                      className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Tags (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={tagsText}
                        onChange={(e) => setTagsText(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-mono font-bold text-slate-700 dark:text-zinc-300 mb-1">
                        Badge Label
                      </label>
                      <input
                        type="text"
                        value={badgeText}
                        onChange={(e) => setBadgeText(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-mono text-slate-700 dark:text-zinc-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isStarred}
                        onChange={(e) => setIsStarred(e.target.checked)}
                      />
                      <span>Starred / Featured</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isOpenSource}
                        onChange={(e) => setIsOpenSource(e.target.checked)}
                      />
                      <span>Open Source</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isNoAds}
                        onChange={(e) => setIsNoAds(e.target.checked)}
                      />
                      <span>No Ads</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isNoReg}
                        onChange={(e) => setIsNoReg(e.target.checked)}
                      />
                      <span>No Signup</span>
                    </label>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-mono font-bold text-xs flex items-center gap-1.5 shadow-sm"
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>Publish Live Link</span>
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: Manage Links */}
              {activeTab === 'manage' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={manageQuery}
                        onChange={(e) => setManageQuery(e.target.value)}
                        placeholder="Search by title, URL, or tag..."
                        className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                      />
                    </div>
                    <select
                      value={manageCategory}
                      onChange={(e) => setManageCategory(e.target.value)}
                      className="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                    >
                      <option value="all">All Categories</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={manageSource}
                      onChange={(e) => setManageSource(e.target.value as typeof manageSource)}
                      className="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                    >
                      <option value="all">All Sources</option>
                      <option value="admin">Admin Live ({adminLinks.length})</option>
                      <option value="github">GitHub Synced ({liveReposCount})</option>
                      <option value="starred">Starred Only</option>
                    </select>
                  </div>

                  {editingItem && (
                    <form
                      onSubmit={handleSaveEditItem}
                      className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 space-y-2.5"
                    >
                      <div className="flex items-center justify-between text-xs font-mono font-bold text-amber-900 dark:text-amber-200">
                        <span>Editing: {editingItem.title}</span>
                        <button
                          type="button"
                          onClick={() => setEditingItem(null)}
                          className="text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200"
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={editingItem.title}
                          onChange={(e) =>
                            setEditingItem({ ...editingItem, title: e.target.value })
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-slate-900 dark:text-zinc-100"
                        />
                        <input
                          type="text"
                          required
                          value={editingItem.url}
                          onChange={(e) =>
                            setEditingItem({ ...editingItem, url: e.target.value })
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-slate-900 dark:text-zinc-100 font-mono"
                        />
                      </div>
                      <input
                        type="text"
                        value={editingItem.description}
                        onChange={(e) =>
                          setEditingItem({ ...editingItem, description: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-slate-900 dark:text-zinc-100"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-mono font-bold"
                        >
                          Save Changes
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {filteredManageItems.slice(0, 60).map((item) => {
                      const health = getLinkHealth(item);
                      return (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700/70 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  health.status === 'broken'
                                    ? 'bg-rose-500'
                                    : health.status === 'degraded'
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                }`}
                                title={health.reason || health.status}
                              />
                              <span className="font-bold text-xs text-slate-900 dark:text-zinc-100 truncate">
                                {item.title}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-zinc-700 text-slate-700 dark:text-zinc-300">
                                {item.category}
                              </span>
                              {adminIds.has(item.id) && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                                  Admin Live
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 truncate">
                              {item.url}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePingManageItem(item)}
                              disabled={checkingItemId === item.id}
                              title="Ping Live URL"
                              className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  checkingItemId === item.id ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleStarItem(item.id, !item.isStarred)}
                              title={item.isStarred ? 'Unstar' : 'Star / Pin'}
                              className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <Star className={`w-3.5 h-3.5 ${item.isStarred ? 'fill-amber-400' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingItem(item)}
                              title="Edit Link"
                              className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:text-indigo-600"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onHideOrDeleteItem(item.id);
                                showToast(`Removed/hidden "${item.title}"`, 'info');
                              }}
                              title={adminIds.has(item.id) ? 'Delete Link' : 'Hide Link'}
                              className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              {adminIds.has(item.id) ? (
                                <Trash2 className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:text-amber-500"
                              title="Open Live Link"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                    {filteredManageItems.length > 60 && (
                      <p className="text-center text-[11px] font-mono text-slate-500 py-1">
                        Showing first 60 of {filteredManageItems.length} matching links — narrow your search to find specific items.
                      </p>
                    )}
                  </div>

                  {hiddenIds.length > 0 && (
                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-slate-600 dark:text-zinc-300">
                        {hiddenIds.length} hidden link(s)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {hiddenIds.slice(0, 5).map((id) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => onRestoreHiddenItem(id)}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-emerald-600 dark:text-emerald-400 flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore {id.slice(0, 14)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Submissions & Broken Reports */}
              {activeTab === 'submissions' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-2.5">
                    <h4 className="text-xs font-mono font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <Inbox className="w-4 h-4 text-amber-500" />
                      <span>Community Submissions ({pendingQueue.length})</span>
                    </h4>
                    {pendingQueue.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        No pending submissions in queue.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {pendingQueue.map((sub) => (
                          <div
                            key={sub.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800/60 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                {sub.title}
                              </span>
                              <span className="text-[10px] font-mono text-amber-700 dark:text-amber-300">
                                {sub.category}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono text-slate-500 truncate">{sub.url}</p>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onApproveSubmission(sub.id);
                                  showToast(`Approved "${sub.title}" as live link!`, 'success');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-mono font-bold flex items-center gap-1"
                              >
                                <Check className="w-3 h-3" />
                                <span>Approve Live</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onRejectSubmission(sub.id);
                                  showToast(`Rejected "${sub.title}"`, 'info');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-mono font-bold"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 space-y-2.5">
                    <h4 className="text-xs font-mono font-bold text-rose-900 dark:text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-500" />
                      <span>Broken Link Reports ({brokenReports.length})</span>
                    </h4>
                    {brokenReports.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        No broken link reports right now.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {brokenReports.map((rep, idx) => (
                          <div
                            key={`${rep.itemId}-${idx}`}
                            className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800/60 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                {rep.itemTitle}
                              </span>
                              <span className="text-[10px] font-mono text-rose-600 dark:text-rose-400">
                                {rep.reason}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono text-slate-500 truncate">{rep.url}</p>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  resetLinkHealth(rep.itemId);
                                  setHealthRefreshTick((t) => t + 1);
                                  showToast(`Marked "${rep.itemTitle}" as online`, 'success');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-mono font-bold flex items-center gap-1"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Mark Online</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onHideOrDeleteItem(rep.itemId);
                                  resetLinkHealth(rep.itemId);
                                  setHealthRefreshTick((t) => t + 1);
                                  showToast(`Hidden "${rep.itemTitle}"`, 'info');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-mono font-bold"
                              >
                                Remove Link
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: Publish & Settings */}
              {activeTab === 'settings' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3">
                    <h4 className="text-xs font-mono font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                      <Upload className="w-4 h-4 text-emerald-600" />
                      <span>Publish Admin Links Live to GitHub Pages</span>
                    </h4>
                    <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/80">
                      Local changes appear immediately in this browser. To make admin-added links live for all visitors on GitHub Pages, commit <code className="font-mono">public/data/liveLinks.json</code> to your repo or export/import JSON.
                    </p>

                    <div className="space-y-2">
                      <input
                        type="text"
                        value={publishRepo}
                        onChange={(e) => setPublishRepo(e.target.value)}
                        placeholder="dreamtelnew-crypto/freeebies"
                        className="w-full px-3 py-1.5 text-xs font-mono rounded-xl bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 text-slate-900 dark:text-zinc-100"
                      />
                      <input
                        type="password"
                        value={publishToken}
                        onChange={(e) => setPublishToken(e.target.value)}
                        placeholder="GitHub PAT (contents:write / repo)"
                        className="w-full px-3 py-1.5 text-xs font-mono rounded-xl bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 text-slate-900 dark:text-zinc-100"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handlePublishToGitHub}
                        disabled={isPublishing || !publishToken.trim()}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-mono font-bold disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isPublishing ? 'Publishing...' : 'Commit Live to GitHub'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportManifest}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-mono font-bold flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export JSON</span>
                      </button>

                      <label className="px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-mono font-bold cursor-pointer flex items-center gap-1.5">
                        <span>Import JSON</span>
                        <input
                          type="file"
                          accept="application/json,.json"
                          onChange={handleImportFile}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {lastCommitUrl && (
                      <a
                        href={lastCommitUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-mono text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1"
                      >
                        <span>View commit on GitHub</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/40 space-y-3">
                    <h4 className="text-xs font-mono font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-rose-500" />
                      <span>Admin Security &amp; Sync</span>
                    </h4>

                    <form onSubmit={handleUpdatePasscode} className="space-y-2">
                      <label className="block text-[11px] font-mono text-slate-600 dark:text-zinc-400">
                        Update Admin Passcode (local browser)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={newPasscode}
                          onChange={(e) => setNewPasscode(e.target.value)}
                          placeholder="New passcode (min 4 chars)"
                          className="flex-1 px-3 py-1.5 text-xs font-mono rounded-xl bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-mono font-bold"
                        >
                          Update
                        </button>
                      </div>
                    </form>

                    <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-mono text-slate-600 dark:text-zinc-400">
                        Source: @{repoUsername} ({liveReposCount} repos)
                      </span>
                      <div className="flex items-center gap-2">
                        {onOpenHiddenVault && (
                          <button
                            type="button"
                            onClick={onOpenHiddenVault}
                            className="px-2.5 py-1.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 text-xs font-mono font-bold"
                          >
                            18+ Hidden Vault
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onOpenGitHubSyncModal}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-200 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-mono font-bold"
                        >
                          Configure Sync
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

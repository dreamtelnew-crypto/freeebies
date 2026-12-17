import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  EyeOff,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useToast } from '../context/ToastContext';
import { getPublishConfig, savePublishConfig } from '../utils/adminStorage';
import {
  DEFAULT_VAULT_PASSCODE,
  VaultCategory,
  VaultLinkItem,
  VaultManifest,
  fetchPublishedVaultManifest,
  getLocalVaultLinks,
  getVaultHiddenIds,
  getVaultPasscode,
  isVaultUnlocked,
  lockVault,
  publishVaultManifestToGitHub,
  saveLocalVaultLinks,
  saveVaultHiddenIds,
  setVaultPasscode,
  unlockVault,
} from '../utils/vaultStorage';

interface HiddenVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const VAULT_CATEGORIES: VaultCategory[] = [
  'Streaming',
  'Galleries',
  'Forums',
  'Games',
  'Tools',
  'Other',
];

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export const HiddenVaultModal: React.FC<HiddenVaultModalProps> = ({ isOpen, onClose }) => {
  const { showToast } = useToast();

  const [unlocked, setUnlocked] = useState<boolean>(() => isVaultUnlocked());
  const [ageConfirmed, setAgeConfirmed] = useState<boolean>(() => isVaultUnlocked());
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState('');

  const [localLinks, setLocalLinks] = useState<VaultLinkItem[]>(() => getLocalVaultLinks());
  const [publishedLinks, setPublishedLinks] = useState<VaultLinkItem[]>([]);
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => getVaultHiddenIds());

  // Filters & search
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | VaultCategory>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add single / bulk links
  const [showBulkForm, setShowBulkForm] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState<VaultCategory>('Streaming');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('18+, Private');
  const [bulkText, setBulkText] = useState('');

  // Settings / GitHub publish
  const [showSettings, setShowSettings] = useState(false);
  const initialPublish = getPublishConfig();
  const [publishRepo, setPublishRepo] = useState(initialPublish.repo);
  const [publishToken, setPublishToken] = useState(initialPublish.token);
  const [isPublishing, setIsPublishing] = useState(false);
  const [newPasscode, setNewPasscode] = useState('');

  useEffect(() => {
    if (!isOpen || !unlocked) return;
    fetchPublishedVaultManifest().then((manifest) => {
      if (manifest) setPublishedLinks(manifest.links || []);
    });
  }, [isOpen, unlocked]);

  const mergedLinks = useMemo(() => {
    const hiddenSet = new Set(hiddenIds);
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const result: VaultLinkItem[] = [];

    [...localLinks, ...publishedLinks].forEach((item) => {
      const normUrl = item.url.trim().replace(/\/+$/, '').toLowerCase();
      if (hiddenSet.has(item.id) || seenIds.has(item.id) || seenUrls.has(normUrl)) return;
      seenIds.add(item.id);
      seenUrls.add(normUrl);
      result.push(item);
    });

    return result.sort((a, b) => Number(Boolean(b.isStarred)) - Number(Boolean(a.isStarred)));
  }, [localLinks, publishedLinks, hiddenIds]);

  const filteredLinks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mergedLinks.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [mergedLinks, query, selectedCategory]);

  if (!isOpen) return null;

  const handlePanicLock = () => {
    lockVault();
    setUnlocked(false);
    setPasscodeInput('');
    onClose();
  };

  const handleUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ageConfirmed) {
      setAuthError('You must confirm you are 18+ years old.');
      return;
    }
    if (unlockVault(passcodeInput)) {
      setUnlocked(true);
      setAuthError('');
      setPasscodeInput('');
      showToast('Hidden 18+ Vault unlocked', 'info');
    } else {
      setAuthError('Invalid vault passcode.');
    }
  };

  const handleAddSingle = (e: React.FormEvent) => {
    e.preventDefault();
    const normUrl = normalizeUrl(url);
    if (!normUrl) return;
    const derivedTitle =
      title.trim() ||
      (() => {
        try {
          return new URL(normUrl).hostname.replace(/^www\./, '');
        } catch {
          return normUrl;
        }
      })();

    const newItem: VaultLinkItem = {
      id: `vault-${Date.now()}`,
      title: derivedTitle,
      url: normUrl,
      category,
      description: description.trim() || 'Private adult directory link.',
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      isStarred: false,
      dateAdded: new Date().toISOString().slice(0, 10),
    };

    const next = [newItem, ...localLinks];
    setLocalLinks(next);
    saveLocalVaultLinks(next);
    setTitle('');
    setUrl('');
    setDescription('');
    showToast(`Added "${newItem.title}" to Hidden Vault`, 'success');
  };

  const handleBulkImport = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const today = new Date().toISOString().slice(0, 10);
    const created: VaultLinkItem[] = [];

    lines.forEach((line, idx) => {
      const parts = line.split('|').map((p) => p.trim());
      const rawUrl = parts.length > 1 ? parts[1] : parts[0];
      const normUrl = normalizeUrl(rawUrl);
      if (!normUrl) return;
      let fallbackTitle = normUrl;
      try {
        fallbackTitle = new URL(normUrl).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      created.push({
        id: `vault-${Date.now()}-${idx}`,
        title: parts.length > 1 && parts[0] ? parts[0] : fallbackTitle,
        url: normUrl,
        category,
        description: parts[2] || 'Private adult directory link.',
        tags: ['18+', category],
        dateAdded: today,
      });
    });

    if (created.length === 0) return;
    const next = [...created, ...localLinks];
    setLocalLinks(next);
    saveLocalVaultLinks(next);
    setBulkText('');
    setShowBulkForm(false);
    showToast(`Added ${created.length} link(s) to Hidden Vault`, 'success');
  };

  const handleToggleStar = (item: VaultLinkItem) => {
    const existsLocally = localLinks.some((l) => l.id === item.id);
    const next = existsLocally
      ? localLinks.map((l) => (l.id === item.id ? { ...l, isStarred: !l.isStarred } : l))
      : [{ ...item, isStarred: !item.isStarred }, ...localLinks];
    setLocalLinks(next);
    saveLocalVaultLinks(next);
  };

  const handleDeleteItem = (item: VaultLinkItem) => {
    const nextLocal = localLinks.filter((l) => l.id !== item.id);
    setLocalLinks(nextLocal);
    saveLocalVaultLinks(nextLocal);

    if (publishedLinks.some((l) => l.id === item.id) && !hiddenIds.includes(item.id)) {
      const nextHidden = [...hiddenIds, item.id];
      setHiddenIds(nextHidden);
      saveVaultHiddenIds(nextHidden);
    }
    showToast(`Removed "${item.title}" from Hidden Vault`, 'info');
  };

  const handleCopy = (item: VaultLinkItem) => {
    navigator.clipboard.writeText(item.url);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleExportJson = () => {
    const payload: VaultManifest = {
      version: 1,
      updatedAt: new Date().toISOString(),
      links: mergedLinks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = 'vaultLinks.json';
    a.click();
    URL.revokeObjectURL(objectUrl);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as VaultManifest;
      if (!parsed || !Array.isArray(parsed.links)) throw new Error('Invalid vaultLinks.json');
      setLocalLinks(parsed.links);
      saveLocalVaultLinks(parsed.links);
      showToast(`Imported ${parsed.links.length} vault link(s)`, 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handlePublishGitHub = async () => {
    savePublishConfig(publishRepo, publishToken);
    setIsPublishing(true);
    try {
      await publishVaultManifestToGitHub(publishRepo, publishToken, mergedLinks);
      showToast('Published hidden vaultLinks.json to GitHub!', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Publish failed', 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-zinc-950/90 backdrop-blur-lg overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 14 }}
          className="relative w-full max-w-4xl bg-zinc-900 border border-rose-900/60 rounded-2xl shadow-2xl overflow-hidden text-zinc-100 my-4"
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-950/90 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-rose-600/20 text-rose-400 border border-rose-500/40 shrink-0">
                <EyeOff className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-base font-mono flex items-center gap-2 text-white">
                  <span>Private Hidden Vault</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-600 text-white uppercase">
                    18+ Only
                  </span>
                </h2>
                <p className="text-xs text-zinc-400 truncate">
                  Unlisted from public directory &amp; search · Shortcut: Ctrl+Shift+V or #vault
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {unlocked && (
                <button
                  type="button"
                  onClick={handlePanicLock}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-mono font-bold flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Lock &amp; Hide</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Hidden Vault"
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {!unlocked ? (
            <div className="p-6 sm:p-10 max-w-md mx-auto space-y-5">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-rose-950/80 text-rose-400 border border-rose-800 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold font-mono text-white">18+ Restricted Vault</h3>
                <p className="text-xs text-zinc-400">
                  This hidden panel stores adult links separately from the public directory.
                </p>
              </div>

              <form onSubmit={handleUnlockSubmit} className="space-y-3">
                <label className="flex items-center gap-2 text-xs font-mono text-zinc-300 cursor-pointer p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                  <input
                    type="checkbox"
                    checked={ageConfirmed}
                    onChange={(e) => setAgeConfirmed(e.target.checked)}
                    className="rounded border-rose-500 text-rose-600"
                  />
                  <span>I confirm I am 18+ years old and want to view adult links.</span>
                </label>

                <div>
                  <label className="block text-xs font-mono font-bold text-zinc-300 mb-1">
                    Vault Passcode
                  </label>
                  <input
                    type="password"
                    required
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Enter vault passcode"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono bg-zinc-950 border border-zinc-700 text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>

                {authError && <p className="text-xs font-mono text-rose-400">{authError}</p>}

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-mono font-bold text-sm"
                >
                  Unlock Hidden Vault
                </button>
              </form>

              {getVaultPasscode() === DEFAULT_VAULT_PASSCODE && (
                <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-400 flex items-center justify-between gap-2">
                  <span>
                    Default passcode: <strong className="text-rose-400">{DEFAULT_VAULT_PASSCODE}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAgeConfirmed(true);
                      setPasscodeInput(DEFAULT_VAULT_PASSCODE);
                    }}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold"
                  >
                    Fill
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Top Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['All', ...VAULT_CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-mono font-bold border transition-colors ${
                        selectedCategory === cat
                          ? 'bg-rose-600 text-white border-rose-500'
                          : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:border-rose-500/60'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBulkForm((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-mono font-bold border border-zinc-700"
                  >
                    {showBulkForm ? 'Single Add' : 'Bulk Paste'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSettings((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-mono font-bold border border-zinc-700 flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-rose-400" />
                    <span>Publish &amp; Lock</span>
                  </button>
                </div>
              </div>

              {/* Add Single or Bulk Links */}
              {!showBulkForm ? (
                <form
                  onSubmit={handleAddSingle}
                  className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 grid grid-cols-1 sm:grid-cols-12 gap-2"
                >
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Title (optional)"
                    className="sm:col-span-3 px-3 py-2 rounded-xl text-xs bg-zinc-900 border border-zinc-700 text-white"
                  />
                  <input
                    type="text"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://adult-link.example"
                    className="sm:col-span-4 px-3 py-2 rounded-xl text-xs font-mono bg-zinc-900 border border-zinc-700 text-white"
                  />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as VaultCategory)}
                    className="sm:col-span-2 px-2.5 py-2 rounded-xl text-xs bg-zinc-900 border border-zinc-700 text-white"
                  >
                    {VAULT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Short note..."
                    className="sm:col-span-2 px-3 py-2 rounded-xl text-xs bg-zinc-900 border border-zinc-700 text-white"
                  />
                  <button
                    type="submit"
                    className="sm:col-span-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-mono font-bold flex items-center justify-center gap-1"
                    title="Add to Hidden Vault"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleBulkImport}
                  className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
                    <span>Paste 1 link per line (`https://...` or `Title | https://... | Note`)</span>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as VaultCategory)}
                      className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-white"
                    >
                      {VAULT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={4}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={'Site Name | https://example.com | Optional note\nhttps://another-site.com'}
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-zinc-900 border border-zinc-700 text-white"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-mono font-bold"
                    >
                      Import All to Vault
                    </button>
                  </div>
                </form>
              )}

              {/* Settings & GitHub Commit Drawer */}
              {showSettings && (
                <div className="p-4 rounded-xl bg-zinc-950 border border-rose-900/50 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <label className="block text-[11px] font-mono text-zinc-400">
                        Commit hidden `public/data/vaultLinks.json` to GitHub
                      </label>
                      <input
                        type="text"
                        value={publishRepo}
                        onChange={(e) => setPublishRepo(e.target.value)}
                        placeholder="dreamtelnew-crypto/freeebies"
                        className="w-full px-3 py-1.5 rounded-xl text-xs font-mono bg-zinc-900 border border-zinc-700 text-white"
                      />
                      <input
                        type="password"
                        value={publishToken}
                        onChange={(e) => setPublishToken(e.target.value)}
                        placeholder="GitHub PAT (repo / contents:write)"
                        className="w-full px-3 py-1.5 rounded-xl text-xs font-mono bg-zinc-900 border border-zinc-700 text-white"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handlePublishGitHub}
                          disabled={isPublishing || !publishToken.trim()}
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-mono font-bold disabled:opacity-50 flex items-center gap-1"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isPublishing ? 'Publishing...' : 'Publish Vault'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportJson}
                          className="px-3 py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs font-mono font-bold flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export</span>
                        </button>
                        <label className="px-3 py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs font-mono font-bold cursor-pointer">
                          <span>Import</span>
                          <input
                            type="file"
                            accept="application/json,.json"
                            onChange={handleImportJson}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-mono text-zinc-400">
                        Change Vault Passcode
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={newPasscode}
                          onChange={(e) => setNewPasscode(e.target.value)}
                          placeholder="New passcode (min 4 chars)"
                          className="flex-1 px-3 py-1.5 rounded-xl text-xs font-mono bg-zinc-900 border border-zinc-700 text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (newPasscode.trim().length < 4) {
                              showToast('Passcode must be at least 4 characters', 'error');
                              return;
                            }
                            setVaultPasscode(newPasscode.trim());
                            setNewPasscode('');
                            showToast('Vault passcode updated', 'success');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-mono font-bold"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Search Vault */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${mergedLinks.length} hidden links...`}
                  className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-zinc-950 border border-zinc-800 text-white"
                />
              </div>

              {/* Vault Links List */}
              {filteredLinks.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-zinc-800 text-xs font-mono text-zinc-500">
                  No hidden 18+ links yet. Add links above or share them to publish here.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                  {filteredLinks.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-rose-700/60 transition-colors flex flex-col justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-bold text-xs text-white hover:text-rose-400 truncate flex items-center gap-1"
                          >
                            <span className="truncate">{item.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800/70 shrink-0">
                            {item.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                          {item.description}
                        </p>
                        <p className="text-[10px] font-mono text-zinc-500 truncate mt-1">
                          {item.url}
                        </p>
                      </div>

                      <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-zinc-800/80">
                        <button
                          type="button"
                          onClick={() => handleToggleStar(item)}
                          className="p-1 rounded-lg bg-zinc-900 border border-zinc-800 text-amber-400"
                          title="Star / Pin"
                        >
                          <Star className={`w-3.5 h-3.5 ${item.isStarred ? 'fill-amber-400' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(item)}
                          className="p-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300"
                          title="Copy URL"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item)}
                          className="p-1 rounded-lg bg-zinc-900 border border-zinc-800 text-rose-400 hover:bg-rose-950/60"
                          title="Remove from Vault"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

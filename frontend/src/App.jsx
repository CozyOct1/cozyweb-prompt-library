import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Dropdown,
  Label,
  Separator,
  Toast,
  toast,
} from "@heroui/react";
import { request, errorMessage } from "./api.js";
import {
  entryIdFromHash,
  getTags,
  normalized,
  readStoredDraft,
  types,
} from "./lib.js";
import { GridIcon, KeyboardIcon, McpIcon, MoreIcon, PlusIcon, PromptIcon, RefreshIcon, SignOutIcon, SkillIcon, TagIcon, TrashIcon } from "./icons.jsx";
import { ThemeToggle } from "./components/ui.jsx";
import Overview from "./components/Overview.jsx";
import Library from "./components/Library.jsx";
import EntryEditor from "./components/EntryEditor.jsx";
import {
  ConfirmDialog,
  ExampleDialog,
  ImageViewer,
  ManualCopyDialog,
  ShortcutsDialog,
  SummaryDialog,
  TagsDialog,
  TrashDialog,
} from "./components/Dialogs.jsx";

const navItems = [
  { id: "overview", label: "总览", icon: GridIcon },
  { id: "prompt", label: "Prompt", icon: PromptIcon },
  { id: "skill", label: "Skill", icon: SkillIcon },
  { id: "mcp", label: "MCP", icon: McpIcon },
];

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = (event) => setMatches(event.matches);
    setMatches(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

function showDetailInLocation(id, push) {
  const url = "#entry=" + encodeURIComponent(id);
  if (entryIdFromHash() === id) return;
  if (push && !entryIdFromHash()) {
    history.pushState({ ...history.state, promptLibraryFromList: true }, "", url);
  } else {
    history.replaceState(history.state, "", url);
  }
}

function clearDetailLocation() {
  if (!entryIdFromHash()) return;
  history.replaceState(null, "", location.pathname + location.search);
}

export default function App() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState("overview");
  const [lastView, setLastView] = useState("prompt");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("recent");
  const [pinOnly, setPinOnly] = useState(false);
  const [tagFilters, setTagFilters] = useState(() => new Set());
  const [mobileDetail, setMobileDetail] = useState(false);
  const [editorState, setEditorState] = useState(null);
  const [tool, setTool] = useState(null);
  const [summaryEntry, setSummaryEntry] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [manualText, setManualText] = useState("");
  const [confirmState, setConfirmState] = useState(null);

  const isMobile = useMediaQuery("(max-width: 767px)");
  const searchWrapRef = useRef(null);
  const confirmResolve = useRef(null);
  const entriesRef = useRef(entries);
  const loadGeneration = useRef(0);
  const initialHashDone = useRef(false);
  const mobileRef = useRef(isMobile);
  entriesRef.current = entries;
  mobileRef.current = isMobile;

  const notify = useCallback((message, kind = "success") => {
    const method = toast[kind] || toast;
    method(message);
  }, []);

  const askConfirmation = useCallback(
    (options) =>
      new Promise((resolve) => {
        confirmResolve.current = resolve;
        setConfirmState(options);
      }),
    [],
  );

  const resolveConfirm = useCallback((value) => {
    setConfirmState(null);
    confirmResolve.current?.(value);
    confirmResolve.current = null;
  }, []);

  const loadEntries = useCallback(async ({ silent = false } = {}) => {
    const generation = ++loadGeneration.current;
    if (!silent) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const result = await request("/api/entries");
      if (loadGeneration.current !== generation) return false;
      setEntries(result.entries);
      setLoadError("");
      return true;
    } catch (error) {
      if (loadGeneration.current === generation) {
        const message = errorMessage(error);
        setLoadError(message);
        if (entriesRef.current.length) notify(message, "danger");
      }
      return false;
    } finally {
      if (loadGeneration.current === generation) setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  const category = useMemo(
    () => (view === "overview" ? [] : entries.filter((entry) => entry.type === view)),
    [entries, view],
  );

  const categoryTags = useMemo(() => getTags(category), [category]);

  useEffect(() => {
    const keys = new Set(categoryTags.map(([key]) => key));
    setTagFilters((previous) => {
      const next = new Set([...previous].filter((key) => keys.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [categoryTags]);

  const matches = useMemo(() => {
    const terms = normalized(search).split(/\s+/u).filter(Boolean);
    const tags = [...tagFilters];
    if (!terms.length && !tags.length) return category;
    return category.filter((entry) => {
      const tagKeys = new Set(entry.tags.map(normalized));
      if (!tags.every((tag) => tagKeys.has(tag))) return false;
      if (!terms.length) return true;
      const images = (entry.images || []).map((image) => image.model).filter(Boolean);
      const text = normalized([entry.title, entry.purpose, entry.body, ...entry.tags, ...images].join(" "));
      return terms.every((term) => text.includes(term));
    });
  }, [category, search, tagFilters]);

  const visible = useMemo(() => {
    const list = pinOnly ? matches.filter((entry) => entry.pinned_at) : [...matches];
    if (sort === "title") {
      list.sort((left, right) => left.title.localeCompare(right.title, "zh-CN", { numeric: true }));
    } else if (sort === "oldest") {
      list.reverse();
    } else if (list.some((entry) => entry.pinned_at)) {
      list.sort(
        (left, right) =>
          Number(Boolean(right.pinned_at)) - Number(Boolean(left.pinned_at)) ||
          (Date.parse(right.pinned_at) || 0) - (Date.parse(left.pinned_at) || 0),
      );
    }
    return list;
  }, [matches, pinOnly, sort]);

  const selectedEntry = useMemo(
    () => entries.find((entry) => entry.id === selectedId) || null,
    [entries, selectedId],
  );

  useEffect(() => {
    if (view === "overview") return;
    if (!visible.some((entry) => entry.id === selectedId)) {
      setSelectedId(visible[0]?.id || "");
      if (!visible.length) setMobileDetail(false);
    }
  }, [view, visible, selectedId]);

  useEffect(() => {
    if (initialHashDone.current || !entries.length) return;
    initialHashDone.current = true;
    const id = entryIdFromHash();
    if (!id) return;
    const entry = entries.find((item) => item.id === id);
    if (!entry) {
      history.replaceState(null, "", location.pathname + location.search);
      return;
    }
    setView(entry.type);
    setLastView(entry.type);
    setSelectedId(entry.id);
    setMobileDetail(mobileRef.current);
  }, [entries]);

  useEffect(() => {
    const sync = () => {
      const id = entryIdFromHash();
      if (!id) {
        setMobileDetail(false);
        return;
      }
      const entry = entriesRef.current.find((item) => item.id === id);
      if (!entry) return;
      setView(entry.type);
      setLastView(entry.type);
      setSelectedId(entry.id);
      if (mobileRef.current) setMobileDetail(true);
    };
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  const switchView = useCallback(
    (next) => {
      if (next !== view) {
        setView(next);
        setSelectedId("");
        setTagFilters(new Set());
        setPinOnly(false);
        setSearch("");
        setMobileDetail(false);
        if (next !== "overview") setLastView(next);
      }
      clearDetailLocation();
      if (mobileRef.current) window.scrollTo(0, 0);
    },
    [view],
  );

  const focusRow = useCallback((id) => {
    requestAnimationFrame(() => {
      const control = document.querySelector(`[data-entry-id="${CSS.escape(id)}"]`);
      control?.focus({ preventScroll: true });
    });
  }, []);

  const openEntry = useCallback(
    (id, { focus = false, fromHash = false } = {}) => {
      const entry = entriesRef.current.find((item) => item.id === id);
      if (!entry) return;
      setSelectedId(id);
      if (mobileRef.current) {
        setMobileDetail(true);
        if (!fromHash) showDetailInLocation(id, true);
        window.scrollTo(0, 0);
      } else {
        if (!fromHash) showDetailInLocation(id, false);
        if (focus) focusRow(id);
      }
    },
    [focusRow],
  );

  const returnToLibrary = useCallback(() => {
    setMobileDetail(false);
    if (entryIdFromHash()) {
      if (history.state?.promptLibraryFromList) history.back();
      else clearDetailLocation();
    }
    requestAnimationFrame(() => focusRow(selectedId));
  }, [focusRow, selectedId]);

  const toggleTag = useCallback((tag) => {
    const key = normalized(tag);
    setTagFilters((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const clearFilters = useCallback(() => {
    setTagFilters(new Set());
    setPinOnly(false);
    setSearch("");
    setMobileDetail(false);
  }, []);

  const searchInput = () => searchWrapRef.current?.querySelector("input") || null;

  const focusSearch = useCallback(() => {
    if (view === "overview") switchView(lastView || entries[0]?.type || "prompt");
    if (mobileRef.current && mobileDetail) setMobileDetail(false);
    requestAnimationFrame(() => {
      const input = searchInput();
      input?.focus();
      input?.select();
    });
  }, [lastView, mobileDetail, switchView, view, entries]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      const mod = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey;
      const key = mod ? event.key.toLowerCase() : "";
      if (key === "k") {
        event.preventDefault();
        focusSearch();
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      const input = searchInput();
      if (event.key === "Escape" && document.activeElement === input && search) {
        event.preventDefault();
        setSearch("");
        input?.focus({ preventScroll: true });
        return;
      }
      if (
        event.key === "Enter" &&
        document.activeElement === input &&
        search.trim() &&
        !event.repeat &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        const first = visible[0];
        if (first) {
          event.preventDefault();
          openEntry(first.id, { focus: true });
        }
      }
      if (event.key === "Escape" && mobileRef.current && mobileDetail) {
        event.preventDefault();
        returnToLibrary();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search, visible, focusSearch, openEntry, mobileDetail, returnToLibrary]);

  const upsertEntry = useCallback((entry) => {
    setEntries((previous) => [entry, ...previous.filter((item) => item.id !== entry.id)]);
  }, []);

  const togglePin = useCallback(
    async (entry) => {
      try {
        const updated = await request(`/api/entries/${encodeURIComponent(entry.id)}/pin`, {
          method: "PUT",
          body: { pinned: !entry.pinned_at },
        });
        setEntries((previous) =>
          previous.map((item) =>
            item.id === entry.id ? { ...item, pinned_at: updated.pinned_at } : item,
          ),
        );
        notify(updated.pinned_at ? "已置顶条目" : "已取消置顶");
      } catch (error) {
        notify(errorMessage(error), "danger");
      }
    },
    [notify],
  );

  const duplicateEntry = useCallback(
    async (entry) => {
      try {
        const created = await request(`/api/entries/${encodeURIComponent(entry.id)}/duplicate`, {
          method: "POST",
          body: { revision: entry.revision },
        });
        upsertEntry(created);
        setView(created.type);
        setLastView(created.type);
        setSelectedId(created.id);
        setEditorState({ entry: created, draft: null });
        notify("已创建副本");
      } catch (error) {
        notify(errorMessage(error), "danger");
      }
    },
    [notify, upsertEntry],
  );

  const handleSaved = useCallback(
    (entry, wasNew) => {
      upsertEntry(entry);
      setSelectedId(entry.id);
      setView(entry.type);
      setLastView(entry.type);
      setEditorState(null);
      if (mobileRef.current) setMobileDetail(true);
      if (!entryIdFromHash()) showDetailInLocation(entry.id, false);
      notify(wasNew ? "条目已创建" : "修改已保存");
    },
    [notify, upsertEntry],
  );

  const handleDeleted = useCallback(
    (entry) => {
      setEntries((previous) => previous.filter((item) => item.id !== entry.id));
      setEditorState(null);
      setMobileDetail(false);
      if (entryIdFromHash() === entry.id) clearDetailLocation();
      notify("条目已移到回收站", "info");
    },
    [notify],
  );

  const openEditor = useCallback((entry = null, draft = null) => {
    setEditorState({ entry, draft });
  }, []);

  const resumeSessionDraft = useCallback(() => {
    const base = "prompt-library:draft:" + location.pathname.replace(/\/$/u, "");
    const draft = readStoredDraft("sessionStorage", base);
    if (!draft) return;
    const entry = draft.entryId ? entriesRef.current.find((item) => item.id === draft.entryId) : undefined;
    if (draft.entryId && !entry) {
      notify("有一份未保存的草稿。原条目不在当前列表中，恢复条目后可继续编辑。", "warning");
      return;
    }
    setEditorState({ entry: entry || null, draft });
  }, [notify]);

  useEffect(() => {
    if (!loading && entries.length && initialHashDone.current) resumeSessionDraft();
    // Only check once after the first successful load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const onManageAction = async (action) => {
    if (action === "tags") setTool("tags");
    else if (action === "trash") setTool("trash");
    else if (action === "shortcuts") setTool("shortcuts");
    else if (action === "signout") document.getElementById("signout-form")?.requestSubmit();
    else if (action === "refresh") {
      if (loading) return;
      if (await loadEntries({ silent: true })) {
        resumeSessionDraft();
        notify("列表已刷新");
      }
    }
  };

  const defaultTags = useMemo(() => {
    const labels = new Map(categoryTags);
    return [...tagFilters].map((key) => labels.get(key)).filter(Boolean);
  }, [categoryTags, tagFilters]);

  const newEntryDisabled = loading && entries.length === 0;
  const detailVisible =
    view !== "overview" && Boolean(selectedEntry) && (!isMobile || mobileDetail);
  const currentNav = navItems.find((item) => item.id === view) || navItems[0];
  const viewSub = {
    overview: "LIBRARY LEDGER",
    prompt: "PROMPT INDEX",
    skill: "SKILL INDEX",
    mcp: "MCP INDEX",
  }[view];

  const openFromOverview = useCallback((entry) => {
    if (!entry) return;
    setView(entry.type);
    setLastView(entry.type);
    setSelectedId(entry.id);
    if (mobileRef.current) {
      setMobileDetail(true);
      showDetailInLocation(entry.id, true);
      window.scrollTo(0, 0);
    } else {
      showDetailInLocation(entry.id, false);
    }
  }, []);

  return (
    <div className="pl-shell">
      <Toast.Provider placement="bottom end" />
      <aside aria-label="资料库导航" className="pl-rail">
        <div className="pl-brand">
          <img alt="" src="./assets/library-mark.svg" />
          <div className="min-w-0">
            <p className="pl-brand-name">我的提示词库</p>
            <p className="pl-brand-sub">Prompt · Skill · MCP</p>
          </div>
        </div>
        <div className="pl-rail-scroll">
          <div className="pl-rail-section">
            <div className="pl-rail-heading">
              <span className="pl-eyebrow">馆藏 · Library</span>
            </div>
            {navItems.map((item, index) => {
              const Glyph = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  aria-current={active ? "page" : undefined}
                  aria-pressed={active}
                  className="pl-nav-item"
                  type="button"
                  onClick={() => switchView(item.id)}
                >
                  <span className="pl-nav-index">{String(index + 1).padStart(2, "0")}</span>
                  <Glyph size={16} />
                  <span className="pl-nav-label">{item.label}</span>
                  {item.id !== "overview" ? (
                    <span className="pl-nav-count">
                      {entries.filter((entry) => entry.type === item.id).length}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="pl-rail-section">
            <div className="pl-rail-heading">
              <span className="pl-eyebrow">标签 · Tags</span>
              {view !== "overview" && categoryTags.length ? (
                <span>{categoryTags.length}</span>
              ) : null}
            </div>
            {view === "overview" ? (
              <p className="pl-rail-note">进入 Prompt、Skill 或 MCP 后可按标签筛选。</p>
            ) : categoryTags.length ? (
              categoryTags.map(([key, label]) => {
                const active = tagFilters.has(key);
                return (
                  <button
                    key={key}
                    aria-pressed={active}
                    className="pl-rail-tag"
                    type="button"
                    onClick={() => toggleTag(key)}
                  >
                    <span className="pl-hash">#</span>
                    <span className="truncate">{label}</span>
                  </button>
                );
              })
            ) : (
              <p className="pl-rail-note">暂无标签</p>
            )}
          </div>
        </div>
        <div className="pl-rail-foot">CozyWeb · Private Index</div>
      </aside>

      <div className="pl-main">
        <header className="pl-topbar">
          <div className="pl-topbar-id">
            <img alt="" className="size-7 rounded-lg md:hidden" src="./assets/library-mark.svg" />
            <div className="pl-topbar-crumb">
              <span className="pl-topbar-title">{currentNav.label}</span>
              <span className="pl-topbar-sub hidden sm:inline">{viewSub}</span>
            </div>
          </div>

          <div className="pl-topbar-actions">
            <ThemeToggle />
            <Dropdown>
              <Button aria-label="资料库管理" className="pl-ghost-btn" size="sm" variant="ghost">
                <MoreIcon size={17} />
                <span className="hidden sm:inline">管理</span>
              </Button>
              <Dropdown.Popover>
                <Dropdown.Menu onAction={onManageAction}>
                  <Dropdown.Item id="tags" textValue="管理标签">
                    <TagIcon size={16} />
                    <Label>管理标签</Label>
                  </Dropdown.Item>
                  <Dropdown.Item id="trash" textValue="回收站">
                    <TrashIcon size={16} />
                    <Label>回收站</Label>
                  </Dropdown.Item>
                  <Dropdown.Item id="refresh" textValue="刷新列表">
                    <RefreshIcon size={16} />
                    <Label>刷新列表</Label>
                  </Dropdown.Item>
                  <Dropdown.Item id="shortcuts" textValue="键盘快捷键">
                    <KeyboardIcon size={16} />
                    <Label>键盘快捷键</Label>
                  </Dropdown.Item>
                  <Separator />
                  <Dropdown.Item id="signout" textValue="退出登录" variant="danger">
                    <SignOutIcon size={16} />
                    <Label>退出登录</Label>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
            <Button
              className="pl-new-btn"
              isDisabled={newEntryDisabled}
              size="sm"
              variant={detailVisible ? "secondary" : "primary"}
              onPress={() => openEditor()}
            >
              <PlusIcon size={15} />
              <span>
                新建<span className="hidden sm:inline">条目</span>
              </span>
            </Button>
          </div>
        </header>

        <nav aria-label="资料库视图" className="pl-mobile-nav">
          {navItems.map((item) => {
            const Glyph = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                aria-pressed={active}
                className="pl-nav-item"
                type="button"
                onClick={() => switchView(item.id)}
              >
                <Glyph size={15} />
                <span>{item.label}</span>
                {item.id !== "overview" ? (
                  <span className="pl-nav-count">
                    {entries.filter((entry) => entry.type === item.id).length}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <main className="pl-workspace">

      <form action="./signout" id="signout-form" method="post" className="hidden" />

          {view === "overview" ? (
            <Overview
              entries={entries}
              loading={loading}
              loadError={loadError}
              onSelectType={switchView}
              onOpenEntry={openFromOverview}
              onCreate={() => openEditor()}
              onRetry={() => loadEntries()}
            />
          ) : (
            <Library
              entries={category}
              type={view}
              notify={notify}
              categoryCount={category.length}
              visible={visible}
              matches={matches}
              tags={categoryTags}
              tagFilters={tagFilters}
              search={search}
              onSearch={setSearch}
              searchRef={searchWrapRef}
              sort={sort}
              onSort={setSort}
              pinOnly={pinOnly}
              onTogglePinOnly={() => setPinOnly((value) => !value)}
              onToggleTag={toggleTag}
              onClearFilters={clearFilters}
              onClearSearch={() => setSearch("")}
              loading={loading}
              loadError={loadError}
              onRetry={() => loadEntries()}
              selectedEntry={selectedEntry}
              selectedId={selectedId}
              isMobile={isMobile}
              mobileDetail={mobileDetail}
              onOpenEntry={openEntry}
              onBack={returnToLibrary}
              onEdit={(entry) => openEditor(entry)}
              onPin={togglePin}
              onDuplicate={duplicateEntry}
              onViewImage={(item, title, index) => setViewer({ item, title, index })}
              onManualCopy={(text) => setManualText(text)}
              onShowSummary={(entry) => setSummaryEntry(entry)}
              onShowExample={() => setTool("example")}
              onCreate={() => openEditor()}
              onSearchFocus={() => {
                searchInput()?.focus();
              }}
              onSearchKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  search.trim() &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey
                ) {
                  const first = visible[0];
                  if (first) {
                    event.preventDefault();
                    openEntry(first.id, { focus: true });
                  }
                }
              }}
            />
          )}
        </main>
      </div>

      {editorState ? (
        <EntryEditor
          key={(editorState.entry?.id || "new") + ":" + (editorState.draft?.token || "fresh")}
          allTags={getTags(entries)}
          defaultTags={defaultTags}
          defaultType={types[view] ? view : "prompt"}
          draft={editorState.draft}
          entry={editorState.entry}
          open
          requestConfirm={askConfirmation}
          onClose={() => setEditorState(null)}
          onDeleted={handleDeleted}
          onManualCopy={(text) => setManualText(text)}
          onSaved={handleSaved}
          onViewImage={(item, title, index) => setViewer({ item, title, index })}
          notify={notify}
        />
      ) : null}

      <ConfirmDialog
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        message={confirmState?.message}
        open={Boolean(confirmState)}
        title={confirmState?.title}
        onOpenChange={(open) => {
          if (!open) resolveConfirm(false);
        }}
        onCancel={() => resolveConfirm(false)}
        onConfirm={() => resolveConfirm(true)}
      />

      <TrashDialog
        open={tool === "trash"}
        onClose={() => setTool(null)}
        onChanged={() => loadEntries({ silent: true })}
        requestConfirm={askConfirmation}
        notify={notify}
      />
      <TagsDialog
        entries={entries}
        open={tool === "tags"}
        onClose={() => setTool(null)}
        onRenamed={() => loadEntries({ silent: true })}
        requestConfirm={askConfirmation}
        notify={notify}
      />
      <ShortcutsDialog open={tool === "shortcuts"} onClose={() => setTool(null)} />
      <ExampleDialog open={tool === "example"} onClose={() => setTool(null)} onManualCopy={(text) => setManualText(text)} notify={notify} />
      <SummaryDialog entry={summaryEntry} open={Boolean(summaryEntry)} onClose={() => setSummaryEntry(null)} onToggleTag={toggleTag} />
      <ImageViewer viewer={viewer} onClose={() => setViewer(null)} />
      <ManualCopyDialog text={manualText} open={Boolean(manualText)} onClose={() => setManualText("")} />
    </div>
  );
}

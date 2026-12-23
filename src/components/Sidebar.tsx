import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { FileItem, GitCommit, PluginManifest, ContextSnapshot } from '../types';
import { CommandRegistry } from '../services/commandRegistry';
import {
  fetchDirectory,
  createFileSystemEntry,
  deleteFileSystemEntry,
  renameFileSystemEntry,
  searchOpenVsxMarketplace,
  fetchCommitChangedFiles,
  fetchGitStatus,
  getAcpConversations,
  fetchAcpTrackedSessions,
  trackAcpConversation,
  langIdFromName,
  watchWorkspaceFS,
  promptOpenDirectory,
  DetectedAgent,
} from '../services/fileService';
import {
  FileCode,
  FileText,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  FolderGit2,
  Folder,
  GitBranch,
  GitCommit as GitCommitIcon,
  Puzzle,
  Copy,
  Check,
  FolderSync,
  Files,
  Search,
  LayoutGrid,
  FilePlus,
  FolderPlus,
  RotateCw,
  Download,
  Star,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Trash2,
  Settings,
  MoreHorizontal,
  SlidersHorizontal,
  GitPullRequest,
  History,
  FileDiff,
  Bot,
  X,
  Edit3,
} from 'lucide-react';
import { PLUGIN_LOGOS } from '../services/pluginLogos';
import { FileIcon } from './FileIcon';
import { ContextMenuRenderer } from './ContextMenuRenderer';
import { ClaudeIcon, CodexIcon, AntigravityIcon, AntigravityAcpIcon, OpenCodeIcon, AgentDropdownMenu } from './AgentDropdownMenu';
import { computeVSCodeHistoryViewModels, HistoryItemViewModel, SWIMLANE_WIDTH, SWIMLANE_HEIGHT } from '../services/gitTopology';

import { SupportedLang, translations } from '../services/i18n';

export interface AgentSessionItem {
  id: string;
  title: string;
  agentName: string;
  agentCommand?: string;
  agentId?: string;
  isActive?: boolean;
  createdAt?: number;
  projectPath?: string;
  projectName?: string;
}

interface SidebarProps {
  files: FileItem[];
  commits: GitCommit[];
  plugins: PluginManifest[];
  activeView: 'files' | 'git' | 'plugins';
  sidebarTab?: 'session' | 'dir';
  onChangeSidebarTab?: (tab: 'session' | 'dir') => void;
  workspaceDir: string;
  agentSessions?: AgentSessionItem[];
  sidebarWidth?: number;
  onSetSidebarWidth?: (w: number) => void;
  lang?: SupportedLang;
  fontSize?: number;
  fontFamily?: string;
  isFocused?: boolean;
  onSelectFile: (file: FileItem, viewMode?: 'editor' | 'markdown-preview' | 'markmap' | 'outline') => void;
  onOpenDiff?: (commitHash: string, filePath: string) => void;
  onTogglePlugin: (id: string) => void;
  onInstallPlugin?: (plugin: PluginManifest) => void;
  onUninstallPlugin?: (id: string) => void;
  onSelectExtension?: (extension: PluginManifest) => void;
  onChangeView: (view: 'files' | 'git' | 'plugins') => void;
  onChangeWorkspaceDir?: () => void;
  onRefreshWorkspace: () => void;
  onCollapseSidebar?: () => void;
  onSelectSession?: (session: AgentSessionItem) => void;
  onCloseSession?: (sessionId: string) => void;
  onRenameSession?: (sessionId: string, newTitle: string) => void;
  onDeleteSession?: (sessionId: string) => void;
  onNewAgentSession?: () => void;
  onSelectAgent?: (agent: DetectedAgent, mode?: 'native' | 'acp', targetCwd?: string) => void;
  onRunInstallCommand?: (installCmd: string, agentName: string) => void;
  onOpenAddAgentModal?: (mode?: 'native' | 'acp') => void;
  onOpenSettings?: () => void;
  onSelectProject?: (projectDir: string) => void;
  /** Command registry (built-in + plugin contributions). Optional for backwards compatibility. */
  registry?: CommandRegistry;
  /** Set of file paths with unsaved modifications in open editor tabs. */
  dirtyPaths?: Set<string>;
  /** Whether a file has been selected as the base for "Compare with Selected". */
  hasSelectedForCompare?: boolean;
  /** Report explorer context snapshot upward (used by the Command Palette). */
  onContextChange?: (snapshot: ContextSnapshot) => void;
  /** Execute a contributed command (host handles dispatch + error toast). */
  onExecuteCommand?: (commandId: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  files,
  commits,
  plugins,
  activeView,
  sidebarTab = 'session',
  onChangeSidebarTab,
  workspaceDir,
  agentSessions = [],
  sidebarWidth = 260,
  onSetSidebarWidth,
  lang = 'zh-CN',
  fontSize = 14,
  fontFamily,
  isFocused = false,
  onSelectFile,
  onOpenDiff,
  onTogglePlugin,
  onInstallPlugin,
  onUninstallPlugin,
  onSelectExtension,
  onChangeView,
  onChangeWorkspaceDir,
  onRefreshWorkspace,
  onCollapseSidebar,
  onSelectSession,
  onCloseSession,
  onRenameSession,
  onDeleteSession,
  onNewAgentSession,
  onSelectAgent,
  onRunInstallCommand,
  onOpenAddAgentModal,
  onOpenSettings,
  onSelectProject,
  registry,
  dirtyPaths,
  hasSelectedForCompare = false,
  onContextChange,
  onExecuteCommand,
}) => {
  const t = translations[lang];
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const openFoldersRef = useRef(openFolders);
  openFoldersRef.current = openFolders;

  // Single source of truth for the directory tree (nested children embedded in the same state)
  const [treeFiles, setTreeFiles] = useState<FileItem[]>([]);
  // 窗口内独立切换：点击 Sessions 项目只加载本窗口的文件树，不触发 App 全局 workspaceDir 切换（其他窗口不受影响）
  const [sidebarProjectDir, setSidebarProjectDir] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<FileItem | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);

  const [disableMoveConfirm, setDisableMoveConfirm] = useState<boolean>(() => {
    return localStorage.getItem('aura:disableMoveConfirm') === 'true';
  });
  const [doNotAskAgainChecked, setDoNotAskAgainChecked] = useState(false);

  const [isSessionsExpanded, setIsSessionsExpanded] = useState<boolean>(() => {
    return localStorage.getItem('aura:sidebarSessionsExpanded') !== 'false';
  });
  const [isDirExpanded, setIsDirExpanded] = useState<boolean>(() => {
    return localStorage.getItem('aura:sidebarDirExpanded') !== 'false';
  });
  const [isDirDockedBottom, setIsDirDockedBottom] = useState<boolean>(() => {
    return localStorage.getItem('aura:sidebarDirDockedBottom') === 'true';
  });
  // ACP 会话 ID 持久化到 ~/.gemini/antigravity-cli/.aura-acp-sessions.json（不随 WebKit 缓存丢失）
  const [trackedAcpIds, setTrackedAcpIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let cancelled = false;
    fetchAcpTrackedSessions().then((ids) => {
      if (cancelled) return;
      if (ids.length > 0) {
        setTrackedAcpIds(new Set(ids));
        return;
      }
      try {
        const raw = localStorage.getItem('aura:acpConversations');
        const parsed = raw ? JSON.parse(raw) : [];
        const seed: string[] = Array.isArray(parsed)
          ? parsed.map((x: any) => (typeof x === 'string' ? x : String(x?.id ?? ''))).filter((s: string) => !!s)
          : [];
        if (seed.length > 0) {
          seed.forEach((id) => trackAcpConversation(id, 'agy-acp'));
          if (!cancelled) setTrackedAcpIds(new Set(seed));
        }
      } catch {
        // ignore corrupt localStorage
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [isAgentMenuOpen, setIsAgentMenuOpen] = useState(false);

  const [sessionHeight, setSessionHeight] = useState<number>(() => {
    const saved = localStorage.getItem('aura:sessionSectionHeight');
    return saved ? Math.max(100, Math.min(650, Number(saved))) : 220;
  });

  const isResizingSplitterRef = useRef(false);
  const splitterStartYRef = useRef(0);
  const splitterStartHeightRef = useRef(0);

  const handleMouseDownSplitter = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingSplitterRef.current = true;
    splitterStartYRef.current = e.clientY;
    splitterStartHeightRef.current = sessionHeight;

    const onMouseMove = (ev: MouseEvent) => {
      if (!isResizingSplitterRef.current) return;
      const dy = ev.clientY - splitterStartYRef.current;
      const newH = Math.max(80, Math.min(window.innerHeight - 180, splitterStartHeightRef.current + dy));
      setSessionHeight(newH);
      localStorage.setItem('aura:sessionSectionHeight', String(newH));
    };

    const onMouseUp = () => {
      isResizingSplitterRef.current = false;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const currentProjectName = workspaceDir ? (workspaceDir.split('/').filter(Boolean).pop() || 'Project') : 'Project';

  const [favoriteProjects, setFavoriteProjects] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aura:favoriteProjects');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [deletedProjects, setDeletedProjects] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aura:deletedProjects');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [loadedProjects, setLoadedProjects] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aura:loadedSessionProjects');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [sessionTabContextMenu, setSessionTabContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const ensureProjectInSession = useCallback((dirPath?: string | null) => {
    if (!dirPath) return;
    const norm = dirPath.trim().replace(/[\\/]+$/, '');
    if (!norm) return;
    const pName = norm.split(/[\\/]/).filter(Boolean).pop() || '';

    setDeletedProjects((prev) => {
      const next = prev.filter((p) => p.trim().replace(/[\\/]+$/, '') !== norm && p !== pName);
      if (next.length !== prev.length) {
        localStorage.setItem('aura:deletedProjects', JSON.stringify(next));
      }
      return next;
    });

    setLoadedProjects((prev) => {
      if (prev.includes(norm)) return prev;
      const next = [...prev, norm];
      localStorage.setItem('aura:loadedSessionProjects', JSON.stringify(next));
      return next;
    });

    setExpandedProjects((prev) => {
      if (prev[norm]) return prev;
      const next = { ...prev, [norm]: true };
      localStorage.setItem('aura:expandedProjects', JSON.stringify(next));
      return next;
    });
  }, []);

  const handleLoadSessionDir = useCallback(async () => {
    setSessionTabContextMenu(null);
    const selected = await promptOpenDirectory(workspaceDir || undefined);
    if (selected) {
      ensureProjectInSession(selected);
      onChangeSidebarTab?.('session');
    }
  }, [workspaceDir, ensureProjectInSession, onChangeSidebarTab]);

  // Automatically un-hide project when reopened as active workspace
  useEffect(() => {
    if (!workspaceDir) return;
    setDeletedProjects((prev) => {
      const pName = workspaceDir.split('/').filter(Boolean).pop() || '';
      const hasMatch = prev.includes(workspaceDir) || (pName && prev.includes(pName));
      if (!hasMatch) return prev;
      const next = prev.filter((p) => p !== workspaceDir && p !== pName);
      localStorage.setItem('aura:deletedProjects', JSON.stringify(next));
      return next;
    });
  }, [workspaceDir]);

  const toggleFavoriteProject = (key: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setFavoriteProjects((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      localStorage.setItem('aura:favoriteProjects', JSON.stringify(next));
      return next;
    });
  };

  const normalizePath = (p?: string | null) => {
    if (!p) return '';
    return p.trim().replace(/[\\/]+$/, '');
  };

  const projectGroups = React.useMemo(() => {
    const groupsMap = new Map<string, { projectPath: string; projectName: string; isCurrent: boolean; sessions: AgentSessionItem[] }>();

    const curPath = normalizePath(workspaceDir);
    const curName = currentProjectName;
    const isCurDeleted = (curPath && deletedProjects.includes(curPath)) || (curName && deletedProjects.includes(curName));

    if (curPath && !isCurDeleted) {
      groupsMap.set(curPath, {
        projectPath: workspaceDir,
        projectName: currentProjectName,
        isCurrent: true,
        sessions: [],
      });
    }

    for (const rawLoaded of loadedProjects) {
      const normLoaded = normalizePath(rawLoaded);
      if (!normLoaded) continue;
      const pName = normLoaded.split(/[\\/]/).filter(Boolean).pop() || 'Project';
      if (deletedProjects.includes(normLoaded) || deletedProjects.includes(pName)) continue;
      if (!groupsMap.has(normLoaded)) {
        groupsMap.set(normLoaded, {
          projectPath: normLoaded,
          projectName: pName,
          isCurrent: normLoaded === curPath,
          sessions: [],
        });
      }
    }

    for (const session of agentSessions) {
      const rawPath = session.projectPath || '';
      const normPath = normalizePath(rawPath);
      const pKey = normPath || session.projectName || 'Other';
      const pName = session.projectName || (rawPath ? rawPath.split(/[\\/]/).filter(Boolean).pop() || 'Project' : 'Other');

      // Filter out deleted projects
      if (deletedProjects.includes(pKey) || (normPath && deletedProjects.includes(normPath)) || deletedProjects.includes(pName)) {
        continue;
      }

      const mapKey = normPath || pName;
      if (!groupsMap.has(mapKey)) {
        groupsMap.set(mapKey, {
          projectPath: rawPath || pName,
          projectName: pName,
          isCurrent: normPath ? normPath === curPath : false,
          sessions: [],
        });
      }
      const grp = groupsMap.get(mapKey)!;
      if (!grp.sessions.some((s) => s.id === session.id)) {
        grp.sessions.push(session);
      }
    }

    const list = Array.from(groupsMap.values());
    list.sort((a, b) => {
      const aKey = a.projectPath || a.projectName;
      const bKey = b.projectPath || b.projectName;
      const aFav = favoriteProjects.includes(aKey) || favoriteProjects.includes(a.projectName);
      const bFav = favoriteProjects.includes(bKey) || favoriteProjects.includes(b.projectName);

      // 1. Favorited projects pinned to top
      if (aFav && !bFav) return -1;
      if (!aFav && bFav) return 1;

      // 2. Sort by name alphabetically (position does NOT change when clicked)
      return a.projectName.localeCompare(b.projectName, undefined, { sensitivity: 'base' });
    });
    return list;
  }, [agentSessions, workspaceDir, currentProjectName, favoriteProjects, deletedProjects, loadedProjects]);

  // 新语义（v2）：没有 explicit 展开记录 = 默认折叠（全展开仅用户主动点开）
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>(() => {
    try {
      const savedV2 = localStorage.getItem('aura:expandedProjects');
      if (savedV2) return JSON.parse(savedV2);
      // 从旧 key（aura:collapsedProjects: true = 折叠，false/缺失 = 展开）一次性迁移
      const savedV1 = localStorage.getItem('aura:collapsedProjects');
      if (savedV1) {
        const collapsed = JSON.parse(savedV1);
        const expanded: Record<string, boolean> = {};
        for (const path of Object.keys(collapsed)) {
          if (collapsed[path] === false) expanded[path] = true;
        }
        return expanded;
      }
      return {};
    } catch {
      return {};
    }
  });

  const toggleProjectCollapse = (projectPath: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedProjects((prev) => {
      const next = { ...prev };
      if (next[projectPath]) {
        delete next[projectPath];
      } else {
        next[projectPath] = true;
      }
      localStorage.setItem('aura:expandedProjects', JSON.stringify(next));
      return next;
    });
  };

  const handleProjectClick = (group: { projectPath: string; projectName: string; isCurrent: boolean }) => {
    // 仅展开/折叠该项目的会话列表，不再切换 Dir 中的目录
    toggleProjectCollapse(group.projectPath);
  };

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingSessionTitle, setEditingSessionTitle] = useState('');
  const [sessionContextMenu, setSessionContextMenu] = useState<{
    x: number;
    y: number;
    session: AgentSessionItem;
  } | null>(null);
  const [projectContextMenu, setProjectContextMenu] = useState<{
    x: number;
    y: number;
    group: { projectPath: string; projectName: string; isCurrent: boolean };
  } | null>(null);
  const projectContextMenuElRef = useRef<HTMLDivElement>(null);
  const sessionContextMenuElRef = useRef<HTMLDivElement>(null);
  const sessionTabContextMenuElRef = useRef<HTMLDivElement>(null);
  const [selectedProjectKeys, setSelectedProjectKeys] = useState<Set<string>>(new Set());
  const [sessionToDelete, setSessionToDelete] = useState<AgentSessionItem | null>(null);
  const [projectsToDelete, setProjectsToDelete] = useState<{ projectPath: string; projectName: string }[] | null>(null);

  const clampMenuToViewport = (el: HTMLDivElement | null, rawX: number, rawY: number) => {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const x = Math.max(pad, Math.min(rawX, window.innerWidth - rect.width - pad));
    let y = rawY;
    if (y + rect.height > window.innerHeight - pad) {
      y = rawY - rect.height >= pad
        ? rawY - rect.height
        : Math.max(pad, window.innerHeight - rect.height - pad);
    }
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.visibility = 'visible';
  };

  useLayoutEffect(() => {
    if (projectContextMenu) {
      clampMenuToViewport(projectContextMenuElRef.current, projectContextMenu.x, projectContextMenu.y);
    }
  }, [projectContextMenu]);

  useLayoutEffect(() => {
    if (sessionContextMenu) {
      clampMenuToViewport(sessionContextMenuElRef.current, sessionContextMenu.x, sessionContextMenu.y);
    }
  }, [sessionContextMenu]);

  useLayoutEffect(() => {
    if (sessionTabContextMenu) {
      clampMenuToViewport(sessionTabContextMenuElRef.current, sessionTabContextMenu.x, sessionTabContextMenu.y);
    }
  }, [sessionTabContextMenu]);

  // Clear multi-selected Session project folders when left-clicking outside them
  useEffect(() => {
    if (selectedProjectKeys.size === 0) return;
    const handleOutside = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-session-project-item="true"]') ||
        target.closest('[data-project-context-menu="true"]')
      ) {
        return;
      }
      setSelectedProjectKeys(new Set());
    };
    window.addEventListener('mousedown', handleOutside, true);
    return () => window.removeEventListener('mousedown', handleOutside, true);
  }, [selectedProjectKeys.size]);

  const handleConfirmDeleteProjects = (groups: { projectPath: string; projectName: string }[]) => {
    if (!groups.length) return;
    setDeletedProjects((prev) => {
      const next = [...prev];
      for (const g of groups) {
        const key = g.projectPath || g.projectName;
        if (key && !next.includes(key)) next.push(key);
        if (g.projectName && !next.includes(g.projectName)) next.push(g.projectName);
      }
      localStorage.setItem('aura:deletedProjects', JSON.stringify(next));
      return next;
    });
    const normKeys = new Set(groups.map((g) => normalizePath(g.projectPath || g.projectName)).filter(Boolean));
    if (normKeys.size > 0) {
      setLoadedProjects((prev) => {
        const next = prev.filter((p) => !normKeys.has(normalizePath(p)));
        if (next.length !== prev.length) {
          localStorage.setItem('aura:loadedSessionProjects', JSON.stringify(next));
        }
        return next;
      });
    }
    setSelectedProjectKeys(new Set());
  };

  useEffect(() => {
    if (!projectsToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setProjectsToDelete(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const list = projectsToDelete;
        setProjectsToDelete(null);
        handleConfirmDeleteProjects(list);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [projectsToDelete]);

  useEffect(() => {
    if (!sessionToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSessionToDelete(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const s = sessionToDelete;
        setSessionToDelete(null);
        if (onDeleteSession) {
          onDeleteSession(s.id);
        } else {
          onCloseSession?.(s.id);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sessionToDelete, onDeleteSession, onCloseSession]);

  const handleSaveRenameSession = (id: string) => {
    const trimmed = editingSessionTitle.trim();
    if (trimmed && onRenameSession) {
      onRenameSession(id, trimmed);
    }
    setEditingSessionId(null);
  };

  const renderSessionAgentIcon = (name: string, command: string = '', agentId: string = '', sessionId: string = '') => {
    const lower = (name + ' ' + command + ' ' + agentId).toLowerCase();
    if (lower.includes('agy') && sessionId && (trackedAcpIds.has(sessionId) || getAcpConversations('agy').has(sessionId))) {
      // Session created via agy acp — cyan ACP flame marker (rust file or localStorage, whichever hit)
      return <AntigravityAcpIcon size={14} className="shrink-0" />;
    }
    if (lower.includes('opencode') && sessionId && (trackedAcpIds.has(sessionId) || getAcpConversations('opencode').has(sessionId))) {
      return <OpenCodeIcon size={14} className="text-[#4ea8de] shrink-0" />;
    }
    if (lower.includes('claude')) {
      return <ClaudeIcon size={14} className="text-[#D97757] shrink-0" />;
    }
    if (lower.includes('codex')) {
      return <CodexIcon size={14} className="text-[#10a37f] shrink-0" />;
    }
    if (lower.includes('antigravity') || lower.includes('agy')) {
      return <AntigravityIcon size={14} className="shrink-0" />;
    }
    if (lower.includes('opencode')) {
      return <OpenCodeIcon size={14} className="text-[#6b8fff] shrink-0" />;
    }
    return <Bot size={14} className="text-[#007acc] shrink-0" />;
  };

  const [inlineCreateParent, setInlineCreateParent] = useState<{
    dirPath: string;
    level: number;
  } | null>(null);
  const [inlineInputVal, setInlineInputVal] = useState('');
  const inlineInputRef = useRef<HTMLInputElement>(null);

  const [actionModal, setActionModal] = useState<{
    type: 'delete' | 'move';
    title: string;
    defaultValue?: string;
    targetPath?: string;
    sourcePath?: string;
    destinationPath?: string;
    sourceParent?: string;
    targetDirPath?: string;
    warningMessage?: string;
  } | null>(null);

  const [inlineRenameItem, setInlineRenameItem] = useState<{
    path: string;
    name: string;
  } | null>(null);
  const [inlineRenameVal, setInlineRenameVal] = useState('');
  const inlineRenameInputRef = useRef<HTMLInputElement>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: FileItem;
  } | null>(null);
  const [dirAgentMenu, setDirAgentMenu] = useState<{
    x: number;
    y: number;
    dirPath: string;
  } | null>(null);
  const [existingSessionPrompt, setExistingSessionPrompt] = useState<{
    dirPath: string;
    agent: DetectedAgent;
    mode?: 'native' | 'acp';
    sessions: AgentSessionItem[];
  } | null>(null);

  const findMatchingDirSessions = useCallback(
    (dirPath: string, agent: DetectedAgent): AgentSessionItem[] => {
      const targetDir = dirPath.replace(/\/+$/, '');
      const aId = (agent.id || '').toLowerCase();
      const aCmd = (agent.command || '').toLowerCase();
      const isAgy = aId === 'agy' || aId === 'antigravity' || aCmd === 'agy';
      const isOpenCode = aId === 'opencode' || aCmd === 'opencode';
      const isClaude = aId === 'claude' || aCmd === 'claude';
      const isCodex = aId === 'codex' || aCmd === 'codex';
      const isGemini = aId === 'gemini' || aCmd === 'gemini';

      return agentSessions
        .filter((s) => {
          const sDir = (s.projectPath || '').replace(/\/+$/, '');
          if (!sDir || sDir !== targetDir) return false;
          const sId = (s.agentId || '').toLowerCase();
          const sCmd = (s.agentCommand || '').toLowerCase();
          const sName = (s.agentName || '').toLowerCase();
          if (isAgy) {
            return (
              sId === 'antigravity' ||
              sId === 'agy' ||
              sCmd.includes('agy') ||
              sName.includes('antigravity') ||
              sName.includes('agy')
            );
          }
          if (isOpenCode) {
            return sId === 'opencode' || sCmd.includes('opencode') || sName.includes('opencode');
          }
          if (isClaude) {
            return sId === 'claude' || sCmd.includes('claude') || sName.includes('claude');
          }
          if (isCodex) {
            return sId === 'codex' || sCmd.includes('codex') || sName.includes('codex');
          }
          if (isGemini) {
            return sId === 'gemini' || sCmd.includes('gemini') || sName.includes('gemini');
          }
          return (
            (aId && sId === aId) ||
            (aCmd && (sCmd === aCmd || sCmd.startsWith(`${aCmd} `)))
          );
        })
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    },
    [agentSessions]
  );
  const contextMenuElRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!contextMenu) return;
    const el = contextMenuElRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const x = Math.max(pad, Math.min(contextMenu.x, window.innerWidth - rect.width - pad));
    let y = contextMenu.y;
    if (y + rect.height > window.innerHeight - pad) {
      // Flip upward if there is room above the cursor, otherwise clamp to bottom edge
      y = contextMenu.y - rect.height >= pad
        ? contextMenu.y - rect.height
        : Math.max(pad, window.innerHeight - rect.height - pad);
    }
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.visibility = 'visible';
  }, [contextMenu]);

  const [openWithModalItem, setOpenWithModalItem] = useState<FileItem | null>(null);

  // ---------- Explorer context snapshot (feeds `when` clauses & the Command Palette) ----------
  const contextMenuRef = useRef<{ x: number; y: number; item: FileItem } | null>(null);
  contextMenuRef.current = contextMenu;

  const explorerSnapshot = useMemo<ContextSnapshot>(() => {
    const target = contextMenu?.item ?? selectedItem;
    // Collect selected non-directory files from the entire tree (not just currently
    // expanded folders) so collapsing a folder after selecting a file keeps it diff-able.
    const selectedFiles: FileItem[] = [];
    const collectSelected = (items: FileItem[]) => {
      for (const it of items) {
        if (!it.isDirectory && selectedPaths.has(it.path)) {
          selectedFiles.push(it);
        }
        if (it.children?.length) {
          collectSelected(it.children);
        }
      }
    };
    collectSelected(treeFiles);
    return {
      explorerResourceIsFile: Boolean(target) && !target!.isDirectory,
      explorerResourceIsFolder: Boolean(target) && !!target!.isDirectory,
      resourceLangId: target ? langIdFromName(target.name) : '',
      resourceExtname: target ? `.${(target.name.split('.').pop() || '').toLowerCase()}` : '',
      selectedFiles: selectedFiles.length,
      canCompareSelected: selectedFiles.length >= 2,
      hasSelectedForCompare,
      inDiffEditor: false,
      activeEditorIsDiff: false,
      activeTabIsExtension: false,
      targetFile: target ?? undefined,
      selectedFileList: selectedFiles.length > 0 ? selectedFiles : undefined,
    };
  }, [contextMenu, selectedItem, selectedPaths, treeFiles, hasSelectedForCompare]);

  // Report the explorer snapshot upward (used by the Command Palette `when` evaluation)
  useEffect(() => {
    onContextChange?.(explorerSnapshot);
  }, [explorerSnapshot, onContextChange]);

  // Register the built-in "Open With..." command handler (targets the right-clicked file)
  useEffect(() => {
    if (!registry) return;
    registry.registerHandler('aura.openWith', () => {
      const item = contextMenuRef.current?.item ?? explorerSnapshot.targetFile;
      if (item) setOpenWithModalItem(item);
    });
  }, [registry, explorerSnapshot]);

  const [pluginSearchQuery, setPluginSearchQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<PluginManifest[]>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [openSettingsPluginId, setOpenSettingsPluginId] = useState<string | null>(null);
  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [commitFilesMap, setCommitFilesMap] = useState<Record<string, { path: string; status: string }[]>>({});
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [gitViewSection, setGitViewSection] = useState<'changes' | 'history'>('history');
  const [gitStatusData, setGitStatusData] = useState<{ totalChanged: number; files: FileItem[] }>({
    totalChanged: 0,
    files: [],
  });

  useEffect(() => {
    let isMounted = true;
    const updateStatus = async () => {
      if (!workspaceDir) return;
      const status = await fetchGitStatus(workspaceDir);
      if (isMounted) {
        setGitStatusData(status);
      }
    };

    updateStatus();
    const interval = setInterval(updateStatus, 1500);

    const onFocus = () => updateStatus();
    window.addEventListener('focus', onFocus);

    return () => {
      isMounted = false;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [workspaceDir, activeView]);

  useEffect(() => {
    if (!selectedCommitHash) return;
    if (!commitFilesMap[selectedCommitHash]) {
      fetchCommitChangedFiles(selectedCommitHash, workspaceDir).then((files) => {
        setCommitFilesMap((prev) => ({ ...prev, [selectedCommitHash]: files }));
      });
    }
  }, [selectedCommitHash, workspaceDir]);

  // ---------- Unified directory tree helpers (方案B) ----------
  // Keep subtree children for directories that survive root refresh; fresh directories get no children yet
  const carryChildren = useCallback((prevTree: FileItem[], newItems: FileItem[]): FileItem[] => {
    return newItems.map((item) => {
      if (!item.isDirectory) return item;
      const prev = findNodeInTree(prevTree, item.path);
      return prev?.children ? { ...item, children: prev.children } : item;
    });
  }, []);

  // Merge a fetched directory listing into the existing tree at `path` (keeps unrelated subtrees & nested children untouched)
  const setChildrenInTree = useCallback((items: FileItem[], path: string, children: FileItem[]): FileItem[] => {
    return items.map((it) => {
      if (!it.isDirectory) return it;
      if (it.path === path) return { ...it, children: carryChildren(it.children || [], children) };
      if (it.children) return { ...it, children: setChildrenInTree(it.children, path, children) };
      return it;
    });
  }, [carryChildren]);

  const findNodeInTree = (items: FileItem[], path: string): FileItem | undefined => {
    for (const it of items) {
      if (it.path === path) return it;
      if (it.children) {
        const found = findNodeInTree(it.children, path);
        if (found) return found;
      }
    }
    return undefined;
  };

  // Ensure window-local selected project directory is also watched by the Rust FS watcher
  useEffect(() => {
    if (sidebarProjectDir) {
      void watchWorkspaceFS(sidebarProjectDir);
    }
  }, [sidebarProjectDir]);

  // Refetch the root listing plus ALL currently-open folders in parallel, then merge shallow-to-deep
  const refreshTree = useCallback(async () => {
    const dir = sidebarProjectDir || workspaceDir;
    if (!dir) return;
    const openList = Object.entries(openFoldersRef.current)
      .filter(([, open]) => open)
      .map(([p]) => p)
      .sort((a, b) => a.split('/').length - b.split('/').length);

    const [rootItems, openResults] = await Promise.all([
      fetchDirectory(dir).catch(() => null),
      Promise.all(
        openList.map(async (p) => {
          try {
            const children = await fetchDirectory(p);
            return { path: p, children, missing: false };
          } catch {
            return { path: p, children: null, missing: true };
          }
        })
      ),
    ]);

    const missingPaths = openResults.filter((r) => r.missing).map((r) => r.path);
    if (missingPaths.length > 0) {
      setOpenFolders((prev) => {
        const next = { ...prev };
        for (const p of missingPaths) delete next[p];
        return next;
      });
    }

    setTreeFiles((prev) => {
      let merged = rootItems ? carryChildren(prev, rootItems) : prev;
      for (const r of openResults) {
        if (!r.missing && r.children) {
          merged = setChildrenInTree(merged, r.path, r.children);
        }
      }
      return merged;
    });
  }, [workspaceDir, sidebarProjectDir, carryChildren, setChildrenInTree]);

  // Refetch a single folder (used when expanding one already-loaded directory)
  const reloadFolder = useCallback(async (folderPath: string) => {
    const children = await fetchDirectory(folderPath);
    setTreeFiles((prev) => setChildrenInTree(prev, folderPath, children));
  }, [setChildrenInTree]);

  useEffect(() => {
    setOpenFolders({});
    setTreeFiles([]);
    setSelectedItem(null);
    setSelectedPaths(new Set());
    setSidebarProjectDir(null);
  }, [workspaceDir]);

  // Clear multi-file selection when left-clicking anywhere outside file tree items and the explorer context menu
  useEffect(() => {
    if (selectedPaths.size <= 1) return;
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-file-tree-item="true"]') ||
        target.closest('[data-explorer-context-menu="true"]')
      ) {
        return;
      }
      setSelectedPaths(new Set());
      setSelectedItem(null);
    };
    window.addEventListener('mousedown', handleOutsideMouseDown, true);
    return () => window.removeEventListener('mousedown', handleOutsideMouseDown, true);
  }, [selectedPaths.size]);

  useEffect(() => {
    // 窗口内已选择项目时，树由项目点击加载，跳过 App 全局 files 同步（避免覆盖窗口内选择）
    if (sidebarProjectDir) return;
    // Reconcile root listing from prop into the unified tree; preserve children of still-open folders
    setTreeFiles((prev) => carryChildren(prev, files || []));
  }, [files, sidebarProjectDir, carryChildren]);

  useEffect(() => {
    const handleCloseSettingsMenu = () => {
      setOpenSettingsPluginId(null);
      setSessionContextMenu(null);
      setProjectContextMenu(null);
      setSessionTabContextMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setSessionContextMenu(null);
        setProjectContextMenu(null);
        setSessionTabContextMenu(null);
        setActionModal(null);
        setOpenWithModalItem(null);
        setDirAgentMenu(null);
        setExistingSessionPrompt(null);
        setInlineRenameItem(null);
        setInlineCreateParent(null);
        setSelectedItem(null);
        setSelectedPaths(new Set());
      }
    };

    window.addEventListener('click', handleCloseSettingsMenu);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('click', handleCloseSettingsMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!pluginSearchQuery.trim()) {
      setOnlineResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingOnline(true);
      const res = await searchOpenVsxMarketplace(pluginSearchQuery);
      setOnlineResults(res);
      setIsSearchingOnline(false);
    }, 350);

    return () => clearTimeout(timer);
  }, [pluginSearchQuery]);

  const toggleFolder = async (folderPath: string) => {
    const nextOpen = !openFolders[folderPath];
    setOpenFolders((prev) => ({ ...prev, [folderPath]: nextOpen }));
    if (nextOpen) {
      // Always re-read from disk when expanding (方案B: single source of truth)
      await reloadFolder(folderPath);
    }
  };

  const copyPath = (path: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(path);
    setCopiedPath(path);
    setTimeout(() => setCopiedPath(null), 1200);
  };

  const getVisibleItems = (): FileItem[] => {
    const result: FileItem[] = [];
    const traverse = (items: FileItem[]) => {
      for (const item of items) {
        result.push(item);
        if (item.isDirectory && openFolders[item.path] && item.children) {
          traverse(item.children);
        }
      }
    };
    traverse(treeFiles);
    return result;
  };

  const handleActionCreate = (asFolder = false) => {
    let targetDir = workspaceDir;
    let targetLevel = 0;

    if (selectedItem) {
      if (selectedItem.isDirectory) {
        targetDir = selectedItem.path;
        if (!openFolders[selectedItem.path]) {
          toggleFolder(selectedItem.path);
        }
      } else {
        targetDir = selectedItem.path.split('/').slice(0, -1).join('/');
      }
    }

    setInlineCreateParent({ dirPath: targetDir, level: targetLevel });
    setInlineInputVal(asFolder ? '/' : '');
  };

  const handleCollapseAll = () => {
    setOpenFolders({});
  };

  const handleActionOpen = () => {
    if (!selectedItem) return;
    if (selectedItem.isDirectory) {
      toggleFolder(selectedItem.path);
    } else {
      onSelectFile(selectedItem);
    }
  };

  const handleActionRename = () => {
    if (!selectedItem) return;
    setInlineRenameItem({
      path: selectedItem.path,
      name: selectedItem.name,
    });
    setInlineRenameVal(selectedItem.name);
  };

  const handleActionDelete = () => {
    if (!selectedItem) return;
    setActionModal({
      type: 'delete',
      title: `Are you sure you want to permanently delete '${selectedItem.name}'?`,
      defaultValue: selectedItem.path,
      targetPath: selectedItem.path,
    });
  };

  useEffect(() => {
    const handleFocusSidebarEvent = (e: any) => {
      const resetToFirst = e.detail?.resetToFirst;
      if (resetToFirst) {
        const visible = getVisibleItems();
        if (visible.length > 0) {
          setSelectedItem(visible[0]);
        }
      }
    };
    const handleFsChangedEvent = (e: Event) => {
      const changedPath = (e as CustomEvent<{ path?: string }>).detail?.path;
      const activeDir = (sidebarProjectDir || workspaceDir || '').replace(/\/+$/, '');
      const normalizedChanged = (changedPath || '').replace(/\/+$/, '');
      if (normalizedChanged && activeDir && normalizedChanged !== activeDir) {
        return;
      }
      // Single refresh path: root + all open folders, fetched in parallel and merged shallow-to-deep
      void refreshTree();
    };
    window.addEventListener('aura:focus-sidebar', handleFocusSidebarEvent);
    window.addEventListener('aura:fs-changed', handleFsChangedEvent);
    return () => {
      window.removeEventListener('aura:focus-sidebar', handleFocusSidebarEvent);
      window.removeEventListener('aura:fs-changed', handleFsChangedEvent);
    };
  }, [openFolders, refreshTree]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      const sidebarContainer = document.getElementById('sidebar-container');
      const isSidebarFocused = document.activeElement === sidebarContainer || sidebarContainer?.contains(document.activeElement);
      if (!isSidebarFocused && !contextMenu) return;
      if (inlineCreateParent || actionModal || inlineRenameItem) return;

      if (contextMenu) {
        setContextMenu(null);
      }

      const visible = getVisibleItems();
      if (visible.length === 0) return;

      const currentIdx = selectedItem ? visible.findIndex((v) => v.path === selectedItem.path) : -1;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentIdx === -1) {
          setSelectedItem(visible[0]);
        } else if (currentIdx < visible.length - 1) {
          setSelectedItem(visible[currentIdx + 1]);
        }
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentIdx > 0) {
          setSelectedItem(visible[currentIdx - 1]);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (selectedItem?.isDirectory) {
          toggleFolder(selectedItem.path);
        } else {
          handleActionRename();
        }
      } else if (e.key === 'o') {
        e.preventDefault();
        handleActionOpen();
      } else if (e.key === 'a') {
        e.preventDefault();
        handleActionCreate(false);
      } else if (e.key === 'd') {
        e.preventDefault();
        handleActionDelete();
      } else if (e.key === 'r') {
        e.preventDefault();
        handleActionRename();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [contextMenu, selectedItem, inlineCreateParent, actionModal, inlineRenameItem, openFolders, treeFiles, workspaceDir]);

  useEffect(() => {
    if (inlineCreateParent && inlineInputRef.current) {
      setTimeout(() => inlineInputRef.current?.focus(), 40);
    }
  }, [inlineCreateParent]);

  useEffect(() => {
    if (inlineRenameItem && inlineRenameInputRef.current) {
      setTimeout(() => {
        inlineRenameInputRef.current?.focus();
        inlineRenameInputRef.current?.select();
      }, 40);
    }
  }, [inlineRenameItem]);

  useEffect(() => {
    const handleCloseMenu = () => setContextMenu(null);
    window.addEventListener('click', handleCloseMenu);
    return () => window.removeEventListener('click', handleCloseMenu);
  }, []);

  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (actionModal) {
      if (confirmBtnRef.current) {
        setTimeout(() => confirmBtnRef.current?.focus(), 40);
      }

      const handleModalKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setActionModal(null);
        } else if (e.key === 'Tab' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          if (document.activeElement === confirmBtnRef.current) {
            cancelBtnRef.current?.focus();
          } else {
            confirmBtnRef.current?.focus();
          }
        }
      };

      window.addEventListener('keydown', handleModalKeyDown, true);
      return () => window.removeEventListener('keydown', handleModalKeyDown, true);
    }
  }, [actionModal]);

  const handleConfirmInlineCreate = async () => {
    if (!inlineCreateParent) return;
    const trimmed = inlineInputVal.trim();
    if (!trimmed) {
      setInlineCreateParent(null);
      return;
    }

    const isDir = trimmed.endsWith('/');
    const cleanName = isDir ? trimmed.slice(0, -1) : trimmed;
    const targetPath = `${inlineCreateParent.dirPath}/${cleanName}`;

    if (isDir) {
      setOpenFolders((prev) => ({ ...prev, [targetPath]: true }));
    }

    await createFileSystemEntry(targetPath, isDir);
    setInlineCreateParent(null);

    await refreshTree();
    onRefreshWorkspace();

    if (!isDir) {
      onSelectFile({
        name: cleanName,
        path: targetPath,
        isDirectory: false,
      });
    }
  };

  const handleConfirmInlineRename = async () => {
    if (!inlineRenameItem) return;
    const trimmed = inlineRenameVal.trim();
    if (trimmed && trimmed !== inlineRenameItem.name) {
      const parent = inlineRenameItem.path.split('/').slice(0, -1).join('/');
      const newPath = `${parent}/${trimmed}`;
      await renameFileSystemEntry(inlineRenameItem.path, newPath);
      await refreshTree();
      onRefreshWorkspace();
    }
    setInlineRenameItem(null);
  };

  const handleMoveEntry = async (sourcePath: string, targetDirPath: string) => {
    if (!sourcePath || !targetDirPath) return;
    if (sourcePath === targetDirPath) return;

    if (targetDirPath.startsWith(`${sourcePath}/`)) {
      setActionModal({
        type: 'move',
        title: '无法移动：目标位置无效',
        defaultValue: `目标位置 '${targetDirPath}' 是源文件夹的子文件夹`,
        warningMessage: '不能将一个文件夹拖入到其自身的内部或子目录中。',
      });
      return;
    }

    const sourceParent = sourcePath.split('/').slice(0, -1).join('/');
    if (sourceParent === targetDirPath) {
      return;
    }

    const itemName = sourcePath.split('/').pop();
    if (!itemName) return;
    const destinationPath = `${targetDirPath}/${itemName}`;

    const targetDirName = targetDirPath === workspaceDir ? (workspaceDir.split('/').filter(Boolean).pop() || 'workspace') : (targetDirPath.split('/').filter(Boolean).pop() || targetDirPath);

    if (disableMoveConfirm) {
      await executeMoveEntry(sourcePath, destinationPath, sourceParent, targetDirPath);
      return;
    }

    setDoNotAskAgainChecked(false);
    setActionModal({
      type: 'move',
      title: `Are you sure you want to move\n'${itemName}' into '${targetDirName}'?`,
      defaultValue: itemName,
      sourcePath,
      destinationPath,
      sourceParent,
      targetDirPath,
    });
  };

  const executeMoveEntry = async (sourcePath: string, destinationPath: string, sourceParent: string, targetDirPath: string) => {
    try {
      const ok = await renameFileSystemEntry(sourcePath, destinationPath);
      if (ok) {
        // Open the target directory so the moved item is visible
        setOpenFolders((prev) => ({ ...prev, [targetDirPath]: true }));

        // Close any open folders that were moved away with the source
        setOpenFolders((prev) => {
          const next = { ...prev };
          const sourceAbs = sourcePath;
          for (const k of Object.keys(next)) {
            if (k === sourceAbs || k.startsWith(`${sourceAbs}/`)) {
              delete next[k];
            }
          }
          return next;
        });

        await refreshTree();
        onRefreshWorkspace();
      }
    } catch (err) {
      console.error('[Move Error]', err);
    }
  };

  const handleConfirmActionModal = async () => {
    if (!actionModal) return;

    if (actionModal.type === 'delete' && actionModal.targetPath) {
      const parent = actionModal.targetPath.split('/').slice(0, -1).join('/');
      const deletedPath = actionModal.targetPath;
      await deleteFileSystemEntry(deletedPath);
      setSelectedItem(null);

      setOpenFolders((prev) => {
        const next = { ...prev };
        delete next[deletedPath];
        for (const k of Object.keys(next)) {
          if (k.startsWith(`${deletedPath}/`)) {
            delete next[k];
          }
        }
        return next;
      });

      await refreshTree();
      onRefreshWorkspace();
    } else if (actionModal.type === 'move' && actionModal.sourcePath && actionModal.destinationPath) {
      if (doNotAskAgainChecked) {
        localStorage.setItem('aura:disableMoveConfirm', 'true');
        setDisableMoveConfirm(true);
      }
      await executeMoveEntry(
        actionModal.sourcePath,
        actionModal.destinationPath,
        actionModal.sourceParent || '',
        actionModal.targetDirPath || ''
      );
    }

    setActionModal(null);
  };

  const currentDirName = workspaceDir ? workspaceDir.split('/').filter(Boolean).pop() || 'workspace' : 'workspace';

  const changedCount = gitStatusData.totalChanged > 0
    ? gitStatusData.totalChanged
    : treeFiles.filter((f) => f.gitStatus && f.gitStatus !== 'IGNORED').length;

  const renderFileTree = (items: FileItem[], level = 0, parentDirPath = workspaceDir) => {
    return (
      <div>
        {items.map((item) => {
          const isDir = item.isDirectory;
          const isOpen = openFolders[item.path];
          const isSelected = selectedPaths.has(item.path) || selectedItem?.path === item.path;
          const isRenaming = inlineRenameItem?.path === item.path;
          const isDragOver = dragOverPath === item.path;
          const isDirtyItem = Boolean(
            dirtyPaths &&
              dirtyPaths.size > 0 &&
              (dirtyPaths.has(item.path) ||
                (isDir && Array.from(dirtyPaths).some((dp) => dp.startsWith(`${item.path}/`))))
          );
          const effectiveGitStatus = isDirtyItem ? 'M' : item.gitStatus;

          return (
            <div key={item.path}>
              <div
                draggable={!isRenaming}
                data-aura-path={item.path}
                data-file-tree-item="true"
                onDragStart={(e) => {
                  (window as any).__AURA_DRAGGED_PATH__ = item.path;
                  e.dataTransfer.setData('text/plain', item.path);
                  e.dataTransfer.setData('application/aura-path', item.path);
                  e.dataTransfer.effectAllowed = 'copyMove';
                }}
                onDragEnd={() => {
                  setTimeout(() => {
                    (window as any).__AURA_DRAGGED_PATH__ = null;
                  }, 300);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  if (isDir) {
                    if (dragOverPath !== item.path) {
                      setDragOverPath(item.path);
                    }
                  } else {
                    const parentOfFile = item.path.split('/').slice(0, -1).join('/') || workspaceDir;
                    if (dragOverPath !== parentOfFile) {
                      setDragOverPath(parentOfFile);
                    }
                  }
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const related = e.relatedTarget as HTMLElement;
                  if (!related || !e.currentTarget.contains(related)) {
                    if (dragOverPath === item.path) {
                      setDragOverPath(null);
                    }
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverPath(null);
                  const sourcePath =
                    (window as any).__AURA_DRAGGED_PATH__ ||
                    e.dataTransfer.getData('application/aura-path') ||
                    e.dataTransfer.getData('text/plain');
                  if (sourcePath) {
                    const targetDir = isDir
                      ? item.path
                      : (item.path.split('/').slice(0, -1).join('/') || workspaceDir);
                    handleMoveEntry(sourcePath, targetDir);
                  }
                }}
                onClick={(e) => {
                  const isCmdOrCtrl = e.metaKey || e.ctrlKey;
                  const isShift = e.shiftKey;

                  if (isCmdOrCtrl) {
                    setSelectedPaths((prev) => {
                      const next = new Set(prev);
                      if (next.has(item.path)) {
                        next.delete(item.path);
                      } else {
                        next.add(item.path);
                      }
                      return next;
                    });
                    setSelectedItem(item);
                  } else if (isShift && selectedItem) {
                    const visible = getVisibleItems();
                    const fromIdx = visible.findIndex((v) => v.path === selectedItem.path);
                    const toIdx = visible.findIndex((v) => v.path === item.path);
                    if (fromIdx !== -1 && toIdx !== -1) {
                      const start = Math.min(fromIdx, toIdx);
                      const end = Math.max(fromIdx, toIdx);
                      const range = visible.slice(start, end + 1).map((v) => v.path);
                      setSelectedPaths(new Set(range));
                    } else {
                      setSelectedPaths(new Set([item.path]));
                      setSelectedItem(item);
                    }
                  } else {
                    setSelectedPaths(new Set([item.path]));
                    setSelectedItem(item);
                    if (isDir) {
                      toggleFolder(item.path);
                    } else {
                      onSelectFile(item);
                    }
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!selectedPaths.has(item.path)) {
                    setSelectedPaths(new Set([item.path]));
                    setSelectedItem(item);
                  }
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    item,
                  });
                }}
                style={{
                  paddingLeft: `${level * 16 + 10}px`,
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  backgroundColor: isDragOver
                    ? 'rgba(0, 122, 204, 0.22)'
                    : isSelected
                    ? 'rgba(0, 122, 204, 0.28)'
                    : undefined,
                  borderColor: isSelected
                    ? 'rgba(0, 122, 204, 0.65)'
                    : 'transparent',
                  fontSize: `${fontSize}px`,
                }}
                className={`file-tree-row flex items-center gap-2 px-2.5 py-1 cursor-pointer group rounded-md border transition-all ${
                  isDragOver
                    ? 'font-semibold shadow-xs'
                    : isSelected
                    ? 'is-selected font-medium shadow-xs'
                    : 'text-[var(--aura-sidebar-fg)]'
                }`}
              >
                {isDir ? (
                  <span className="w-4 flex items-center justify-center text-[#aaaaaa] group-hover:text-white pointer-events-none select-none">
                    {isOpen ? <ChevronDown size={15} strokeWidth={2.4} /> : <ChevronRight size={15} strokeWidth={2.4} />}
                  </span>
                ) : (
                  <span className="w-4 flex items-center justify-center pointer-events-none select-none">
                    <FileIcon fileName={item.name} isDirectory={false} className="w-3.5 h-3.5 flex-shrink-0" />
                  </span>
                )}

                {isRenaming ? (
                  <input
                    ref={inlineRenameInputRef}
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="off"
                    value={inlineRenameVal}
                    onChange={(e) => setInlineRenameVal(e.target.value)}
                    onBlur={handleConfirmInlineRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleConfirmInlineRename();
                      if (e.key === 'Escape') setInlineRenameItem(null);
                    }}
                    style={{
                      backgroundColor: 'var(--aura-input-bg, #1e1e1e)',
                      color: 'var(--aura-text, #ffffff)',
                      borderColor: '#007acc',
                      fontSize: `${fontSize}px`,
                    }}
                    className="flex-1 border rounded px-1.5 py-0.5 outline-none font-mono shadow-xs"
                  />
                ) : (
                  <span
                    style={{
                      pointerEvents: 'none',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      color: effectiveGitStatus === 'IGNORED'
                        ? '#888888'
                        : effectiveGitStatus === 'M'
                        ? '#cca700'
                        : effectiveGitStatus === 'U' || effectiveGitStatus === 'A'
                        ? '#4d8721'
                        : effectiveGitStatus === 'D'
                        ? '#ef4444'
                        : undefined,
                      opacity: effectiveGitStatus === 'IGNORED' ? 0.65 : undefined,
                      fontSize: `${fontSize}px`,
                    }}
                    className="flex-1 truncate font-sans tracking-normal"
                  >
                    {item.name}
                  </span>
                )}

                {effectiveGitStatus && effectiveGitStatus !== 'IGNORED' && (
                  <span className="flex items-center gap-1 select-none flex-shrink-0 pr-1">
                    {isDir ? (
                      <span
                        style={{
                          backgroundColor:
                            effectiveGitStatus === 'M'
                              ? '#cca700'
                              : effectiveGitStatus === 'U' || effectiveGitStatus === 'A'
                              ? '#73a84e'
                              : '#ef4444',
                        }}
                        className="w-2 h-2 rounded-full inline-block shadow-2xs"
                        title={
                          effectiveGitStatus === 'M'
                            ? '子文件有修改 (Modified)'
                            : effectiveGitStatus === 'U' || effectiveGitStatus === 'A'
                            ? '子文件有新增 (Untracked/Added)'
                            : '子文件有删除 (Deleted)'
                        }
                      />
                    ) : (
                      <span
                        style={{
                          color:
                            effectiveGitStatus === 'M'
                              ? '#cca700'
                              : effectiveGitStatus === 'U' || effectiveGitStatus === 'A'
                              ? '#4d8721'
                              : '#ef4444',
                        }}
                        className="text-[11px] font-mono font-bold"
                      >
                        {effectiveGitStatus}
                      </span>
                    )}
                  </span>
                )}
              </div>

              {isDir && isOpen && (
                <div>
                  {inlineCreateParent?.dirPath === item.path && (
                    <div
                      className="flex items-center gap-2 py-1 pr-3 my-0.5"
                      style={{ paddingLeft: `${(level + 1) * 16 + 10}px` }}
                    >
                      <FileCode size={15} className="text-[#007acc] flex-shrink-0" />
                      <input
                        ref={inlineInputRef}
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        autoComplete="off"
                        value={inlineInputVal}
                        onChange={(e) => setInlineInputVal(e.target.value)}
                        onBlur={handleConfirmInlineCreate}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleConfirmInlineCreate();
                          if (e.key === 'Escape') setInlineCreateParent(null);
                        }}
                        style={{
                          backgroundColor: 'var(--aura-input-bg, #1e1e1e)',
                          color: 'var(--aura-text, #ffffff)',
                          borderColor: '#007acc',
                        }}
                        className="flex-1 border-2 rounded-md px-2 py-0.5 text-xs outline-none shadow-md font-mono"
                      />
                    </div>
                  )}

                  {item.children
                    ? renderFileTree(item.children, level + 1, item.path)
                    : null}
                </div>
              )}
            </div>
          );
        })}

        {level === 0 && inlineCreateParent?.dirPath === workspaceDir && (
          <div
            className="flex items-center gap-2 py-1 pr-3 my-0.5"
            style={{ paddingLeft: '10px' }}
          >
            <FileCode size={15} className="text-[#007acc] flex-shrink-0" />
            <input
              ref={inlineInputRef}
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              value={inlineInputVal}
              onChange={(e) => setInlineInputVal(e.target.value)}
              onBlur={handleConfirmInlineCreate}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmInlineCreate();
                if (e.key === 'Escape') setInlineCreateParent(null);
              }}
              style={{
                backgroundColor: 'var(--aura-input-bg, #1e1e1e)',
                color: 'var(--aura-text, #ffffff)',
                borderColor: '#007acc',
              }}
              className="flex-1 border-2 rounded-md px-2 py-0.5 text-xs outline-none shadow-md font-mono"
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      tabIndex={0}
      id="sidebar-container"
      onContextMenu={(e) => {
        e.preventDefault();
      }}
      style={{
        backgroundColor: 'var(--aura-sidebar-bg)',
        color: 'var(--aura-text)',
        borderColor: 'var(--aura-border)',
        fontSize: `${fontSize}px`,
        fontFamily: fontFamily ? `${fontFamily}, -apple-system, BlinkMacSystemFont, sans-serif` : undefined,
      }}
      className="flex flex-col h-full w-full border-r overflow-hidden focus:outline-none"
    >
      {/* Window 1 Top Switcher: Equal-width Session / Dir tabs */}
      <div
        style={{
          backgroundColor: 'var(--aura-sidebar-toolbar-bg, var(--aura-sidebar-bg))',
          borderColor: 'var(--aura-border)',
        }}
        className="flex items-center px-2 py-1.5 border-b select-none flex-shrink-0"
      >
        <div
          style={{
            backgroundColor: 'var(--aura-input-bg, rgba(125, 125, 125, 0.1))',
            borderColor: 'var(--aura-border)',
          }}
          className="grid grid-cols-2 flex-1 min-w-0 p-0.5 rounded-md border gap-0.5"
        >
          <button
            type="button"
            onClick={() => onChangeSidebarTab?.('session')}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSessionTabContextMenu({ x: e.clientX, y: e.clientY });
            }}
            style={
              activeView === 'files' && sidebarTab === 'session'
                ? {
                    backgroundColor: 'var(--aura-card-bg, var(--aura-sidebar-bg))',
                    color: 'var(--aura-accent, #007acc)',
                    fontSize: `${Math.max(11, fontSize - 2)}px`,
                  }
                : { fontSize: `${Math.max(11, fontSize - 2)}px` }
            }
            className={`flex items-center justify-center gap-1 py-1 px-2 rounded-[4px] transition-all cursor-pointer truncate ${
              activeView === 'files' && sidebarTab === 'session'
                ? 'shadow-2xs font-semibold'
                : 'text-[var(--aura-text-muted)] hover:text-[var(--aura-text)]'
            }`}
            title="切换到 Session 会话列表"
          >
            <span>Session</span>
            {agentSessions.length > 0 && (
              <span className="text-[10px] font-mono px-1 rounded-full bg-black/10 dark:bg-white/10 text-current opacity-80">
                {agentSessions.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeView === 'files' && sidebarTab === 'dir') {
                onChangeWorkspaceDir?.();
              } else {
                onChangeSidebarTab?.('dir');
              }
            }}
            style={
              activeView === 'files' && sidebarTab === 'dir'
                ? {
                    backgroundColor: 'var(--aura-card-bg, var(--aura-sidebar-bg))',
                    color: 'var(--aura-accent, #007acc)',
                    fontSize: `${Math.max(11, fontSize - 2)}px`,
                  }
                : { fontSize: `${Math.max(11, fontSize - 2)}px` }
            }
            className={`flex items-center justify-center py-1 px-2 rounded-[4px] transition-all cursor-pointer truncate ${
              activeView === 'files' && sidebarTab === 'dir'
                ? 'shadow-2xs font-semibold'
                : 'text-[var(--aura-text-muted)] hover:text-[var(--aura-text)]'
            }`}
            title={
              activeView === 'files' && sidebarTab === 'dir'
                ? '点击切换工作区目录 (Switch Workspace Directory)'
                : '切换到 Dir 文件目录'
            }
          >
            <span>Dir</span>
          </button>
        </div>
      </div>

      {/* 1. SESSIONS Tab View (Full Height) */}
      {activeView === 'files' && sidebarTab === 'session' && (
        <div
          style={{ borderColor: 'var(--aura-border)' }}
          className="flex flex-col flex-1 min-h-0 overflow-hidden select-none"
        >
          <div
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSessionTabContextMenu({ x: e.clientX, y: e.clientY });
            }}
            className="flex-1 overflow-y-auto py-1 px-1.5 space-y-1 no-scrollbar"
          >
            {projectGroups.map((group, idx) => {
              const isProjCollapsed = !expandedProjects[group.projectPath];
              const pKey = group.projectPath || group.projectName;
              const isProjSelected = selectedProjectKeys.has(pKey);
              const isFav = favoriteProjects.includes(pKey) || favoriteProjects.includes(group.projectName);
              const prevGroup = idx > 0 ? projectGroups[idx - 1] : null;
              const prevIsFav = prevGroup
                ? favoriteProjects.includes(prevGroup.projectPath || prevGroup.projectName) ||
                  favoriteProjects.includes(prevGroup.projectName)
                : false;
              const showDivider = idx > 0 && prevIsFav && !isFav;

              return (
                <React.Fragment key={pKey}>
                  {showDivider && (
                    <div className="my-1.5 border-t border-[var(--aura-border)]/40 mx-2" />
                  )}
                  <div className="mb-1">
                    <div
                      data-session-project-item="true"
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey) {
                          e.preventDefault();
                          e.stopPropagation();
                          setSelectedProjectKeys((prev) => {
                            const next = new Set(prev);
                            if (next.has(pKey)) {
                              next.delete(pKey);
                            } else {
                              next.add(pKey);
                            }
                            return next;
                          });
                          return;
                        }
                        if (selectedProjectKeys.size > 0) {
                          setSelectedProjectKeys(new Set());
                        }
                        handleProjectClick(group);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!selectedProjectKeys.has(pKey)) {
                          setSelectedProjectKeys(new Set());
                        }
                        setProjectContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          group,
                        });
                      }}
                      style={{
                        fontSize: `${fontSize}px`,
                        backgroundColor: isProjSelected ? 'rgba(0, 122, 204, 0.22)' : undefined,
                      }}
                      className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer select-none transition-colors group/proj border ${
                        isProjSelected
                          ? 'border-[#007acc]/60 text-[var(--aura-text)] font-medium'
                          : group.isCurrent
                          ? 'border-transparent bg-[var(--aura-accent,#007acc)]/10 text-[var(--aura-accent,#007acc)] font-medium'
                          : 'border-transparent text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                      title={`点击展开/折叠，Cmd+点击多选，右键弹出选项: ${group.projectPath || group.projectName}`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          onClick={(e) => toggleProjectCollapse(group.projectPath, e)}
                          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 flex-shrink-0"
                        >
                          {isProjCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                        </span>
                        <FolderGit2 size={13} className={group.isCurrent ? 'text-[var(--aura-accent,#007acc)] shrink-0' : 'text-[var(--aura-text-muted)] shrink-0'} />
                        <span style={{ fontSize: `${fontSize}px` }} className="truncate font-semibold">{group.projectName}</span>
                        {group.isCurrent && (
                          <span
                            title="当前工作区 (Current Workspace)"
                            className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 shadow-[0_0_6px_rgba(16,185,129,0.5)]"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => toggleFavoriteProject(pKey, e)}
                          title={isFav ? "取消收藏 (Unfavorite)" : "收藏项目并置顶 (Favorite & Pin to top)"}
                          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          <Star
                            size={12}
                            className={
                              isFav
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-[var(--aura-text-muted)] opacity-0 group-hover/proj:opacity-100 hover:text-amber-400 transition-opacity'
                            }
                          />
                        </button>
                        <span className="text-[10px] font-mono text-[var(--aura-text-muted)] opacity-70 group-hover/proj:opacity-100">
                          ({group.sessions.length})
                        </span>
                      </div>
                    </div>

                  {!isProjCollapsed && (
                    <div className="pl-4 mt-0.5 space-y-0.5 border-l border-[var(--aura-border)]/40 ml-3">
                      {group.sessions.length === 0 ? (
                        <div
                          onClick={() => {
                            if (sidebarWidth !== undefined && sidebarWidth < 270) {
                              onSetSidebarWidth?.(270);
                            }
                            setIsAgentMenuOpen(true);
                          }}
                          className="px-2 py-1 text-[11px] text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5 rounded cursor-pointer transition-colors flex items-center justify-between"
                          title="点击选择要启动的 AI Agent"
                        >
                          <span>暂无会话 (点击启动)</span>
                          <span className="text-[10px] text-[var(--aura-accent,#007acc)] font-medium">启动 +</span>
                        </div>
                      ) : (
                        group.sessions.map((session) => (
                          editingSessionId === session.id ? (
                            <div
                              key={session.id}
                              className="flex items-center gap-1.5 px-2 py-1 rounded bg-[var(--aura-card-bg,#252526)] border border-[var(--aura-accent,#007acc)]/60 my-0.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex-shrink-0">
                                {renderSessionAgentIcon(session.agentName, session.agentCommand, session.agentId, session.id)}
                              </div>
                              <input
                                type="text"
                                autoFocus
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                autoComplete="off"
                                value={editingSessionTitle}
                                onChange={(e) => setEditingSessionTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    handleSaveRenameSession(session.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingSessionId(null);
                                  }
                                }}
                                onBlur={() => handleSaveRenameSession(session.id)}
                                style={{
                                  backgroundColor: 'var(--aura-input-bg, #1e1e1e)',
                                  borderColor: 'transparent',
                                  color: 'var(--aura-text, #ffffff)',
                                }}
                                className="flex-1 text-xs outline-none rounded px-1.5 py-0.5 font-sans"
                              />
                            </div>
                          ) : (
                            <div
                              key={session.id}
                              onClick={() => onSelectSession?.(session)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setSessionContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  session,
                                });
                              }}
                              className={`flex items-center justify-between px-2 py-1.5 rounded text-xs cursor-pointer transition-colors group ${
                                session.isActive
                                  ? 'bg-[var(--aura-accent,#007acc)]/15 text-[var(--aura-accent,#007acc)] font-medium'
                                  : 'text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5'
                              }`}
                              title="点击打开并继续聊天，右键弹出选项或双击重命名"
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <div className="flex-shrink-0">
                                  {renderSessionAgentIcon(session.agentName, session.agentCommand, session.agentId, session.id)}
                                </div>
                                <span
                                  style={{ fontSize: `${fontSize}px` }}
                                  className="truncate select-none"
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    setEditingSessionId(session.id);
                                    setEditingSessionTitle(session.title);
                                  }}
                                >
                                  {session.title}
                                </span>
                              </div>
                            </div>
                          )
                        ))
                      )}
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
            })}
          </div>
        </div>
      )}

      {/* 2. Dir / Git / Plugins Tab View (Full Height) */}
      {(activeView !== 'files' || sidebarTab === 'dir') && (
      <div
        className="flex flex-col flex-1 h-full overflow-hidden select-none"
        style={{ borderColor: 'var(--aura-border)' }}
      >
        {/* 3. Main Content based on active view */}
        <div
            style={{
              borderColor: 'transparent',
              backgroundColor: dragOverPath === workspaceDir ? 'rgba(0, 122, 204, 0.08)' : undefined,
            }}
        onDragOver={(e) => {
          if (activeView === 'files') {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const target = e.target as HTMLElement;
            if (!target.closest('.file-tree-row')) {
              if (dragOverPath !== workspaceDir) {
                setDragOverPath(workspaceDir);
              }
            }
          }
        }}
        onDragLeave={(e) => {
          const related = e.relatedTarget as HTMLElement;
          if (!related || !e.currentTarget.contains(related)) {
            if (dragOverPath === workspaceDir) {
              setDragOverPath(null);
            }
          }
        }}
        onDrop={(e) => {
          if (activeView === 'files') {
            const target = e.target as HTMLElement;
            if (!target.closest('.file-tree-row')) {
              e.preventDefault();
              setDragOverPath(null);
              const sourcePath =
                (window as any).__AURA_DRAGGED_PATH__ ||
                e.dataTransfer.getData('application/aura-path') ||
                e.dataTransfer.getData('text/plain');
              if (sourcePath && workspaceDir) {
                handleMoveEntry(sourcePath, workspaceDir);
              }
            }
          }
        }}
        className={`flex-1 py-0.5 border ${activeView === 'git' ? 'overflow-hidden flex flex-col' : 'overflow-y-auto'}`}
      >
        {activeView === 'files' && (
          <div
            onDragOver={(e) => {
              const target = e.target as HTMLElement;
              if (!target.closest('.file-tree-row')) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverPath !== workspaceDir) {
                  setDragOverPath(workspaceDir);
                }
              }
            }}
            onDrop={(e) => {
              const target = e.target as HTMLElement;
              if (!target.closest('.file-tree-row')) {
                e.preventDefault();
                setDragOverPath(null);
                const sourcePath =
                  (window as any).__AURA_DRAGGED_PATH__ ||
                  e.dataTransfer.getData('application/aura-path') ||
                  e.dataTransfer.getData('text/plain');
                if (sourcePath && workspaceDir) {
                  handleMoveEntry(sourcePath, workspaceDir);
                }
              }
            }}
            className="min-h-full pb-8"
          >
            {renderFileTree(treeFiles)}
          </div>
        )}

        {activeView === 'git' && (
          <div className="flex flex-col h-full overflow-hidden select-none">
            <div className="flex items-center border-b border-[var(--aura-border)] bg-[var(--aura-sidebar-header-bg,var(--aura-sidebar-bg))] text-xs font-semibold px-2 py-1 gap-1">
              <button
                type="button"
                onClick={() => setGitViewSection('changes')}
                style={
                  gitViewSection === 'changes'
                    ? {
                        backgroundColor: 'rgba(125, 125, 125, 0.15)',
                        color: 'var(--aura-accent, #007acc)',
                        borderColor: 'var(--aura-accent, #007acc)',
                      }
                    : undefined
                }
                className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all text-xs border ${
                  gitViewSection === 'changes'
                    ? 'font-bold shadow-2xs'
                    : 'border-transparent text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <FileDiff size={13} />
                <span>Changes</span>
                {changedCount > 0 && (
                  <span
                    style={{
                      backgroundColor: 'var(--aura-accent, #007acc)',
                      color: 'var(--aura-accent-fg, #ffffff)',
                    }}
                    className="ml-1 px-1.5 py-0.2 text-[10px] rounded-full font-mono font-bold"
                  >
                    {changedCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setGitViewSection('history')}
                style={
                  gitViewSection === 'history'
                    ? {
                        backgroundColor: 'rgba(125, 125, 125, 0.15)',
                        color: 'var(--aura-accent, #007acc)',
                        borderColor: 'var(--aura-accent, #007acc)',
                      }
                    : undefined
                }
                className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all text-xs border ${
                  gitViewSection === 'history'
                    ? 'font-bold shadow-2xs'
                    : 'border-transparent text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <History size={13} />
                <span>Graph</span>
              </button>
            </div>

            {gitViewSection === 'changes' && (
              <div className="flex-1 overflow-y-auto no-scrollbar p-2 space-y-1">
                <div className="px-2 py-1 text-[11px] font-bold text-gray-400 uppercase tracking-wider flex items-center justify-between">
                  <span>CHANGES (工作区变更)</span>
                  <span className="font-mono text-[10px] text-[#007acc]">
                    {changedCount}
                  </span>
                </div>

                {(() => {
                  const changedFiles = gitStatusData.files.length > 0
                    ? gitStatusData.files
                    : treeFiles.filter(f => f.gitStatus && f.gitStatus !== 'IGNORED');
                  if (changedFiles.length === 0) {
                    return (
                      <div className="py-12 text-center text-xs text-[var(--aura-text-muted)] flex flex-col items-center gap-2">
                        <Check size={20} className="text-emerald-500" />
                        <span>工作区整洁，暂无未提交修改</span>
                      </div>
                    );
                  }

                  return changedFiles.map((file) => (
                    <div
                      key={file.path}
                      onClick={() => onSelectFile(file)}
                      className="file-tree-row flex items-center justify-between px-2.5 py-1.5 text-xs rounded-md cursor-pointer hover:bg-[rgba(0,122,204,0.14)] text-[var(--aura-text)] group transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                        <FileIcon fileName={file.name} className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="truncate font-mono text-[12px]">{file.name}</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded font-mono ${
                          file.gitStatus === 'M'
                            ? 'text-amber-400 bg-amber-400/15'
                            : file.gitStatus === 'A'
                            ? 'text-emerald-400 bg-emerald-400/15'
                            : file.gitStatus === 'D'
                            ? 'text-rose-400 bg-rose-400/15'
                            : 'text-sky-400 bg-sky-400/15'
                        }`}
                      >
                        {file.gitStatus === 'M' ? 'Modified' : file.gitStatus === 'A' ? 'Added' : file.gitStatus === 'D' ? 'Deleted' : 'Untracked'}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            )}

            {gitViewSection === 'history' && (
              <div className="flex-1 overflow-y-auto no-scrollbar relative flex flex-col select-none divide-y-0">
                {(() => {
                  const viewModels = computeVSCodeHistoryViewModels(commits, null);

                  return viewModels.map((vm) => {
                    const commit = vm.commit;
                    const isSelected = selectedCommitHash === commit.hash;
                    const cleanRef = commit.refs?.replace(/[()]/g, '').trim();

                    const authorInitials = commit.author
                      .split(' ')
                      .map((n) => n[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase() || 'U';

                    const authorHash = commit.author.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
                    const avatarBgColors = [
                      '#0284c7',
                      '#16a34a',
                      '#d97706',
                      '#9333ea',
                      '#db2777',
                      '#0d9488',
                      '#ea580c',
                    ];
                    const avatarColor = avatarBgColors[authorHash % avatarBgColors.length];

                    const inputSwimlanes = vm.inputSwimlanes;
                    const outputSwimlanes = vm.outputSwimlanes;
                    const circleIndex = vm.circleIndex;
                    const circleColor = vm.circleColor;
                    const isMerge = (commit.parents && commit.parents.length > 1) || commit.message.toLowerCase().startsWith('merge');
                    const laneCount = Math.max(inputSwimlanes.length, outputSwimlanes.length, circleIndex + 1, 1);
                    const svgWidth = (laneCount + 1) * SWIMLANE_WIDTH;

                    let outputSwimlaneIndex = 0;
                    const svgPaths: React.ReactNode[] = [];

                    for (let index = 0; index < inputSwimlanes.length; index++) {
                      const color = inputSwimlanes[index].color;

                      if (inputSwimlanes[index].id === commit.hash) {
                        if (index !== circleIndex) {
                          const d = [
                            `M ${SWIMLANE_WIDTH * (index + 1)} 0`,
                            `A ${SWIMLANE_WIDTH} ${SWIMLANE_WIDTH} 0 0 1 ${SWIMLANE_WIDTH * index} ${SWIMLANE_WIDTH}`,
                            `H ${SWIMLANE_WIDTH * (circleIndex + 1)}`,
                          ].join(' ');
                          svgPaths.push(<path key={`in-base-${index}`} d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" />);
                        } else {
                          outputSwimlaneIndex++;
                        }
                      } else {
                        if (
                          outputSwimlaneIndex < outputSwimlanes.length &&
                          inputSwimlanes[index].id === outputSwimlanes[outputSwimlaneIndex].id
                        ) {
                          if (index === outputSwimlaneIndex) {
                            svgPaths.push(
                              <path
                                key={`v-${index}`}
                                d={`M ${SWIMLANE_WIDTH * (index + 1)} 0 V ${SWIMLANE_HEIGHT}`}
                                fill="none"
                                stroke={color}
                                strokeWidth="1.6"
                                strokeLinecap="round"
                              />
                            );
                          } else {
                            const d = [
                              `M ${SWIMLANE_WIDTH * (index + 1)} 0`,
                              `V 6`,
                              `A 5 5 0 0 1 ${SWIMLANE_WIDTH * (index + 1) - 5} ${SWIMLANE_HEIGHT / 2}`,
                              `H ${SWIMLANE_WIDTH * (outputSwimlaneIndex + 1) + 5}`,
                              `A 5 5 0 0 0 ${SWIMLANE_WIDTH * (outputSwimlaneIndex + 1)} ${SWIMLANE_HEIGHT / 2 + 5}`,
                              `V ${SWIMLANE_HEIGHT}`,
                            ].join(' ');
                            svgPaths.push(<path key={`curve-${index}-${outputSwimlaneIndex}`} d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" />);
                          }
                          outputSwimlaneIndex++;
                        }
                      }
                    }

                    for (let i = 1; i < (commit.parents || []).length; i++) {
                      const parentHash = commit.parents![i];
                      const parentOutputIndex = outputSwimlanes.findIndex((n) => n.id === parentHash);
                      if (parentOutputIndex !== -1) {
                        const parentColor = outputSwimlanes[parentOutputIndex].color;
                        const d = [
                          `M ${SWIMLANE_WIDTH * parentOutputIndex} ${SWIMLANE_HEIGHT / 2}`,
                          `A ${SWIMLANE_WIDTH} ${SWIMLANE_WIDTH} 0 0 1 ${SWIMLANE_WIDTH * (parentOutputIndex + 1)} ${SWIMLANE_HEIGHT}`,
                          `M ${SWIMLANE_WIDTH * parentOutputIndex} ${SWIMLANE_HEIGHT / 2}`,
                          `H ${SWIMLANE_WIDTH * (circleIndex + 1)}`,
                        ].join(' ');
                        svgPaths.push(<path key={`merge-${i}`} d={d} fill="none" stroke={parentColor} strokeWidth="1.6" strokeLinecap="round" />);
                      }
                    }

                    if (inputSwimlanes.some((n) => n.id === commit.hash)) {
                      svgPaths.push(
                        <path
                          key="line-to-dot"
                          d={`M ${SWIMLANE_WIDTH * (circleIndex + 1)} 0 V ${SWIMLANE_HEIGHT / 2}`}
                          fill="none"
                          stroke={circleColor}
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      );
                    }

                    if ((commit.parents || []).length > 0) {
                      svgPaths.push(
                        <path
                          key="line-from-dot"
                          d={`M ${SWIMLANE_WIDTH * (circleIndex + 1)} ${SWIMLANE_HEIGHT / 2} V ${SWIMLANE_HEIGHT}`}
                          fill="none"
                          stroke={circleColor}
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      );
                    }

                    return (
                      <div
                        key={commit.hash}
                        onClick={() => {
                          const sel = window.getSelection();
                          if (sel && sel.toString().trim().length > 0) return;
                          setSelectedCommitHash(isSelected ? null : commit.hash);
                        }}
                        style={{
                          backgroundColor: isSelected ? 'rgba(0, 122, 204, 0.14)' : 'transparent',
                        }}
                        className={`flex items-stretch px-2 cursor-pointer text-xs transition-colors group min-w-0 border-b border-[var(--aura-border)]/20 ${
                          isSelected ? 'font-medium' : 'hover:bg-[rgba(0,122,204,0.12)]'
                        }`}
                      >
                        {/* Native VS Code Per-Row SVG Swimlane Track */}
                        <div
                          style={{ width: `${svgWidth}px` }}
                          className="flex-shrink-0 relative select-none pointer-events-none self-stretch"
                        >
                          {/* Top row header height fixed to SWIMLANE_HEIGHT, with downward continuation line */}
                          <div
                            style={{ width: `${svgWidth}px`, height: `${SWIMLANE_HEIGHT}px` }}
                            className="relative"
                          >
                            <svg
                              style={{
                                width: `${svgWidth}px`,
                                height: `${SWIMLANE_HEIGHT}px`,
                              }}
                              className="overflow-visible block"
                            >
                              {svgPaths}

                              {/* Native VS Code Commit Node Dots */}
                              {vm.kind === 'HEAD' ? (
                                <g>
                                  <circle cx={SWIMLANE_WIDTH * (circleIndex + 1)} cy={SWIMLANE_HEIGHT / 2} r={6.5} fill="none" stroke={circleColor} strokeWidth={2} />
                                  <circle cx={SWIMLANE_WIDTH * (circleIndex + 1)} cy={SWIMLANE_HEIGHT / 2} r={3.2} fill={circleColor} />
                                </g>
                              ) : isMerge ? (
                                <g>
                                  <circle cx={SWIMLANE_WIDTH * (circleIndex + 1)} cy={SWIMLANE_HEIGHT / 2} r={5.2} fill="none" stroke={circleColor} strokeWidth={1.8} />
                                  <circle cx={SWIMLANE_WIDTH * (circleIndex + 1)} cy={SWIMLANE_HEIGHT / 2} r={2.5} fill={circleColor} />
                                </g>
                              ) : (
                                <circle
                                  cx={SWIMLANE_WIDTH * (circleIndex + 1)}
                                  cy={SWIMLANE_HEIGHT / 2}
                                  r={isSelected ? 4.5 : 3.5}
                                  fill={isSelected ? circleColor : 'var(--aura-sidebar-bg, #ffffff)'}
                                  stroke={circleColor}
                                  strokeWidth={2}
                                />
                              )}
                            </svg>
                          </div>

                          {/* When expanded, extend all output swimlane lines down to the bottom of the expanded row */}
                          {isSelected && outputSwimlanes.length > 0 && (
                            <div
                              style={{
                                position: 'absolute',
                                top: `${SWIMLANE_HEIGHT}px`,
                                bottom: 0,
                                left: 0,
                                width: `${svgWidth}px`,
                              }}
                            >
                              <svg className="w-full h-full block overflow-visible">
                                {outputSwimlanes.map((lane, lIdx) => (
                                  <line
                                    key={`ext-${lIdx}`}
                                    x1={SWIMLANE_WIDTH * (lIdx + 1)}
                                    y1={0}
                                    x2={SWIMLANE_WIDTH * (lIdx + 1)}
                                    y2="100%"
                                    stroke={lane.color}
                                    strokeWidth="1.6"
                                    strokeLinecap="round"
                                  />
                                ))}
                              </svg>
                            </div>
                          )}
                        </div>

                        {/* Commit Message directly aligned right behind the swimlane dot */}
                        <div className="flex-1 min-w-0 pr-1 pl-1.5 overflow-hidden flex flex-col justify-start py-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {cleanRef && (
                              <span
                                style={{
                                  backgroundColor: `${circleColor}18`,
                                  borderColor: `${circleColor}40`,
                                  color: circleColor,
                                }}
                                className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.2 rounded font-mono border flex-shrink-0 select-none"
                              >
                                <GitBranch size={9} className="flex-shrink-0" />
                                <span className="truncate max-w-[90px]">{cleanRef}</span>
                              </span>
                            )}

                            <div className={`text-[13px] text-[var(--aura-text)] font-sans leading-snug flex-1 select-text ${
                              isSelected ? 'whitespace-normal break-words font-medium' : 'truncate whitespace-nowrap'
                            }`}>
                              {commit.message}
                            </div>
                          </div>

                          {isSelected && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-2 pt-2 border-t border-[var(--aura-border)]/40 text-[11px] font-mono text-[var(--aura-text-muted)] flex flex-col gap-2 select-text cursor-text animate-in fade-in duration-100"
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 min-w-0 flex-1 mr-2">
                                  <div
                                    style={{ backgroundColor: avatarColor }}
                                    className="w-3.5 h-3.5 rounded-full text-white text-[8px] font-bold flex items-center justify-center flex-shrink-0 shadow-2xs"
                                    title={commit.author}
                                  >
                                    {authorInitials}
                                  </div>
                                  <span className="truncate whitespace-nowrap text-[11px] text-[var(--aura-text)] select-text font-sans">
                                    {commit.author}
                                  </span>
                                  {commit.author_email && <span className="select-all opacity-80">&lt;{commit.author_email}&gt;</span>}
                                </div>

                                <div className="flex items-center gap-2 flex-shrink-0 text-[10px]">
                                  <span className="opacity-80">{commit.date}</span>
                                  <span className="text-[#007acc] font-bold select-all">SHA: {commit.hash}</span>
                                </div>
                              </div>

                              <div className="pt-1.5 border-t border-[var(--aura-border)]/30 space-y-1">
                                <div className="text-[10px] uppercase font-bold text-gray-400 tracking-wider flex items-center justify-between">
                                  <span>CHANGED FILES</span>
                                  <span>{(commitFilesMap[commit.hash] || []).length} files</span>
                                </div>
                                <div className="space-y-0.5">
                                  {(commitFilesMap[commit.hash] || []).map((f) => {
                                    const isDiffActive = selectedDiffFile === `${commit.hash}:${f.path}`;
                                    return (
                                      <div
                                        key={f.path}
                                        onClick={() => {
                                          setSelectedDiffFile(`${commit.hash}:${f.path}`);
                                          onOpenDiff?.(commit.hash, f.path);
                                        }}
                                        style={{
                                          backgroundColor: isDiffActive ? 'rgba(0, 122, 204, 0.25)' : undefined,
                                        }}
                                        className={`flex items-center justify-between py-1 px-1.5 rounded hover:bg-[#007acc]/15 cursor-pointer transition-colors group/item ${
                                          isDiffActive ? 'text-[#007acc] font-semibold' : 'text-[var(--aura-text)]'
                                        }`}
                                      >
                                        <div className="flex items-center gap-1.5 truncate flex-1 min-w-0">
                                          <FileIcon fileName={f.path.split('/').pop() || f.path} className="w-3.5 h-3.5 flex-shrink-0" />
                                          <span className="truncate font-mono text-[11px]">{f.path}</span>
                                        </div>
                                        <span
                                          className={`text-[9px] font-bold px-1 rounded font-mono ${
                                            f.status === 'M'
                                              ? 'text-amber-400 bg-amber-400/15'
                                              : f.status === 'A'
                                              ? 'text-emerald-400 bg-emerald-400/15'
                                              : 'text-rose-400 bg-rose-400/15'
                                          }`}
                                        >
                                          {f.status}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        )}

        {activeView === 'plugins' && (
          <div className="flex flex-col h-full overflow-hidden select-none">
            <div className="p-2 border-b border-[#2d2d2d] relative">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={pluginSearchQuery}
                  onChange={(e) => setPluginSearchQuery(e.target.value)}
                  placeholder="Search Extensions in Marketplace"
                  className="w-full bg-[var(--aura-input-bg,#1e1e1e)] border border-[var(--aura-border,#3c3c3c)] rounded px-2.5 py-1 text-xs text-[var(--aura-text)] placeholder-[var(--aura-text-muted,#666666)] outline-none focus:border-[#007acc] pr-12 transition-colors font-sans"
                />
                <div className="absolute right-2 flex items-center gap-1 text-gray-500">
                  {pluginSearchQuery ? (
                    <button
                      onClick={() => setPluginSearchQuery('')}
                      className="hover:text-white text-xs px-0.5"
                    >
                      ×
                    </button>
                  ) : (
                    <SlidersHorizontal size={12} className="cursor-pointer hover:text-white" />
                  )}
                </div>
              </div>

              {isSearchingOnline && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1e1e1e] overflow-hidden">
                  <div className="h-full bg-[#007acc] animate-pulse w-full bg-gradient-to-r from-transparent via-[#007acc] to-transparent" />
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--aura-border)]/20 no-scrollbar">
              {(() => {
                const query = pluginSearchQuery.toLowerCase().trim();
                let list: PluginManifest[] = [];

                if (!query) {
                  list = plugins.filter((p) => p.installed !== false);
                } else {
                  const localMarketplace = plugins.filter((p) => p.installed === false);
                  const map = new Map<string, PluginManifest>();
                  localMarketplace.forEach((p) => map.set(p.id, p));
                  onlineResults.forEach((p) => {
                    if (!plugins.some((existing) => existing.id === p.id && existing.installed)) {
                      map.set(p.id, p);
                    }
                  });
                  list = Array.from(map.values());
                  list = list.filter((p) =>
                    p.name.toLowerCase().includes(query) ||
                    p.description.toLowerCase().includes(query) ||
                    p.publisher?.toLowerCase().includes(query)
                  );
                }

                if (list.length === 0 && !isSearchingOnline) {
                  return (
                    <div className="text-center py-8 text-gray-500 text-xs">
                      {!query ? '暂无已安装插件' : '未找到相关插件，试试搜索 python、rust、theme 等关键词'}
                    </div>
                  );
                }

                return list.map((plugin) => {
                  const isInstalled = plugins.some((p) => p.id === plugin.id && p.installed);
                  const isEnabled = plugins.some((p) => p.id === plugin.id && p.enabled);
                  const isSettingsOpen = openSettingsPluginId === plugin.id;
                  const Logo = PLUGIN_LOGOS[plugin.id] || (
                    plugin.icon ? (
                      <img src={plugin.icon} alt={plugin.name} className="w-full h-full object-contain" />
                    ) : (
                      <Puzzle size={18} className="text-[#007acc]" />
                    )
                  );

                  return (
                    <div
                      key={plugin.id}
                      onClick={() => onSelectExtension?.(plugin)}
                      className="plugin-row px-3 py-2.5 cursor-pointer flex items-start gap-3 text-xs transition-colors group select-none relative"
                    >
                      <div className="w-10 h-10 rounded bg-[#252526] border border-[#333333] p-1 flex items-center justify-center flex-shrink-0 overflow-hidden mt-0.5">
                        {Logo}
                      </div>

                      <div className="flex-1 min-w-0 pr-6">
                        <div className="flex items-center gap-1.5 leading-snug">
                          <span className="font-semibold text-[var(--aura-text)] truncate text-[12px] group-hover:text-[#007acc] transition-colors">
                            {plugin.name}
                          </span>
                          {plugin.id === 'shd101wyy.markdown-preview-enhanced' && (
                            <span className="text-[10px] text-[var(--aura-text-muted)] font-mono flex items-center gap-0.5 flex-shrink-0">
                              <RotateCw size={9} /> 561ms
                            </span>
                          )}
                          {plugin.id === 'vscodevim.vim' && (
                            <span className="text-[10px] text-[var(--aura-text-muted)] font-mono flex items-center gap-0.5 flex-shrink-0">
                              <RotateCw size={9} /> 54ms
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-[var(--aura-text-muted)] truncate leading-normal mt-0.5">
                          {plugin.description}
                        </p>

                        <div className="flex items-center gap-1 text-[11px] text-[var(--aura-text-muted)] truncate mt-0.5">
                          <span>{plugin.publisher || 'Community'}</span>
                          {(plugin.publisher === 'Microsoft' || plugin.publisher === 'Go Team at Google' || plugin.publisher === 'GitHub') && (
                            <CheckCircle2 size={11} className="text-[#007acc] fill-[#007acc] text-white flex-shrink-0" />
                          )}
                        </div>
                      </div>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-3 top-3 flex items-center gap-1"
                      >
                        {!isInstalled ? (
                          <button
                            onClick={() => onInstallPlugin?.(plugin)}
                            className="aura-btn-primary text-[10px] px-2.5 py-0.5 rounded-md"
                          >
                            <Download size={10} />
                            <span>Install</span>
                          </button>
                        ) : (
                          <div className="relative">
                            <button
                              onClick={() => setOpenSettingsPluginId(isSettingsOpen ? null : plugin.id)}
                              title="管理扩展 (Manage Extension)"
                              className="text-gray-400 hover:text-white p-1 rounded hover:bg-[#3c3c3c] transition-colors"
                            >
                              <Settings size={13} className={isEnabled ? '' : 'text-gray-500'} />
                            </button>

                            {isSettingsOpen && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-6 z-50 w-36 bg-[#252526] border border-[#454545] rounded-md shadow-2xl py-1 text-xs select-none text-[#cccccc]"
                              >
                                <div
                                  onClick={() => {
                                    onTogglePlugin(plugin.id);
                                    setOpenSettingsPluginId(null);
                                  }}
                                  className="px-3 py-1.5 hover:bg-[#04395e] hover:text-white cursor-pointer"
                                >
                                  {isEnabled ? 'Disable' : 'Enable'}
                                </div>
                                <div
                                  onClick={() => {
                                    onUninstallPlugin?.(plugin.id);
                                    setOpenSettingsPluginId(null);
                                  }}
                                  className="px-3 py-1.5 hover:bg-red-900/60 text-red-300 hover:text-white cursor-pointer"
                                >
                                  Uninstall
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
        </div>
      </div>
      )}

      {actionModal && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setActionModal(null);
            }
          }}
        >
          {actionModal.type === 'move' ? (
            <div
              style={{
                backgroundColor: 'var(--aura-card-bg, #ffffff)',
                borderColor: 'var(--aura-border, #d1d5db)',
                color: 'var(--aura-text, #1e293b)',
              }}
              className="w-[280px] border rounded-2xl shadow-2xl p-6 flex flex-col items-center text-center gap-4 animate-in fade-in zoom-in-95 duration-100 select-none"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#007acc] flex items-center justify-center shadow-md p-2">
                <svg viewBox="0 0 100 100" className="w-full h-full fill-white">
                  <path d="M70.5 7.5L46.8 28.2 26.7 13.5 14.5 19.8v60.4l12.2 6.3 20.1-14.7 23.7 20.7 20.5-9.8V17.3L70.5 7.5zm-5 59.8L46.8 50l18.7-17.3v34.6zM24.5 68.3V31.7L40.2 50 24.5 68.3zm61-4.7l-15-13.6 15-13.6v27.2z"/>
                </svg>
              </div>

              <div className="text-xs font-bold text-[var(--aura-text)] leading-snug px-1 whitespace-pre-line">
                {actionModal.title}
              </div>

              <div className="flex flex-col w-full gap-2 pt-1">
                {actionModal.sourcePath && actionModal.destinationPath ? (
                  <button
                    ref={confirmBtnRef}
                    type="button"
                    onClick={handleConfirmActionModal}
                    className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-[#e5e7eb] dark:bg-[#333333] text-[var(--aura-text)] hover:bg-[#d1d5db] dark:hover:bg-[#404040] active:scale-98 transition-all cursor-pointer outline-none"
                  >
                    Move
                  </button>
                ) : null}

                <button
                  ref={cancelBtnRef}
                  type="button"
                  onClick={() => setActionModal(null)}
                  className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-[#e5e7eb] dark:bg-[#333333] text-[var(--aura-text)] hover:bg-[#d1d5db] dark:hover:bg-[#404040] active:scale-98 transition-all cursor-pointer outline-none"
                >
                  Cancel
                </button>
              </div>

              {actionModal.sourcePath && actionModal.destinationPath && (
                <label className="flex items-center gap-2 text-[11px] text-[var(--aura-text-muted)] cursor-pointer mt-1">
                  <input
                    type="checkbox"
                    checked={doNotAskAgainChecked}
                    onChange={(e) => setDoNotAskAgainChecked(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-[#007acc] cursor-pointer"
                  />
                  <span>Do not ask me again</span>
                </label>
              )}
            </div>
          ) : (
            <div
              style={{
                backgroundColor: 'var(--aura-card-bg, #252526)',
                borderColor: 'var(--aura-border, #454545)',
                color: 'var(--aura-text, #eeeeee)',
              }}
              className="w-[440px] border rounded-xl shadow-2xl p-5 flex flex-col gap-3.5 animate-in fade-in zoom-in-95 duration-75"
            >
              <div className="text-sm font-semibold text-[var(--aura-text)] leading-snug">
                {actionModal.title}
              </div>

              <div className="space-y-1.5">
                <p
                  style={{
                    backgroundColor: 'var(--aura-input-bg, #1e1e1e)',
                    borderColor: 'var(--aura-border, #333333)',
                    color: 'var(--aura-text-muted, #858585)',
                  }}
                  className="text-[11.5px] font-mono truncate px-2.5 py-1.5 rounded border"
                >
                  {actionModal.defaultValue}
                </p>
                <p className="text-[12px] text-[var(--aura-text-muted)]">
                  {t.deleteWarning}
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-1.5">
                <button
                  ref={cancelBtnRef}
                  type="button"
                  onClick={() => setActionModal(null)}
                  className="px-3.5 py-1.5 text-xs text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] rounded-md hover:bg-black/10 dark:hover:bg-white/10 focus:ring-2 focus:ring-[#007acc] transition-colors outline-none cursor-pointer"
                >
                  {t.cancel} (Esc)
                </button>
                <button
                  ref={confirmBtnRef}
                  type="button"
                  onClick={handleConfirmActionModal}
                  className="px-4 py-1.5 text-xs text-white rounded-md font-medium shadow-xs transition-all outline-none bg-red-600 hover:bg-red-700 focus:ring-2 focus:ring-red-500 cursor-pointer"
                >
                  {t.confirmDelete}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {dirAgentMenu && (
        <AgentDropdownMenu
          isOpen={true}
          position={{ x: dirAgentMenu.x, y: dirAgentMenu.y }}
          onClose={() => setDirAgentMenu(null)}
          onSelectAgent={(agent, mode) => {
            const targetDir = dirAgentMenu.dirPath;
            setDirAgentMenu(null);
            const matched = findMatchingDirSessions(targetDir, agent);
            if (matched.length > 0) {
              setExistingSessionPrompt({
                dirPath: targetDir,
                agent,
                mode,
                sessions: matched,
              });
            } else {
              ensureProjectInSession(targetDir);
              onSelectAgent?.(agent, mode, targetDir);
            }
          }}
          onRunInstall={(cmd, name) => {
            setDirAgentMenu(null);
            onRunInstallCommand?.(cmd, name);
          }}
          onOpenAddModal={(mode) => {
            setDirAgentMenu(null);
            onOpenAddAgentModal?.(mode);
          }}
          onOpenSettings={() => {
            setDirAgentMenu(null);
            onOpenSettings?.();
          }}
        />
      )}

      {sessionTabContextMenu && (
        <div
          key={`session-tab-menu:${sessionTabContextMenu.x}:${sessionTabContextMenu.y}`}
          ref={sessionTabContextMenuElRef}
          style={{
            top: `${sessionTabContextMenu.y}px`,
            left: `${sessionTabContextMenu.x}px`,
            visibility: 'hidden',
            backgroundColor: 'var(--aura-card-bg, #252526)',
            borderColor: 'var(--aura-border, #454545)',
            color: 'var(--aura-text, #cccccc)',
          }}
          className="fixed z-50 w-44 border rounded-lg shadow-2xl py-1 text-xs select-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            onClick={() => {
              void handleLoadSessionDir();
            }}
            className="flex items-center gap-2 px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
          >
            <Folder size={13} className="flex-shrink-0" />
            <span>Load Session</span>
          </div>
        </div>
      )}

      {existingSessionPrompt && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[1px] flex items-center justify-center z-[130] p-4"
          onClick={() => setExistingSessionPrompt(null)}
        >
          <div
            style={{
              backgroundColor: 'var(--aura-card-bg, #252526)',
              borderColor: 'var(--aura-border, #454545)',
              color: 'var(--aura-text, #cccccc)',
            }}
            className="w-[380px] max-w-[90vw] border rounded-xl shadow-2xl overflow-hidden flex flex-col select-none text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{ borderColor: 'var(--aura-border, #333333)' }}
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-[var(--aura-text)]">
                  Existing Sessions
                </div>
                <div
                  className="text-[10.5px] text-[var(--aura-text-muted)] font-mono truncate"
                  title={existingSessionPrompt.dirPath}
                >
                  {existingSessionPrompt.dirPath}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExistingSessionPrompt(null)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] cursor-pointer"
                title="Close"
              >
                <X size={13} />
              </button>
            </div>

            <div className="p-1.5 max-h-[42vh] overflow-y-auto space-y-0.5 no-scrollbar">
              {existingSessionPrompt.sessions.map((session) => {
                const timeStr = session.createdAt
                  ? new Date(session.createdAt).toLocaleString(undefined, {
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => {
                      const targetDir = existingSessionPrompt.dirPath;
                      setExistingSessionPrompt(null);
                      ensureProjectInSession(targetDir);
                      onSelectSession?.(session);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-[#007acc]/10 text-left transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Bot size={13} className="text-[var(--aura-accent,#007acc)] flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[var(--aura-text)] group-hover:text-[var(--aura-accent,#007acc)] truncate">
                          {session.title || session.id}
                        </div>
                        <div className="text-[10px] text-[var(--aura-text-muted)] font-mono truncate">
                          {session.agentName || existingSessionPrompt.agent.name}
                          {timeStr ? ` · ${timeStr}` : ''}
                        </div>
                      </div>
                    </div>
                    {session.isActive && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-medium flex-shrink-0">
                        Active
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div
              style={{ borderColor: 'var(--aura-border, #333333)' }}
              className="flex items-center justify-end gap-2 px-3.5 py-2 border-t"
            >
              <button
                type="button"
                onClick={() => setExistingSessionPrompt(null)}
                style={{ borderColor: 'var(--aura-border, #454545)' }}
                className="px-2.5 py-1 rounded-md border text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const { agent, mode, dirPath } = existingSessionPrompt;
                  setExistingSessionPrompt(null);
                  ensureProjectInSession(dirPath);
                  onSelectAgent?.(agent, mode, dirPath);
                }}
                className="px-2.5 py-1 rounded-md bg-[#007acc] hover:bg-[#006bb3] text-white font-medium transition-colors cursor-pointer"
              >
                New Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VS Code Style Right-Click Context Menu (Theme-Aware) */}
      {contextMenu && (
        <div
          key={`${contextMenu.item.path}:${contextMenu.x}:${contextMenu.y}`}
          ref={contextMenuElRef}
          data-explorer-context-menu="true"
          style={{
            top: `${contextMenu.y}px`,
            left: `${contextMenu.x}px`,
            visibility: 'hidden',
            backgroundColor: 'var(--aura-card-bg, #252526)',
            borderColor: 'var(--aura-border, #454545)',
            color: 'var(--aura-text, #cccccc)',
          }}
          className="fixed z-50 min-w-[248px] max-w-[300px] w-max max-h-[calc(100vh-16px)] overflow-y-auto no-scrollbar border rounded-lg shadow-2xl py-1 text-xs select-none divide-y divide-[var(--aura-border,#333333)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Plugin / built-in command contributions (explorer/context location) */}
          {registry ? (
            <ContextMenuRenderer
              location="explorer/context"
              snapshot={explorerSnapshot}
              registry={registry}
              onExecute={(commandId) => {
                setContextMenu(null);
                onExecuteCommand?.(commandId);
              }}
            />
          ) : (
            contextMenu.item.name.toLowerCase().endsWith('.md') && (
              <div className="py-0.5">
                <div
                  onClick={() => {
                    setOpenWithModalItem(contextMenu.item);
                    setContextMenu(null);
                  }}
                  className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer font-medium text-[var(--aura-text)] transition-colors"
                >
                  <span>Open With...</span>
                </div>
              </div>
            )
          )}

          {contextMenu.item.isDirectory && (
            <div className="py-0.5">
              <div
                onClick={() => {
                  const { x, y, item } = contextMenu;
                  setContextMenu(null);
                  setDirAgentMenu({ x, y, dirPath: item.path });
                }}
                className="flex items-center gap-2 px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
              >
                <Bot size={13} className="flex-shrink-0" />
                <span>New Session</span>
              </div>
            </div>
          )}

          <div className="py-0.5">
            <div
              onClick={() => {
                setContextMenu(null);
                handleActionCreate(false);
              }}
              className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
            >
              <span>New File</span>
            </div>
            <div
              onClick={() => {
                setContextMenu(null);
                handleActionCreate(true);
              }}
              className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
            >
              <span>New Folder</span>
            </div>
          </div>

          <div className="py-0.5">
            <div
              onClick={() => {
                const targetPath = contextMenu.item.path;
                setContextMenu(null);
                void revealItemInDir(targetPath).catch((err) => {
                  console.error('Failed to reveal in Finder:', err);
                });
              }}
              className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
            >
              <span>Reveal in Finder</span>
            </div>
          </div>

          <div className="py-0.5">
            <div
              onClick={() => {
                setContextMenu(null);
                handleActionRename();
              }}
              className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
            >
              <span>Rename...</span>
            </div>
            <div
              onClick={() => {
                setContextMenu(null);
                handleActionDelete();
              }}
              className="flex items-center px-3 py-1.5 hover:bg-red-500/20 hover:text-red-500 cursor-pointer text-red-500 dark:text-red-400 transition-colors"
            >
              <span>Delete</span>
            </div>
          </div>

          <div className="py-0.5">
            <div
              onClick={(e) => {
                setContextMenu(null);
                copyPath(contextMenu.item.path, e);
              }}
              className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
            >
              <span>Copy Path</span>
            </div>
            <div
              onClick={(e) => {
                setContextMenu(null);
                const rel = contextMenu.item.path.replace(workspaceDir, '').replace(/^\//, '');
                copyPath(rel, e);
              }}
              className="flex items-center px-3 py-1.5 hover:bg-[#007acc]/20 hover:text-[#007acc] cursor-pointer transition-colors"
            >
              <span>Copy Relative Path</span>
            </div>
          </div>
        </div>
      )}

      {/* Session Item Right-Click Context Menu */}
      {sessionContextMenu && (
        <div
          key={`session-menu:${sessionContextMenu.session.id}:${sessionContextMenu.x}:${sessionContextMenu.y}`}
          ref={sessionContextMenuElRef}
          style={{
            top: `${sessionContextMenu.y}px`,
            left: `${sessionContextMenu.x}px`,
            visibility: 'hidden',
            backgroundColor: 'var(--aura-card-bg, #252526)',
            borderColor: 'var(--aura-border, #454545)',
            color: 'var(--aura-text, #cccccc)',
          }}
          className="fixed z-[160] w-36 border rounded-lg shadow-2xl py-1 text-xs select-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="py-0.5">
            <div
              onClick={() => {
                const s = sessionContextMenu.session;
                setSessionContextMenu(null);
                navigator.clipboard?.writeText(s.id).catch(() => {});
              }}
              className="flex items-center justify-between px-3 py-1.5 hover:bg-[var(--aura-accent,#007acc)]/20 hover:text-[var(--aura-accent,#007acc)] cursor-pointer transition-colors"
            >
              <span>Copy</span>
              <span className="text-[10px] text-[var(--aura-text-muted)] font-mono">Session ID</span>
            </div>
            <div
              onClick={() => {
                const s = sessionContextMenu.session;
                setSessionContextMenu(null);
                setEditingSessionId(s.id);
                setEditingSessionTitle(s.title);
              }}
              className="flex items-center justify-between px-3 py-1.5 hover:bg-[var(--aura-accent,#007acc)]/20 hover:text-[var(--aura-accent,#007acc)] cursor-pointer transition-colors"
            >
              <span>Rename</span>
            </div>
            <div
              onClick={() => {
                const s = sessionContextMenu.session;
                setSessionContextMenu(null);
                setSessionToDelete(s);
              }}
              className="flex items-center justify-between px-3 py-1.5 hover:bg-red-500/20 hover:text-red-400 cursor-pointer transition-colors text-red-400"
            >
              <span>Delete</span>
            </div>
          </div>
        </div>
      )}

      {/* Project Item Right-Click Context Menu */}
      {projectContextMenu && (() => {
        const curKey = projectContextMenu.group.projectPath || projectContextMenu.group.projectName;
        const multiTargets =
          selectedProjectKeys.size > 1 && selectedProjectKeys.has(curKey)
            ? projectGroups.filter((g) => selectedProjectKeys.has(g.projectPath || g.projectName))
            : [projectContextMenu.group];
        const isMulti = multiTargets.length > 1;
        return (
          <div
            key={`project-menu:${curKey}:${projectContextMenu.x}:${projectContextMenu.y}`}
            ref={projectContextMenuElRef}
            data-project-context-menu="true"
            style={{
              top: `${projectContextMenu.y}px`,
              left: `${projectContextMenu.x}px`,
              visibility: 'hidden',
              backgroundColor: 'var(--aura-card-bg, #252526)',
              borderColor: 'var(--aura-border, #454545)',
              color: 'var(--aura-text, #cccccc)',
            }}
            className="fixed z-[160] w-36 border rounded-lg shadow-2xl py-1 text-xs select-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="py-0.5">
              {!isMulti && (
                <div
                  onClick={() => {
                    const g = projectContextMenu.group;
                    setProjectContextMenu(null);
                    const dir = g.projectPath || g.projectName;
                    navigator.clipboard?.writeText(dir).catch(() => {});
                  }}
                  className="flex items-center justify-between px-3 py-1.5 hover:bg-[var(--aura-accent,#007acc)]/20 hover:text-[var(--aura-accent,#007acc)] cursor-pointer transition-colors"
                  title="Copy Path"
                >
                  <span>Copy Path</span>
                </div>
              )}
              <div
                onClick={() => {
                  setProjectContextMenu(null);
                  setProjectsToDelete(multiTargets);
                }}
                className="flex items-center justify-between px-3 py-1.5 hover:bg-red-500/20 hover:text-red-400 cursor-pointer transition-colors text-red-400"
                title="Remove from Session list"
              >
                <span>{isMulti ? `Remove (${multiTargets.length})` : 'Remove'}</span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Session Delete Confirmation Modal */}
      {sessionToDelete && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[200] p-4 select-none animate-in fade-in duration-100"
          onClick={() => setSessionToDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--aura-card-bg, #252526)',
              borderColor: 'var(--aura-border, #454545)',
              color: 'var(--aura-text, #cccccc)',
            }}
            className="w-full max-w-sm border rounded-xl shadow-2xl p-5 space-y-4 font-sans animate-in zoom-in-95 duration-100"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-500/10 text-red-400 flex-shrink-0 mt-0.5">
                <Trash2 size={18} />
              </div>
              <div className="space-y-1 min-w-0 flex-1">
                <h4 className="font-semibold text-sm text-[var(--aura-text)]">
                  Delete Session?
                </h4>
                <p className="text-xs text-[var(--aura-text-muted)] leading-relaxed">
                  Are you sure you want to delete session <span className="font-medium text-[var(--aura-text)] truncate inline-block max-w-[200px] align-bottom">"{sessionToDelete.title}"</span>?
                </p>
                <p className="text-[11px] text-red-400/80">
                  This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                className="px-3 py-1.5 text-xs text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                Cancel (Esc)
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const s = sessionToDelete;
                  setSessionToDelete(null);
                  if (onDeleteSession) {
                    onDeleteSession(s.id);
                  } else {
                    onCloseSession?.(s.id);
                  }
                }}
                className="px-3.5 py-1.5 text-xs text-white rounded-lg font-medium shadow-xs bg-red-600 hover:bg-red-700 active:scale-95 transition-all cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimalist Project Remove Confirmation Modal */}
      {projectsToDelete && projectsToDelete.length > 0 && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[1px] flex items-center justify-center z-[200] p-4 select-none"
          onClick={() => setProjectsToDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--aura-card-bg, #252526)',
              borderColor: 'var(--aura-border, #454545)',
              color: 'var(--aura-text, #cccccc)',
            }}
            className="w-[320px] max-w-[90vw] border rounded-xl shadow-2xl p-4 space-y-3 font-sans"
          >
            <div className="space-y-1">
              <div className="font-semibold text-[13px] text-[var(--aura-text)]">
                {projectsToDelete.length === 1
                  ? `Remove "${projectsToDelete[0].projectName}"?`
                  : `Remove ${projectsToDelete.length} projects?`}
              </div>
              {projectsToDelete.length > 1 && (
                <div className="text-[11px] text-[var(--aura-text-muted)] truncate">
                  {projectsToDelete.map((p) => p.projectName).join(', ')}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProjectsToDelete(null)}
                style={{ borderColor: 'var(--aura-border, #454545)' }}
                className="px-2.5 py-1 text-xs rounded-md border text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const list = projectsToDelete;
                  setProjectsToDelete(null);
                  handleConfirmDeleteProjects(list);
                }}
                className="px-3 py-1 text-xs text-white rounded-md font-medium bg-red-600 hover:bg-red-700 transition-colors cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VS Code Style "Open With..." Modal for Markdown */}
      {openWithModalItem && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setOpenWithModalItem(null)}
        >
          <div
            style={{
              backgroundColor: 'var(--aura-card-bg, #252526)',
              borderColor: 'var(--aura-border, #454545)',
              color: 'var(--aura-text, #cccccc)',
            }}
            className="w-[460px] border rounded-xl shadow-2xl p-5 flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-75 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--aura-border,#333333)] pb-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--aura-text)]">
                <FileIcon fileName={openWithModalItem.name} className="w-4 h-4" />
                <span>Select editor for '{openWithModalItem.name}'</span>
              </div>
              <button
                onClick={() => setOpenWithModalItem(null)}
                className="text-[var(--aura-text-muted)] hover:text-[var(--aura-text)] p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
              >
                ×
              </button>
            </div>

            <div className="space-y-1.5">
              <div
                onClick={() => {
                  onSelectFile(openWithModalItem, 'editor');
                  setOpenWithModalItem(null);
                }}
                style={{
                  backgroundColor: 'var(--aura-sidebar-bg, #1e1e1e)',
                  borderColor: 'var(--aura-border, #333333)',
                }}
                className="p-3 rounded-lg border hover:border-[#007acc] hover:bg-[#007acc]/15 cursor-pointer transition-all flex items-center justify-between group"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--aura-text)] group-hover:text-[#007acc] text-[12.5px]">
                    Text Editor (Default)
                  </div>
                  <div className="text-[11px] text-[var(--aura-text-muted)]">
                    Standard Monaco code and text editor with full Vim bindings
                  </div>
                </div>
                <span
                  style={{
                    backgroundColor: 'var(--aura-input-bg, #2a2a2a)',
                    color: 'var(--aura-text-muted, #888888)',
                  }}
                  className="text-[10px] px-2 py-0.5 rounded font-mono border border-[var(--aura-border)]"
                >
                  Built-in
                </span>
              </div>

              <div
                onClick={() => {
                  const mpePlugin = plugins.find((p) => p.id === 'shd101wyy.markdown-preview-enhanced');
                  if (!mpePlugin?.enabled) {
                    onInstallPlugin?.({
                      id: 'shd101wyy.markdown-preview-enhanced',
                      name: 'Markdown Preview Enhanced',
                      publisher: 'Yiyi Wang',
                      version: '0.8.14',
                      description: 'Markdown Preview Enhanced',
                      enabled: true,
                      installed: true,
                    });
                  }
                  onSelectFile(openWithModalItem, 'markdown-preview');
                  setOpenWithModalItem(null);
                }}
                style={{
                  backgroundColor: 'var(--aura-sidebar-bg, #1e1e1e)',
                  borderColor: 'var(--aura-border, #333333)',
                }}
                className="p-3 rounded-lg border hover:border-[#007acc] hover:bg-[#007acc]/15 cursor-pointer transition-all flex items-center justify-between group"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--aura-text)] group-hover:text-[#007acc] text-[12.5px]">
                    Markdown Preview Enhanced
                  </div>
                  <div className="text-[11px] text-[var(--aura-text-muted)]">
                    Rich live preview with KaTeX math, Mermaid charts, PlantUML
                  </div>
                </div>
                <span
                  style={{
                    backgroundColor: 'var(--aura-input-bg, #2a2a2a)',
                    color: 'var(--aura-text-muted, #888888)',
                  }}
                  className="text-[10px] px-2 py-0.5 rounded font-mono border border-[var(--aura-border)]"
                >
                  Preview
                </span>
              </div>

              <div
                onClick={() => {
                  const mmPlugin = plugins.find((p) => p.id === 'markmap');
                  if (!mmPlugin?.enabled) {
                    onInstallPlugin?.({
                      id: 'markmap',
                      name: 'Markmap',
                      publisher: 'Gerald Liu',
                      version: '0.3.1',
                      description: 'Visualize markdown as interactive mind maps',
                      enabled: true,
                      installed: true,
                    });
                  }
                  onSelectFile(openWithModalItem, 'markmap');
                  setOpenWithModalItem(null);
                }}
                className="p-3 rounded-lg bg-[#1e1e1e] border border-[#333333] hover:border-[#007acc] hover:bg-[#04395e]/40 cursor-pointer transition-all flex items-center justify-between group"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-white group-hover:text-[#007acc] text-[12.5px]">
                    Markmap Mind Map
                  </div>
                  <div className="text-[11px] text-[#888888]">
                    Interactive structural mindmap visualization
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded bg-[#2a2a2a] text-gray-400 font-mono">
                  Mindmap
                </span>
              </div>


            </div>

            <div className="flex justify-end pt-1">
              <button
                onClick={() => setOpenWithModalItem(null)}
                className="px-4 py-1.5 rounded text-xs bg-[#333333] hover:bg-[#444444] text-white transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

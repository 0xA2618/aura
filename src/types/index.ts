export interface FileItem {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileItem[];
  gitStatus?: 'M' | 'A' | 'D' | 'U' | 'IGNORED' | string;
}

export interface GitCommitFileItem {
  path: string;
  status: 'M' | 'A' | 'D' | string;
}

export interface GitFileDiffResult {
  original: string;
  modified: string;
}

export interface OpenTab {
  id: string;
  name: string;
  path: string;
  content: string;
  language: string;
  isDirty?: boolean;
  type?: 'file' | 'extension' | 'diff';
  diffOriginal?: string;
  diffOriginalPath?: string;
  diffModified?: string;
  isSplitDiff?: boolean;
  diffViewMode?: 'split' | 'unified';
  viewMode?: 'editor' | 'markdown-preview' | 'markmap' | 'outline';
  extensionData?: PluginManifest;
}

export type BottomTabType = 'terminal' | 'opencode' | 'agent';

export type PaneSplitDirection = 'horizontal' | 'vertical'; // horizontal = side-by-side (left/right, Cmd+D), vertical = stacked (top/bottom, Shift+Cmd+D)

export type PaneLayoutNode =
  | {
      type: 'leaf';
      id: string; // terminal pane id
    }
  | {
      type: 'split';
      id: string; // unique node id
      direction: PaneSplitDirection;
      children: [PaneLayoutNode, PaneLayoutNode];
    };

export interface BottomTab {
  id: string;
  type: BottomTabType;
  title: string;
  agentCommand?: string;
  cwd?: string;
  rootLayout?: PaneLayoutNode;
  /** ACP 会话恢复用的 agent 侧会话 id（点击 ACP 会话时据此用 session/load 重接） */
  resumeAgentSessionId?: string;
}

export interface GitCommit {
  hash: string;
  author: string;
  author_email?: string;
  date: string;
  message: string;
  parents?: string[];
  refs?: string;
  is_merge?: boolean;
}

export interface OpenCodeMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  timestamp: string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  publisher?: string;
  downloads?: string;
  rating?: number;
  icon?: string;
  category?: string;
  installed?: boolean;
  /** VSCode-style extension contribution points (commands / menus / keybindings) */
  contributes?: PluginContributes;
}

// ----------------- VSCode-style Contribution Points -----------------

/** A command declared by a plugin (or built into the host). */
export interface CommandContribution {
  /** Unique command id, e.g. "aura.diff.compareFiles". Plugins should prefix with their namespace. */
  command: string;
  /** Display title; supports "$(icon) Label" syntax, e.g. "$(git-compare) Compare Selected". */
  title: string;
  /** Category used for grouping in the Command Palette. */
  category?: string;
  /** Lucide icon name used in palette / menus, e.g. "GitCompare". */
  icon?: string;
  /** when-clause gating the command, e.g. "selectedFiles==2 && explorerResourceIsFile". */
  enablement?: string;
  /** Where the command shows up. Keys: commandPalette / explorer/context / editor/context / editor/title. */
  menus?: {
    commandPalette?: MenuItemPlacement[];
    'explorer/context'?: MenuItemPlacement[];
    'editor/context'?: MenuItemPlacement[];
    'editor/title'?: MenuItemPlacement[];
  };
}

/** One entry inside a menu location of a command contribution. */
export interface MenuItemPlacement {
  command: string;
  /** Group with ordering, VSCode style: "navigation@1", "3_diff@2". Sorted by group then @order. */
  group?: string;
  /** when-clause for this placement specifically. */
  when?: string;
  /** Render as a secondary (muted) menu entry. */
  alt?: boolean;
}

/** A keyboard shortcut binding declared by a plugin. */
export interface KeybindingContribution {
  command: string;
  /** Human readable chord, e.g. "Cmd+Shift+D". */
  key: string;
  when?: string;
}

export interface PluginContributes {
  commands?: CommandContribution[];
  menus?: Record<string, MenuItemPlacement[]>;
  keybindings?: KeybindingContribution[];
}

/** Runtime snapshot of context keys used by `when` clause evaluation. */
export interface ContextSnapshot {
  explorerResourceIsFile: boolean;
  explorerResourceIsFolder: boolean;
  resourceLangId: string;
  resourceExtname: string;
  /** Number of selected files in the explorer tree. */
  selectedFiles: number;
  /** True when two or more files are selected (diff-able). */
  canCompareSelected: boolean;
  /** True when a file has been marked via "Select for Compare". */
  hasSelectedForCompare?: boolean;
  inDiffEditor: boolean;
  activeEditorIsDiff: boolean;
  activeTabIsExtension: boolean;
  /** Right-clicked explorer item (when available). */
  targetFile?: FileItem;
  /** Currently selected explorer items (when available). */
  selectedFileList?: FileItem[];
}

// ----------------- ACP (Agent Client Protocol) Types -----------------

export interface AcpSessionInfo {
  id: string;
  agent_id: string;
  name: string;
  command: string;
  args: string[];
  cwd: string;
  state: 'initializing' | 'active' | 'error' | 'terminated';
}

export type AcpConnStatus = 'connecting' | 'connected' | 'error';

export interface AcpMessage {
  type: 'message' | 'stderr' | 'error' | 'terminated';
  data: any;
}

export interface AcpCapabilities {
  fs: boolean;
  terminal: boolean;
  permission: boolean;
  modes: string[];
  authMethods: any[];
}

export interface AcpAgentInfo {
  name: string;
  protocolVersion: string;
  capabilities: AcpCapabilities;
}

// ----------------- ACP Session Config Options -----------------

export interface AcpConfigSelectOption {
  value: string;
  name: string;
  description?: string;
}

export interface AcpConfigSelectGroup {
  group: string;
  name: string;
  options: AcpConfigSelectOption[];
}

export interface AcpConfigOption {
  id: string;
  name: string;
  description?: string;
  category?: string;
  type: 'select' | 'boolean';
  currentValue: string | boolean;
  options?: AcpConfigSelectOption[] | AcpConfigSelectGroup[];
}

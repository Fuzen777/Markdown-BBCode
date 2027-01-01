// ==> Section 1 - What Settings Reads And Changes <==
// main.js provides this (`settingsHost`). Every change goes through it, and Settings is drawn again from `getState`.
import type { ComponentProps } from 'react';
import type { DataLocationRow, FileAssociationsPicker, WhatsNewAboutCard } from '@fuzen/ui/react';

export type LintRules = Record<string, unknown>;

export interface LintSettings {
  enabled: boolean;
  markers: boolean;
  autoFixMD009: boolean;
  bbcodeScope: string;
  preset: string;
  useProjectConfig?: boolean;
  debounceMs: number;
  largeFileKB: number;
  rules: LintRules;
}

export interface ProjectLintState {
  path: string;
  config?: LintRules | null;
  error?: string;
  unsupported?: boolean;
}

export interface SettingsState {
  theme: 'auto' | 'light' | 'dark';
  bbcodeTarget: 'nexus' | 'steam';
  autoSyncMdbbcodeTxt: boolean;
  viewportWidth: 'page' | 'custom' | 'full';
  customWidth: number;
  outlineMode: 'off' | 'floating' | 'docked';
  lineNumbers: boolean;
  propertiesPanel: 'remember' | 'expanded' | 'collapsed';
  tabCloseButton: 'hover' | 'off';
  previewTabs: boolean;
  isDev: boolean;
  fileAssociations: string[];
  fileAssociationsStatus: ComponentProps<typeof FileAssociationsPicker>['status'] | null;
  proseFont: string;
  sourceFont: string;
  ligatures: 'off' | 'replace' | 'aesthetic';
  collapseSiblings: boolean;
  linkSearch: { maxDepth: number; maxUp: number };
  linkHoverPreviews: boolean;
  codeBlockWrap: boolean;
  codeBlockMaxLines: number;
  lint: LintSettings;
  project: ProjectLintState | null;
  dismissedPrompts: Record<string, string>;
}

export interface StylePreset {
  id: string;
  name: string;
  blockType: string;
  flavor: string;
  style: { bold?: boolean; italic?: boolean; underline?: boolean; color?: string | null; font?: string | null; quoted?: boolean; centered?: boolean };
}

export interface StylePresetStore { version: number; presets: StylePreset[] }

export interface AboutPageData {
  card: ComponentProps<typeof WhatsNewAboutCard>;
  /** Only in Dev, whose data can't move. */
  devDataFolder: string | null;
  dataLocation: ComponentProps<typeof DataLocationRow>['state'] | null;
  onMoveDataLocation: (toLocal: boolean) => Promise<void>;
  onOpenDataFolder: () => void;
}

export interface SettingsHost {
  getState: () => SettingsState;
  getAbout: () => AboutPageData;
  setTheme: (theme: SettingsState['theme']) => void;
  setBBCodeTarget: (target: SettingsState['bbcodeTarget']) => void;
  setAutoSyncMdbbcodeTxt: (enabled: boolean) => void;
  setViewportWidth: (mode: SettingsState['viewportWidth'], width?: number) => void;
  setOutlineMode: (mode: SettingsState['outlineMode']) => void;
  setLineNumbers: (enabled: boolean) => void;
  setPropertiesPanel: (behavior: SettingsState['propertiesPanel']) => void;
  setTabCloseButton: (mode: SettingsState['tabCloseButton']) => void;
  setPreviewTabs: (enabled: boolean) => void;
  setCollapseSiblings: (enabled: boolean) => void;
  setLigatures: (mode: SettingsState['ligatures']) => void;
  setLinkSearch: (patch: Partial<SettingsState['linkSearch']>) => void;
  setLinkHoverPreviews: (enabled: boolean) => void;
  setCodeBlockWrap: (enabled: boolean) => void;
  setCodeBlockMaxLines: (lines: number) => void;
  setPromptShown: (id: string, shown: boolean) => void;
  resetPrompts: () => void;
  listEditorFonts: () => Promise<string[]>;
  setEditorFont: (key: 'proseFont' | 'sourceFont', family: string) => void;
  setFileAssociations: (ids: string[]) => void;
  refreshFileAssociationsStatus: () => void;
  openDefaultApps: () => void;
  setLintEnabled: (enabled: boolean) => void;
  updateLint: (patch: Partial<LintSettings>) => Promise<void>;
  loadPresetConfig: (preset: string) => Promise<LintRules>;
  loadStylePresets: () => Promise<StylePresetStore>;
  saveStylePresets: (store: StylePresetStore) => Promise<void>;
  openUrl: (url: string) => void;
}

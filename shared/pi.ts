export interface LibrarySettings {
  directory: string | null;
  enabled: boolean;
  available: boolean;
  folders: number;
  files: number;
}

export interface PiMcpStatusInfo {
  piInstalled: boolean;
  piVersion: string | null;
  piCliPath: string | null;
  configPath: string;
  mcpScriptPath: string;
  mcpBuilt: boolean;
  registered: boolean;
  upToDate: boolean;
  enabled: boolean;
  exposure: string | null;
}

export interface AgentModels {
  current: string;
  available: string[];
}

export interface AgentTurn {
  question: string;
  answer: string;
}

export interface AgentResult {
  text: string;
  model: string;
}

export interface ThreadPlacement {
  title: string;
  parentId: string | null;
  path: string;
}

export interface OrganizationPlan {
  id: string;
  applied: boolean;
  changes: { threadId: string; before: ThreadPlacement; after: ThreadPlacement }[];
}

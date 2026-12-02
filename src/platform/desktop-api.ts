// Optional preload bridge provided by the Electron desktop shell.

export interface DesktopProjectFile {
  name: string;
  path: string;
  size: number;
  modified: number;
}

export interface DesktopProjectBridge {
  chooseFolder(): Promise<{ path: string; name: string } | null>;
  /** Creates a same-named project folder under the default root or a chosen one. */
  createFolder?(name: string, root?: string): Promise<{ path: string; name: string }>;
  list(root: string): Promise<DesktopProjectFile[]>;
  read(root: string, file: string): Promise<Blob>;
  write(root: string, file: string, data: Uint8Array): Promise<DesktopProjectFile>;
  delete(root: string, file: string): Promise<void>;
}

export interface DesktopAPI {
  info(): Promise<{ userData: string; partsDir: string; version: string; port: number }>;
  openExternal(url: string): Promise<void>;
  /** Quits the desktop app (the app menu's Exit item, the native menu row is hidden). */
  quit?(): Promise<void> | void;
  /** Opens the local parts folder in the file manager. */
  openPartsFolder?(): Promise<string>;
  projects?: DesktopProjectBridge;
  /** Mirror of the workspace metadata (projects, assignments, resources). */
  workspace?: { read(): unknown; write(state: unknown): Promise<boolean> };
  updates?: {
    check(): Promise<boolean>;
    state(): Promise<unknown>;
    install(): Promise<boolean>;
    onStatus(fn: (state: unknown) => void): () => void;
  };
  isDesktop?: boolean;
}

declare global {
  interface Window { desktopAPI?: DesktopAPI }
}

export const desktopAPI = (): DesktopAPI | null =>
  typeof window === 'undefined' ? null : window.desktopAPI ?? null;

/// <reference types="vite/client" />

declare global {
  namespace App {}

  // File Handling API (Chromium). Not part of TypeScript's DOM lib.
  interface LaunchParams {
    files: FileSystemFileHandle[];
  }
  interface LaunchQueue {
    setConsumer(consumer: (params: LaunchParams) => void): void;
  }
  interface Window {
    launchQueue?: LaunchQueue;
    // Set by the /render page for an unattended browser.
    updraftRender?: (job: unknown) => Promise<{ name: string; type: string; size: number }>;
    updraftRenderProgress?: (done: number, total: number) => void;
  }
}

export {};

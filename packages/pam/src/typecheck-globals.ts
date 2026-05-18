// Ambient declarations for standalone PAM typecheck commands.
// The extension is loaded by Pi/Bun at runtime, but this package intentionally
// does not vendor Pi or Bun type packages. Keep these minimal and non-emitting.

declare module "@earendil-works/pi-coding-agent" {
  export type ExtensionAPI = any;
  export const SessionManager: any;
  export const AgentSession: any;
  export const AgentSessionRuntime: any;
  export function createAgentSession(...args: any[]): any;
  export function initTheme(...args: any[]): any;
  export function defineTool(...args: any[]): any;
  export function createCodingTools(...args: any[]): any;
  export function createReadTool(...args: any[]): any;
  export function createBashTool(...args: any[]): any;
  export function createEditTool(...args: any[]): any;
  export function createWriteTool(...args: any[]): any;
  export function createGrepTool(...args: any[]): any;
  export function createFindTool(...args: any[]): any;
  export function createLsTool(...args: any[]): any;
}

declare module "bun:test" {
  export const describe: any;
  export const test: any;
  export const expect: any;
  export const beforeEach: any;
  export const afterEach: any;
  export const beforeAll: any;
  export const afterAll: any;
}

declare const Bun: any;

interface ImportMeta {
  readonly dir: string;
}

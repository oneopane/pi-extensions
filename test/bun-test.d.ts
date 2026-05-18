declare module "bun:test" {
  export const describe: any;
  export const test: any;
  export const expect: any;
  export const beforeEach: any;
  export const afterEach: any;
  export const beforeAll: any;
  export const afterAll: any;
}

interface ImportMeta {
  readonly dir: string;
  readonly file: string;
  readonly path: string;
}

declare const Bun: any;

declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): unknown;
    prepare(sql: string): { run: (...args: unknown[]) => unknown; get: (...args: unknown[]) => any; all: (...args: unknown[]) => any[] };
    close?: () => unknown;
  }
}

declare module "bun:sqlite" {
  export class Database {
    constructor(path: string);
    exec(sql: string): unknown;
    prepare(sql: string): { run: (...args: unknown[]) => unknown; get: (...args: unknown[]) => any; all: (...args: unknown[]) => any[] };
    close?: () => unknown;
  }
}

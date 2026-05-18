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

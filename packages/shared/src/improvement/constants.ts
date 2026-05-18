import { join } from "node:path";
import { homedir } from "node:os";

export const IMPROVEMENT_KIT_VERSION = "0.1.0";
export const IMPROVEMENT_KIT_SINGLETON_KEY = Symbol.for("pi.improvementKit.v1");
export const DEFAULT_GLOBAL_STORE_DIR = join(homedir(), ".pi", "agent", "improvement-kit");
export const DEFAULT_PROJECT_STORE_DIR = join(".pi", "improvement-kit");
export const DEFAULT_DOMAIN_ID = "general";

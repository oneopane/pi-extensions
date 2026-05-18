// Compatibility barrel for the PAM service layer after the core/runtime split.
// New code should prefer operation-specific modules or core repositories/runners;
// CLI and extension retain this path to avoid breaking existing scripts.
export * from "./services/index";

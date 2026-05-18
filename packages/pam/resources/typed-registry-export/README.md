# Typed PAM Registry Export

This directory mirrors the current human-authored global typed PAM agents/policies from `~/.pi/agent/pam` for review and reproducibility.

Runtime discovery still uses the typed registry locations:

- global: `~/.pi/agent/pam/{agents,prompts,policies}/*.ts`
- project-local: `<project>/.pi/pam/{agents,prompts,policies}/*.ts`

Copy files from this export into one of those registry roots, then run `pam_reload_registry`.

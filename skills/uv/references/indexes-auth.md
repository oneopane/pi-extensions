# Package indexes and authentication

Read this for package sources, private indexes, credentials, certificates, and `uv auth`. Treat this area as supply-chain and secret-handling sensitive.

## Index configuration

uv supports:

- defining named package indexes;
- pinning packages to a specific index;
- searching across multiple indexes;
- flat indexes;
- pip-compatible `--index-url` / `--extra-index-url` style flags;
- per-index cache-control and `exclude-newer` configuration.

Prefer named indexes and explicit package-to-index pins for private packages. Avoid ambiguous multi-index resolution for private/internal package names because it can create dependency-confusion risk.

## Credentials and search behavior

Credential sources include:

- credentials embedded directly in URLs or config (avoid when possible);
- uv credential providers and uv's credentials store;
- `.netrc` for HTTP credentials;
- keyring providers;
- Git credential helpers;
- environment variables documented by uv.

Index docs also cover ignored error codes while searching across indexes and disabling authentication. Use these settings only with a clear reason, because they change how uv falls back between indexes and how missing/unauthorized packages are interpreted.

## `uv auth` CLI

| Command | Use for | Risk |
|---|---|---|
| `uv auth login <service>` | Store credentials for a service/index | Mutates credential storage; ask first. |
| `uv auth logout <service>` | Remove stored credentials | Destructive auth-state change; ask first. |
| `uv auth token <service>` | Show a token/credential for a service | Secret exposure risk; do not print unless user explicitly needs it. |
| `uv auth dir` | Show credential storage directory | Read-only path inspection. |

Use placeholders in examples. Never echo real tokens into chat, shell history, logs, or files.

## TLS certificates and insecure hosts

Current docs cover:

- uv's TLS backend;
- using system certificate stores;
- custom certificates;
- insecure hosts.

Prefer system or custom certificate configuration over `--allow-insecure-host`. Only use insecure-host settings on trusted networks with explicit user approval and a clear explanation that TLS verification is bypassed.

## Git authentication

Git dependencies can use:

- SSH authentication;
- HTTP authentication;
- persisted credentials;
- Git credential helpers.

Prefer SSH or standard Git credential helpers for private Git dependencies. Pin Git refs for reproducibility.

## HTTP and third-party services

HTTP auth can use URL credentials, netrc, uv's credentials store, and keyring providers. Third-party docs currently include alternative package indexes and Hugging Face support. For providers such as AWS CodeArtifact, Azure Artifacts, Google Artifact Registry, or JFrog, also read `integrations.md` and the provider's official uv integration page.

## Security checklist

Before changing index/auth configuration:

1. Identify the package names that should resolve from private indexes.
2. Decide index priority and package pinning to avoid dependency confusion.
3. Choose a credential provider that avoids plaintext tokens when possible.
4. Avoid storing tokens in `pyproject.toml` or committed files.
5. Avoid printing secrets; redact logs and command output.
6. Confirm whether config is project, user, or environment scoped.

## Cross-links

- Dependency sources: `dependencies.md`.
- Build/publish credentials: `build-publish.md`.
- pip index flags: `pip-interface.md`.
- Configuration scope: `configuration.md`.
- Provider-specific setup: `integrations.md`.

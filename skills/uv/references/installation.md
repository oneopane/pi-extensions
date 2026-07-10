# Installation and self-management

Read this when the user needs to install, update, verify, complete, or uninstall uv itself. Ask before running install/update commands or modifying shell startup files, PATH, or managed package-manager state.

## Install options

Official installation surfaces from the uv docs:

| Method | Typical use | Notes |
|---|---|---|
| Standalone installer | Fast install on macOS/Linux/Windows without a package manager | Shell/PowerShell installer can modify shell config; check installer docs and ask first. |
| PyPI | Environments where Python package installation is the approved route | Install uv as a Python package; good for controlled Python environments. |
| Homebrew / MacPorts | macOS package-manager managed machines | Prefer the package manager if the user already manages developer tools that way. |
| WinGet / Scoop | Windows package-manager managed machines | Respect corporate policy and avoid bypassing managed channels. |
| Docker image | Containerized workflows | Use for container builds or isolated experiments. |
| GitHub Releases | Manual binary download or pinned version | Useful when package-manager channels lag or pinned artifacts are required. |
| Cargo | Rust-based source/binary install workflows | Only when Rust/Cargo is already the intended toolchain. |

Avoid pasting stale installer snippets from memory. For exact commands, check the current installation page and adapt to the user's platform and policy.

## Standalone installer controls

The uv installer reference covers:

- changing the installation path;
- disabling shell modifications;
- unmanaged installations;
- passing options to the installation script.

Use these when the user wants a non-default install location, no automatic PATH edits, or a managed/corporate-safe install. Explain which files the installer may touch before running it.

## Verify an installation

Safe read-only checks:

```bash
uv --version
which uv        # macOS/Linux shells
command -v uv   # POSIX-friendly lookup
uv help
```

On Windows, use the user's shell conventions (`where uv` in cmd, `Get-Command uv` in PowerShell).

## Update and self-management

- `uv self version` shows uv's self-managed version information.
- `uv self update` updates uv when uv was installed through the standalone self-management path.
- If uv was installed by Homebrew, MacPorts, WinGet, Scoop, PyPI, Cargo, or another manager, prefer that manager's update mechanism instead of `uv self update`.
- Ask before updating: it changes the user's uv binary and can affect all projects.

## Shell completions and help

- `uv generate-shell-completion <shell>` prints completion script content for a supported shell. Redirecting or installing that output into shell config is a user-environment mutation; ask first.
- `uv help` shows command help.
- `uv help <command>` or `uv <command> --help` is the safest way to verify exact current flags before recommending a command.

## Uninstall guidance

Use the same channel that installed uv:

- package manager install: uninstall/remove with that package manager;
- standalone installer: follow current uv uninstallation docs and inspect what shell startup files or install directories were used;
- PyPI/Cargo: uninstall through the corresponding tool/environment.

Ask before removing uv or editing shell config. On shared/corporate machines, stop and ask the user which management channel is approved.

## Stop and ask when

- The machine is corporate-managed or has a prescribed package manager.
- Multiple `uv` binaries appear in PATH.
- The requested command would pipe remote installer content into a shell.
- The user wants PATH/shell startup files changed.
- The install/update would replace a package-manager managed uv.

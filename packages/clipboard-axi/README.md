# Clipboard AXI

Write-only Pi clipboard extension.

## Tool

### `clipboard_write`

Copies explicit user-requested plain text to the local system clipboard.

Parameters:

- `text` — plain text to copy.
- `label` — optional short result label.
- `dryRun` — preview without changing the clipboard.
- `maxPreviewChars` — preview length, clamped to `0..2000`.

Safety posture:

- Write-only: no clipboard read tool is exposed.
- Text-only: no files, images, or rich clipboard formats.
- Use only when the user explicitly asks to copy content.
- Refuses writes larger than 1 MB.

Platform support:

- macOS: `pbcopy`
- Windows: `clip.exe`
- Linux desktop: `wl-copy` on Wayland or `xclip` on X11
- WSL: `clip.exe` when detected

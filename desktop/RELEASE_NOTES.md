# RclipGUI 0.3.0 — First Windows release

Initial public preview of RclipGUI, an independent graphical frontend for [rclip 5.1.6](https://github.com/yurijmikhalevich/rclip). All credit for the original search engine goes to Yurij Mikhalevich and the upstream contributors.

## Downloads (Windows 10 / 11 x64)

| File | Choose it if… |
| --- | --- |
| `RclipGUI-0.3.0-x64-setup.exe` | You want a normal offline installation, Start menu shortcuts and an uninstaller. |
| `RclipGUI-0.3.0-x64-portable.exe` | You prefer a single executable with no installation wizard. |
| `SHA256SUMS.txt` | You want to verify download integrity. |

Both editions are built from the same application and include rclip, OpenCLIP, OPUS-MT translation, native dependencies and Microsoft WebView2 Fixed Version. Expect a large download (around 1 GB for the portable build). No separate runtime installation is intended.

## Highlights

- Local semantic photo search by description or reference image.
- French-to-English offline query translation, with an English direct-search option.
- Adjustable relevance filter, including empty results when nothing meets the threshold.
- Incremental indexing with real progress counters and cancellation.
- Gallery, thumbnails, previews, selection, file export and copy paths.
- French user interface, light and dark themes.
- Original photos stay in place.

## Notes

This is a **preview**, not an official rclip release. The portable build has been reported working on the maintainer's PC; both editions still need a clean Windows offline acceptance test and redistribution review. The executables are unsigned; SmartScreen may show a warning. The fixed WebView2 runtime is bundled and does not update automatically. Keep the application updated.

The portable executable extracts to a per-user cache. Indexes and preferences are stored separately and shared between editions, and are not deleted by the installer uninstaller. Scores are similarity values, not probabilities; search and translation can make mistakes.

See [the documentation](https://github.com/neosoda/rclip) for usage and source code.

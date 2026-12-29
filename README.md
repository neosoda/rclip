<div align="center">

# RclipGUI

**Find your photos by what they contain — not by their filenames.**

A local-first graphical frontend for [rclip](https://github.com/yurijmikhalevich/rclip), on Windows.

[![Windows x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-2563eb?style=flat-square&logo=windows)](https://github.com/neosoda/rclip/releases)
[![Version](https://img.shields.io/badge/RclipGUI-0.3.0-0d9488?style=flat-square)](desktop/RELEASE_NOTES.md)
[![License](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)
[![Local](https://img.shields.io/badge/AI-local-0d9488?style=flat-square)](#privacy-and-storage)

[**Downloads**](https://github.com/neosoda/rclip/releases) · [**Français**](README.fr.md) · [Build guide](desktop/README.md) · [Original rclip](https://github.com/yurijmikhalevich/rclip)

</div>

---

## Your photos, searchable by meaning

Looking for a red bicycle in a forest, a sunset at the beach, or pictures similar to a photo you already have? Describe what you are looking for and RclipGUI ranks the images in your selected folder by visual similarity.

**No photo import. No account. No cloud inference.** Your files stay where they are.

> RclipGUI is an independent graphical frontend and distribution of rclip. The original search engine was created by **Yurij Mikhalevich and the rclip contributors**. This fork adds the Windows GUI, progress reporting, a relevance filter, offline French-to-English translation and two Windows distributions. It is not an official rclip release.

## Choose your edition

Both editions use the same search engine and include all AI models, translation, native libraries and the fixed WebView2 runtime.

| | Installer | Portable |
| --- | --- | --- |
| Download | `RclipGUI-0.3.0-x64-setup.exe` | `RclipGUI-0.3.0-x64-portable.exe` |
| Installation | Standard per-user setup | Double-click, no setup |
| Start menu / uninstall | Included | None |
| Administrator rights | Not intended to be required | Not intended to be required |
| Internet for local search | Not intended to be required | Not intended to be required |
| Platform | Windows 10 / 11 x64 | Windows 10 / 11 x64 |

Download from [GitHub Releases](https://github.com/neosoda/rclip/releases) when the preview assets are available. The packages are large by design (approximately 1 GB for the portable build) because they bundle the AI models and runtime. The portable edition extracts to a local cache on first launch, rather than installing an application.

## Features

| Feature | Description |
| --- | --- |
| Semantic search | Search by objects, scenes, colours and descriptions. |
| Image-to-image | Choose a reference image to find visually similar photos. |
| French search | Optional offline French-to-English translation. |
| Visual exclusions | Describe what you prefer to exclude from results. |
| Relevance filter | Adjust the minimum score instantly; no match is a valid result. |
| Incremental indexing | Real progress, speed, elapsed time, scanned, updated and skipped images. |
| Gallery | Thumbnails, previews, opening original locations, copying paths and exporting. |
| Local or network folders | Accessible local disks, external drives, mapped drives and NAS folders. |

## Getting started

1. Download your preferred edition and open the application.
2. Select a folder and click **Indexer**.
3. Enter a description in French, or disable translation for English, and click **Rechercher**.
4. Adjust relevance, preview images or export the selection.

The interface is currently in French. Initial indexing depends on the library, storage and CPU; later passes reuse the existing index for unchanged files.

| French query | English equivalent |
| --- | --- |
| Un vélo rouge dans une forêt | A red bicycle in a forest |
| Un coucher de soleil sur la mer | A sunset over the sea |
| Un chat noir sur un canapé | A black cat on a sofa |

Scores are similarity values, not confidence percentages. Results may contain false positives or miss relevant images.

## Privacy and storage

All inference is designed to run locally. A NAS or online-only cloud drive may still need a connection to access its own files. Both editions preserve the existing index and preferences in the local user profile. The portable edition is not a zero-disk-write program.

- Installed application: `%LOCALAPPDATA%\Programs\RclipGUI`
- Portable application cache: `%LOCALAPPDATA%\RclipGUI\portable-cache`
- Model and index data: `%LOCALAPPDATA%\fr.neosoda.neoclip\rclip` (legacy identifier retained).

The uninstaller deliberately preserves the index, preferences and portable cache.

## Build from source

See the [technical documentation](desktop/README.md) for prerequisites. On Windows x64, build both editions:

```powershell
cd desktop
npm install
npm run release:build
```

The output contains the two EXEs and `SHA256SUMS.txt` in `desktop/src-tauri/target/release/portable/`. For a single edition use `npm run portable` or `npm run installer`.

## Release status

0.3.0 is a first preview. The portable launch has been reported working on the maintainer's machine. Clean-machine offline validation of both editions, code signing and redistribution review remain pending. WebView2 Fixed Version does not update itself and must be maintained with future releases.

[Release notes](desktop/RELEASE_NOTES.md) · [Technical documentation](desktop/README.md) · [Original rclip documentation](README.rclip.md)

## Credits and license

RclipGUI is released under the [MIT license](LICENSE). It is based on [rclip](https://github.com/yurijmikhalevich/rclip) by **Yurij Mikhalevich and contributors**, using OpenCLIP, ONNX Runtime, OPUS-MT by Helsinki-NLP, Transformers.js, Rust, Tauri and React. Each third-party component retains its own license. The upstream documentation is preserved in [README.rclip.md](README.rclip.md).

If you enjoy the search engine, consider starring the [original rclip repository](https://github.com/yurijmikhalevich/rclip).

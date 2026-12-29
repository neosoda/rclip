<div align="center">

# RclipGUI

**Retrouvez vos photos grâce à leur contenu, pas à leur nom de fichier.**

Interface graphique Windows indépendante pour [rclip](https://github.com/yurijmikhalevich/rclip).

[![Windows x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-2563eb?style=flat-square)](https://github.com/neosoda/rclip/releases)
[![Version](https://img.shields.io/badge/RclipGUI-0.3.0-0d9488?style=flat-square)](desktop/RELEASE_NOTES.md)
[![MIT](https://img.shields.io/badge/licence-MIT-64748b?style=flat-square)](LICENSE)

[**Téléchargements**](https://github.com/neosoda/rclip/releases) · [English](README.md) · [Compilation](desktop/README.md) · [rclip original](https://github.com/yurijmikhalevich/rclip)

</div>

---

Une photo de vélo rouge dans une forêt ? Un chat sur un canapé ? Décrivez ce que vous cherchez. RclipGUI recherche les correspondances dans vos dossiers, sans importer vos photos, sans compte ni inférence cloud.

> Le moteur de recherche original est **rclip, créé par Yurij Mikhalevich et ses contributeurs**. RclipGUI est une interface indépendante qui lui ajoute une GUI Windows, un suivi de l'indexation, un filtre de pertinence, la traduction française hors ligne et deux formats de distribution.

## Deux versions, mêmes fonctions

| | Installateur | Portable |
| --- | --- | --- |
| Fichier | `RclipGUI-0.3.0-x64-setup.exe` | `RclipGUI-0.3.0-x64-portable.exe` |
| Utilisation | Installation classique | Double-clic sans installation |
| Menu Démarrer / désinstallation | Oui | Non |
| Composants inclus | Tous | Tous |
| Plateforme | Windows 10 / 11 x64 | Windows 10 / 11 x64 |

Les deux EXE embarquent rclip, OpenCLIP, OPUS-MT, leurs bibliothèques et WebView2 Fixed Version. La version portable pèse environ 1 Go selon le build. Le premier lancement extrait les composants dans le profil utilisateur. Aucun droit administrateur ni téléchargement complémentaire n'est prévu pour le traitement de photos locales.

## Fonctions

- Recherche par description ou image de référence.
- Traduction automatique français → anglais en local, désactivable.
- Exclusions sémantiques et filtre de pertinence réglable.
- Indexation incrémentale : compteurs, vitesse, durée et annulation.
- Galerie, miniatures, aperçu, export et copie des chemins.
- Dossiers locaux, lecteurs réseau, NAS et disques externes.
- Interface française, thèmes clair et sombre.

## Démarrer

1. Choisissez une édition dans les [Releases](https://github.com/neosoda/rclip/releases) lorsque les fichiers seront disponibles.
2. Lancez RclipGUI, sélectionnez un dossier puis cliquez sur **Indexer**.
3. Essayez « un vélo rouge », « un coucher de soleil sur la mer » ou « un chat noir sur un canapé ».
4. Ajustez le filtre de pertinence si nécessaire.

Le score est une similarité, pas une probabilité. Il peut exister des faux positifs ou des images manquées.

## Données et confidentialité

Les photos restent à leur emplacement d'origine. Les traitements IA sont conçus pour fonctionner localement ; l'accès à un NAS ou à un fichier cloud non synchronisé peut nécessiter un réseau. Les deux éditions partagent l'index et les préférences historiques du profil utilisateur. La désinstallation les conserve.

- Installateur : `%LOCALAPPDATA%\Programs\RclipGUI`
- Cache portable : `%LOCALAPPDATA%\RclipGUI\portable-cache`
- Index : `%LOCALAPPDATA%\fr.neosoda.neoclip\rclip`

## Compilation et statut

```powershell
cd desktop
npm install
npm run release:build
```

Les deux EXE et leurs SHA-256 sont générés dans `desktop/src-tauri/target/release/portable/`. La version 0.3.0 est une préversion : le démarrage du portable a été confirmé sur le PC du mainteneur, mais les essais sur un Windows vierge hors ligne, la signature et la revue de redistribution restent à finaliser.

[Guide technique](desktop/README.md) · [Notes de release](desktop/RELEASE_NOTES.md) · [Documentation originale](README.rclip.md)

**Licence MIT.** Merci à Yurij Mikhalevich et aux contributeurs de [rclip](https://github.com/yurijmikhalevich/rclip), ainsi qu'aux projets OpenCLIP, ONNX Runtime, OPUS-MT, Transformers.js, Rust, Tauri et React. RclipGUI n'est pas une distribution officielle de rclip.

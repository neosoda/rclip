# RclipGUI — rclip Desktop

Interface Windows 10/11 x64 pour la recherche sémantique locale avec rclip. Licence MIT.

## Utilisation — deux éditions

**Portable : RclipGUI-0.3.0-x64-portable.exe**. Double-cliquer : aucun assistant d'installation, aucun droit administrateur, aucun service, aucun raccourci ni enregistrement de désinstallation. Le lanceur autonome Rust extrait son archive embarquée au premier lancement dans `%LOCALAPPDATA%\RclipGUI\portable-cache\<hash>`, vérifie son SHA-256 et démarre l'interface. Les lancements suivants réutilisent ce cache. Le pack contient le moteur rclip du fork, ses DLL, les modèles OpenCLIP, le traducteur OPUS-MT et WebView2 Fixed Version x64. Le cache local est nécessaire, car le moteur natif et WebView2 utilisent de vrais fichiers ; ce n'est pas une application sans aucune écriture disque.

**Installateur : RclipGUI-0.3.0-x64-setup.exe**. Installation NSIS par utilisateur dans `%LOCALAPPDATA%\Programs\RclipGUI`, raccourcis dans le menu Démarrer et désinstallation Windows. Il inclut exactement les mêmes composants ; aucun téléchargement ni élévation de privilèges prévu. Les index et préférences ne sont pas supprimés à la désinstallation.

Les index et préférences restent dans le profil utilisateur historique (identifiant Tauri `fr.neosoda.neoclip` conservé pour compatibilité). Ils ne voyagent donc pas avec l'EXE sur une clé USB. Pour supprimer les binaires extraits, fermer l'application puis supprimer `%LOCALAPPDATA%\RclipGUI\portable-cache`. Ne pas supprimer le dossier historique des index si l'on souhaite les conserver.

## Build Windows x64

Prérequis de compilation uniquement : Node.js 22 récent, Rust stable, Git, CMake, NASM, Microsoft C++ Build Tools, accès Internet pour les téléchargements. Depuis `desktop` :

```powershell
npm install
npm run release:build
```

Sortie : `src-tauri/target/release/portable/` : les fichiers `RclipGUI-0.3.0-x64-portable.exe`, `RclipGUI-0.3.0-x64-setup.exe` et `SHA256SUMS.txt`. `npm run portable` et `npm run installer` produisent une seule édition. Pour compiler l’installateur, NSIS doit être disponible (`winget install --id NSIS.NSIS -e`). Le script compile Tauri sans installateur, récupère le CAB Microsoft Fixed Version x64 épinglé, contrôle la signature Authenticode de msedgewebview2.exe, compile le lanceur Rust et assemble le pack. Les DLL runtime redistribuables sont incluses. WebView2 Fixed Version doit être actualisé régulièrement par le mainteneur car il ne s'actualise pas automatiquement. Le lanceur applique les ACL Microsoft requises pour le sandbox WebView2 sur Windows 10. Le setup NSIS utilise le même dossier de préparation que le portable ; les deux éditions sont donc issues du même build avec WebView2 Fixed Version. Le nouveau pack n'est pas signé à ce stade ; SmartScreen peut avertir.

Le premier démarrage nécessite suffisamment d'espace disque dans le profil local pour décompresser tous les composants. Les dépendances de compilation ne sont pas requises sur l'ordinateur final. L'autonomie réelle doit être validée sur une machine Windows x64 propre hors ligne.

Développement : `npm run tauri dev` ; tests Rust : `npm run prepare:payload` puis `cargo test --manifest-path src-tauri/Cargo.toml`. Les fichiers de verrouillage Cargo et npm de la GUI et du lanceur restent à générer et commiter après un build validé.

## Fonctions

- Recherche texte, image de référence et exclusion sémantique ; indexation incrémentale, annulation et journal.
- Miniatures, aperçu, ouverture dans l'explorateur, export sans écrasement, copie des chemins, thème clair/sombre et préférences.
- Le score est une similarité brute et non une probabilité. Certains formats RAW/HEIC peuvent être trouvés sans miniature.
- Les requêtes en anglais peuvent mieux fonctionner que le français ; aucun support GPU supplémentaire n'est ajouté.

## Pertinence des résultats

rclip renvoie les N meilleurs candidats même lorsqu'aucun ne correspond réellement. RclipGUI filtre maintenant ces candidats localement : seuil indicatif initial de 0,25 pour une requête texte simple, 0,50 pour une image seule, désactivé pour les requêtes combinées dont les scores ne sont pas normalisés. Le curseur modifie immédiatement les résultats sans relancer le moteur. Les résultats peuvent être vides. Les scores ne sont pas des probabilités ; ces valeurs ne sont pas calibrées sur toutes les photothèques et ne garantissent pas la présence d'un objet. Privilégier les requêtes anglaises (ex. "a bicycle") avec le modèle actuel. Le moteur et les index restent inchangés.

Tests du filtre : `npm run test:relevance` (Node.js 22 récent).

## Traduction locale français → anglais

Activée par défaut pour les recherches en français, elle traduit le texte et les exclusions avant de les transmettre à OpenCLIP. Les images de référence, chemins et multiplicateurs rclip sont préservés. Désactiver la case pour saisir directement une requête anglaise. La requête traduite est affichée ; si la traduction échoue, l'application prévient et recherche avec le texte original. L'annulation interrompt aussi le worker de traduction.

Le modèle OPUS-MT de Helsinki-NLP, converti en ONNX par Xenova (révision 6b166a182780e118c997879d0ad5be4b53671644), utilise les poids quantifiés q8 et Transformers.js 3.8.1 dans un worker WebAssembly CPU. Les fichiers sont téléchargés et vérifiés au build (SHA-256 des deux poids), puis embarqués comme ressources locales de l'interface ; aucune API ni CDN à l'exécution. Le modèle et le runtime ajoutent environ 135 Mo avant compression. L'index existant est conservé. Le premier appel charge le modèle en mémoire, puis le worker le réutilise. Les fichiers générés public/translator/models et runtime ne sont pas commités.

Tests de préparation des requêtes : `npm run test:translation`. Recette Windows hors ligne : tester « un vélo rouge », une exclusion « personnes », une image seule, une recherche anglaise sans traduction, un échec et une annulation. Vérifier la traduction réelle et les ressources WASM dans WebView2 installé.

## Progression de l'indexation

Le moteur rclip du fork est compilé avec le protocole opt-in `RCLIP_DESKTOP_PROGRESS=1`. Il émet des événements JSON sur stderr, indépendants du terminal, tandis que stdout reste réservé aux résultats JSON. RclipGUI affiche les phases, les images parcourues, déjà à jour, actualisées et ignorées, le débit et l'ETA du parcours. Une absence de signal prolongée est signalée ; aucune progression fictive n'est affichée. La fin est confirmée uniquement par le code de sortie. Les index existants du pack restent compatibles.

Le build Windows nécessite également Git, CMake et NASM (voir `scripts/prepare-payload.ps1`). Il compile le moteur du fork depuis le Cargo.lock amont, avec le sous-module LibRaw, et réutilise le cache Cargo. Le moteur utilise les bibliothèques ONNX précompilées prévues pour le build de développement amont, et les DLL redistribuables Visual C++ x64 sont copiées depuis les Build Tools dans le dossier du moteur (pas depuis System32). Le SHA-256 du moteur compilé est enregistré dans NEOCLIP-BUILD.txt ; l'archive officielle vérifiée fournit les notices et le SBOM amont de référence, non un SBOM certifiant le nouveau binaire. Les modèles et WebView2 restent inclus. Avant diffusion publique, vérifier les notices et générer un SBOM propre au build.

## Recette avant publication

1. Vérifier build frontend, tests Rust et génération des deux EXE et vérification de leurs SHA-256.
2. Tester les deux éditions sur Windows x64 propre, sans rclip dans PATH et sans outils de développement. Désactiver le réseau avant le premier lancement et la première recherche sur un dossier local JPEG/PNG.
3. Vérifier l'indexation, la recherche texte et par image, l'annulation, l'export, le redémarrage et la conservation des données après mise à jour.
4. Tester un chemin avec espaces/accents et un partage réseau ; contrôler que les fichiers légaux sont bien présents. Tester également une mise à jour et la désinstallation du setup sans perte de l’index.

Moteur et icône issus de rclip (Yurij Mikhalevich et contributeurs). Les notices, le SBOM et les sources LibRaw officielles sont fournis avec le moteur. RclipGUI n'est pas une distribution officielle de rclip.

## Préparer la release GitHub

Après validation des deux EXE, depuis `desktop` :

```powershell
npm run release:build
# La commande suivante crée uniquement un brouillon de préversion, avec les deux EXE et les sommes SHA-256.
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/draft-release.ps1
```

Le tag dédié `rclipgui-v0.3.0` ne déclenche pas la chaîne de publication amont `v*`. Vérifier le brouillon puis publier manuellement après recette et revue des licences. Nécessite `gh` authentifié et un dépôt local sur `main` synchronisé avec le fork.

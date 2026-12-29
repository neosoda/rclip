# NeoClip — rclip Desktop

Interface Windows 10/11 x64 pour la recherche sémantique locale avec rclip. Licence MIT.

## Utilisation

Le fichier **NeoClip_0.2.0_x64-setup.exe** généré par le build est un installateur NSIS unique pour l'utilisateur courant. Il contient NeoClip, le binaire officiel rclip 5.1.6, les modèles OpenCLIP ONNX texte/image, le tokenizer et leurs notices, ainsi que l'installateur hors ligne WebView2. Aucun Scoop, Node.js, Rust, Python ou téléchargement de modèle requis chez l'utilisateur final. L'installation peut fonctionner sans Internet ; un accès au NAS ou au stockage cloud choisi reste nécessaire pour consulter ces fichiers. Aucun GPU spécifique requis.

Après installation, lancer NeoClip depuis le menu Démarrer, sélectionner le dossier et indexer ou rechercher. Le premier usage prépare une copie locale du modèle dans le profil utilisateur ; l'index et le cache restent dans ce dossier inscriptible, indépendamment du dossier d'installation. Les index d'une installation rclip autonome ne sont pas importés automatiquement.

## Build Windows x64

Prérequis de **compilation uniquement** : Node.js 22 LTS, Rust stable, Microsoft C++ Build Tools (Desktop development with C++), WebView2 pour le développement et une connexion Internet lors de la préparation des dépendances.

Depuis `desktop` :

```powershell
npm install
npm run tauri build
```

Le hook `prepare:payload` télécharge les versions épinglées du moteur et du modèle et contrôle les SHA-256 officielles du binaire, des modèles et du tokenizer ; les fichiers légaux du modèle proviennent de la révision Hugging Face épinglée. Le dossier généré `src-tauri/payload` n'est pas commité. Les modèles déjà téléchargés et valides sont réutilisés. Tauri ajoute WebView2 offlineInstaller au NSIS.

L'installateur se trouve dans `src-tauri/target/release/bundle/nsis/` (ou le dossier cible Cargo configuré). **Distribuer l'installateur**, pas le seul exécutable dans target/release, qui dépend des ressources adjacentes. Le pack est volontairement volumineux en raison des modèles IA et de WebView2. Il n'est pas signé à ce stade ; SmartScreen peut afficher un avertissement. ARM64 non pris en charge par ce build.

Développement : `npm run tauri dev` prépare également le payload. Pour tester Rust directement, exécuter `npm run prepare:payload` au préalable puis `cargo test --manifest-path src-tauri/Cargo.toml`. Les fichiers de verrouillage Cargo et npm devront être générés puis commités après une résolution locale validée.

## Fonctions

- Recherche texte, image de référence et exclusion sémantique ; indexation incrémentale, annulation et journal.
- Miniatures, aperçu, ouverture dans l'explorateur, export sans écrasement, copie des chemins, thème clair/sombre et préférences.
- Le score est une similarité brute et non une probabilité. Certains formats RAW/HEIC peuvent être trouvés sans miniature.
- Les requêtes en anglais peuvent mieux fonctionner que le français ; aucun support GPU supplémentaire n'est ajouté.

## Progression de l'indexation

NeoClip lance l'indexation dans une console virtuelle (ConPTY sous Windows) afin que la barre native de rclip reste active, puis lance la recherche JSON avec `--no-indexing`. Le nombre parcouru, total, débit et ETA sont affichés lorsqu'ils sont effectivement émis par le moteur. Le temps écoulé est mesuré localement. Un parcours à 100 % ne signifie pas que les calculs IA ou le commit sont terminés ; seul le succès du processus confirme la fin. Si les compteurs ne sont pas disponibles, l'indicateur reste indéterminé. Windows 10 version 1809 minimum pour ConPTY.

Tests du parseur : `npm run test:progress` (Node.js 22 récent).

## Recette avant publication

1. Vérifier build frontend, tests Rust et génération du NSIS.
2. Installer sur Windows x64 propre, sans rclip dans PATH et sans outils de développement. Désactiver le réseau avant l'installation et la première recherche sur un dossier local JPEG/PNG.
3. Vérifier l'indexation, la recherche texte et par image, l'annulation, l'export, le redémarrage et la conservation des données après mise à jour.
4. Tester un chemin avec espaces/accents et un partage réseau ; contrôler que les fichiers légaux sont bien installés.

Moteur et icône issus de rclip (Yurij Mikhalevich et contributeurs). Les notices, le SBOM et les sources LibRaw officielles sont fournis avec le moteur. NeoClip n'est pas une distribution officielle de rclip.

# NeoClip — rclip Desktop

Interface Windows 10/11 x64 pour la recherche sémantique locale avec rclip. Licence MIT.

## Utilisation

Le fichier **NeoClip_0.2.3_x64-setup.exe** généré par le build est un installateur NSIS unique pour l'utilisateur courant. Il contient NeoClip, le moteur rclip 5.1.6 compilé depuis le fork, les modèles OpenCLIP ONNX texte/image, le tokenizer et leurs notices, ainsi que l'installateur hors ligne WebView2. Aucun Scoop, Node.js, Rust, Python ou téléchargement de modèle requis chez l'utilisateur final. L'installation peut fonctionner sans Internet ; un accès au NAS ou au stockage cloud choisi reste nécessaire pour consulter ces fichiers. Aucun GPU spécifique requis.

Après installation, lancer NeoClip depuis le menu Démarrer, sélectionner le dossier et indexer ou rechercher. Le premier usage prépare une copie locale du modèle dans le profil utilisateur ; l'index et le cache restent dans ce dossier inscriptible, indépendamment du dossier d'installation. Les index d'une installation rclip autonome ne sont pas importés automatiquement.

## Build Windows x64

Prérequis de **compilation uniquement** : Node.js 22 LTS, Rust stable, Microsoft C++ Build Tools (Desktop development with C++), WebView2 pour le développement et une connexion Internet lors de la préparation des dépendances.

Depuis `desktop` :

```powershell
npm install
npm run tauri build
```

Le hook `prepare:payload` télécharge les versions épinglées du moteur et du modèle et contrôle les SHA-256 officielles de l'archive amont, des modèles et du tokenizer ; les fichiers légaux du modèle proviennent de la révision Hugging Face épinglée. Le dossier généré `src-tauri/payload` n'est pas commité. Les modèles déjà téléchargés et valides sont réutilisés. Tauri ajoute WebView2 offlineInstaller au NSIS.

L'installateur se trouve dans `src-tauri/target/release/bundle/nsis/` (ou le dossier cible Cargo configuré). **Distribuer l'installateur**, pas le seul exécutable dans target/release, qui dépend des ressources adjacentes. Le pack est volontairement volumineux en raison des modèles IA et de WebView2. Il n'est pas signé à ce stade ; SmartScreen peut afficher un avertissement. ARM64 non pris en charge par ce build.

Développement : `npm run tauri dev` prépare également le payload. Pour tester Rust directement, exécuter `npm run prepare:payload` au préalable puis `cargo test --manifest-path src-tauri/Cargo.toml`. Les fichiers de verrouillage Cargo et npm devront être générés puis commités après une résolution locale validée.

## Fonctions

- Recherche texte, image de référence et exclusion sémantique ; indexation incrémentale, annulation et journal.
- Miniatures, aperçu, ouverture dans l'explorateur, export sans écrasement, copie des chemins, thème clair/sombre et préférences.
- Le score est une similarité brute et non une probabilité. Certains formats RAW/HEIC peuvent être trouvés sans miniature.
- Les requêtes en anglais peuvent mieux fonctionner que le français ; aucun support GPU supplémentaire n'est ajouté.

## Pertinence des résultats

rclip renvoie les N meilleurs candidats même lorsqu'aucun ne correspond réellement. NeoClip filtre maintenant ces candidats localement : seuil indicatif initial de 0,25 pour une requête texte simple, 0,50 pour une image seule, désactivé pour les requêtes combinées dont les scores ne sont pas normalisés. Le curseur modifie immédiatement les résultats sans relancer le moteur. Les résultats peuvent être vides. Les scores ne sont pas des probabilités ; ces valeurs ne sont pas calibrées sur toutes les photothèques et ne garantissent pas la présence d'un objet. Privilégier les requêtes anglaises (ex. "a bicycle") avec le modèle actuel. Le moteur et les index restent inchangés.

Tests du filtre : `npm run test:relevance` (Node.js 22 récent).

## Traduction locale français → anglais

Activée par défaut pour les recherches en français, elle traduit le texte et les exclusions avant de les transmettre à OpenCLIP. Les images de référence, chemins et multiplicateurs rclip sont préservés. Désactiver la case pour saisir directement une requête anglaise. La requête traduite est affichée ; si la traduction échoue, l'application prévient et recherche avec le texte original. L'annulation interrompt aussi le worker de traduction.

Le modèle OPUS-MT de Helsinki-NLP, converti en ONNX par Xenova (révision 6b166a182780e118c997879d0ad5be4b53671644), utilise les poids quantifiés q8 et Transformers.js 3.8.1 dans un worker WebAssembly CPU. Les fichiers sont téléchargés et vérifiés au build (SHA-256 des deux poids), puis embarqués comme ressources locales de l'interface ; aucune API ni CDN à l'exécution. Le modèle et le runtime ajoutent environ 135 Mo avant compression. L'index existant est conservé. Le premier appel charge le modèle en mémoire, puis le worker le réutilise. Les fichiers générés public/translator/models et runtime ne sont pas commités.

Tests de préparation des requêtes : `npm run test:translation`. Recette Windows hors ligne : tester « un vélo rouge », une exclusion « personnes », une image seule, une recherche anglaise sans traduction, un échec et une annulation. Vérifier la traduction réelle et les ressources WASM dans WebView2 installé.

## Progression de l'indexation

Le moteur rclip du fork est compilé avec le protocole opt-in `RCLIP_DESKTOP_PROGRESS=1`. Il émet des événements JSON sur stderr, indépendants du terminal, tandis que stdout reste réservé aux résultats JSON. NeoClip affiche les phases, les images parcourues, déjà à jour, actualisées et ignorées, le débit et l'ETA du parcours. Une absence de signal prolongée est signalée ; aucune progression fictive n'est affichée. La fin est confirmée uniquement par le code de sortie. Les index existants du pack restent compatibles.

Le build Windows nécessite également Git, CMake et NASM (voir `scripts/prepare-payload.ps1`). Il compile le moteur du fork depuis le Cargo.lock amont, avec le sous-module LibRaw, et réutilise le cache Cargo. Le moteur utilise les bibliothèques ONNX précompilées prévues pour le build de développement amont, et les DLL redistribuables Visual C++ x64 sont copiées depuis les Build Tools dans le dossier du moteur (pas depuis System32). Le SHA-256 du moteur compilé est enregistré dans NEOCLIP-BUILD.txt ; l'archive officielle vérifiée fournit les notices et le SBOM amont de référence, non un SBOM certifiant le nouveau binaire. Les modèles et WebView2 restent inclus. Avant diffusion publique, vérifier les notices et générer un SBOM propre au build.

## Recette avant publication

1. Vérifier build frontend, tests Rust et génération du NSIS.
2. Installer sur Windows x64 propre, sans rclip dans PATH et sans outils de développement. Désactiver le réseau avant l'installation et la première recherche sur un dossier local JPEG/PNG.
3. Vérifier l'indexation, la recherche texte et par image, l'annulation, l'export, le redémarrage et la conservation des données après mise à jour.
4. Tester un chemin avec espaces/accents et un partage réseau ; contrôler que les fichiers légaux sont bien installés.

Moteur et icône issus de rclip (Yurij Mikhalevich et contributeurs). Les notices, le SBOM et les sources LibRaw officielles sont fournis avec le moteur. NeoClip n'est pas une distribution officielle de rclip.

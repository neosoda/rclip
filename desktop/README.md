# NeoClip — rclip Desktop

Une interface Windows locale pour le moteur rclip 5.x, indépendante du code amont. L'interface ne possède ni serveur, ni base de données supplémentaire, ni API distante. rclip conserve son index et met lui-même à jour les fichiers ajoutés, modifiés ou supprimés.

## Installation et lancement en développement (Windows 10/11 x64)

Prérequis : Node.js 22 LTS, Rust stable (rustup), Microsoft C++ Build Tools avec le workload Desktop development with C++, WebView2 Runtime, et rclip 5.x (5.1.6 est la version du fork à l'introduction de cette GUI).

1. Installer rclip : `scoop install rclip` ou télécharger le MSI officiel sur https://github.com/yurijmikhalevich/rclip/releases. Vérifier `rclip --version` dans un nouveau terminal.
2. Depuis le dépôt : `cd desktop`.
3. `npm install`.
4. `npm run tauri dev`.

Si rclip n'est pas détecté, ouvrir Paramètres et choisir l'exécutable officiel rclip.exe. Un exécutable rclip portable placé à côté de NeoClip.exe est également détecté. Le premier lancement de rclip peut télécharger le modèle OpenCLIP. Les recherches et images restent ensuite sur la machine, sauf accès au stockage réseau choisi. L'interface interdit les URL d'images distantes.

## Construire / vérifier

Depuis desktop :
- `npm run build` : vérification TypeScript et build frontend.
- `cargo test --manifest-path src-tauri/Cargo.toml` : tests du backend.
- `npm run tauri build` : exécutable Windows et installateur NSIS dans src-tauri/target/release/bundle/nsis.

Le moteur officiel n'est pas redistribué dans le MSI/NSIS de cette première version : il s'installe séparément pour conserver ses notices et son cycle de mise à jour. Pour une distribution portable, placer le binaire NeoClip issu du build et l'ensemble des fichiers de la distribution portable officielle rclip (notices incluses) dans le même dossier ; WebView2 reste nécessaire. Les fichiers de verrouillage Cargo et npm devront être générés puis commités après une première résolution locale validée.

## Fonctions

- Dossier local, disque externe ou partage réseau accessible par Windows.
- Indexation incrémentale, recherche texte, image de référence et exclusion sémantique.
- Résultats classés par score brut de similarité ; ce score n'est pas une probabilité ni un pourcentage.
- Annulation, journal stderr, miniatures à la demande, aperçu, ouverture dans l'explorateur.
- Sélection multiple, copie des chemins et export sans écrasement (les collisions de noms sont ignorées et comptées).
- Paramètres persistants sur la machine, thème clair/sombre et raccourci Ctrl+F.

L'indexation utilise `rclip --index-only`. La recherche utilise `rclip --json --top N`, éventuellement `--no-indexing`, et les arguments natifs d'addition/soustraction. Les processus sont lancés sans shell. Aucun fichier source n'est modifié. Les images RAW, HEIC et certains autres formats peuvent être trouvées par rclip mais ne pas avoir de miniature dans NeoClip ; leur ouverture externe reste disponible. La qualité des requêtes françaises dépend du modèle ; essayer l'anglais si besoin. Aucun support GPU supplémentaire n'est ajouté par la GUI.

## Recette Windows à réaliser avant publication

1. Build frontend, tests Rust et build NSIS.
2. Tester un dossier contenant des JPEG/PNG, puis un chemin avec espaces/accents et un partage UNC ou lecteur réseau.
3. Vérifier la première indexation, une nouvelle image, une suppression, la recherche texte et la recherche par image.
4. Vérifier annulation, erreurs, ouverture, export sans écrasement, redémarrage et persistance.
5. Installer le NSIS sur Windows 10/11 avec WebView2 et rclip officiels.

Licence MIT, voir le LICENSE à la racine. Moteur et icône issus de rclip (Yurij Mikhalevich et contributeurs). NeoClip n'est pas une distribution officielle de rclip.

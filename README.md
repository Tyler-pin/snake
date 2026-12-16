# Snake — application hors ligne

Jeu du Snake en PWA (Progressive Web App) : une fois installée, elle fonctionne **entièrement sans connexion internet**.

## Installer sur PC (Windows / macOS / Linux)

1. Ouvrez le site hébergé (GitHub Pages ou autre) dans **Chrome** ou **Edge**.
2. Cliquez sur l'icône d'installation **⊕** dans la barre d'adresse, ou menu ⋮ → « Installer Snake ».
3. L'application s'ouvre dans sa propre fenêtre, avec son icône dans le menu Démarrer / Launchpad.
4. Après la première ouverture, plus besoin d'internet : tout est mis en cache localement.

## Jouer

- **Flèches** ou **ZQSD** : diriger le serpent
- **Espace** : démarrer / pause
- Sur mobile : glissez le doigt
- Le record est sauvegardé localement

## Tester en local

```bash
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

(Le service worker exige un serveur HTTP : ouvrir le fichier directement ne suffit pas pour l'installation.)

## Fichiers

- `index.html` / `style.css` / `game.js` — le jeu (canvas, score, record, vitesse progressive)
- `manifest.webmanifest` — manifeste PWA (mode standalone, icônes)
- `sw.js` — service worker : pré-cache de tous les fichiers, fonctionne hors ligne

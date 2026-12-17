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
- Sur mobile : glissez le doigt ou utilisez les flèches à l'écran
- 3 niveaux de difficulté (vitesse de départ et accélération différentes)
- Le record est sauvegardé par difficulté, localement
- Bouton 🔊 pour couper les effets sonores

## Architecture

- `game.js` — classe `Game` (machine à états `READY / RUNNING / PAUSED / OVER`),
  boucle `requestAnimationFrame` à pas de temps fixe, file de virages (anti-demi-tour),
  sons WebAudio générés à la volée (aucun asset), rendu net sur écrans haute densité (DPR)
- **Rendu réaliste** : pelouse générée procéduralement (brins, taches de lumière, vignettage),
  serpent dessiné en tube continu lissé (Catmull-Rom) avec déplacement interpolé entre les cases,
  ondulation du corps, écailles, dégradés d'éclairage (lumière venant du haut-gauche),
  ombre portée douce, tête détaillée (yeux à pupille verticale, langue bifide),
  pomme avec dégradé, reflet, tige, feuille et ombre, particules à la capture
- `style.css` — interface responsive, pavé directionnel sur écrans tactiles, safe-area iOS

## Tester en local

```bash
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

(Le service worker exige un serveur HTTP : ouvrir le fichier directement ne suffit pas pour l'installation.)

## Fichiers

- `index.html` / `style.css` / `game.js` — le jeu (canvas, score, record, difficultés, sons)
- `manifest.webmanifest` — manifeste PWA (mode standalone, icônes)
- `sw.js` — service worker : pré-cache de tous les fichiers, fonctionne hors ligne

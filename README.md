# Deckount

A [Decky Loader](https://decky.xyz) plugin that shows [GG.deals](https://gg.deals) prices directly on Steam store pages, **keyshops included**.

*🇫🇷 [Version française plus bas](#français)*

For each game you see the current price and the historical low, for both official stores and keyshops, with a link to the GG.deals page.

Choose where prices appear in the plugin settings: below the game images, below the purchase options, or in a floating bar that stays on screen while you scroll.

> Based on [Deckdeals](https://github.com/ebdevag/optideck-deckdeals) by Optideck. Prices are provided by [GG.deals](https://gg.deals). Unofficial project, not affiliated with GG.deals or Valve.

## Requirements

- Decky Loader 4.0.0 or later
- A free GG.deals API key, created on [gg.deals/settings](https://gg.deals/settings/)

## Install

1. Decky menu → gear icon → **General** → turn on **Developer mode**.
2. **Developer** tab → **Install Plugin from URL**, and enter:
   ```
   https://github.com/Dasloh/decky-deckount/releases/latest/download/Deckount.zip
   ```
3. Decky menu → **Deckount** → paste your API key → **Test key**.

## Updates

The plugin checks this repository for a new release shortly after startup, then every 6 hours, and notifies you once per version. Install it from the plugin panel: Decky asks you to confirm, then checks the file's SHA-256 before installing. Your settings are kept.

## Prices do not show up?

Stay on the game's store page, open the plugin panel and press **Store diagnostics**. Include the result when you [open an issue](https://github.com/Dasloh/decky-deckount/issues).

## Privacy

Your API key is stored on your Steam Deck and sent only to `api.gg.deals`. Update checks contact GitHub. Nothing else is collected.

## Languages

English, French, Spanish, Russian, Simplified Chinese, Japanese, Arabic. The Steam language is used by default.

## Build

```sh
npm ci
npm run package   # creates out/Deckount.zip and out/update.json
```

To publish a release, raise `version` in both `package.json` and `plugin.json`, then push to `main`. GitHub Actions does the rest.

## Credits and license

Derived from [Deckdeals](https://github.com/ebdevag/optideck-deckdeals) by Optideck, licensed under GPL-3.0. Modified in 2026: GG.deals as the price source, a new store page detection and injection method, settings, translations and updates.

This plugin is distributed under the [GPL-3.0](LICENSE).

---

## Français

Un plugin [Decky Loader](https://decky.xyz) qui affiche les prix [GG.deals](https://gg.deals) sur les pages du magasin Steam, **keyshops compris** : prix actuel et plus bas historique, boutiques officielles et keyshops. L'affichage se règle : sous les images du jeu, sous les options d'achat, ou en bandeau flottant.

> Prix fournis par [GG.deals](https://gg.deals). Projet non officiel, sans lien avec GG.deals ni Valve.

**Prérequis** : Decky Loader 4.0.0 ou plus, et une clé API gratuite créée sur [gg.deals/settings](https://gg.deals/settings/).

**Installation**

1. Menu Decky → roue crantée → **General** → activer **Developer mode**.
2. Onglet **Developer** → **Install Plugin from URL**, puis saisir :
   ```
   https://github.com/Dasloh/decky-deckount/releases/latest/download/Deckount.zip
   ```
3. Menu Decky → **Deckount** → coller la clé API → **Tester la clé**.

**Mises à jour** : le plugin te prévient quand une nouvelle version est publiée ici. Tu l'installes depuis son panneau, en confirmant dans Decky. Tes réglages sont conservés.

**Les prix ne s'affichent pas ?** Reste sur la page du jeu, ouvre le panneau du plugin et appuie sur **Diagnostic magasin**. Joins le résultat à ton [signalement](https://github.com/Dasloh/decky-deckount/issues).

**Crédits** : dérivé de [Deckdeals](https://github.com/ebdevag/optideck-deckdeals) par Optideck, sous licence GPL-3.0. Ce plugin garde la même [licence](LICENSE).

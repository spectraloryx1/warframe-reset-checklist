# WarframeHub

A checklist of Warframe's daily and weekly tasks, with reset countdowns, live void fissures and a 3D Origin System map. It works on desktop and iPhone. Ticks are saved in your browser, or in an account if accounts are set up.

## Files

- `index.html`: the page, the task list and the reset clocks
- `live.js`: void fissures, Sortie, Archon Hunt, Circuit choices and Teshin's offer from the [Warframe community feed](https://github.com/WFCD/warframe-status)
- `calendar.js`: the 1999 Calendar panel: this week's to-dos, prizes and overrides, from the same feed
- `baro.js`: Baro Ki'Teer's visits and stock, from the same feed. `baro-items.json` has the names and pictures of what he sells
- `map.js`: the 3D star map, drawn with three.js
- `sync.js`: sign-in and syncing between devices, with [Firebase](https://firebase.google.com)
- `sync-config.js`: the Firebase project's public settings. Accounts are off while they are empty
- `firestore.rules`: who can read and write saved lists. Publish it in the Firebase console
- `fonts/`: the site's fonts and their licences
- `img/`: task art, with the Circuit's Warframes and weapons in `img/pick/`

There is no build step. To run it locally, serve the folder with any static server, such as `npx http-server`.

## Credits

This is an unofficial, non-commercial fan project, not affiliated with Digital Extremes. Warframe and its art belong to Digital Extremes. Task images come from [warframe-items](https://github.com/WFCD/warframe-items). three.js is under the MIT licence.

Fonts are under the [SIL Open Font License 1.1](https://openfontlicense.org), with licence texts in `fonts/`: Reset Titling (titles and countdowns, our modified version of [Antonio](https://github.com/googlefonts/antonioFont)), [Alegreya SC](https://github.com/huertatipografica/Alegreya) (planet names) and [Roboto](https://github.com/googlefonts/roboto-classic) (text). None are taken from the game.

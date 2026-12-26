# WarframeHub

A checklist of Warframe's daily and weekly tasks, with reset countdowns, live void fissures and a 3D Origin System map. It works on desktop and iPhone. Ticks are saved in your browser, or in an account if accounts are set up.

## Files

- `index.html`: the checklist page and the reset clocks
- `mastery.html`, `mastery.js`, `mastery.css`: the Mastery page, with every item that gives mastery and what is owned and mastered
- `mastery-items.js`: that list of items. Keep its order, because import links count on it
- `state.js`: what both pages share: the tasks, the saved state and the Circuit's rotations. `style.css` has the shared looks
- `live.js`: void fissures and the Sortie from [Tenno Tools](https://tenno.tools), and Archon Hunt, Circuit choices and Teshin's offer from the [Warframe community feed](https://github.com/WFCD/warframe-status)
- `week.json`: a copy of that feed's answers for one week, used while the feed is down
- `feed/` and `.github/workflows/feed.yml`: an hourly job that reads Warframe's own data and writes the same parts to `now.json` on the branch `data`, also for when the feed is down
- `calendar.js`: the 1999 Calendar panel: this week's to-dos and prizes, from the same feed
- `baro.js`: Baro Ki'Teer's visits and stock, from the same feed. `baro-items.json` has the names and pictures of what he sells
- `map.js`: the 3D star map, drawn with three.js
- `sync.js`: sign-in and syncing between devices, with [Firebase](https://firebase.google.com)
- `sync-config.js`: the Firebase project's public settings. Accounts are off while they are empty
- `firestore.rules`: who can read and write saved lists. Publish it in the Firebase console
- `fonts/`: the site's fonts and their licences
- `img/`: task art, with the Circuit's Warframes and weapons in `img/pick/` and the Mastery page's items in `img/m/`

There is no build step. To run it locally, serve the folder with any static server, such as `npx http-server`.

## Credits

This is an unofficial, non-commercial fan project, not affiliated with Digital Extremes. Warframe and its art belong to Digital Extremes. Task images come from [warframe-items](https://github.com/WFCD/warframe-items). three.js is under the MIT licence.

Fonts are under the [SIL Open Font License 1.1](https://openfontlicense.org), with licence texts in `fonts/`: Reset Titling (titles and countdowns, our modified version of [Antonio](https://github.com/googlefonts/antonioFont)), [Alegreya SC](https://github.com/huertatipografica/Alegreya) (planet names) and [Roboto](https://github.com/googlefonts/roboto-classic) (text). None are taken from the game.

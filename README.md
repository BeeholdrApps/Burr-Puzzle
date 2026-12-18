# Burr Puzzle (prototype)

Take a burr of 6 or 12 pieces apart. Slide the pieces to find out what's holding what, and pull each one free.

Double-click `index.html` to play. It runs in the browser, with nothing to install.

## Controls

| Do this | To |
|---|---|
| Drag a piece | Slide it. It stops when it hits another piece |
| Pull a piece all the way out of the knot | Free it. It only disappears once it's completely clear, and you can let go and grab it again on the way |
| Drag the background (or right-drag anywhere), or use the arrow keys | Turn the puzzle |
| Mouse wheel | Zoom |
| Light bulbs, or H | Use a hint: the piece to move next glows and nudges the way it should go, and you can see through the others |
| R | Restart the puzzle |
| Esc | Back to the title screen |

If you pull on a piece that's stuck, the whole burr gives a little and knocks.

**Hints:** you get 3 each time you start a puzzle (`HINTS` in `game.js`). A hint is for one move. It shows which piece to slide and in which direction, not how far, and it keeps showing until you've slid it far enough. The other pieces are see-through while you look around, so you can see what's holding the glowing one. They turn solid while you drag a piece (`seeThrough` in `draw.js` sets how faint they get). You only see each hint once: it's over when you've made the move, moved another piece or gone back, and it doesn't return.

**Counting moves:** one move is one piece sliding any distance in a straight line. Sliding the same piece further along that line is still the same move, and putting it straight back takes the move back.

You can't get permanently stuck: every slide can be undone by sliding back, and taking a piece out only makes more room.

## Screens

- **Title:** Play continues the puzzle you're in, or starts the first one you haven't solved. The burr beside the menu takes itself apart after 5 seconds, and stays laid apart until you come back to this screen. It's one that isn't among the puzzles (`KINDS` in `screens.js`). It stays still if your device is set to reduce motion.
- **Puzzles:** solved ones are wooden blocks, with your best score. You can play them in any order. Copy my results copies your best scores with both burrs as text, to paste into the feedback form.
- **How to play:** four things to try on a practice burr. Your own puzzle is kept as you left it.
- **Settings:** which burr you play with (6 or 12 pieces), theme, sound, wood, and erasing your results. The sun and moon switch changes between light and dark on every screen. The switch with the two burrs does the same for 6 and 12 pieces, except while you play. Until you use it, the game follows your device.
- **The result:** once every piece is free, they come back laid apart so you can see their notches.

The two burrs each have their own puzzles, practice burr and title burr. A puzzle you're halfway through is kept while you visit other screens swap to the other burr, or close the page. It's saved after every move and hint, like your results and settings.

## How it works
There is no physics. Every piece is a list of whole grid cells, and it can slide until one of its cells would land on another piece's. That's why a perfectly snug fit is no problem.

All sticks are 2 × 2 × 10 cells. Notches are one voxel each, and can be anywhere in the middle 4 cells of a stick's length. That part of a stick is 4 columns of 4 voxels.

**The burr with 12 pieces** works the same way, with two pairs of sticks in each direction instead of one (`LAYOUTS` in `burr.js`). Its notches can be in the middle 6 cells. The numbers below are for the burr with 6 pieces. With 12, sticks compete for 80 voxels, and the pieces in a code are called 0 to 9, a and b.

**Every piece is one solid stick.** Its two ends are always joined by voxels that touch face to face. The thinnest possible connection is 4 voxels in a straight column, which leaves 12 notches. A zigzag is fine too, and needs at least 5 voxels. The finder only makes pieces like that, and the game skips any puzzle with a piece that would fall apart.

A puzzle is a code with one character for each voxel in the middle, saying which piece (0 to 5) it belongs to, or `.` for an empty one. The first 32 are voxels that two or three sticks compete for. The other 24 can only belong to one stick, and can be left out of the code when they're all filled.

**The notches are hidden until you start sliding.** The 32 voxels that sticks compete for are all inside the assembled burr. The other 24 are on its surface, so the finder never notches those. Every assembled puzzle therefore looks exactly the same from outside. It also means a piece in these puzzles has at most 10 notches: one with all 12 would leave a hole you can see.

## Files

| File | What it does |
|---|---|
| `burr.js` | The rules: the shapes, when a piece can slide, and the solver |
| `levels.js` | The puzzles, for each burr |
| `draw.js` | The 3D drawing. `LOOK` at the top has the woods, the light and the starting view |
| `game.js` | Dragging, counting moves, hints, sound. `FEEL` at the top has the settings for how dragging feels |
| `screens.js` | The screens around the game, the themes, and where the burr sits on each screen |
| `style.css` | The look of the menus. The light and dark colors are at the top |
| `tools/finder.html` | Finds new puzzles. Double-click it, pick a burr and a difficulty, try out what it finds, and copy the ones you like into `levels.js` |
| `tools/search.js` | The same search in the background, so several can run at once. Finding puzzles with 12 pieces takes long |
| `feedback-form.pdf` | The form for play testers to fill in. Made by `tools/make-feedback-form.ps1`: change the texts in there and run it again for a new one |
| `tools/make-playtest-zip.ps1` | Makes `burr-puzzle-playtest.zip`, next to the game's folder, to send to play testers: only the game and the form. Run it again after changing the game |

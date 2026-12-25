# Crossword tiles for DemonX Design

Turn a list of names into laser-ready tiles. Pick a layout:

- **Crossword:** names share tiles where their letters match. The plugin tries many arrangements and lists up to 50 different ones that join the most names, with the most compact first. Press **Next** and **Previous** in the picture to step through them; **Arrange words** also goes to the next one. A layout you moved by hand stays in the list, marked "moved", so you can look at others and come back. If some names cannot join, it tells you how many separate groups there are.
- **One solid piece:** the same crossword cut as a single piece of wood. Only the outside edge and the enclosed openings are cut. Where two tiles meet, a line is engraved instead, so it looks like separate tiles pushed together. The plugin tells you if some words do not touch and would come out as their own piece. Tiles that meet only at a corner are not joined there.
- **Loose tiles:** every letter gets its own tile, in rows, like the tiles of a word game.

Then pick a **shape** to arrange the names in: rectangle, heart, circle, oval, house, tree, star, hexagon, or diamond. To use any other shape, draw or import it in Design, select it, open the plugin, and pick **My shape**. The tiles go inside it, right where it is.

Press **Use the biggest tiles that fit** to fill the shape. If the names do not fit when you change something else, the plugin makes the tiles smaller and tells you.

Drag a word to move it, or open **Exact word positions**. To rotate a word between across and down, click it and press the space bar, which also works while you drag it, or right-click it and pick **Rotate**. The right-click menu can change the number on that tile too. Scroll over the picture to zoom in, and drag the background to move around; **Fit** shows everything again. **Add vectors to Design** puts editable shapes on the Design tab. One Undo removes them.

| Setting | What it does |
|---|---|
| Names | One per line, up to 30, with 2 to 18 letters each. Spaces, hyphens, apostrophes, and accents are dropped: "Mary Jane" becomes MARYJANE. |
| Insert blank tile | Adds a `_` where you are typing. Each one is a tile with no letter and no points: MARY_ANN has one in the middle. On a line of its own it is an extra tile, and in a crossword you can drag it anywhere, such as between two words. Two or more on a line make a row that can cross a blank in a name: they share that tile, like two names share a letter. |
| Board width and height | The area to fill. A shape is made as large as this area allows. It starts 5 mm inside the edges of your laser or canvas page. |
| Tile side | The edge of each square tile. |
| Font, style, and weight | **Single line** letters are the fastest: the laser traces them once. Press **Use this computer's fonts** once to pick an installed font; after that they are listed when the plugin opens. Fonts, and single line letters with a heavier weight, are filled in by engraving. Weight makes any font lighter or bolder. The font needs plain capital letters and numbers. |
| Adjust letter position and size | Letters line up in the middle of the tile in any font. These sliders move all of them together or change their size, in percent of the tile. **Reset** goes back. The plugin tells you if letters run into their point values. |
| Gap between tiles | The space between tiles. With a gap of 0, tiles share edges and each edge is cut once, so the tiles arrive as straight cut lines instead of squares. For one solid piece, the gap is engraved instead of cut: each one is a closed shape that runs up to 1 mm past the cut edge, so the engraving is clean right up to it. A gap of 0 makes thin scored lines. |
| Cut the shape's outline | Adds the edge of the shape as a cut. It turns on when you pick a shape other than the rectangle. |
| Add point values | Adds a small number to each tile, using the usual English letter values. |
| Numbers on a word | Change the number on any tile, blank ones too. Click a word in the picture to see its numbers, or double-click a tile to go straight to its box. Type 0 to 99, or leave the box empty for no number. For a birth year, add a row of four blanks and type 2, 0, 2, 7. These numbers show even when **Add point values** is off. Where two words cross there is one tile with one number. **Reset numbers** goes back to the usual ones. |

Your names, sizes, and the layout on screen are remembered on this computer for the next time you open the plugin.

## Before you run the job

- **Set the power.** DemonX Design gives new layers the same power and speed. Lower the letter layer, and **Crossword lines** for a solid piece, so they mark the wood instead of cutting it.
- **Check the layer order.** Letters and lines come first, then the tiles or the solid piece, then the board, so the wood is marked before anything is cut loose. If your design already has these layers in another order, the plugin tells you. When you use **My shape**, move your shape's layer to the end so it is cut last.
- The plugin does not drive the laser or set power and speed.

Changes in each version are in [CHANGELOG.md](CHANGELOG.md).

## Install

This plugin needs DemonX Design 0.6.3 or newer. In **Settings > Plugins**, type `github.com/pricklyguy/DX-plugins/tree/main/crossword-tiles` and press **Install**, then turn it on and open it. **Check for update** finds new versions. To install from a zip, zip the contents of `crossword-tiles/` so `plugin.json` is at the archive root. The plugin has no server code, and everything it needs is in its folder.

## Add a shape

Add one entry to the list in `shapes.mjs`: an id, a name, and its corner points in order. The button, the sizing, and the layout rules follow from that, and the tests check every shape in the list.

## Included libraries

`vendor/` holds [opentype.js](https://github.com/opentypejs/opentype.js) 2.0.0 (MIT), which reads fonts, and [clipper-lib](https://www.npmjs.com/package/clipper-lib) 6.4.2 (Boost Software License 1.0), which joins and thickens outlines. DemonX Design uses the same versions.

## Check

From `crossword-tiles/`, run `node --test test/*.test.mjs` (Node 20 or newer). Then open the plugin in DemonX Design, arrange the sample names, move one word, and add the vectors. Confirm that the new shapes appear on the Design tab and one Undo removes them.

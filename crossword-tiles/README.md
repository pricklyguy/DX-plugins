# Crossword tiles for DemonX Design

Create a crossword of names as laser-ready vector tiles. The plugin lays out the names automatically, then lets you drag a word or set its row, column, and direction. The preview shows the actual tile and letter paths. **Add vectors to Design** places each unique tile outline on a cut layer and each letter on a score layer; the shapes remain editable in DemonX Design. A square board outline is optional.

Enter 2 to 18 letters (A–Z) per name, one name per line. **Board side** is the width and height of the square workpiece in millimeters. **Tile side** is each square's edge. **Channel gap** is the space between adjacent tiles. The plugin does not drive the laser or set machine power and speed. Check the layer settings and preview before running a job.

## Install

This plugin needs a DemonX Design build with the `demonx:add-shapes` plugin message. Copy `crossword-tiles/` into DemonX Design's plugins folder as `crossword-tiles`, then use **Settings > Plugins > Refresh > Turn on > Open**. The plugin has no server code or dependencies. To install from a zip, zip the contents of `crossword-tiles/` so `plugin.json` is at the archive root. A GitHub repository install points to an individual plugin repository; this multi-plugin repository can be used by copying this folder or installing its zip.

## Check

From `crossword-tiles/`, run `node --test test/*.test.mjs` (Node 20 or newer). Then open the plugin in DemonX Design, arrange the sample names, move one word, and add the vectors. Confirm that the new shapes appear on the Design tab and one Undo removes them.

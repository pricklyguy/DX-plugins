# Crossword tiles for DemonX Design

Turn a list of names into laser-ready tiles. Pick a layout:

- **Crossword:** names share tiles where their letters match. The plugin tries many arrangements and keeps the one that joins the most names. Press **Arrange words** again to look for another. If some names cannot join, it tells you how many separate groups there are.
- **Loose tiles:** every letter gets its own tile, in rows, like the tiles of a word game.

Then pick a **shape** to arrange the names in: rectangle, heart, circle, oval, house, tree, star, hexagon, or diamond. To use any other shape, draw or import it in Design, select it, open the plugin, and pick **My shape**. The tiles go inside it, right where it is.

Press **Use the biggest tiles that fit** to fill the shape. If the names do not fit when you change something else, the plugin makes the tiles smaller and tells you.

Drag a word to move it, or open **Exact word positions**. **Add vectors to Design** puts editable shapes on the Design tab. One Undo removes them.

| Setting | What it does |
|---|---|
| Names | One per line, up to 30, with 2 to 18 letters each. Spaces, hyphens, apostrophes, and accents are dropped: "Mary Jane" becomes MARYJANE. |
| Board width and height | The area to fill. A shape is made as large as this area allows. It starts 5 mm inside the edges of your laser or canvas page. |
| Tile side | The edge of each square tile. |
| Gap | The space between tiles. With a gap of 0, tiles share edges and each edge is cut once, so the tiles arrive as straight cut lines instead of squares. |
| Cut the shape's outline | Adds the edge of the shape as a cut. It turns on when you pick a shape other than the rectangle. |
| Add point values | Adds a small number to each tile, using the usual English letter values. |

Your names, sizes, and layout are remembered on this computer for the next time you open the plugin.

## Before you run the job

- **Set the power.** DemonX Design gives new layers the same power and speed. Lower the **Crossword letters** layer so it marks the letters instead of cutting them.
- **Check the layer order.** Letters come first, then tiles, then the board, so letters are marked before tiles are cut loose. If your design already has these layers in another order, the plugin tells you. When you use **My shape**, move your shape's layer to the end so it is cut last.
- The plugin does not drive the laser or set power and speed.

## Install

This plugin needs a DemonX Design build with the `demonx:add-shapes` plugin message. Copy `crossword-tiles/` into DemonX Design's plugins folder as `crossword-tiles`, then use **Settings > Plugins > Refresh > Turn on > Open**. To install from a zip, zip the contents of `crossword-tiles/` so `plugin.json` is at the archive root. The plugin has no server code or dependencies.

## Add a shape

Add one entry to the list in `shapes.mjs`: an id, a name, and its corner points in order. The button, the sizing, and the layout rules follow from that, and the tests check every shape in the list.

## Check

From `crossword-tiles/`, run `node --test test/*.test.mjs` (Node 20 or newer). Then open the plugin in DemonX Design, arrange the sample names, move one word, and add the vectors. Confirm that the new shapes appear on the Design tab and one Undo removes them.

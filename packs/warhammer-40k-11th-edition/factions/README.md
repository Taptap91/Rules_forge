Drop a faction `.xlsx` made by the HTML2Excel converter (Wahapedia Factions layout) here. RulesForge's
reader (see `structuredFromWorkbook` in `js/excel.js`) recognises this format by its own `Datasheets`
sheet - this is now the only format the app reads for a 40K faction pack.

Each file dropped here needs a matching `faction` component entry in `packs/index.json`, with its `file`
pointing at `warhammer-40k-11th-edition/factions/<name>.xlsx` - see the Adeptus Custodes entry for an
example. There's no conversion pipeline for this folder: files land here, and in the catalog, by hand
once the HTML2Excel converter has made them.

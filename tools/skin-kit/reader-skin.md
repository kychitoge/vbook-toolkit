# vBook reader skins

A **skin** dresses the text reader of vBook (Android / iOS / desktop): page colours, a header
and footer of its own, pictures, colours that change with the time of day. It is a folder with a
`skin.json` and its pictures, zipped and imported in the app. This file explains every field of
`skin.json`, how the app draws it, and what makes a skin look good — enough for a person or an
AI to write one. A complete minimal skin is at the end.

---

## 1. What a skin can and cannot do

**Can:** colours (text, page background, any named token), colours changing through the day,
a day/night palette, pictures (whole page, bands, corners), picture sets picked by an expression
(per chapter / page / hour), text from templates (book name, chapter title, page n/m,
percentages, roman numerals…), rectangles / lines / circles with fill, CSS linear / radial gradients, stroke, radius,
progress bars, built-in paper textures, per-layer conditions (first page of a chapter, dark mode,
time range, any expression), **any value as an expression** (colour, opacity, position, size…),
a taller header on a chapter's opening page (`body.firstTop`), groups of layers repeated with an
index and turned / scaled / moved (a fan of cards, a row of nine marks), the clock as text and
the battery level.

**Cannot (don't try):** custom fonts (only `serif`, `sans`, `mono` or the reader's font),
animation, blur/shadows as properties, per-paragraph decoration, vertical text,
changing the text's font/size/line spacing, nine-slice frames (`type: "frame"` is parsed but not
drawn), JavaScript/HTML, network access. Pictures are drawn as given: bake effects into them.

The reading text itself is the app's: the skin only sets its **box** (`body`) and its **colour**
(`text` token).

## 2. Package layout

```
my_skin/
  skin.json        required
  preview.jpg      a picture of a page in the skin, 480×640 (3:4), shown in the skin list
  images/…         the pictures it uses (PNG with alpha, WebP or JPEG for big / photographic ones)
```

- `id` (in `skin.json`): `[A-Za-z0-9_-]{1,64}`. Importing a skin with the same `id` replaces it.
- Paths in `skin.json` are relative to the folder. Absolute paths, `..`, `:` are rejected (the
  layer draws nothing).
- Package (zip) ≤ 32 MB, unpacked ≤ 128 MB. **Aim for < 150 KB**: skins are downloaded on phones.
- A zip may hold the files at its root or inside one folder.

## 3. skin.json — top level

```json
{
  "schema": 1,
  "minApp": 1,
  "id": "my_skin",
  "version": 1,
  "name": { "en": "My Skin", "vi": "Skin của tôi" },
  "description": { "en": "One sentence.", "vi": "Một câu." },
  "author": "vBook",
  "preview": "preview.jpg",
  "tokens": { "background": "#f4efe4", "text": "#2a2420" },
  "timeline": [],
  "palettes": [],
  "body": { "top": 110, "bottom": 72, "left": 30, "right": 30 },
  "imageSets": {},
  "layers": []
}
```

| Key | Type / default | Meaning |
|---|---|---|
| `schema` | int, 1 | Always 1. |
| `minApp` | int, 1 | Feature level the skin needs; a higher one than the app's is refused (hidden in the store, not imported). **1**: everything but what follows. **2**: expressions as values (§7.1), `when.if`, `body.firstTop`, `time.text`, `battery`, `group` layers (§6.6). Set 2 when the skin uses any of these, so older apps don't show it half-drawn. |
| `id` | string | See §2. |
| `version` | int, 1 | Bump on every change you share: installed copies of a store skin are offered an update. |
| `name`, `description` | `{lang: string}` | `en` is the fallback. Give `en` and `vi`. Name ≤ ~20 chars (shown under a 58 dp tile). |
| `author` | string | Shown as "by …". |
| `preview` | path | Picture in the package, shown in the skin list. |
| `tokens` | `{name: colour}` | §5. |
| `timeline` | `[{at, tokens}]` | §5. |
| `palettes` | `[{when, tokens}]` | §5. |
| `body` | `{top,bottom,left,right,firstTop}` dp, defaults 48/40/24/24 | The text box, in from the page's safe edges. Replaces the user's margins while the skin is worn; the app's own header/footer is hidden — yours go in the `top` / `bottom` bands. `firstTop` (level 2): the text's top on a chapter's **opening page** only, when it needs a taller header (a banner there, a slim running head on the pages after). That page holds less text; at most half the text height. Paged reading only (scrolling ignores it). The `body` / `top` anchors follow it on that page. |
| `imageSets` | `{name: {pattern, count}}` | §6.3. |
| `layers` | array | §6. |

Unknown keys are ignored. A layer with an
unknown or bad `type` is skipped, the rest of the skin still works.

## 4. Geometry

All lengths are **dp** (≈ 1/160 inch). A phone page is ~360–430 dp wide, 700–900 dp tall; a
tablet / unfolded foldable shows **two pages side by side**, each drawn with the full skin;
landscape makes pages short and wide. Design for any size.

Four anchor boxes per page:

```
┌──────────── page (whole page, inside display cutouts) ────────────┐
│  top band  = page top … body top          (height = body.top)     │
│  ┌──────────────────── body (the text) ───────────────────────┐   │
│  │ left/right = body.left / body.right in from the page edges │   │
│  └────────────────────────────────────────────────────────────┘   │
│  bottom band = body bottom … page bottom  (height = body.bottom)  │
└────────────────────────────────────────────────────────────────────┘
```

`rect` places a layer inside its anchor, CSS-absolute style (dp, may be negative = outside):

| Given on an axis | Result |
|---|---|
| `left` + `right` | pinned both sides; `width` ignored |
| `left` (+ `width`) | from the left; no width → stretches to the right edge |
| `right` (+ `width`) | from the right; no width → stretches to the left edge |
| `width` only | centred |
| nothing | fills the axis |

Same for `top` / `bottom` / `height`. `rect: {}` = the whole anchor box.
Idiom: paper behind the text = `"anchor":"body", "rect":{"left":-14,"right":-14,"top":-12,"bottom":-12}`.

Status bar: the page box excludes display cutouts only. Readers usually hide the status bar, but
when it shows it overlaps the first ~24 dp of the top band on phones without a cutout — keep
important header text below `top: 14`, and give `body.top` ≥ ~90 when the top band holds a header.

## 5. Colours

A colour value is one of:
- `#rrggbb` or `#rrggbbaa` (alpha last, CSS order);
- a token name (`"muted": "glow"`), followed up to 4 levels;
- either with an opacity suffix: `"ink@55%"`, `"#ffffff@16%"`.

Tokens the **app** reads: `text` (the book's text colour) and `background` (page colour under all
layers). Also: `paper` is the base colour of `texture` layers (fallback `background`); `accent`
outlines the highlighted picture of a `set`. Every other name is yours (`gold`, `ink`, `faint`…).

Resolution order, later wins: `tokens` → `timeline` (at the current time) → each `palettes` entry
whose `when` holds, in order.

**timeline**: stops `{ "at": "HH:mm", "tokens": {…} }`. Between two stops every colour is blended
(Oklab), wrapping round midnight; the clock moves in 15-minute steps. Each stop should list every
token that changes. To **switch** rather than blend (day → night with light text on dark), put two
stops ≤ 15 min apart:

```json
"timeline": [
  { "at": "00:00", "tokens": NIGHT }, { "at": "05:15", "tokens": NIGHT },
  { "at": "05:30", "tokens": DAWN },  { "at": "09:00", "tokens": DAY },
  { "at": "17:00", "tokens": DAY },   { "at": "18:30", "tokens": DUSK },
  { "at": "19:45", "tokens": DUSK },  { "at": "20:00", "tokens": NIGHT }
]
```

Never blend `text` from dark to light across an hour: mid-way the text and the page are the same
grey. Colours that don't affect legibility (sky, fog, accents) may blend freely.

**palettes**: `{ "when": {"dark": true}, "tokens": NIGHT }` — the app's dark mode. Add one whenever
the day colours are light.

E-ink devices: every colour becomes black or white and pictures, sets and textures are not drawn.
The skin must still read as text + lines.

## 6. Layers

Common keys:

| Key | Default | Meaning |
|---|---|---|
| `type` | — | `image`, `set`, `text`, `shape`, `texture`, `group` |
| `anchor` | `page` (`texture`: `body`) | `page`, `body`, `top`, `bottom` (§4) |
| `rect` | `{}` | §4 |
| `z` | `-1` image/shape/texture, `1` set/text | `< 0` under the text, `≥ 0` over it. Same side: drawn in array order (later on top). |
| `opacity` | `1` | 0..1; `0` = never drawn. |
| `when` | always | `{pages, dark, time, if}`, all given must hold: `pages` `"first"` (a chapter's opening page) / `"other"`; `dark` bool (app dark mode); `time` `"HH:mm-HH:mm"` (wraps midnight if end < start; with no clock a time condition is false); `if` (level 2) an expression that must be true, e.g. `"{page.index > 1 && !dark}"`. |

Layers over the text (`z ≥ 0`) must not cover the body except as a faint overlay (the Terminal
scanlines at 22 % are the limit).

Layers reaching an edge of the page (a side at 0 of the `page` anchor, or a fill) are drawn on
to the screen's edge, under the status bar and the display cutout; text layers stay inside.

### 6.1 image
`{"type":"image","src":"images/x.png","fit":"crop"}` — `fit`: `crop` (cover, cut the overflow;
default), `contain` (whole picture, letterboxed), `fill` (stretch). No tiling: draw a big enough
picture.

### 6.2 shape
`shape`: `rect` (default) | `line` (horizontal through the box's middle; needs `stroke`) | `circle`.
`fill`, `fillEnd` (vertical gradient fill → fillEnd), `gradient` (below), `stroke`, `strokeWidth`
(dp, 1), `radius` (dp corner), `progress` (expression 0..1: drawn to that share of its width —
progress bars). Typical: track `fill:"faint"` + bar `fill:"accent", progress:"chapter.progress"`
with the same rect.

**`gradient`** — a CSS gradient over the shape; it wins over `fill` / `fillEnd`:

```
linear-gradient([<angle> | to <side> [<side>]], <stop>, <stop>, …)
radial-gradient([circle | ellipse] [<extent>] [at <x> <y>], <stop>, <stop>, …)
<stop>  = <colour> [<percent>]
```

- Colours are skin colours: tokens, `#rrggbb[aa]`, `@NN%`, and `transparent`. Up to 16 stops;
  stops without a position are spread evenly, as in CSS.
- Angle: `deg`, `turn`, `rad`, `grad`; `0deg` points up, `90deg` right, default `180deg` (down).
  `to right`, `to bottom left`… — a corner follows the box's proportions, as in CSS.
- Radial: `circle` or `ellipse` (default); extent `farthest-corner` (default), `closest-side`,
  `farthest-side`, `closest-corner`; position `at 70% 20%`, `at top right`, `at center`.
- Not supported: `repeating-…`, `conic-gradient`, lengths in px for stops or radii.
- On a progress bar the gradient covers the whole box and the bar shows its share of it.
- E-ink: a gradient is not drawn.
- **Keep a `fill` too**: apps from before gradients ignore `gradient` and draw `fill` instead.

```json
{ "type":"shape", "anchor":"page", "rect":{}, "z":-3, "fill":"background",
  "gradient":"linear-gradient(135deg, sky, fog@60% 45%, paper)" },
{ "type":"shape", "anchor":"page", "rect":{}, "z":-3,
  "gradient":"radial-gradient(circle at 80% 8%, glow, transparent 35%)" }
```

### 6.3 set — a picture picked by an expression
```json
"imageSets": { "moon": { "pattern": "moon/moon-{i}.png", "count": 8 } },
{ "type":"set", "set":"moon", "pick":"chapterSeed % 8", "count":1, "anchor":"top",
  "rect":{"right":22,"top":14,"width":56,"height":56} }
```
- `pattern`: `{i}` → index, `{i:2}` → zero-padded to 2. `count` ≤ 128 pictures.
- `pick`: expression for the first index (wraps modulo the set size).
- `count` (row length, ≤ 32), `gap` (dp, 4), `radius` (dp, 2), `highlight` (0-based slot drawn
  whole with an `accent` outline; others at `dim`, 0.45; null = all whole). Each slot is
  `(width − gap·(count−1)) / count` wide, full height, pictures cropped to it.
- Uses: a card per chapter (`chapterSeed % N`), a frame per page (`page.index - 1`), per hour
  (`time.hour`, 24 frames — sun/moon crossing the sky).

### 6.4 text
```json
{ "type":"text", "value":"{chapter.title}", "anchor":"top",
  "rect":{"left":28,"right":110,"top":40,"height":26}, "size":17, "color":"ink", "weight":600 }
```
`value` (template: literal text with `{expression}` parts), `size` (sp, 4–96, default 12),
`color` (default `text`), `font` (`serif`/`sans`/`mono`; omitted = the reader's font), `weight`
(100–900), `italic`, `align` (`start`/`center`/`end`; mirrored for RTL), `letterSpacing` (sp),
`maxLines` (1–8; overflow ends in "…"). Text is vertically centred in its box — give `height`
≈ size × 1.5. `\n` breaks a line (needs `maxLines` ≥ 2).

### 6.5 texture
`{"type":"texture","texture":"aged","anchor":"page","rect":{},"opacity":0.4,"z":-2}` —
`texture`: `paper`, `do` (mulberry paper), `linen`, `aged`; `radius`. It paints the `paper`
token **opaquely** then the grain: put it right after the page colour, under the pictures, and
use `opacity` to dose it. Night: lower it (0.1–0.2) with a second layer under a `time` condition.

### 6.6 group (level 2)

Layers drawn together in the group's box, each placed in it as in a page (their own `anchor` and
`z` are ignored: the group's count). `repeat` copies, each with `i` (0-based) and `n` among the
values its layers read; each copy turned `rotate` degrees, scaled by `scale` and moved by
`translateX` / `translateY` dp round the box's centre — those may read `i` too.

```json
{ "type": "group", "anchor": "bottom", "rect": {"left": 20, "right": 20, "top": 10, "height": 40},
  "z": 1, "repeat": 9, "layers": [
    { "type": "shape", "shape": "circle", "rect": {"left": "{i * 40}", "width": 34, "height": 34},
      "fill": "{i == floor(book.progress * 9) ? 'gold' : 'muted'}" },
    { "type": "text", "value": "{pick(i, '炼','筑','丹','婴','化','虚','合','乘','劫')}",
      "rect": {"left": "{i * 40}", "width": 34, "height": 34}, "align": "center", "font": "serif" } ] }

{ "type": "group", "anchor": "page", "rect": {"right": 40, "top": 40, "width": 120, "height": 170},
  "repeat": 2, "rotate": "{i == 0 ? -12 : 6}", "translateX": "{i == 0 ? -40 : 0}",
  "layers": [ { "type": "image", "src": "cards/card-{i}.png", "fit": "contain" } ] }
```

Limits: 4 levels of groups, 64 layers in a group, `repeat` ≤ 32, 256 layers drawn by one group
and 512 by the whole skin on a page — past them the group (or layer) is skipped.

## 7. Expressions

Used in `{…}` of text values, `set.pick`, `shape.progress`. Numbers, `'strings'`, `true/false`,
`+ - * / %`, `== != < <= > >=`, `&& || !`, `a ? b : c`, parentheses, the functions below. No
assignment, loops, member access. Max 512 chars. Errors give `""` (or the fallback), never crash.

| Variable | Value |
|---|---|
| `book.name`, `chapter.title` | strings |
| `chapter.index`, `chapter.count` | 1-based / total |
| `page.index`, `page.count` | 1-based page in the chapter / pages in it |
| `chapter.progress`, `book.progress` | 0..1 |
| `chapterSeed` | stable 32-bit hash of (book, chapter) — "random but fixed" per chapter |
| `first`, `dark` | booleans |
| `time.hour` (0–23), `time.minute` (minutes since midnight), `dayProgress` (0..1) | 15-minute steps |
| `phase` | `'dawn'` 05–08, `'day'` 08–17, `'dusk'` 17–20, `'night'` |
| `time.text` (level 2) | `"21:05"`; a skin using it is updated every minute (others every 15) |
| `battery` (level 2) | 0–100; empty when unknown |
| `i`, `n` (level 2) | inside a `group`: this copy's index (0-based), the number of copies |

| Function | Result |
|---|---|
| `percent(x)` | `42.5%` |
| `roman(n)` | `XII` (1–3999) |
| `pad(n, w)` | `007` |
| `upper(s)` | upper case |
| `pick(i, a, b, …)` | the i-th (wrapping) of the choices |
| `if(c, a, b)` | a or b |
| `min max clamp(x,lo,hi) lerp(a,b,t) floor round abs sin` | maths |

Examples: `"{page.index} / {page.count}"`, `"{roman(chapter.index)} · {upper(book.name)}"`,
`"{pick(chapterSeed % 4, 'Xuân', 'Hạ', 'Thu', 'Đông')}"`,
`"{phase == 'night' ? 'NIGHT WATCH' : 'DAY WATCH'}"`.

### 7.1 Values as expressions (level 2)

Any of these may be written as one `{…}` expression instead of a number, worked out per page:
`opacity`, `size`, `weight`, `letterSpacing`, `maxLines`, `strokeWidth`, `radius`, `gap`, `dim`,
`highlight`, `count`, `rotate`, `scale`, `translateX`, `translateY`, `repeat`, and every side or
size of `rect`:

```json
{ "type": "text", "value": "{page.index}", "size": "{first ? 20 : 12}", "opacity": "{dark ? 0.6 : 1}",
  "rect": {"left": "{24 + (page.index - 1) % 5 * 30}", "top": 10, "width": 40, "height": 20} }
```

Colours, `src`, `set` and `gradient` may hold `{…}` parts anywhere, like a text's value:
`"fill": "{i == realm ? 'gold' : 'muted'}"`, `"src": "realm/{floor(book.progress * 9)}.png"`.
A value that doesn't work out (bad syntax, not a number) falls back to the plain field's.

## 8. Pictures

- Use only pictures you may share: your own, public domain or CC0. No game textures, film stills,
  characters or logos. Note where each comes from.
- Vector art (SVG) rasterised to PNG works well; render it with a browser (e.g. Chrome headless
  screenshot) — some converters drop strokes on unfilled shapes.
- Size for the place it's drawn: a picture across the top band should be about 7× as wide as tall
  (e.g. 1820×260) so `crop` cuts the sides, not the sky; whole-page overlays about 720×1280.
- PNG with alpha for line art and anything with transparent parts; WebP (quality ~85) for large or
  photographic pictures. Check transparency survived the export.
- Pixel art: draw each art pixel as a 4–8 px square so it stays crisp when scaled up.

## 9. Design rules

1. **One surface.** Header, footer and page share one tone. A dark band around a light sheet of
   paper reads as two things stuck together. If the day page is light, the header is light too.
2. **Text never over busy art.** Leave clear sky behind header text; put scenery under or beside
   it. Over a picture, use a solid/opaque pill behind the text.
3. **Contrast ≥ 4.5 : 1** for `text` on its background at **every** timeline stop and in the
   dark palette. Labels on light skies use `ink`/`muted`, not white.
4. **Switch, don't blend, day ↔ night** (§5). Provide a dark palette.
5. **Restraint.** One focal picture (corner branch, moon, cameo), small labels (8–10 sp,
   letter-spaced caps), one accent colour. Whole-page overlays (petals, snow, stars) at 30–90 %
   under the paper card, not over the text.
6. **Body card.** A card (`shape` with `fill`, `radius`) behind the body (`"anchor":"body","rect":{"left":-14,"right":-14,"top":-12,"bottom":-12}`) gives
   text a calm ground on top of scenery.
7. **Readable header hierarchy:** kicker (tiny caps) → chapter title (15–17, weight 600–700) →
   book name (9–10, muted).
8. **Footer:** page `n / m` or a folio, a progress line, book percent — 8.5–12 sp.

## 10. Making and trying one

1. Make a folder, write `skin.json` (start from the example at the end), add the pictures.
2. Zip it. In the app: open a book → Settings → **Skin store ›** → the upload icon at the top →
   pick the zip. It is installed and worn at once; import it again after each change (same `id`
   replaces it). A file that isn't a valid skin is refused with a message.
3. Look at it on a phone in portrait, in a two-page spread (tablet / landscape), and in day **and**
   night (switch the app to dark mode; the timeline follows the device clock).
4. Make `preview.jpg`: a screenshot of a page of a real-looking book (not "test" text), portrait,
   status bar cropped, 480×640.
5. Hold a skin in the list to delete it (or update it, for store skins).

## 11. Checklist

- [ ] `id` set; `version` bumped after a change; `en` + `vi` name and description.
- [ ] `minApp: 2` if it uses expressions as values, `when.if`, `firstTop`, `time.text`, `battery` or groups.
- [ ] No text over busy pictures without a card or pill behind it; header text ≥ `top: 14`.
- [ ] Day, dusk, night and dark mode all legible; day ↔ night switches, not blends.
- [ ] Two-page spread and short landscape pages look right.
- [ ] Pictures may be shared; transparent where they should be; package small.
- [ ] `preview.jpg` 480×640 from a real-looking page.

## 12. A minimal skin

Paper page, header (book name kicker + chapter title + accent rule), footer (progress line,
page n/m, book percent), texture lighter at night, day/night switch and a dark palette:

```json
{
 "schema": 1,
 "minApp": 1,
 "id": "template",
 "version": 1,
 "name": { "en": "Template", "vi": "Mẫu" },
 "description": { "en": "A calm paper page with a title header and a progress footer.", "vi": "Trang giấy dịu, tiêu đề trên, tiến độ dưới." },
 "author": "vBook",
 "preview": "preview.jpg",
 "tokens": {
  "background": "#f4efe4",
  "text": "#2a2420",
  "ink": "#2a2420",
  "accent": "#a0522d",
  "paper": "background",
  "muted": "ink@55%",
  "faint": "ink@14%"
 },
 "timeline": [
  { "at": "00:00", "tokens": { "background": "#1c1916", "text": "#e6dccb", "ink": "#e6dccb", "accent": "#d98a5c" } },
  { "at": "05:15", "tokens": { "background": "#1c1916", "text": "#e6dccb", "ink": "#e6dccb", "accent": "#d98a5c" } },
  { "at": "05:30", "tokens": { "background": "#f4efe4", "text": "#2a2420", "ink": "#2a2420", "accent": "#a0522d" } },
  { "at": "19:45", "tokens": { "background": "#f1e6d2", "text": "#2a2420", "ink": "#2a2420", "accent": "#a0522d" } },
  { "at": "20:00", "tokens": { "background": "#1c1916", "text": "#e6dccb", "ink": "#e6dccb", "accent": "#d98a5c" } }
 ],
 "palettes": [
  { "when": { "dark": true }, "tokens": { "background": "#1c1916", "text": "#e6dccb", "ink": "#e6dccb", "accent": "#d98a5c" } }
 ],
 "body": { "top": 100, "bottom": 64, "left": 30, "right": 30 },
 "layers": [
  { "type": "texture", "texture": "paper", "anchor": "page", "rect": {}, "opacity": 0.35, "z": -2, "when": { "dark": false, "time": "05:30-20:00" } },
  { "type": "texture", "texture": "paper", "anchor": "page", "rect": {}, "opacity": 0.12, "z": -2, "when": { "time": "20:00-05:30" } },
  { "type": "text", "value": "{upper(book.name)}", "anchor": "top", "rect": { "left": 28, "right": 28, "top": 22, "height": 14 }, "size": 8.5, "color": "accent", "letterSpacing": 2, "font": "serif" },
  { "type": "text", "value": "{chapter.title}", "anchor": "top", "rect": { "left": 28, "right": 28, "top": 40, "height": 26 }, "size": 16, "color": "ink", "weight": 600 },
  { "type": "shape", "anchor": "top", "rect": { "left": 28, "top": 74, "width": 48, "height": 2 }, "fill": "accent", "z": 1 },
  { "type": "shape", "anchor": "bottom", "rect": { "left": 30, "right": 30, "top": 16, "height": 1.5 }, "fill": "faint", "z": 1 },
  { "type": "shape", "anchor": "bottom", "rect": { "left": 30, "right": 30, "top": 16, "height": 1.5 }, "fill": "accent", "progress": "chapter.progress", "z": 1 },
  { "type": "text", "value": "{page.index} / {page.count}", "anchor": "bottom", "rect": { "top": 28, "width": 120, "height": 18 }, "size": 11, "color": "ink", "align": "center" },
  { "type": "text", "value": "{percent(book.progress)}", "anchor": "bottom", "rect": { "right": 30, "top": 30, "width": 90, "height": 14 }, "size": 9, "color": "muted", "align": "end" }
 ]
}
```

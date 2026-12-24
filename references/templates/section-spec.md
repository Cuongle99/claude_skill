# Section spec — `<section-slug>`

- Run: `<run-id>`
- Source type: `figma | demo | mixed | import-html | import-image`
- Source reference: `<Figma node URL/name OR reference.json path + section index>`
- Baseline hash / captured at: `<hash>` / `<timestamp>`
- Baseline image(s) / state: `<reference.json path; section screenshot path per viewport; governing state (slider slide, overlays dismissed)>`
- Frame size (Figma): `<width x height>`; spacing to surrounding parts: `<gap/padding above, below, sides; parent Auto Layout>`
- Viewport plan: compare `<desktop=WxH ...>` against baseline image; responsive-only `<tablet=WxH, mobile=WxH ...>` (technical/responsive checks only — never failed for missing sample image)
- Target profile/hook candidate: `<profile name/id>` → `<hook>` → `<content key/id>`
- Scope this turn: one section (`<name>`) — other sections listed below are out of scope
- Governing source per aspect (layout / colors / typography / copy / interactions / responsive):
  - `<aspect>`: `<source>` (`Figma` / `demo baseline` / `user instruction`)

## 1. Page section list & hook mapping

| # | Section name | Target hook | Order in hook | In scope this turn? |
| ---: | --- | --- | ---: | --- |
| 1 | ... | displayHome | append | yes/no |

## 2. Measurements and style table

Desktop/tablet/mobile values must come from measurements of the design source at that exact viewport (Figma frame, demo computed style/baseline); measured values always win over general conventions. Only when the source has **no measurement for that viewport** may you propose a value — write `PROPOSAL` explicitly in the `Source & confidence` column for every proposed value. Every row must name the intended Leo control (or "SCSS gap" with reason).

| Area / element | Desktop | Tablet | Mobile | Source & confidence | Intended control / SCSS gap |
| --- | --- | --- | --- | --- | --- |
| Section/container: width, height/min-height, bg, overlay, padding, margin, gap to neighbours | ... | ... | ... | Figma / demo computed / estimate | Section controls (`layout`, `content_width`, `gap`, `padding`, `margin`, background...) |
| Columns: count, ratios, gap, alignment, order | ... | ... | ... | ... | Column controls (`_column_size`, `_inline_size`, ...), inner section slider |
| Each text type (tag): font, size, weight, line-height, letter-spacing, transform, color, max-width, align, margins | ... | ... | ... | ... | Widget content/typography controls |
| Buttons/CTA: size, padding, colors, radius, border, icon, hover/focus | ... | ... | ... | ... | Widget controls |
| Images/media: src/asset, ratio, object-fit, crop/position, radius, alt, responsive variant | ... | ... | ... | ... | Media/image controls |
| Dividers/shapes/icons: size, color, spacing | ... | ... | ... | ... | Widget controls |
| Surrounding spacing: node before/after, parent Auto Layout gap/padding (do not double count) | ... | ... | ... | ... | Parent section/column controls |

Notes on source measurements:

- Figma Auto Layout gap/padding belongs to the parent; record where spacing comes from before choosing Column margin/padding vs gap.
- Demo computed styles are measurements of the rendered page, not CSS to paste; map each value to a control or a named SCSS gap.
- For banners with background images, record desktop height and decide `height=min-height` + `custom_height` (or none if natural height matches); never carry desktop height to mobile.

## 3. Content inventory

| Element | Text/copy | Link (real target) | Type (static / product / category / brand / blog / menu / search / cart / login / other dynamic) | Notes / data needed |
| --- | --- | --- | --- | --- |
| Heading | ... | ... | static | ... |
| CTA | ... | ... | static | real URL, no `#` |

## 4. Media inventory

| # | Purpose/placement | Source | Type (new homepage media vs existing shop data) | Responsive variants | Staging file / upload plan | Final public URL |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | Hero background | demo baseline / Figma export | new homepage media → Shopify Files | desktop, mobile | stage at `tmp/homepage-images/...`, upload + verify | pending |

- New homepage media never uses theme/module/PrestaShop uploads or demo hotlinks.
- Product/brand/category/blog images stay as real shop data URLs.

## 5. Interactions and states

| Element | Behavior/state (hover/focus/click/open/tab/slider/sticky) | Observed from | Intended widget/module behavior | QA check planned |
| --- | --- | --- | --- | --- |
| Menu | hover/open, mega dropdown | demo/prototype | LeoBootstrapmenu group | click/open + expectVisible |
| Slider | autoplay, arrows/dots, breakpoint groups | ... | LeoSlideshow source__desktop/tablet/mobile | controls + group per viewport |

## 6. Proposed Leo mapping (high level)

- Section: `<layout/major settings>`
- Column(s): `<ratios>`
- Widgets: `<widgetType>` × `<purpose>`
- Decisions needed before build:
  - Product List template: `<ask user via products list>` / not needed
  - New media upload: `<files, destination, confirmation needed>` / none
  - Module data: `<menu/slideshow/blog ids or create plan>` / none
  - SCSS gaps: `<class, property, why controls cannot do it>` / none
  - Source conflicts / scope questions: `<...>` / none

## 7. Open questions / uncertainty

- ...

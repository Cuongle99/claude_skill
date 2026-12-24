# LeoBootstrapmenu (blueprint conventions)

- **Binding:** `LeoBootstrapmenu.source` = real menu group randkey (or `'n'` for none); module data workflow in `references/modules/menu.md` / **leo-module-data**. Never invent randkeys.
- **Breakpoint gap (`992px–1024px`):** `megamenu.tpl` collapses at `<= 991px` while Elementor tablet CSS starts at `<= 1024px` — handle `992px–1024px` (desktop layout) separately from `<= 991px` (single-row mobile with hamburger flush right).

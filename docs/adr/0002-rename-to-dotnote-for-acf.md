# Rename to Dotnote for ACF, with a `dotnote` prefix

Supersedes the name chosen in ADR 0001; the clean-rewrite decision there still stands.

The WordPress.org review (December 2026) pended our submission because "Hotspot Field for ACF" (`hotspot-field-for-acf`) is too close to the existing "Image Hotspots Field for ACF" (`image-hotspots-field-for-acf`). We rename the plugin **Dotnote for ACF**, slug `dotnote-for-acf`: "Dotnote" is a coined term (a dot with a note) that no plugin or product we found uses, and it stays clear of the category's "Pin…", "Pic…" and "Spot…" names (PinSpot, PicPoints, PixMapr). "for ACF" at the end is the pattern the reviewers accept for naming a trademark without implying affiliation; the readme says outright that the plugin is not affiliated with ACF or WP Engine. We rejected the reviewers' AI suggestion "Toms15 Interactive Image Markers for ACF": it would tie the name to a username, and without the prefix it reads as generic next to "Interactive Image Map" plugins.

Because nothing is released yet, everything global takes the `dotnote` prefix now, while it costs nothing: namespace `Dotnote`, text domain and asset handles `dotnote-for-acf`, shortcode `[dotnote]`, functions `dotnote_render()` and `dotnote_render_hotspots()`, CSS custom properties `--dotnote-*` and classes `.dotnote` / `.dotnote-editor`, DOM event `dotnote:open`, and the ACF field type name `dotnote_hotspot`. The domain language does not change: editors still see a "Hotspot" field type, and Hotspot, Hotspot Field and the other glossary terms keep their meaning.

## Consequences

- The slug is permanent once WordPress.org approves it; the reply to the review must ask explicitly for `dotnote-for-acf` to be reserved.
- The GitHub repository becomes `Toms15/dotnote-for-acf`; the version stays 1.0.0, since no earlier version was ever published.
- Renaming any of these identifiers after release would break sites (stored field groups, theme code, CSS overrides), so they are fixed from 1.0.0 on.

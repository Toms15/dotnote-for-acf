# Our own post selector, not ACF's Post Object UI

The Hotspot editor is our own JavaScript, which adds and removes one row per Hotspot on the fly. ACF's Post Object and Relationship UI is built for fields declared in a field group; creating one inside each dynamic row would lean on undocumented ACF internals that can change in any ACF release. We build our own searchable selector on the WordPress REST API (`/wp/v2/search`), which is public and documented, and drop the post-1.0 idea of reusing ACF's UI.

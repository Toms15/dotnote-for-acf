![Dotnote for ACF](.wordpress-org/banner-1544x500.png)

# Dotnote for ACF

[![CI](https://github.com/Toms15/dotnote-for-acf/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Toms15/dotnote-for-acf/actions/workflows/ci.yml)
[![Licence: GPLv2 or later](https://img.shields.io/badge/licence-GPLv2%2B-blue.svg)](https://www.gnu.org/licenses/gpl-2.0.html)
![WordPress 6.8+](https://img.shields.io/badge/WordPress-6.8%2B-21759b.svg)
![PHP 8.3+](https://img.shields.io/badge/PHP-8.3%2B-777bb4.svg)
![ACF 6.6+](https://img.shields.io/badge/ACF-6.6%2B-00a0d2.svg)
[![WordPress.org plugin version](https://img.shields.io/wordpress/plugin/v/dotnote-for-acf.svg)](https://wordpress.org/plugins/dotnote-for-acf/)
[![WordPress.org active installs](https://img.shields.io/wordpress/plugin/installs/dotnote-for-acf.svg)](https://wordpress.org/plugins/dotnote-for-acf/)
[![WordPress.org rating](https://img.shields.io/wordpress/plugin/rating/dotnote-for-acf.svg)](https://wordpress.org/plugins/dotnote-for-acf/)

Get it from the WordPress.org plugin directory: <https://wordpress.org/plugins/dotnote-for-acf/>

An [Advanced Custom Fields](https://www.advancedcustomfields.com/) field type that lets editors mark points of interest (**Hotspots**) on an image, and lets visitors open each one to read about it. Use it to mark products in a room, parts of a machine or places on a map: editors click on the image to add a Hotspot with a Label and an optional Description, and visitors see one marker per Hotspot that opens a **Popover**.

Dotnote is an independent plugin and is not affiliated with or endorsed by Advanced Custom Fields or WP Engine.

## Features

- A **Hotspot** field type for any field group, repeater row or ACF block, placed on the image of a **Linked Image Field** (an ACF image field returning an ID, an array or a URL).
- Positions stored in percentages of the image's width and height, so Hotspots stay in place at any image size.
- Works in the classic and the block editor; Hotspots can be dragged, moved with the arrow keys, reordered and removed.
- Accessible: every marker is a button named by its Label, and the editor is fully usable with the keyboard and a screen reader.
- Frontend output through a shortcode or two PHP functions, all producing the same markup.
- Minimal CSS, themeable with CSS custom properties, and a cancelable `dotnote:open` DOM event to replace or extend the Popover.
- CSS and JavaScript load only on pages where a Hotspot Field is rendered.

## Screenshots

![Placing Hotspots in the editor](.wordpress-org/screenshot-1.png)

Placing Hotspots in the editor: each Hotspot is a marker on the linked image and a row with its Label and Description.

![A visitor opens a Hotspot](.wordpress-org/screenshot-2.png)

A visitor opens a Hotspot: its Popover shows the Label and Description next to the marker.

![The Hotspot Field's settings](.wordpress-org/screenshot-3.png)

The Hotspot Field's settings in a field group: the Linked Image Field is chosen by field name.

## Requirements

- WordPress 6.8 or later
- PHP 8.3 or later
- Advanced Custom Fields (or ACF Pro) 6.6 or later. Repeaters and ACF blocks are ACF Pro features; regular field groups work with the free ACF.
- Visitors need a browser that supports the Popover API (all current major browsers). Without it the markers do nothing and the `dotnote:open` event never fires.

Without a compatible ACF version the plugin does nothing except show an admin notice.

## Installation

1. Install and activate Advanced Custom Fields (or ACF Pro) 6.6 or later.
2. On the Plugins > Add New Plugin screen, search for "Dotnote for ACF", then install and activate it.

To install it by hand instead, get the plugin zip, either the [WordPress.org download](https://downloads.wordpress.org/plugin/dotnote-for-acf.zip) or one built from a clone with `npm install && npm run zip` (it lands in `build/dotnote-for-acf.zip`), then upload it on the Plugins > Add New Plugin > Upload Plugin screen and activate it.

## Quick start

This is a short tour; [`readme.txt`](readme.txt) is the full reference (every option, the stored value and the FAQ). The examples use an image field named `photo` and a Hotspot Field named `hotspots` linked to it.

### Set up the field

In a field group, add an **Image** field named `photo` and a field of type **Hotspot** named `hotspots`, and enter `photo` as the Hotspot Field's **Linked Image Field**. Edit a post using that field group, choose an image, then click on it to add Hotspots.

### Shortcode

```
[dotnote name="hotspots"]
[dotnote name="hotspots" post_id="42" size="full"]
```

`post_id` defaults to the current post and `size` (any registered image size) to `large`. Nothing is shown for posts visitors may not see.

### `dotnote_render()`

Renders a field of the post's field groups, or of the current row inside a `have_rows()` loop. It returns the markup, so echo it:

```php
<?php echo dotnote_render( 'hotspots' ); ?>
<?php echo dotnote_render( 'hotspots', 42, 'medium_large' ); ?>
```

### Repeaters

`dotnote_render_hotspots()` renders a list of Hotspots on an image given as an ID, an ACF image array or a URL (`0` renders nothing, hence the `?: 0` for an empty image field). In a repeater named `rooms` whose rows have their own `photo` and `hotspots`:

```php
<?php
if ( have_rows( 'rooms' ) ) {
    while ( have_rows( 'rooms' ) ) {
        the_row();
        echo dotnote_render_hotspots(
            get_sub_field( 'hotspots' ) ?: array(),
            get_sub_field( 'photo' ) ?: 0,
            'large'
        );
    }
}
```

### ACF blocks

In the render template of an ACF block whose fields include `photo` and `hotspots`:

```php
<?php
echo dotnote_render_hotspots(
    get_field( 'hotspots' ) ?: array(),
    get_field( 'photo' ) ?: 0
);
```

`dotnote_render( 'hotspots' )` works in a block template too.

### Theming

Set the `--dotnote-*` custom properties on `:root`, on `.dotnote` or on any ancestor:

```css
.dotnote {
    --dotnote-marker-color: #2271b1;
    --dotnote-marker-size: 2rem;
    --dotnote-popover-radius: 0;
}
```

The marker, focus ring and Popover each have their own properties; `readme.txt` lists all of them with their defaults.

### The `dotnote:open` event

Before a Popover opens, its marker button dispatches a bubbling, cancelable `dotnote:open` event, with the Hotspot in `event.detail.hotspot` (`x`, `y`, `label`, `description`) and the button in `event.detail.button`. Call `preventDefault()` to keep the built-in Popover closed and show your own UI:

```js
document.addEventListener( 'dotnote:open', function ( event ) {
    event.preventDefault();
    var name = event.detail.button.textContent.trim();
    showMyDialog( name, event.detail.hotspot.description );
} );
```

Use the button's text to name the Hotspot: `detail.hotspot.label` is empty for a Hotspot saved without a Label, whereas the button falls back to "Hotspot 1", "Hotspot 2" and so on.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/Toms15/dotnote-for-acf/issues). [`docs/development.md`](docs/development.md) explains how to set up the environment, run the checks and release; domain terms are defined in [`GLOSSARY.md`](GLOSSARY.md).

CI needs the maintainer's ACF Pro licence, which pull requests from forks don't get, so their CI run fails on purpose. A maintainer then pushes the commits to a branch of this repository and runs CI there.

## Licence

GPLv2 or later. See <https://www.gnu.org/licenses/gpl-2.0.html>.

=== Dotnote for ACF ===
Contributors: toms15
Tags: acf, hotspots, interactive image, points of interest, custom fields
Requires at least: 6.8
Tested up to: 7.2
Requires PHP: 8.3
Stable tag: 1.0.3
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Add interactive hotspots to any image with ACF: editors place points on the image, visitors click each one to read its label and description.

== Description ==

Dotnote for ACF adds a **Hotspot** field type to Advanced Custom Fields (ACF). It turns any image into an interactive one: editors click on the image to place Hotspots, each with a Label and an optional Description, and visitors click or tap a Hotspot to open a Popover with its text. Use it for shoppable room photos, annotated product diagrams, floor plans or maps.

Dotnote is an independent plugin and is not affiliated with or endorsed by Advanced Custom Fields or WP Engine.

* **Site builders** add a Hotspot Field to any field group, repeater row or ACF block and name its **Linked Image Field**: the ACF image field whose image the Hotspots are placed on.
* **Editors** see that image in the Hotspot Field, click to add a **Hotspot**, give it a **Label** and an optional **Description**, drag it or move it with the arrow keys, reorder it with Up and Down and remove it.
* **Visitors** see one marker per Hotspot. Activating a marker (click, tap, Enter or Space) opens a **Popover** with the Hotspot's Label and Description.

Highlights:

* Positions are stored in percentages of the image's width and height, so Hotspots stay in place at any image size.
* Works in regular field groups, in repeater rows and inside ACF blocks, in the classic and the block editor.
* The Linked Image Field may return an image ID, an image array or a URL.
* Accessible: every marker is a button named by its Label that announces whether its Popover is open; the editor is fully usable with the keyboard and a screen reader.
* Frontend output through a shortcode or two PHP functions, all producing the same markup.
* Minimal CSS, themeable with CSS custom properties, and a cancelable `dotnote:open` DOM event to replace or extend the Popover.
* CSS and JavaScript load only on pages where a Hotspot Field is rendered.

= Requirements =

* WordPress 6.8 or later
* PHP 8.3 or later
* Advanced Custom Fields (or ACF Pro) 6.6 or later. Repeaters and ACF blocks are ACF Pro features; regular field groups work with the free ACF.
* Visitors need a browser that supports the Popover API (all current major browsers). Without it the markers do nothing and the `dotnote:open` event never fires.

Without a compatible ACF version the plugin does nothing except show an admin notice.

== Installation ==

1. Install and activate Advanced Custom Fields (or ACF Pro) 6.6 or later.
2. Install Dotnote for ACF from the Plugins screen (Plugins > Add New Plugin) or upload the plugin folder to `/wp-content/plugins/`, then activate it.
3. In a field group, add an **Image** field (for example named `photo`) and a field of type **Hotspot** (for example named `hotspots`). In the Hotspot Field's settings, enter `photo` as its **Linked Image Field**.
4. Edit a post using that field group: choose an image, then click on it to add Hotspots.
5. Show the Hotspots on the frontend with the `[dotnote]` shortcode or a PHP function, as described under Usage below.

== Usage ==

The examples use an image field named `photo` and a Hotspot Field named `hotspots` linked to it.

= Shortcode =

Renders a Hotspot Field of the current post:

    [dotnote name="hotspots"]

Optional attributes: `post_id` (another post's field; default: the current post) and `size` (any registered image size; default `large`):

    [dotnote name="hotspots" post_id="42" size="full"]

The shortcode shows nothing for posts visitors may not see, such as drafts, private or password-protected posts.

= dotnote_render() =

Renders a field of the post's field groups, or of the current row inside a `have_rows()` loop. Like every render function it returns the markup, so echo it:

    <?php echo dotnote_render( 'hotspots' ); ?>
    <?php echo dotnote_render( 'hotspots', 42, 'medium_large' ); ?>

Arguments: the Hotspot Field's name, the post ID (default: the current post) and the image size (default `large`).

= dotnote_render_hotspots() in a repeater =

Renders a list of Hotspots on an image given as an ID, an ACF image array or a URL (`0` renders nothing, hence the `?: 0` for an empty image field). Use it where you already hold the values, for example in a repeater named `rooms` whose rows have their own `photo` and `hotspots`:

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

= dotnote_render_hotspots() in a block template =

In the render template of an ACF block whose fields include `photo` and `hotspots`:

    <?php
    echo dotnote_render_hotspots(
        get_field( 'hotspots' ) ?: array(),
        get_field( 'photo' ) ?: 0
    );

`dotnote_render( 'hotspots' )` works in a block template too.

= Reading the value =

`get_field( 'hotspots' )` returns the Hotspots in the order the editor set. Each Hotspot is an array with `x` and `y` (numbers from 0 to 100 with two decimals, in percent of the image's width and height), `label` and `description` (plain text; the Description keeps its line breaks):

    <?php
    foreach ( get_field( 'hotspots' ) ?: array() as $hotspot ) {
        printf(
            '<li style="left: %s%%; top: %s%%;">%s</li>',
            esc_attr( $hotspot['x'] ),
            esc_attr( $hotspot['y'] ),
            esc_html( $hotspot['label'] )
        );
    }

The `?: array()` is needed because ACF returns `null`, not an empty list, for a post where the Hotspot Field was never saved, as it does for every field type.

= Styling with CSS custom properties =

Set these on `:root`, on `.dotnote` or on any ancestor:

* `--dotnote-marker-size`: visible marker diameter (default `1.5rem`)
* `--dotnote-marker-color`: marker fill (default `#d63638`)
* `--dotnote-marker-border-color`: marker outline (default `#fff`)
* `--dotnote-marker-hover-scale`: marker growth under the pointer (default `1.15`; `1` turns it off)
* `--dotnote-touch-target`: minimum tappable size (default `44px`)
* `--dotnote-focus-ring-color`: keyboard focus ring (default `#2271b1`)
* `--dotnote-focus-ring-width`: keyboard focus ring width (default `3px`)
* `--dotnote-popover-background`: Popover background (default `#fff`)
* `--dotnote-popover-color`: Popover text colour (default `#1e1e1e`)
* `--dotnote-popover-border`: Popover border (default `1px solid rgb(0 0 0 / 15%)`)
* `--dotnote-popover-radius`: Popover corner radius (default `0.5rem`)
* `--dotnote-popover-shadow`: Popover shadow (default `0 4px 16px rgb(0 0 0 / 20%)`)
* `--dotnote-popover-padding`: Popover padding (default `0.75rem 1rem`)
* `--dotnote-popover-max-width`: Popover maximum width (default `20rem`)
* `--dotnote-popover-image-max-height`: Popover featured image maximum height (default `min(12.5rem, 40vh)`)

Example:

    .dotnote {
        --dotnote-marker-color: #2271b1;
        --dotnote-marker-size: 2rem;
        --dotnote-popover-radius: 0;
    }

= The dotnote:open event =

Before a Popover opens, its marker button dispatches a bubbling, cancelable `dotnote:open` event. `event.detail.hotspot` holds the Hotspot (`x`, `y`, `label`, `description`) and `event.detail.button` the button. Call `preventDefault()` to keep the built-in Popover closed and show your own UI instead:

    document.addEventListener( 'dotnote:open', function ( event ) {
        event.preventDefault();
        var name = event.detail.button.textContent.trim();
        showMyDialog( name, event.detail.hotspot.description );
    } );

Use the button's accessible name (as above) to name the Hotspot: `detail.hotspot.label` is an empty string for a Hotspot saved without a Label (possible through `update_field()`), whereas the button then falls back to "Hotspot 1", "Hotspot 2" and so on.

== Frequently Asked Questions ==

= Which image field does a Hotspot Field use? =

The one named in its **Linked Image Field** setting. It is matched by field name only (not by label), and its type is not checked, so it must be an ACF **Image** field. The plugin looks for it at the Hotspot Field's own level first (the same repeater row, flexible content layout, group or block), then at each enclosing level up to the post's field groups.

= A repeater row has an image field with the right name, but it is empty. Does the Hotspot Field use the image of an enclosing level? =

No. As soon as the row has a field with that name, the Hotspot Field uses it, even when no image has been chosen yet; the editor then says no image has been chosen. The Hotspot Field only falls back to an enclosing level when its own level has no field with that name.

= Why does get_field() return null instead of an empty list? =

For a post where the Hotspot Field has never been saved, ACF returns `null`, as it does for every field type. Loop over `get_field( 'hotspots' ) ?: array()` to cover that case.

= Why did another popover on my page close when a Hotspot opened? =

Hotspot Popovers use the browser's native Popover API with `popover="auto"`. Opening an auto popover closes the other auto popovers on the page that are not its ancestors, including those of your theme or other plugins. Popovers with `popover="manual"` are not affected.

= How is the Popover positioned? =

A small script places the open Popover below its marker, or above it when there is more room there, and keeps it inside the viewport. CSS anchor positioning might replace that script in a later version, once browser support allows.

= Inside an ACF block, a field value ending with a backslash is lost or breaks the block. Can this plugin fix it? =

No. This is an ACF bug: inside an ACF block, any field value that ends with a backslash (`\`) breaks the block's data when the post is saved, whatever the field type. It is not caused by, and cannot be fixed by, this plugin. Until ACF fixes it, avoid ending a Label, a Description or any other block field value with a backslash.

= Can I use HTML in a Description? =

No. Labels and Descriptions are plain text: HTML is stripped when the field is saved, and line breaks in a Description are kept.

= Does it work without ACF Pro? =

Yes, in regular field groups. Repeaters and ACF blocks need ACF Pro.

= Which browsers does it support? =

Every browser with the Popover API: all current major browsers. In a browser without it, the frontend script stops at once, so the markers open nothing and the `dotnote:open` event never fires.

= What happens if ACF is missing or too old? =

The plugin shows an admin notice and does nothing else, so the site keeps working.

== Screenshots ==

1. Placing Hotspots in the editor: each Hotspot is a marker on the linked image and a row with its Label and Description.
2. A visitor opens a Hotspot: its Popover shows the Label and Description next to the marker.
3. The Hotspot Field's settings in a field group: the Linked Image Field is chosen by field name.

== Changelog ==

= 1.0.3 =
* Fixed: on ACF Pro 6.8.13.1, saving a post with an ACF block that stores its fields in post meta (`usePostMeta`) could delete every Hotspot of a field when a Label or Description contained a quotation mark or a backslash, replaced the line breaks of Descriptions with the letter n, and could corrupt accented letters (`Café` became `Cafu00e9`). It happened to users without the `unfiltered_html` capability: authors and contributors, and on multisite everyone but super admins.
* Fixed: in the same kind of block, on every ACF version and for every user, Labels and Descriptions could lose their backslashes when the Hotspots were saved again as ACF had loaded them from the post.

= 1.0.2 =
* Fixed: when a Label or Description contained the literal text `&quot;` (the HTML code for a quotation mark), or the numeric code of a quotation mark, backslash, tab or line break (such as `&#34;`), the editor could show an empty list on reopening, and the next save then deleted every Hotspot of that field.
* Fixed: for such a Hotspot, `event.detail.hotspot` of the `dotnote:open` event was `null` or wrong.

= 1.0.1 =
* Fixed: in ACF blocks of version 3 on ACF Pro earlier than 6.8.0, the last Label or Description text entered in a Hotspot could be missing from the preview and from the saved post.

= 1.0.0 =
* Initial release: the Hotspot Field type, the `[dotnote]` shortcode, `dotnote_render()`, `dotnote_render_hotspots()`, CSS custom properties and the `dotnote:open` event.

== Upgrade Notice ==

= 1.0.3 =
Update if you use Hotspots in ACF blocks that store their fields in post meta (`usePostMeta`): on ACF Pro 6.8.13.1, a save by an author or contributor (on multisite, anyone but a super admin) could delete every Hotspot or corrupt accented letters. Other sites are not affected.

= 1.0.2 =
Update if a Label or Description may contain the HTML code for a quotation mark, backslash, tab or line break, typed as text: the editor could show an empty list, and saving again then deleted every Hotspot of that field. Other sites are not affected.

= 1.0.1 =
Update if you use Hotspots in ACF blocks of version 3 with ACF Pro earlier than 6.8.0: the last text entered in a Hotspot could be lost. Other sites are not affected.

= 1.0.0 =
Initial release.

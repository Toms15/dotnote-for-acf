/**
 * Dotnote for ACF: frontend behaviour.
 *
 * Each Hotspot button opens its Popover through the native Popover API
 * (`popovertarget` + `popover="auto"`), which already provides Escape, light
 * dismiss, one open Popover at a time and the expanded state. This script
 * only:
 * - dispatches a bubbling, cancelable `dotnote:open` event on the button
 *   before its Popover opens (`preventDefault()` keeps it closed);
 * - places the open Popover next to its button, inside the viewport while
 *   the button is in view, and keeps it with the button when it scrolls out
 *   or its featured image loads;
 * - tints the box of a featured image that is still loading when its
 *   Popover opens, until it has loaded or failed;
 * - links every button to its own Popover, as a fallback for markup echoed
 *   twice (for example from a cache), whose Popover IDs would repeat.
 */
( function () {
	'use strict';

	var BUTTON = '.dotnote__hotspot';
	var POPOVER = '.dotnote__popover';
	var IMAGE = '.dotnote__popover-image';
	var LOADING = 'dotnote__popover-image--loading';

	/** Space between the button and its Popover, and the viewport edges, in px. */
	var GAP = 8;

	/** The Hotspot Popover that is open, if any. */
	var open = null;

	if ( ! ( 'popover' in HTMLElement.prototype ) ) {
		return;
	}

	/**
	 * The Popover rendered right after a button.
	 *
	 * @param {HTMLElement} button Hotspot button.
	 * @return {HTMLElement|null} Its Popover.
	 */
	function popoverOf( button ) {
		var next = button.nextElementSibling;

		return next && next.matches( POPOVER ) ? next : null;
	}

	/**
	 * The button that opens a Popover.
	 *
	 * @param {HTMLElement} popover Popover.
	 * @return {HTMLElement|null} Its button.
	 */
	function buttonOf( popover ) {
		var previous = popover.previousElementSibling;

		return previous && previous.matches( BUTTON ) ? previous : null;
	}

	/**
	 * Makes a button open its own Popover. The renderer gives every Popover
	 * a unique ID, but the same markup echoed twice would repeat them and
	 * make the second copy's buttons open the first copy's Popovers.
	 *
	 * @param {HTMLElement} button Hotspot button.
	 */
	function link( button ) {
		var popover = popoverOf( button );

		if ( popover && button.popoverTargetElement !== popover ) {
			button.popoverTargetElement = popover;
		}
	}

	/**
	 * The Hotspot a button stands for, as get_field() gives it: `link` is null
	 * when it has no Link, which the button's data leaves out.
	 *
	 * @param {HTMLElement} button Hotspot button.
	 * @return {{x: number, y: number, label: string, description: string, link: ?{type: string, url: string, text: string, post_id: (number|undefined), featured_image: (number|undefined)}}} Hotspot.
	 */
	function hotspotOf( button ) {
		try {
			return Object.assign( { link: null }, JSON.parse( button.getAttribute( 'data-hotspot' ) ) );
		} catch ( error ) {
			return null;
		}
	}

	/**
	 * Places an open Popover below its button, or above it when there is
	 * more room there. While the button is in view the Popover is kept
	 * inside the viewport; on an axis where the button has scrolled out of
	 * view it is not, so the Popover leaves with its button instead of
	 * staying pinned to the edge, and comes back with it.
	 *
	 * @param {HTMLElement} popover Popover.
	 */
	function place( popover ) {
		var button = buttonOf( popover );

		if ( ! button || ! popover.matches( ':popover-open' ) ) {
			return;
		}

		var anchor = button.getBoundingClientRect();
		var viewportWidth = document.documentElement.clientWidth;
		var viewportHeight = document.documentElement.clientHeight;

		popover.style.margin = '0';
		popover.style.inset = 'auto';
		popover.style.left = '0px';
		popover.style.top = '0px';

		var size = popover.getBoundingClientRect();
		var below = viewportHeight - anchor.bottom - GAP;
		var above = anchor.top - GAP;
		var top =
			below >= size.height + GAP || below >= above
				? anchor.bottom + GAP
				: anchor.top - GAP - size.height;
		var left = anchor.left + anchor.width / 2 - size.width / 2;

		if ( anchor.right > 0 && anchor.left < viewportWidth ) {
			left = Math.max( GAP, Math.min( left, viewportWidth - GAP - size.width ) );
		}

		if ( anchor.bottom > 0 && anchor.top < viewportHeight ) {
			top = Math.max( GAP, Math.min( top, viewportHeight - GAP - size.height ) );
		}

		popover.style.left = left + 'px';
		popover.style.top = top + 'px';
	}

	/**
	 * Places the open Hotspot Popover again, after scrolling or resizing.
	 */
	function placeOpen() {
		if ( open ) {
			place( open );
		}
	}

	document.querySelectorAll( BUTTON ).forEach( link );

	// Buttons rendered after the page loaded are linked before they act.
	document.addEventListener(
		'click',
		function ( event ) {
			var button = event.target instanceof Element ? event.target.closest( BUTTON ) : null;

			if ( button ) {
				link( button );
			}
		},
		true
	);

	// `beforetoggle` does not bubble: listen in the capture phase.
	document.addEventListener(
		'beforetoggle',
		function ( event ) {
			var popover = event.target;

			if ( 'open' !== event.newState || ! ( popover instanceof HTMLElement ) || ! popover.matches( POPOVER ) ) {
				return;
			}

			var button = buttonOf( popover );

			if ( ! button ) {
				return;
			}

			var opening = new CustomEvent( 'dotnote:open', {
				bubbles: true,
				cancelable: true,
				detail: { hotspot: hotspotOf( button ), button: button },
			} );

			if ( ! button.dispatchEvent( opening ) ) {
				event.preventDefault();
				return;
			}

			// An image that is already there (from the cache, say) gets no
			// tint. One that is not fires `load` or `error` later, which
			// removes it; one closed before that keeps it until then.
			popover.querySelectorAll( IMAGE ).forEach( function ( image ) {
				if ( ! image.complete ) {
					image.classList.add( LOADING );
				}
			} );

			// The Popover is shown right after this event: place it before
			// it is painted.
			requestAnimationFrame( function () {
				place( popover );
			} );
		},
		true
	);

	// `toggle` does not bubble either.
	document.addEventListener(
		'toggle',
		function ( event ) {
			var popover = event.target;

			if ( ! ( popover instanceof HTMLElement ) || ! popover.matches( POPOVER ) ) {
				return;
			}

			if ( 'open' === event.newState ) {
				open = popover;
				place( popover );
			} else if ( open === popover ) {
				open = null;
			}
		},
		true
	);

	// Once a featured image has loaded, or failed to, the tint that fills its
	// box while it loads goes: it would show through transparent parts of
	// the image, or beside one fitted into a narrower box.
	//
	// An image whose markup lacks `width` and `height` (a theme's filter may
	// drop them) can also change the Popover's size as it loads, so the open
	// Popover is placed again. That happens only to an image without
	// `srcset`. One with it has `sizes="auto"`, and browsers size such an
	// image without looking at the file (`contain: size`): without `width`
	// and `height` its box is as wide as the Popover and as tall as the
	// image's height limit, before and after it loads, and the image is
	// fitted into it. `load` and `error` do not bubble.
	function settled( event ) {
		if ( ! ( event.target instanceof HTMLImageElement ) || ! event.target.matches( IMAGE ) ) {
			return;
		}

		event.target.classList.remove( LOADING );
		if ( open && open.contains( event.target ) ) {
			place( open );
		}
	}

	document.addEventListener( 'load', settled, true );
	document.addEventListener( 'error', settled, true );

	window.addEventListener( 'resize', placeOpen );
	window.addEventListener( 'scroll', placeOpen, { capture: true, passive: true } );
} )();

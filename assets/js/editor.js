/**
 * Hotspot Field editor: shows the Linked Image Field's image, adds a Hotspot
 * where the editor clicks it, and lists the Hotspots with their Label,
 * Description and Link. A Hotspot is selected by its marker or its row; markers move by
 * dragging or with the arrow keys, and rows can be removed and reordered.
 * Moves, reorders and removals are announced in a polite live region. After a
 * failed save, rows whose Hotspot needs a Label say so. The list is
 * kept, as JSON, in the field's hidden input, which ACF saves with the rest of
 * the form.
 *
 * The image comes from the Linked Image Field: the field with that name next
 * to the Hotspot Field (same field group, repeater row, flexible content
 * layout or group) or, when there is none, at the nearest enclosing level. It
 * is replaced as soon as that field changes; Hotspots keep their positions,
 * which are percentages of the image. A message says when no image has been
 * chosen yet, or when the Linked Image Field cannot be found.
 *
 * A Link to a post is picked from the results of WordPress's REST API search.
 * The value only holds the post's ID: its title and type come from the search
 * or, for a saved Link, from the field's markup.
 */
( function ( $, acf ) {
	'use strict';

	if ( ! acf ) {
		return;
	}

	const strings = Object.assign(
		{
			imageAlt: 'Image to place Hotspots on',
			hotspot: 'Hotspot %d',
			label: 'Label',
			description: 'Description',
			link: 'Link',
			linkNone: 'None',
			linkPost: 'Post',
			linkUrl: 'URL',
			postTypes: {},
			searchPosts: 'Search posts',
			searchHelp: 'Type part of a title, then choose a post with the arrow keys and Enter, or click it.',
			searching: 'Searching…',
			searchFailed: 'The search failed. Please try again.',
			noPosts: 'No posts found.',
			noPostTypes: 'This field allows no post type that is available. Ask the site builder to check its “Post types” setting.',
			postsFound: 'Posts found: %s.',
			noTitle: '(no title)',
			hiddenPost: 'This post was deleted, or you are not allowed to see it.',
			unlinkable: 'This post can no longer be linked: visitors see no link, and the next save removes it.',
			notAllowed: 'This field does not allow links to this type of post: visitors see no link.',
			postChosen: '%s chosen.',
			removePost: 'Remove the Link to %s',
			removeHidden: 'Remove the Link to this post',
			address: 'Address',
			addressHelp: 'Starts with https://, http://, mailto: or tel:, or with / for a page of this site. Any other address is not saved.',
			linkText: 'Link Text',
			missingLabel: 'This Hotspot needs a Label.',
			up: 'Up',
			down: 'Down',
			removeText: 'Remove',
			moveUp: 'Move %s up',
			moveDown: 'Move %s down',
			remove: 'Remove %s',
			position: '%1$s, %2$s across, %3$s down',
			reordered: '%1$s moved to position %2$s of %3$s.',
			removed: '%s removed.',
			noImage: 'No image chosen yet. Choose an image in the “%s” field to place Hotspots on it.',
			notFound: 'Linked Image Field not found. Ask the site builder to check which image field this Hotspot Field is linked to.',
		},
		window.dotnoteEditor || {}
	);

	let uniqueId = 0;

	/**
	 * Hotspot Field editors on the page, so a change in any field can reach
	 * the editors linked to it.
	 */
	const editors = new Set();

	/**
	 * Title, type label and type name of the posts the editors on the page have
	 * shown, and whether they can be linked in any field, by ID. Shared and kept
	 * for as long as the page is open, as an ACF block may show its fields again
	 * from markup older than the Link. Whether a field allows a post's type is
	 * up to each field.
	 */
	const knownPosts = new Map();

	$( document ).on( 'change', '.acf-field input', ( event ) => {
		editors.forEach( ( editor ) => {
			if ( ! editor.$el.get( 0 ).isConnected ) {
				editors.delete( editor );
			} else if ( editor.linked?.$el.get( 0 ).contains( event.target ) ) {
				// ACF updates the image field's preview right after the
				// change: wait for it.
				window.setTimeout( () => editor.refreshImage() );
			}
		} );
	} );

	/**
	 * Fills in a translated string's numbered (%1$s) or plain (%s) placeholders.
	 *
	 * @param {string}    text   Translated string.
	 * @param {...string} values Values, in placeholder order.
	 * @return {string} Text.
	 */
	function format( text, ...values ) {
		let next = 0;
		return text.replace( /%(?:(\d+)\$)?[sd]/g, ( match, position ) => String( values[ position ? Number( position ) - 1 : next++ ] ?? '' ) );
	}

	/**
	 * Formats a position, in percent, for the page's language, such as "49.5%".
	 */
	const percent = new Intl.NumberFormat( document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 2 } );

	/**
	 * How long, in milliseconds, the live region waits for moves to stop
	 * before it announces where the Hotspot is, so a held arrow key is
	 * announced once.
	 */
	const ANNOUNCE_DELAY = 400;

	/**
	 * A position in percent, clamped to 0–100 and rounded to two decimals.
	 *
	 * @param {number} value Position.
	 * @return {number} Normalized position.
	 */
	function toPosition( value ) {
		return Math.round( Math.min( 100, Math.max( 0, value ) ) * 100 ) / 100;
	}

	/**
	 * A Link while it is being edited: its type ('' for None), the ID of its
	 * post (0 for none), its address and its Link Text. They are all kept when
	 * the type changes, so choosing None by mistake loses nothing until the
	 * next save.
	 *
	 * @param {?Object} link Stored Link, if any.
	 * @return {{type: string, postId: number, url: string, text: string}} Link being edited.
	 */
	function editedLink( link ) {
		return {
			type: [ 'post', 'url' ].includes( link?.type ) ? link.type : '',
			postId: Number( link?.post_id ) || 0,
			url: String( link?.url ?? '' ),
			text: String( link?.text ?? '' ),
		};
	}

	/**
	 * A Hotspot as it is stored: without a Link when None is chosen, or with
	 * only the destination its Link's type names.
	 *
	 * @param {Object} hotspot Hotspot being edited.
	 * @return {Object} Hotspot to store.
	 */
	function storedHotspot( { link: { type, postId, url, text }, ...hotspot } ) {
		if ( ! type ) {
			return hotspot;
		}
		return { ...hotspot, link: type === 'post' ? { type, post_id: postId, text } : { type, url, text } };
	}

	/**
	 * Remembers the posts the server describes for a field's saved Links.
	 *
	 * @param {string} json Title, type label and name, and whether it can be linked, by post ID, as JSON.
	 */
	function rememberPosts( json ) {
		Object.entries( JSON.parse( json || '{}' ) ).forEach( ( [ id, post ] ) => knownPosts.set( Number( id ), post ) );
	}

	/**
	 * The text of a title the REST API gives as HTML. The document made of it
	 * is inert: nothing in the title runs or loads.
	 *
	 * @param {string} html Title.
	 * @return {string} Plain text.
	 */
	function plainText( html ) {
		const { body } = new DOMParser().parseFromString( html, 'text/html' );
		body.querySelectorAll( 'script, style' ).forEach( ( node ) => node.remove() );
		return body.textContent.replace( /\s+/g, ' ' ).trim();
	}

	/**
	 * A text as a Label is stored: without what PHP's strip_tags() reads as a
	 * tag (a "<" followed by anything but a space, up to the next ">" outside
	 * quotes, or to the end), nor scripts and styles.
	 *
	 * @param {string} text Text on one line.
	 * @return {string} Label.
	 */
	function labelText( text ) {
		return text
			.replace( /<(script|style)[^>]*>.*?<\/\1>/gi, '' )
			.replace( /<(?!\s)(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*>?/g, '' )
			.replace( /\s+/g, ' ' )
			.trim();
	}

	/**
	 * Reads the list of Hotspots from the hidden input.
	 *
	 * @param {string} json Stored JSON.
	 * @return {Array<Object>} Hotspots.
	 */
	function parseHotspots( json ) {
		let hotspots;
		try {
			hotspots = JSON.parse( json || '[]' );
		} catch {
			return [];
		}
		if ( ! Array.isArray( hotspots ) ) {
			return [];
		}
		return hotspots
			.filter( ( hotspot ) => hotspot && Number.isFinite( Number( hotspot.x ) ) && Number.isFinite( Number( hotspot.y ) ) )
			.map( ( hotspot ) => ( {
				x: toPosition( Number( hotspot.x ) ),
				y: toPosition( Number( hotspot.y ) ),
				label: String( hotspot.label ?? '' ),
				description: String( hotspot.description ?? '' ),
				link: editedLink( hotspot.link ),
			} ) );
	}

	/**
	 * Creates an element.
	 *
	 * @param {string} tag        Tag name.
	 * @param {Object} properties Properties to assign.
	 * @return {HTMLElement} Element.
	 */
	function element( tag, properties = {} ) {
		return Object.assign( document.createElement( tag ), properties );
	}

	/**
	 * How long, in milliseconds, the post search waits for typing to stop.
	 */
	const SEARCH_DELAY = 300;

	/**
	 * How many posts a search lists at most.
	 */
	const SEARCH_LIMIT = 20;

	/**
	 * Finds published posts for a text, best matches first.
	 *
	 * @param {string}        text      Text to search.
	 * @param {Array<string>} postTypes Names of the post types to search.
	 * @return {Promise<Array<{id: number, title: string, type: string, postType: string}>>} Posts.
	 */
	async function findPosts( text, postTypes ) {
		// WordPress searches every type when the request names none.
		if ( ! postTypes.length ) {
			return [];
		}
		const query = new URLSearchParams( { search: text, type: 'post', per_page: String( SEARCH_LIMIT ), _fields: 'id,title,subtype' } );
		postTypes.forEach( ( name ) => query.append( 'subtype[]', name ) );
		const posts = await window.wp.apiFetch( { path: `/wp/v2/search?${ query }` } );
		return posts.map( ( { id, title, subtype } ) => ( { id, title: plainText( title ), type: strings.postTypes[ subtype ] ?? subtype, postType: subtype } ) );
	}

	/**
	 * A search input with a list of results: a combobox with a listbox popup,
	 * as the ARIA Authoring Practices describe it. Focus stays in the input;
	 * the arrow keys move through the results, Enter picks one and Escape
	 * closes the list.
	 *
	 * @param {string}        id        Prefix for the elements' IDs.
	 * @param {Array<string>} postTypes Names of the post types to search.
	 * @param {Function}      onPick    Receives the picked post.
	 * @param {Function}      announce  Puts a message in a live region; returns
	 *                                  a function that cancels it while it waits.
	 * @return {Array<HTMLElement>} The elements, in order.
	 */
	function createPostSearch( id, postTypes, onPick, announce ) {
		const input = element( 'input', { type: 'text', id: `${ id }-search`, className: 'dotnote-editor__post-search', autocomplete: 'off' } );
		const help = element( 'p', { id: `${ id }-search-help`, className: 'dotnote-editor__link-help', textContent: strings.searchHelp } );
		const list = element( 'ul', { id: `${ id }-results`, className: 'dotnote-editor__post-results', hidden: true } );
		// Announced through the field's live region, not from here.
		const message = element( 'p', { className: 'dotnote-editor__post-message', hidden: true } );
		const nodes = [ element( 'label', { htmlFor: input.id, textContent: strings.searchPosts } ), input, help, message, list ];

		input.setAttribute( 'role', 'combobox' );
		input.setAttribute( 'aria-autocomplete', 'list' );
		input.setAttribute( 'aria-expanded', 'false' );
		input.setAttribute( 'aria-controls', list.id );
		input.setAttribute( 'aria-describedby', help.id );
		list.setAttribute( 'role', 'listbox' );
		list.setAttribute( 'aria-label', strings.searchPosts );

		let posts = [];
		let active = -1;
		let timer = 0;
		// The latest search: the answer to any other one is out of date.
		let current = 0;
		// Cancels the announcement of its outcome, if still waiting.
		let cancelAnnouncement = () => {};

		const say = ( text ) => {
			message.textContent = text;
			message.hidden = ! text;
		};

		const activate = ( index ) => {
			active = index;
			[ ...list.children ].forEach( ( option, position ) => option.setAttribute( 'aria-selected', String( position === index ) ) );
			const option = list.children[ index ];
			if ( option ) {
				input.setAttribute( 'aria-activedescendant', option.id );
				option.scrollIntoView( { block: 'nearest' } );
			} else {
				input.removeAttribute( 'aria-activedescendant' );
			}
		};

		const show = ( found ) => {
			posts = found;
			list.replaceChildren(
				...posts.map( ( post, index ) => {
					const option = element( 'li', { id: `${ list.id }-${ index }`, className: 'dotnote-editor__post-result' } );
					option.setAttribute( 'role', 'option' );
					option.append(
						element( 'span', { className: 'dotnote-editor__post-title', textContent: post.title || strings.noTitle } ),
						' ',
						element( 'span', { className: 'dotnote-editor__post-type', textContent: post.type } )
					);
					return option;
				} )
			);
			list.hidden = ! posts.length;
			input.setAttribute( 'aria-expanded', String( posts.length > 0 ) );
			activate( -1 );
		};

		// Closes the list and drops the search under way, if any, with the
		// announcement of its outcome.
		const close = () => {
			window.clearTimeout( timer );
			cancelAnnouncement();
			current++;
			show( [] );
			say( '' );
		};

		const search = async () => {
			const text = input.value.trim();
			close();
			if ( ! text ) {
				return;
			}

			const request = current;
			let found = [];
			let outcome;
			say( strings.searching );
			try {
				found = await findPosts( text, postTypes );
				const nothing = postTypes.length ? strings.noPosts : strings.noPostTypes;
				outcome = found.length ? format( strings.postsFound, String( found.length ) ) : nothing;
			} catch {
				outcome = strings.searchFailed;
			}
			if ( request !== current || ! input.isConnected ) {
				return;
			}
			show( found );
			say( found.length ? '' : outcome );
			cancelAnnouncement = announce( outcome );
		};

		input.addEventListener( 'input', () => {
			// Results of the previous text must not be picked for this one.
			close();
			timer = window.setTimeout( search, SEARCH_DELAY );
		} );

		input.addEventListener( 'keydown', ( event ) => {
			if ( event.isComposing ) {
				return;
			}
			if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) {
				event.preventDefault();
				if ( posts.length ) {
					const step = event.key === 'ArrowDown' ? 1 : -1;
					activate( active < 0 && step < 0 ? posts.length - 1 : ( active + step + posts.length ) % posts.length );
				} else if ( event.key === 'ArrowDown' ) {
					search();
				}
			} else if ( event.key === 'Enter' ) {
				// Never submits the form the field is in.
				event.preventDefault();
				if ( posts[ active ] ) {
					onPick( posts[ active ] );
				}
			} else if ( event.key === 'Escape' && posts.length ) {
				// Closes the list, not the dialog the field may be in.
				event.preventDefault();
				event.stopPropagation();
				close();
			}
		} );

		input.addEventListener( 'blur', close );
		// Keeps the focus in the input, so a click does not close the list.
		list.addEventListener( 'mousedown', ( event ) => event.preventDefault() );
		list.addEventListener( 'click', ( event ) => {
			const index = [ ...list.children ].indexOf( event.target.closest( '[role="option"]' ) );
			if ( index >= 0 ) {
				onPick( posts[ index ] );
			}
		} );

		return nodes;
	}

	/**
	 * Keys that move the selected Hotspot, and the direction they move it in.
	 */
	const ARROW_KEYS = {
		ArrowLeft: [ -1, 0 ],
		ArrowRight: [ 1, 0 ],
		ArrowUp: [ 0, -1 ],
		ArrowDown: [ 0, 1 ],
	};

	/**
	 * How far, in percent, an arrow key moves a Hotspot; with Shift held.
	 */
	const STEP = 0.5;
	const LARGE_STEP = 5;

	const HotspotField = acf.Field.extend( {
		type: 'dotnote_hotspot',

		$control() {
			return this.$( '.dotnote-editor' );
		},

		$input() {
			return this.$( '.dotnote-editor__value' );
		},

		initialize() {
			const control = this.$control().get( 0 );
			if ( ! control ) {
				return;
			}

			rememberPosts( control.dataset.linkedPosts );
			this.postTypes = JSON.parse( control.dataset.postTypes || '[]' );
			this.hotspots = parseHotspots( this.$input().val() );
			this.selected = -1;
			this.drag = null;
			// Hotspots the last failed validation found without a Label. Kept
			// per Hotspot, not per row, so a row's message follows its Hotspot
			// when the list is reordered or a Hotspot is removed.
			this.missingLabel = new WeakSet();
			this.canvas = control.querySelector( '.dotnote-editor__canvas' );
			this.list = control.querySelector( '.dotnote-editor__list' );
			this.instructions = control.querySelector( '.dotnote-editor__instructions' );
			this.instructions.id = `dotnote-editor-${ ++uniqueId }-instructions`;
			// Focus lands here when the last Hotspot is removed.
			this.instructions.tabIndex = -1;

			// Announces moves, reorders and removals to screen readers.
			this.status = element( 'p', { className: 'dotnote-editor__status screen-reader-text' } );
			this.status.setAttribute( 'role', 'status' );
			this.status.setAttribute( 'aria-live', 'polite' );
			this.statusTimer = 0;
			// A duplicated repeater row brings a copy of the original's.
			control.querySelectorAll( '.dotnote-editor__status' ).forEach( ( node ) => node.remove() );
			control.append( this.status );

			// Says why there is no image to place Hotspots on.
			this.message = control.querySelector( '.dotnote-editor__message' );
			this.imageRequest = 0;

			this.image = element( 'img', { className: 'dotnote-editor__image', alt: strings.imageAlt, draggable: false } );
			this.markers = element( 'div', { className: 'dotnote-editor__markers' } );
			this.canvas.replaceChildren( this.image, this.markers );
			this.image.addEventListener( 'click', ( event ) => this.onImageClick( event ) );

			this.markers.addEventListener( 'focusin', ( event ) => this.onMarkerFocus( event ) );
			this.markers.addEventListener( 'keydown', ( event ) => this.onMarkerKeyDown( event ) );
			this.markers.addEventListener( 'pointerdown', ( event ) => this.onMarkerPointerDown( event ) );
			this.markers.addEventListener( 'pointermove', ( event ) => this.onMarkerPointerMove( event ) );
			this.markers.addEventListener( 'pointerup', ( event ) => this.onMarkerPointerUp( event ) );
			this.markers.addEventListener( 'pointercancel', ( event ) => this.onMarkerPointerCancel( event ) );

			this.list.addEventListener( 'input', ( event ) => this.onListInput( event ) );
			this.list.addEventListener( 'focusin', ( event ) => this.onRowActivate( event ) );
			this.list.addEventListener( 'keydown', ( event ) => this.onListKeyDown( event ) );
			this.list.addEventListener( 'click', ( event ) => this.onListClick( event ) );

			this.linked = this.findLinkedField( control.dataset.linkedImageField || '' );
			editors.add( this );
			this.refreshImage();
			this.renderHotspots();
		},

		/**
		 * Finds the Linked Image Field: next to the Hotspot Field first, then
		 * next to each field that encloses it (a repeater, flexible content or
		 * group field), and finally among the top-level fields of the other
		 * field groups on the screen. Fields inside an ACF block only see the
		 * fields of that block.
		 *
		 * @param {string} name Linked Image Field name.
		 * @return {?Object} The Linked Image Field, or null.
		 */
		findLinkedField( name ) {
			if ( ! name ) {
				return null;
			}

			for ( let level = this; level; level = level.parent() ) {
				const sibling = acf.getFields( { name, sibling: level.$el, limit: 1 } )[ 0 ];
				if ( sibling ) {
					return sibling;
				}
			}

			const block = this.$el.closest( '.acf-block-fields' );
			const fields = acf.getFields( block.length ? { name, parent: block } : { name } );
			return (
				fields.find( ( field ) => ! field.parent() && ( block.length || ! field.$el.closest( '.acf-block-fields' ).length ) ) ||
				null
			);
		},

		/**
		 * Shows the Linked Image Field's current image, or says why there is
		 * none.
		 */
		refreshImage() {
			const request = ++this.imageRequest;
			const linked = this.linked;
			if ( ! linked ) {
				this.showMessage( strings.notFound );
				return;
			}

			const attachmentId = parseInt( linked.val(), 10 ) || 0;
			if ( ! attachmentId ) {
				this.showMessage( format( strings.noImage, this.fieldLabel( linked ) ) );
				return;
			}

			const preview = linked.$el.find( 'img[data-name="image"]' ).attr( 'src' );
			if ( preview ) {
				this.showImage( preview );
			}

			// The preview is usually small: replace it with a larger size.
			if ( window.wp?.media?.attachment ) {
				const attachment = window.wp.media.attachment( attachmentId );
				Promise.resolve( attachment.fetch() )
					.then( () => {
						const sizes = attachment.get( 'sizes' ) || {};
						const url = ( sizes.large || sizes.full || {} ).url || attachment.get( 'url' );
						// Unless the image changed again in the meantime.
						if ( url && request === this.imageRequest ) {
							this.showImage( url );
						}
					} )
					// Keep the preview when the larger size cannot be fetched.
					.catch( () => {} );
			}
		},

		/**
		 * The label of a field, as the editor sees it, without the required
		 * marker; its name when it has no label.
		 *
		 * @param {Object} field ACF field.
		 * @return {string} Label.
		 */
		fieldLabel( field ) {
			// In a table layout, a repeater's sub fields are labelled by the
			// column headings.
			const label = field.$labelWrap().find( 'label' ).first().get( 0 ) || field.$el.closest( 'table' ).find( `th[data-key="${ field.get( 'key' ) }"]` ).get( 0 );
			const copy = label?.cloneNode( true );
			copy?.querySelectorAll( '.acf-required' ).forEach( ( node ) => node.remove() );
			return copy?.textContent.trim() || field.get( 'name' ) || '';
		},

		/**
		 * @param {string} url Image URL.
		 */
		showImage( url ) {
			this.message.textContent = '';
			this.image.src = url;
			this.canvas.hidden = false;
		},

		/**
		 * Hides the image and says why there is none. The Hotspots stay in the
		 * list, so their text can still be edited.
		 *
		 * @param {string} text Message.
		 */
		showMessage( text ) {
			this.cancelDrag();
			this.canvas.hidden = true;
			this.image.removeAttribute( 'src' );
			this.message.textContent = text;
		},

		/**
		 * The position of a pointer, in percent of the image, clamped to it.
		 *
		 * @param {number} clientX Horizontal viewport coordinate.
		 * @param {number} clientY Vertical viewport coordinate.
		 * @return {?{x: number, y: number}} Position, or null while the image has no size.
		 */
		pointToPosition( clientX, clientY ) {
			const rect = this.image.getBoundingClientRect();
			if ( ! rect.width || ! rect.height ) {
				return null;
			}
			return {
				x: toPosition( ( ( clientX - rect.left ) / rect.width ) * 100 ),
				y: toPosition( ( ( clientY - rect.top ) / rect.height ) * 100 ),
			};
		},

		/**
		 * Adds a Hotspot where the image was clicked.
		 *
		 * @param {MouseEvent} event Click.
		 */
		onImageClick( event ) {
			const position = this.pointToPosition( event.clientX, event.clientY );
			if ( ! position ) {
				return;
			}

			this.hotspots.push( { ...position, label: '', description: '', link: editedLink( null ) } );
			this.selected = this.hotspots.length - 1;
			this.renderHotspots();
			this.save();

			this.rowAt( this.selected )?.querySelector( '.dotnote-editor__label' )?.focus();
		},

		/**
		 * The index of the Hotspot an element belongs to.
		 *
		 * @param {EventTarget} target Marker, row, or an element inside a row.
		 * @return {number} Index, or -1.
		 */
		indexOf( target ) {
			const owner = target instanceof Element ? target.closest( '[data-index]' ) : null;
			const index = owner ? Number( owner.dataset.index ) : -1;
			return index >= 0 && index < this.hotspots.length ? index : -1;
		},

		/**
		 * @param {number} index Hotspot index.
		 * @return {?HTMLElement} Marker.
		 */
		markerAt( index ) {
			return this.markers.children[ index ] || null;
		},

		/**
		 * @param {number} index Hotspot index.
		 * @return {?HTMLElement} List row.
		 */
		rowAt( index ) {
			return this.list.children[ index ] || null;
		},

		/**
		 * Selects a Hotspot: its marker and its row are marked as current.
		 *
		 * @param {number} index Hotspot index, or -1 for none.
		 */
		select( index ) {
			this.selected = index;
			[ ...this.markers.children, ...this.list.children ].forEach( ( node ) => {
				if ( Number( node.dataset.index ) === index ) {
					node.setAttribute( 'aria-current', 'true' );
				} else {
					node.removeAttribute( 'aria-current' );
				}
			} );
		},

		/**
		 * Selects the Hotspot whose marker receives focus.
		 *
		 * @param {FocusEvent} event Focus.
		 */
		onMarkerFocus( event ) {
			const index = this.indexOf( event.target );
			if ( index >= 0 ) {
				this.select( index );
			}
		},

		/**
		 * Moves the selected Hotspot with the arrow keys.
		 *
		 * @param {KeyboardEvent} event Key press.
		 */
		onMarkerKeyDown( event ) {
			if ( event.key === 'Escape' && this.drag ) {
				event.preventDefault();
				event.stopPropagation();
				this.cancelDrag();
				return;
			}

			const direction = ARROW_KEYS[ event.key ];
			const index = this.indexOf( event.target );
			if ( ! direction || index < 0 || event.altKey || event.ctrlKey || event.metaKey ) {
				return;
			}
			event.preventDefault();

			const step = event.shiftKey ? LARGE_STEP : STEP;
			const hotspot = this.hotspots[ index ];
			this.select( index );
			this.moveHotspot( index, hotspot.x + direction[ 0 ] * step, hotspot.y + direction[ 1 ] * step );
			this.save();
			this.announcePosition( index );
		},

		/**
		 * Starts dragging a marker.
		 *
		 * @param {PointerEvent} event Pointer down.
		 */
		onMarkerPointerDown( event ) {
			const index = this.markerUnder( event.clientX, event.clientY, this.indexOf( event.target ) );
			if ( index < 0 || event.button !== 0 ) {
				return;
			}
			// Keeps the browser from selecting text or starting a native drag.
			event.preventDefault();

			const marker = this.markerAt( index );
			marker.focus();
			this.select( index );

			// Keep the marker where it was grabbed, rather than centring it on
			// the pointer.
			const rect = marker.getBoundingClientRect();
			const hotspot = this.hotspots[ index ];
			this.drag = {
				index,
				pointerId: event.pointerId,
				startX: hotspot.x,
				startY: hotspot.y,
				offsetX: event.clientX - ( rect.left + rect.width / 2 ),
				offsetY: event.clientY - ( rect.top + rect.height / 2 ),
				moved: false,
			};
			marker.setPointerCapture?.( event.pointerId );
		},

		/**
		 * The marker to grab at a point. Each marker can be grabbed a little
		 * outside its visible edge, so a press near two close markers can land
		 * on the target of the one drawn on top while the pointer is over the
		 * other one: the marker that is visible under the pointer wins.
		 *
		 * @param {number} clientX Horizontal viewport coordinate.
		 * @param {number} clientY Vertical viewport coordinate.
		 * @param {number} index   Index of the marker that was hit, or -1.
		 * @return {number} Index of the marker to grab, or -1.
		 */
		markerUnder( clientX, clientY, index ) {
			if ( index < 0 ) {
				return index;
			}
			const markers = [ ...this.markers.children ];
			for ( let candidate = markers.length - 1; candidate >= 0; candidate-- ) {
				const rect = markers[ candidate ].getBoundingClientRect();
				if ( clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom ) {
					return candidate;
				}
			}
			return index;
		},

		/**
		 * Moves the dragged marker with the pointer.
		 *
		 * @param {PointerEvent} event Pointer move.
		 */
		onMarkerPointerMove( event ) {
			if ( ! this.drag || event.pointerId !== this.drag.pointerId ) {
				return;
			}
			const position = this.pointToPosition( event.clientX - this.drag.offsetX, event.clientY - this.drag.offsetY );
			if ( position ) {
				this.moveHotspot( this.drag.index, position.x, position.y );
				this.drag.moved = true;
			}
		},

		/**
		 * Ends a drag and saves where the marker was dropped.
		 *
		 * @param {PointerEvent} event Pointer up or cancel.
		 */
		onMarkerPointerUp( event ) {
			if ( ! this.drag || event.pointerId !== this.drag.pointerId ) {
				return;
			}
			const { index, moved } = this.drag;
			this.drag = null;
			if ( moved ) {
				this.save();
				this.announcePosition( index );
			}
		},

		/**
		 * Puts the marker back where it was when the browser cancels the drag
		 * (for example, to scroll).
		 *
		 * @param {PointerEvent} event Pointer cancel.
		 */
		onMarkerPointerCancel( event ) {
			if ( this.drag && event.pointerId === this.drag.pointerId ) {
				this.cancelDrag();
			}
		},

		/**
		 * Ends a drag without saving it: the marker goes back to where it was
		 * before the drag.
		 */
		cancelDrag() {
			if ( ! this.drag ) {
				return;
			}
			const { index, pointerId, startX, startY } = this.drag;
			this.drag = null;
			const marker = this.markerAt( index );
			if ( marker?.hasPointerCapture?.( pointerId ) ) {
				marker.releasePointerCapture( pointerId );
			}
			this.moveHotspot( index, startX, startY );
		},

		/**
		 * Moves a Hotspot, keeping it on the image.
		 *
		 * @param {number} index Hotspot index.
		 * @param {number} x     Horizontal position, in percent.
		 * @param {number} y     Vertical position, in percent.
		 */
		moveHotspot( index, x, y ) {
			const hotspot = this.hotspots[ index ];
			hotspot.x = toPosition( x );
			hotspot.y = toPosition( y );
			const marker = this.markerAt( index );
			if ( marker ) {
				marker.style.left = `${ hotspot.x }%`;
				marker.style.top = `${ hotspot.y }%`;
			}
		},

		/**
		 * Selects the Hotspot whose row receives focus.
		 *
		 * @param {Event} event Focus or click.
		 */
		onRowActivate( event ) {
			const index = this.indexOf( event.target );
			if ( index >= 0 && index !== this.selected ) {
				this.select( index );
			}
		},

		/**
		 * Makes the buttons in the rows act once per press of Enter. What they
		 * do, and picking a Linked Post, can move focus to another button,
		 * where the repeats of an Enter still held down would act again.
		 *
		 * @param {KeyboardEvent} event Key press.
		 */
		onListKeyDown( event ) {
			if ( event.key === 'Enter' && event.repeat && event.target.closest( 'button' ) ) {
				event.preventDefault();
			}
		},

		/**
		 * Selects the clicked row and runs its Remove, Up and Down buttons.
		 *
		 * @param {MouseEvent} event Click.
		 */
		onListClick( event ) {
			const index = this.indexOf( event.target );
			if ( index < 0 ) {
				return;
			}

			const action = event.target.closest( '[data-action]' )?.dataset.action;
			if ( action === 'remove' ) {
				this.removeHotspot( index );
			} else if ( action === 'up' || action === 'down' ) {
				this.reorderHotspot( index, action === 'up' ? -1 : 1, action );
			} else {
				this.onRowActivate( event );
			}
		},

		/**
		 * Removes a Hotspot and moves focus to the row that takes its place.
		 *
		 * @param {number} index Hotspot index.
		 */
		removeHotspot( index ) {
			const name = this.hotspotName( index );
			this.hotspots.splice( index, 1 );
			const next = Math.min( index, this.hotspots.length - 1 );
			this.selected = next;
			this.renderHotspots();
			this.save();

			if ( next >= 0 ) {
				this.rowAt( next ).querySelector( '[data-action="remove"]' ).focus();
			} else {
				this.instructions.focus();
			}
			this.announce( format( strings.removed, name ) );
		},

		/**
		 * Moves a Hotspot one place up or down the list. Focus stays on the
		 * button that was used, or moves to the other one when that button is
		 * now disabled.
		 *
		 * @param {number} index  Hotspot index.
		 * @param {number} offset -1 for up, 1 for down.
		 * @param {string} action Button that was used: "up" or "down".
		 */
		reorderHotspot( index, offset, action ) {
			const target = index + offset;
			if ( target < 0 || target >= this.hotspots.length ) {
				return;
			}

			const name = this.hotspotName( index );
			const [ hotspot ] = this.hotspots.splice( index, 1 );
			this.hotspots.splice( target, 0, hotspot );
			this.selected = target;
			this.renderHotspots();
			this.save();

			const row = this.rowAt( target );
			const used = row.querySelector( `[data-action="${ action }"]` );
			( used.disabled ? row.querySelector( `[data-action="${ action === 'up' ? 'down' : 'up' }"]` ) : used ).focus();
			this.announce( format( strings.reordered, name, String( target + 1 ), String( this.hotspots.length ) ) );
		},

		/**
		 * Announces where a Hotspot is, such as "Hotspot 1: Lamp, 51% across,
		 * 49.5% down".
		 *
		 * @param {number} index Hotspot index.
		 */
		announcePosition( index ) {
			const hotspot = this.hotspots[ index ];
			if ( hotspot ) {
				this.announce( format( strings.position, this.hotspotName( index ), percent.format( hotspot.x / 100 ), percent.format( hotspot.y / 100 ) ) );
			}
		},

		/**
		 * Puts a message in the live region once things have been quiet for a
		 * moment; a newer message replaces one still waiting. The region is
		 * emptied first: the same text again would not be announced.
		 *
		 * @param {string} message Message.
		 * @return {Function} Cancels this message, and no other, while it waits.
		 */
		announce( message ) {
			window.clearTimeout( this.statusTimer );
			this.status.textContent = '';
			const timer = window.setTimeout( () => {
				this.status.textContent = message;
			}, ANNOUNCE_DELAY );
			this.statusTimer = timer;
			return () => window.clearTimeout( timer );
		},

		/**
		 * Keeps the list up to date while the editor types.
		 *
		 * @param {InputEvent} event Input.
		 */
		onListInput( event ) {
			const index = this.indexOf( event.target );
			const hotspot = this.hotspots[ index ];
			// What is typed in the post search is not part of the Hotspot.
			if ( ! hotspot || event.target.classList.contains( 'dotnote-editor__post-search' ) ) {
				return;
			}

			if ( event.target.classList.contains( 'dotnote-editor__label' ) ) {
				this.setLabel( index, event.target.value );
			} else if ( event.target.classList.contains( 'dotnote-editor__description' ) ) {
				hotspot.description = event.target.value;
			} else if ( event.target.classList.contains( 'dotnote-editor__link-type' ) ) {
				hotspot.link.type = event.target.value;
				this.renderRowLink( this.rowAt( index ) );
			} else if ( event.target.classList.contains( 'dotnote-editor__link-url' ) ) {
				hotspot.link.url = event.target.value;
			} else if ( event.target.classList.contains( 'dotnote-editor__link-text' ) ) {
				hotspot.link.text = event.target.value;
			}
			this.save();
		},

		/**
		 * Changes a Hotspot's Label, and what is named after it.
		 *
		 * @param {number} index Hotspot index.
		 * @param {string} label Label.
		 */
		setLabel( index, label ) {
			const hotspot = this.hotspots[ index ];
			hotspot.label = label;
			this.nameControls( index );
			if ( label.trim() ) {
				this.missingLabel.delete( hotspot );
			}
			this.renderRowError( this.rowAt( index ) );
		},

		/**
		 * Links a Hotspot to the post picked from the search. The post's title
		 * becomes the Label, as it will be stored, only when there is none:
		 * from then on, the Label is the editor's.
		 *
		 * @param {number} index Hotspot index.
		 * @param {Object} post  Post: its ID, title, type label and type name.
		 */
		pickPost( index, { id, title, type, postType } ) {
			const hotspot = this.hotspots[ index ];
			const row = this.rowAt( index );
			knownPosts.set( id, { title, type, post_type: postType, linkable: true } );
			hotspot.link.postId = id;
			const label = labelText( title );
			if ( ! hotspot.label.trim() && label ) {
				row.querySelector( '.dotnote-editor__label' ).value = label;
				this.setLabel( index, label );
			}
			this.renderRowPost( row );
			this.save();

			row.querySelector( '.dotnote-editor__post-remove' ).focus();
			this.announce( format( strings.postChosen, title || strings.noTitle ) );
		},

		/**
		 * Removes a Hotspot's Linked Post, to pick another.
		 *
		 * @param {number} index Hotspot index.
		 */
		removePost( index ) {
			const row = this.rowAt( index );
			this.hotspots[ index ].link.postId = 0;
			this.renderRowPost( row );
			this.save();
			row.querySelector( '.dotnote-editor__post-search' ).focus();
		},

		/**
		 * Shows ACF's validation message on the field and, on each row whose
		 * Hotspot has no Label, a message of its own until it gets one.
		 *
		 * @param {string} message  Message.
		 * @param {string} location Where ACF places the message.
		 */
		showError( message, location ) {
			acf.Field.prototype.showError.apply( this, [ message, location ] );
			if ( ! this.list ) {
				return;
			}

			this.hotspots.forEach( ( hotspot ) => {
				if ( ! hotspot.label.trim() ) {
					this.missingLabel.add( hotspot );
				}
			} );
			this.list.querySelectorAll( '.dotnote-editor__row' ).forEach( ( row ) => this.renderRowError( row ) );
		},

		/**
		 * Shows or hides the message of a row whose Hotspot needs a Label.
		 *
		 * @param {HTMLElement} row List row.
		 */
		renderRowError( row ) {
			const hotspot = this.hotspots[ Number( row.dataset.index ) ];
			const label = row.querySelector( '.dotnote-editor__label' );
			const error = row.querySelector( '.dotnote-editor__row-error' );
			const invalid = Boolean( hotspot && this.missingLabel.has( hotspot ) );

			row.classList.toggle( 'has-error', invalid );
			error.hidden = ! invalid;
			if ( invalid ) {
				label.setAttribute( 'aria-invalid', 'true' );
				label.setAttribute( 'aria-describedby', error.id );
			} else {
				label.removeAttribute( 'aria-invalid' );
				label.removeAttribute( 'aria-describedby' );
			}
		},

		/**
		 * Shows the inputs of the Link a row's Hotspot has, if any.
		 *
		 * @param {HTMLElement} row List row.
		 */
		renderRowLink( row ) {
			const { type } = this.hotspots[ Number( row.dataset.index ) ].link;
			row.querySelectorAll( '.dotnote-editor__link-fields' ).forEach( ( fields ) => {
				fields.hidden = ! type || ! fields.dataset.linkTypes.split( ' ' ).includes( type );
			} );
		},

		/**
		 * Shows the Linked Post of a row's Hotspot with a button to remove it,
		 * and a notice when it can no longer be linked or the field does not
		 * allow its type; or the search to pick one.
		 *
		 * @param {HTMLElement} row List row.
		 */
		renderRowPost( row ) {
			const index = Number( row.dataset.index );
			const { postId } = this.hotspots[ index ].link;
			const fields = row.querySelector( '.dotnote-editor__link-fields[data-link-types="post"]' );
			const id = `dotnote-editor-${ ++uniqueId }-post`;

			if ( ! postId ) {
				fields.replaceChildren( ...createPostSearch( id, this.postTypes, ( post ) => this.pickPost( index, post ), ( message ) => this.announce( message ) ) );
				return;
			}

			const post = knownPosts.get( postId );
			const title = post ? post.title || strings.noTitle : '';
			const caption = element( 'span', { id, className: 'dotnote-editor__caption', textContent: strings.linkPost } );
			const chosen = element( 'div', { className: 'dotnote-editor__post' } );
			const remove = element( 'button', { type: 'button', className: 'button button-small dotnote-editor__post-remove', textContent: strings.removeText } );
			chosen.setAttribute( 'role', 'group' );
			chosen.setAttribute( 'aria-labelledby', id );
			remove.setAttribute( 'aria-label', post ? format( strings.removePost, title ) : strings.removeHidden );
			remove.addEventListener( 'click', () => this.removePost( index ) );
			chosen.append( element( 'span', { className: 'dotnote-editor__post-title', textContent: post ? title : strings.hiddenPost } ) );
			if ( post ) {
				chosen.append( ' ', element( 'span', { className: 'dotnote-editor__post-type', textContent: post.type } ) );
			}
			chosen.append( ' ', remove );
			// What cannot be linked anywhere is lost with the next save; what only
			// this field does not allow is kept.
			if ( post && ! ( post.linkable && this.postTypes.includes( post.post_type ) ) ) {
				const notice = element( 'p', { id: `${ id }-notice`, className: 'dotnote-editor__post-notice', textContent: post.linkable ? strings.notAllowed : strings.unlinkable } );
				remove.setAttribute( 'aria-describedby', notice.id );
				chosen.append( notice );
			}
			fields.replaceChildren( caption, chosen );
		},

		/**
		 * Writes the list to the hidden input that ACF saves, and tells the
		 * form it changed. The events are native ones: ACF blocks of version
		 * 3 only hear events dispatched by the browser, while jQuery handlers,
		 * such as those of version 2 blocks, hear native events too. Version 3
		 * blocks take their data from the form when they hear "input"; only
		 * from ACF 6.8.0 also on "change". Without "input", older releases
		 * would save the block with the previous list.
		 */
		save() {
			const input = this.$input().get( 0 );
			input.value = JSON.stringify( this.hotspots.map( storedHotspot ) );
			input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
			input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
		},

		/**
		 * The name of a Hotspot, for accessible names: its position in the
		 * list and its Label.
		 *
		 * @param {number} index Hotspot index.
		 * @return {string} Name.
		 */
		hotspotName( index ) {
			const name = format( strings.hotspot, String( index + 1 ) );
			const label = this.hotspots[ index ].label.trim();
			return label ? `${ name }: ${ label }` : name;
		},

		/**
		 * Names a Hotspot's marker and row buttons after the Hotspot.
		 *
		 * @param {number} index Hotspot index.
		 */
		nameControls( index ) {
			const name = this.hotspotName( index );
			this.markerAt( index )?.setAttribute( 'aria-label', name );
			const row = this.rowAt( index );
			if ( ! row ) {
				return;
			}
			const names = { remove: strings.remove, up: strings.moveUp, down: strings.moveDown };
			row.querySelectorAll( '[data-action]' ).forEach( ( button ) => {
				button.setAttribute( 'aria-label', format( names[ button.dataset.action ], name ) );
			} );
		},

		/**
		 * Draws the markers on the image and the rows of the list.
		 */
		renderHotspots() {
			const last = this.hotspots.length - 1;

			this.markers.replaceChildren(
				...this.hotspots.map( ( hotspot, index ) => {
					const marker = element( 'button', {
						type: 'button',
						className: 'dotnote-editor__marker',
						textContent: String( index + 1 ),
					} );
					marker.dataset.index = String( index );
					marker.setAttribute( 'aria-describedby', this.instructions.id );
					marker.style.left = `${ hotspot.x }%`;
					marker.style.top = `${ hotspot.y }%`;
					return marker;
				} )
			);

			this.list.replaceChildren(
				...this.hotspots.map( ( hotspot, index ) => {
					const id = `dotnote-editor-${ ++uniqueId }`;
					const row = element( 'li', { className: 'dotnote-editor__row' } );
					row.dataset.index = String( index );

					const heading = element( 'span', {
						className: 'dotnote-editor__row-title',
						textContent: format( strings.hotspot, String( index + 1 ) ),
					} );

					const label = element( 'input', {
						type: 'text',
						id: `${ id }-label`,
						className: 'dotnote-editor__label',
						value: hotspot.label,
					} );
					const error = element( 'p', {
						id: `${ id }-error`,
						className: 'dotnote-editor__row-error',
						textContent: strings.missingLabel,
					} );
					const description = element( 'textarea', {
						id: `${ id }-description`,
						className: 'dotnote-editor__description',
						rows: 3,
						value: hotspot.description,
					} );

					const linkType = element( 'select', { id: `${ id }-link`, className: 'dotnote-editor__link-type' } );
					linkType.append( new Option( strings.linkNone, '' ), new Option( strings.linkPost, 'post' ), new Option( strings.linkUrl, 'url' ) );
					linkType.value = hotspot.link.type;
					// A text input: a site path is not a URL to a "url" input.
					const linkUrl = element( 'input', {
						type: 'text',
						inputMode: 'url',
						id: `${ id }-link-url`,
						className: 'dotnote-editor__link-url',
						value: hotspot.link.url,
					} );
					const linkUrlHelp = element( 'p', {
						id: `${ id }-link-url-help`,
						className: 'dotnote-editor__link-help',
						textContent: strings.addressHelp,
					} );
					linkUrl.setAttribute( 'aria-describedby', linkUrlHelp.id );
					const linkText = element( 'input', {
						type: 'text',
						id: `${ id }-link-text`,
						className: 'dotnote-editor__link-text',
						value: hotspot.link.text,
					} );
					// The inputs of the Link types named, shown for those only.
					const linkFields = ( types, ...nodes ) => {
						const fields = element( 'div', { className: 'dotnote-editor__link-fields' } );
						fields.dataset.linkTypes = types;
						fields.append( ...nodes );
						return fields;
					};

					const button = ( action, text, disabled = false ) => {
						const node = element( 'button', { type: 'button', className: 'button button-small', textContent: text, disabled } );
						node.dataset.action = action;
						return node;
					};
					const actions = element( 'div', { className: 'dotnote-editor__row-actions' } );
					actions.append(
						button( 'up', strings.up, index === 0 ),
						button( 'down', strings.down, index === last ),
						button( 'remove', strings.removeText )
					);

					row.append(
						heading,
						element( 'label', { htmlFor: label.id, textContent: strings.label } ),
						label,
						error,
						element( 'label', { htmlFor: description.id, textContent: strings.description } ),
						description,
						element( 'label', { htmlFor: linkType.id, textContent: strings.link } ),
						linkType,
						// Filled in by renderRowPost().
						linkFields( 'post' ),
						linkFields( 'url', element( 'label', { htmlFor: linkUrl.id, textContent: strings.address } ), linkUrl, linkUrlHelp ),
						linkFields( 'post url', element( 'label', { htmlFor: linkText.id, textContent: strings.linkText } ), linkText ),
						actions
					);
					this.renderRowError( row );
					this.renderRowPost( row );
					this.renderRowLink( row );
					return row;
				} )
			);

			this.hotspots.forEach( ( hotspot, index ) => this.nameControls( index ) );
			this.select( this.selected < this.hotspots.length ? this.selected : -1 );
		},
	} );

	acf.registerFieldType( HotspotField );
} )( window.jQuery, window.acf );

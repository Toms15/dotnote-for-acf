import { expect, test, wp, wpEval } from './helpers';

/**
 * Deletes a field group and its fields through ACF, using WP-CLI in wp-env.
 *
 * @param id Field group post ID.
 */
function deleteFieldGroup( id: number ): void {
	wp( 'eval', `acf_delete_field_group( ${ id } );` );
}

test.describe( 'Hotspot Field in a field group', () => {
	let fieldGroupId: number | undefined;

	test.afterEach( () => {
		if ( fieldGroupId ) {
			deleteFieldGroup( fieldGroupId );
			fieldGroupId = undefined;
		}
	} );

	test( 'a site builder can add a Hotspot Field and save its Linked Image Field name', async ( {
		page,
	} ) => {
		const title = `Hotspot e2e ${ Date.now() }`;

		await page.goto( '/wp-admin/post-new.php?post_type=acf-field-group' );
		await page.getByPlaceholder( 'Field Group Title' ).fill( title );

		const field = page.locator( '.acf-field-object' ).first();
		await field.getByLabel( 'Field Label' ).fill( 'Hotspots' );

		// Field Type is an enhanced (select2) select: open it and pick "Hotspot".
		await field.locator( '.acf-field-setting-type .select2-selection' ).click();
		await page.locator( '.select2-search__field' ).fill( 'Hotspot' );
		await page.getByRole( 'option', { name: 'Hotspot', exact: true } ).click();

		const linkedImageField = field.getByLabel( 'Linked Image Field' );
		await expect( linkedImageField ).toBeVisible();
		await linkedImageField.fill( 'photo' );

		await page.getByRole( 'button', { name: 'Save Changes' } ).click();
		await expect( page.getByText( 'Field group published.' ) ).toBeVisible();
		fieldGroupId = Number( new URL( page.url() ).searchParams.get( 'post' ) ) || undefined;
		expect( fieldGroupId ).toBeDefined();

		await page.reload();
		const savedField = page.locator( '.acf-field-object' ).first();
		await expect( savedField.locator( '.acf-field-setting-type select' ) ).toHaveValue( 'dotnote_hotspot' );

		await savedField.locator( '.edit-field' ).first().click();
		await expect( savedField.getByLabel( 'Linked Image Field' ) ).toHaveValue( 'photo' );
	} );

	test( 'a site builder chooses the post types Hotspots can link to; one whose plugin is off stays chosen', async ( { page } ) => {
		const key = `e2e_types_${ Date.now() }`;
		fieldGroupId = wpEval< number >( `
			$result = acf_import_field_group( array(
				'key'    => 'group_${ key }',
				'title'  => 'Post types ${ key }',
				'fields' => array( array( 'key' => 'field_${ key }', 'label' => 'Hotspots', 'name' => 'hotspots', 'type' => 'dotnote_hotspot', 'linked_image_field' => 'photo' ) ),
			) )['ID'];
		` );
		const savedTypes = () => wpEval< string[] | string >( `$result = acf_get_field( 'field_${ key }' )['post_types'];` );
		const field = page.locator( `.acf-field-object[data-key="field_${ key }"]` );
		const setting = field.locator( '.acf-field-setting-post_types' );
		const open = async () => {
			await page.goto( `/wp-admin/post.php?post=${ fieldGroupId }&action=edit` );
			await field.locator( '.edit-field' ).first().click();
			await expect( setting ).toBeVisible();
		};
		const saveGroup = async () => {
			await page.getByRole( 'button', { name: 'Save Changes' } ).click();
			await expect( page.getByText( 'Field group updated.' ) ).toBeVisible();
		};

		// Empty for a field from before the setting, also once saved; no
		// attachments ("Media") to choose.
		await open();
		await expect( setting.getByText( 'Post types', { exact: true } ) ).toBeVisible();
		await expect( setting.locator( '.select2-selection__choice' ) ).toHaveCount( 0 );
		await saveGroup();
		expect( [ '', [] ] ).toContainEqual( savedTypes() );

		await open();
		await setting.locator( '.select2-selection' ).click();
		await expect( page.getByRole( 'option' ).and( page.locator( '.select2-results__option' ) ) ).toHaveText( [ 'Post', 'Page' ] );
		await page.locator( '.select2-results__option', { hasText: 'Page' } ).click();
		await saveGroup();
		expect( savedTypes() ).toEqual( [ 'page' ] );

		// A type nothing registers, as when its plugin is off.
		wpEval( `$field = acf_get_field( 'field_${ key }' ); $field['post_types'] = array( 'gone_type' ); acf_update_field( $field ); $result = true;` );
		await open();
		await expect( setting.locator( '.select2-selection__choice' ) ).toContainText( 'gone_type (not available)' );
		await field.getByLabel( 'Linked Image Field' ).fill( 'picture' );
		await saveGroup();
		expect( savedTypes() ).toEqual( [ 'gone_type' ] );
	} );
} );

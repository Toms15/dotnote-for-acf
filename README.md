# Hotspot Field for ACF

An [Advanced Custom Fields](https://www.advancedcustomfields.com/) field type that lets editors mark points of interest (Hotspots) on an image, and lets visitors open each Hotspot to read about it.

Requires WordPress 6.8+, PHP 8.3+ and ACF (or ACF Pro) 6.6+. Domain terms are defined in [`GLOSSARY.md`](GLOSSARY.md).

## Development

### Requirements

- Docker
- Node.js 22 and npm
- PHP 8.3+ and Composer (for PHPCS and the PHPUnit dependencies)
- An ACF Pro licence key in a git-ignored `.env` file at the repository root:

  ```
  ACF_PRO_LICENSE=your-licence-key
  ```

  The key is only read by `scripts/install-acf-pro.mjs` and is never printed. In CI it comes from the `ACF_PRO_LICENSE` repository secret.

### Setup

```sh
composer install
npm install
npx playwright install chromium
```

### Environment

The environment is [`wp-env`](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-env/) (see `.wp-env.json`): WordPress, PHP 8.3, ACF Pro and Plugin Check, with this plugin mapped to `wp-content/plugins/hotspot-field-for-acf` and activated. It also activates the test-only plugin in `tests/fixtures/hotspot-test-blocks`, which registers two ACF blocks holding a Hotspot Field (one per ACF block version, 2 and 3) for the Playwright suite; PHPUnit loads the same blocks.

| Command | What it does |
| --- | --- |
| `npm run env:start` | Downloads ACF Pro into `.wp-env-plugins/` (first run only) and starts WordPress |
| `npm run env:stop` | Stops the environment |
| `npm run env:destroy` | Removes the environment's containers and data |

wp-env mounts the whole repository as the plugin directory, so the dev-only `.htaccess` makes Apache refuse every path that starts with a dot (`.env`, `.git`, `.wp-env-plugins`, …); `tests/e2e/dev-environment.spec.ts` checks this. The file is left out of the distributable plugin.

The development site is at <http://localhost:8888> (user `admin`, password `password`). PHPUnit runs on the separate tests site (port 8889). Set `WP_ENV_PHP_VERSION=8.4` (for example) before `npm run env:start` to use another PHP version.

### Checks

| Command | What it runs |
| --- | --- |
| `npm run lint:php` | PHPCS with WordPress Coding Standards and PHPCompatibilityWP (`composer lint:fix` fixes what it can) |
| `npm run plugin-check` | Builds `build/hotspot-field-for-acf` (git-tracked files minus `.distignore`) and runs WordPress Plugin Check on it; fails on any error or warning |
| `npm run test:php` | PHPUnit inside the wp-env tests container, in three runs: `default` (ACF Pro active), `without-acf` and `old-acf` (ACF reporting 6.5.3) |
| `npm run test:e2e` | Playwright (`tests/e2e`) against the development site |
| `npm test` | All of the above |

The environment must be running for everything except `lint:php`.

### Release files

| Command | What it does |
| --- | --- |
| `npm run build` | Copies the distributable plugin to `build/hotspot-field-for-acf`: git-tracked files minus `.distignore` |
| `npm run zip` | The same, plus `build/hotspot-field-for-acf.zip`, ready to upload on a site's Plugins > Add New Plugin screen |
| `npm run screenshots` | Regenerates the WordPress.org screenshots in `.wordpress-org/` with Playwright (needs the environment) |

`.wordpress-org/` holds the files for the plugin's WordPress.org page (`screenshot-<n>.png`, one per caption in `readme.txt`'s Screenshots section); it is left out of the plugin. A plain `npm run test:e2e` takes the same screenshots into `test-results/wordpress-org/` and leaves the committed ones alone; commit the output of `npm run screenshots` after changing the editor or the frontend.

The readme's `Contributors` names the WordPress.org account that owns the plugin, and the plugin's `Author` and `Author URI` (`hotspot-field-for-acf.php`) its author; `tests/e2e/release.spec.ts` checks them, and that no `*_PLACEHOLDER` or `.invalid` value is left in the distributable plugin.

GitHub Actions (`.github/workflows/ci.yml`) runs PHPCS, Plugin Check, PHPUnit on PHP 8.3, 8.4, 8.5 and 8.6, and Playwright on every pull request and on `main`. Runs without access to the `ACF_PRO_LICENSE` secret (pull requests from forks or Dependabot) fail on purpose: the ACF Pro licence job reports an error and the jobs that need ACF Pro are skipped, so such a pull request never shows a green check that tested nothing. To test one, a maintainer pushes its commits to a branch of this repository and runs CI there. `tests/e2e/ci-workflow.spec.ts` checks this policy.

### Releasing to WordPress.org

`.github/workflows/deploy.yml` publishes a release to the plugin's SVN repository (`https://plugins.svn.wordpress.org/hotspot-field-for-acf`) when a version tag is pushed: the zip built by `npm run zip` goes to `trunk/` and `tags/<version>/`, and `.wordpress-org/` goes to `assets/`. Nothing else triggers a deploy.

`scripts/wporg-wizard.sh` walks the owner through the manual steps: `bash scripts/wporg-wizard.sh submit` builds the zip and guides the submission for review; once WordPress.org has approved the plugin, `bash scripts/wporg-wizard.sh release` sets up the environment below with its tag rule and SVN secrets, runs a dry run, pushes the version tag and follows the deploy. It writes nothing to `.env` and asks before every step that changes GitHub or WordPress.org. If the deploy fails (a rejected SVN login, say), fix the cause and run `release` again: it lets you replace the SVN secrets, sees that the tag is already on origin, and offers to re-run the failed deploy instead of pushing again.

It needs the credentials of the WordPress.org account that has commit access to the plugin, as two secrets of a GitHub Environment named `wordpress-org` that only version tags can deploy to. To set it up (Settings > Environments > New environment):

1. Name it `wordpress-org`.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add one rule of type **Tag** with the pattern `*.*.*`, the shape of a release tag (no branch rules).
3. Under **Environment secrets**, add:

   | Secret | Value |
   | --- | --- |
   | `SVN_USERNAME` | The WordPress.org username |
   | `SVN_PASSWORD` | Its SVN password (WordPress.org profile > Account & Security > SVN credentials) |

Don't store them as repository secrets as well: those would be readable by a workflow on any branch.

A tag push runs in that environment; a dry run doesn't. Only the commit step receives the secrets, and only on a tag push; `scripts/wporg-svn.sh` passes the password to `svn` on stdin and prints neither.

To release:

1. Bump the version in `hotspot-field-for-acf.php` (the `Version` header and the `VERSION` constant) and the `Stable tag` in `readme.txt`, and add the version to the readme's Changelog and Upgrade Notice.
2. Merge that to `main` and wait for CI to pass.
3. Tag that commit with the bare version (no `v`) and push the tag:

   ```sh
   git tag 1.0.1
   git push origin 1.0.1
   ```

   Push one release tag at a time and let its run finish: GitHub keeps only one run waiting behind a running deploy, so a third tag pushed meanwhile cancels the waiting one. Re-run any deploy that shows as cancelled. Dry runs queue separately and never displace a release.

The workflow first checks that the tagged commit is on `main` (`scripts/require-on-main.sh`), then checks the tag against the plugin's `Version` header, `VERSION` constant and readme `Stable tag`, inside the built zip, and fails naming each one that differs. It also fails if `tags/<version>/` already exists on WordPress.org, so a pushed tag never overwrites a release. To check a version locally:

```sh
node scripts/release-check.mjs 1.0.1
```

**Dry run.** Running the workflow by hand (Actions > Deploy to WordPress.org > Run workflow, optionally with a version; it defaults to the plugin's `Version` header) does everything but the commit: builds the zip, checks the version, checks out the SVN repository, stages trunk, the tag and assets, and prints the changes a commit would send and the files of `tags/<version>/` and `assets/`. It never gets the SVN secrets. Until WordPress.org has approved the plugin and created its repository, it prepares against an empty local repository instead (with a warning). The same steps run locally, against the real repository or any other:

```sh
npm run zip
bash scripts/wporg-svn.sh prepare build/hotspot-field-for-acf.zip https://plugins.svn.wordpress.org/hotspot-field-for-acf 1.0.1 /tmp/wporg-svn
```

`tests/e2e/deploy.spec.ts` runs the version check and a full release (prepare and commit) against a local SVN repository, checks `scripts/require-on-main.sh` against a local Git repository, and checks the workflow's triggers, environment, secrets and build step. It needs Subversion (`svn`, `svnadmin`); without it the SVN tests are skipped locally (CI installs it).

## Licence

GPLv2 or later.

# Development

How to set up, test and release Dotnote for ACF. For what the plugin does and how to use it, see the [README](../README.md); domain terms are defined in [`GLOSSARY.md`](../GLOSSARY.md).

## Requirements

- Docker
- Node.js 22 and npm
- PHP 8.3+ and Composer (for PHPCS and the PHPUnit dependencies)
- An ACF Pro licence key in a git-ignored `.env` file at the repository root:

  ```
  ACF_PRO_LICENSE=your-licence-key
  ```

  The key is only read by `scripts/install-acf-pro.mjs` and is never printed. In CI it comes from the `ACF_PRO_LICENSE` repository secret.

## Setup

```sh
composer install
npm install
npx playwright install chromium
```

## Environment

The environment is [`wp-env`](https://developer.wordpress.org/block-editor/reference-guides/packages/packages-env/) (see `.wp-env.json`): WordPress, PHP 8.3, ACF Pro and Plugin Check, with this plugin mapped to `wp-content/plugins/dotnote-for-acf` and activated. It also activates the test-only plugin in `tests/fixtures/hotspot-test-blocks`, which registers two ACF blocks holding a Hotspot Field (one per ACF block version, 2 and 3) for the Playwright suite; PHPUnit loads the same blocks.

| Command | What it does |
| --- | --- |
| `npm run env:start` | Installs the pinned ACF Pro into `.wp-env-plugins/` (unless it is already there) and starts WordPress |
| `npm run env:stop` | Stops the environment |
| `npm run env:destroy` | Removes the environment's containers and data |

wp-env mounts the whole repository as the plugin directory, so the dev-only `.htaccess` makes Apache refuse every path that starts with a dot (`.env`, `.git`, `.wp-env-plugins`, …); `tests/e2e/dev-environment.spec.ts` checks this. The file is left out of the distributable plugin.

The development site is at <http://localhost:8888> (user `admin`, password `password`). PHPUnit runs on the separate tests site (port 8889). Set `WP_ENV_PHP_VERSION=8.4` (for example) before `npm run env:start` to use another PHP version.

## ACF Pro versions

One ACF Pro version is pinned, in `package.json` (`config.acfProVersion`, an exact `x.y.z`, or `x.y.z.w` for an ACF hotfix release such as 6.8.13.1). `scripts/install-acf-pro.mjs` installs it for local wp-env and for every CI job of pull requests and `main`, and replaces an installed ACF Pro of any other version, so "green locally" and "green in CI" mean the same ACF Pro. `DOTNOTE_ACF_PRO_VERSION` installs another one: `minimum`, `latest` or an exact version (`DOTNOTE_ACF_PRO_VERSION=minimum npm run env:acf-pro`; a running environment picks it up without a restart). Every install logs the version, and an exact version is checked against the downloaded `acf.php`. `node scripts/acf-pro-version.mjs <pinned|minimum|installed>` prints a version.

CI tests three versions:

| Version | Where | Why |
| --- | --- | --- |
| Pinned | Every job of `.github/workflows/ci.yml`, on pull requests and `main` | A new ACF release never turns an unrelated pull request red |
| Minimum: the plugin's `MINIMUM_ACF_VERSION` (`6.6` installs 6.6.0) | The `PHPUnit and Playwright ACF blocks (minimum ACF Pro)` job of `ci.yml`: PHPUnit's `default` suite, and the Playwright tests of ACF blocks (versions 2 and 3) | The oldest release the plugin supports runs its real code. Its version 3 blocks listen to their fields differently: before ACF 6.8.0 they take an input's new value only on a native `input` event, not on `change` (see #52) |
| Latest | `.github/workflows/acf-pro-latest.yml`, daily on `main` (or Actions > ACF Pro latest > Run workflow) | Shows when a new ACF release breaks the plugin. It runs all of `ci.yml` on that release and, when anything fails on `main`, opens or updates one issue, "Scheduled CI fails on the latest ACF Pro (x.y.z)" (`scripts/report-acf-pro-latest.sh`) |

The `acf-version-notice` PHPUnit suite is none of these: it runs on the installed ACF Pro made to report 6.5.3, to test the notice for an unsupported ACF.

To move the pin to a new ACF release (typically after the scheduled run has failed on it or a release is out), open a pull request that sets `config.acfProVersion`, run `npm run env:acf-pro` (it replaces the installed ACF Pro) and `npm test`, and fix what breaks in the same pull request. Raising the minimum supported ACF means changing `MINIMUM_ACF_VERSION` in `dotnote-for-acf.php` (and the readme); the minimum job follows it.

The ACF download endpoint serves a given version with the `t` parameter; it needs the full version, `x.y.z` or `x.y.z.w` (`6.6` is not found).

## Checks

| Command | What it runs |
| --- | --- |
| `npm run lint:php` | PHPCS with WordPress Coding Standards and PHPCompatibilityWP (`composer lint:fix` fixes what it can) |
| `npm run plugin-check` | Builds `build/dotnote-for-acf` (git-tracked files minus `.distignore`) and runs WordPress Plugin Check on it; fails on any error or warning |
| `npm run test:php` | PHPUnit inside the wp-env tests container, in three runs: `default` (ACF Pro active), `without-acf` and `acf-version-notice` (the installed ACF Pro reporting 6.5.3, to test the unsupported-version notice) |
| `npm run test:e2e` | Playwright (`tests/e2e`) against the development site |
| `npm test` | All of the above |

The environment must be running for everything except `lint:php`.

### Files uploaded by the tests

Tests delete the files they upload. PHPUnit tests upload images with `create_image()` (`tests/php/includes/class-hotspot-field-test-case.php`), which deletes them after each test, failed or not; Playwright specs delete theirs in `afterAll`. A PHPUnit run that leaves new files in the tests site's uploads folder fails and lists them (`tests/php/bootstrap.php`), so don't upload to that site during a run.

Runs from before this cleanup existed, or killed halfway, may have left files behind, and thousands of them make PHPUnit slow. To clear them once, with the environment running, list the files first:

```sh
npx wp-env run tests-cli find wp-content/uploads -type f -name 'hotspot-photo*.jpg'
```

This matches every file whose name starts with `hotspot-photo` and ends in `.jpg`, whoever uploaded it, so check that the list holds only copies of the test image and their generated sizes. Then delete them by adding `-delete`:

```sh
npx wp-env run tests-cli find wp-content/uploads -type f -name 'hotspot-photo*.jpg' -delete
```

`tests-cli` is the tests site (port 8889); `cli` would be the development site, with its own uploads. Nothing but the listed files changes.

## Release files

| Command | What it does |
| --- | --- |
| `npm run build` | Copies the distributable plugin to `build/dotnote-for-acf`: git-tracked files minus `.distignore` |
| `npm run zip` | The same, plus `build/dotnote-for-acf.zip`, ready to upload on a site's Plugins > Add New Plugin screen |
| `npm run screenshots` | Regenerates the WordPress.org screenshots in `.wordpress-org/` with Playwright (needs the environment) |

`.wordpress-org/` holds the files for the plugin's WordPress.org page (`screenshot-<n>.png`, one per caption in `readme.txt`'s Screenshots section); it is left out of the plugin. A plain `npm run test:e2e` takes the same screenshots into `test-results/wordpress-org/` and leaves the committed ones alone; commit the output of `npm run screenshots` after changing the editor or the frontend.

The readme's `Contributors` names the WordPress.org account that owns the plugin, and the plugin's `Author` and `Author URI` (`dotnote-for-acf.php`) its author; `tests/e2e/release.spec.ts` checks them, and that no `*_PLACEHOLDER` or `.invalid` value is left in the distributable plugin.

GitHub Actions (`.github/workflows/ci.yml`) runs PHPCS, Plugin Check, PHPUnit on PHP 8.3, 8.4, 8.5 and 8.6, and Playwright on every pull request and on `main`, on the pinned ACF Pro, plus PHPUnit and the ACF block tests on the minimum ACF Pro (see [ACF Pro versions](#acf-pro-versions)). Runs without access to the `ACF_PRO_LICENSE` secret (pull requests from forks or Dependabot) fail on purpose: the ACF Pro licence job reports an error and the jobs that need ACF Pro are skipped, so such a pull request never shows a green check that tested nothing. To test one, a maintainer pushes its commits to a branch of this repository and runs CI there. `tests/e2e/ci-workflow.spec.ts` checks this policy, and `tests/e2e/acf-pro-versions.spec.ts` the ACF Pro versions.

## Releasing to WordPress.org

`.github/workflows/deploy.yml` publishes a release to the plugin's SVN repository (`https://plugins.svn.wordpress.org/dotnote-for-acf`) when a version tag is pushed: the zip built by `npm run zip` goes to `trunk/` and `tags/<version>/`, and `.wordpress-org/` goes to `assets/`. Nothing else triggers a deploy.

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

1. Bump the version in `dotnote-for-acf.php` (the `Version` header and the `VERSION` constant) and the `Stable tag` in `readme.txt`, and add the version to the readme's Changelog and Upgrade Notice.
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
bash scripts/wporg-svn.sh prepare build/dotnote-for-acf.zip https://plugins.svn.wordpress.org/dotnote-for-acf 1.0.1 /tmp/wporg-svn
```

`tests/e2e/deploy.spec.ts` runs the version check and a full release (prepare and commit) against a local SVN repository, checks `scripts/require-on-main.sh` against a local Git repository, and checks the workflow's triggers, environment, secrets and build step. It needs Subversion (`svn`, `svnadmin`); without it the SVN tests are skipped locally (CI installs it).


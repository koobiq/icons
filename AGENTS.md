# Koobiq Icons Monorepo — Agent Guide

> Context for AI agents working with Koobiq Icons Monorepo.

## Overview

NX monorepo (Yarn 4 workspaces) for the Koobiq design system icon packages. Publishable packages, all built into `dist/packages/` at the workspace root.

How an icon gets from Figma into the packages, the commit and pull request rules: [CONTRIBUTING.md](CONTRIBUTING.md).

## Package structure

```
packages/
  icons/          @koobiq/icons          — SVG source files, icon font, Sass icon codes, SVG sprite, type definitions
  angular-icons/  @koobiq/angular-icons  — Angular standalone components generated from SVGs
  react-icons/    @koobiq/react-icons    — React components generated from SVGs (Vite build)
  visuals/        @koobiq/visuals        — Static PNG illustrations (light/dark themes)

dist/packages/
  icons/          publishable dist for @koobiq/icons
  angular-icons/  publishable dist for @koobiq/angular-icons
  react-icons/    publishable dist for @koobiq/react-icons
  visuals/        publishable dist for @koobiq/visuals
```

## Workspace root files

| File                   | Purpose                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ |
| `mapping.json`         | Maps SVG filenames to icon names/codepoints — source of truth for all packages |
| `mapping-interop.json` | Interop aliases for backwards-compatible icon name mapping                     |
| `schema.json`          | JSON schema for `mapping.json`; used to generate TypeScript types              |
| `config.mjs`           | Shared workspace config (e.g. Figma export paths)                              |
| `nx.json`              | NX workspace config: target defaults, caching, release groups                  |
| `.eslintrc.js`         | Root ESLint config (base); each package extends it                             |
| `.lintstagedrc.js`     | lint-staged: prettier on all files, `nx affected -t lint --fix` on TS/JS       |

## Dependency pipeline

```
packages/icons/svg/          ← source SVGs (populated by figma:sync)
        ↓
  @koobiq/icons:build        → dist/packages/icons/
        ↓
  angular-icons:generate     → packages/angular-icons/icons/  (Angular components)
  react-icons:generate       → packages/react-icons/src/      (React components)
        ↓
  angular-icons:build        → dist/packages/angular-icons/
  react-icons:build          → dist/packages/react-icons/
        ↓
  *:nx-release-publish       → npm publish from dist/packages/{name}/
```

`@koobiq/visuals` is independent — no dependency on other packages. Its build copies the PNG files, converts them to WebP and generates `@koobiq/visuals/types` from the filenames.

## NX targets (per package)

| Target               | What it does                                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `figma:export-icons` | Exports SVGs from Figma via `.figmaexportrc.mjs` (icons only, no cache)                                                             |
| `figma:sync`         | Replaces `packages/icons/svg/` with the export from `temp/svg` (no cache); run as `yarn figma:sync`, which cleans `temp/` first     |
| `build:sprite`       | Generates SVG symbol sprite → `dist/packages/icons/symbol/`                                                                         |
| `build:fonts`        | Icon font (WOFF2, WOFF, TTF), CSS/SCSS and the Sass codes module → `dist/packages/icons/fonts/` (no cache — font timestamps differ) |
| `build:types`        | Generates TS type definitions from `schema.json` → `dist/packages/icons/types/`                                                     |
| `generate`           | Generates Angular/React components from SVGs in `packages/icons/svg/`                                                               |
| `verify-generated`   | Statically checks the `generate` output (AST-level, no render) against the source SVGs; `build` depends on it, no cache             |
| `build`              | Compiles/bundles the package (ng-packagr for Angular, Vite+tsc for React); copies LICENSE, README, package.json into dist           |
| `lint`               | ESLint with package-specific config                                                                                                 |
| `nx-release-publish` | Publishes from `dist/packages/{name}/` to npm                                                                                       |

## Common commands

```sh
# Build everything
yarn nx run-many -t build

# Build a single package
yarn nx run @koobiq/react-icons:build

# Figma sync (runs `yarn clean`: yarn cache clean, nx reset, deletes temp/ and dist/; then exports SVGs from Figma and replaces packages/icons/svg/)
yarn figma:sync

# Lint all
yarn nx run-many -t lint

# Release (version bump + changelog + GitHub Release; publish happens in CI, see below)
yarn release

# Release dry run
yarn release:preview
```

## ESLint setup

- Root `.eslintrc.js` — base JS rules (eslint:recommended + prettier) plus the shared `@typescript-eslint`
  override (`**/*.ts`/`**/*.tsx`) that every package's TS files are linted with — no package has
  framework-specific (`@angular-eslint`/React) rules, since the only `.ts` files any package lints are
  scripts/entry points, not the generated components
- `packages/angular-icons/.eslintrc.js`, `packages/react-icons/.eslintrc.cjs` — extend root; each adds
  only its own `ignorePatterns` and `parserOptions.project`/`tsconfigRootDir` (can't be shared, has to
  point at that package's own `tsconfig.json`)
- Generated files are excluded via `.eslintignore` and per-package `ignorePatterns`

## NX release config

Single fixed release group in `nx.json` covering all four packages (`@koobiq/icons`, `@koobiq/angular-icons`, `@koobiq/react-icons`, `@koobiq/visuals`) — one shared version, one root `CHANGELOG.md`, tag pattern: `{version}` (e.g. `12.1.1`).

Version bumps follow conventional commits: `feat` → minor, `fix` → patch, `BREAKING CHANGE` → major.

### Releasing

`yarn release` (`nx release --skip-publish`) bumps the version, generates the changelog, commits, tags, and creates a GitHub Release — requires GitHub auth on the machine running it.

The tag push is what triggers `publish.yml` to run `nx release publish` in CI.

Do not run `nx release publish` manually.

```sh
# NX infers the version bump from conventional commits since the last tag.
# Use --specifier to force an exact version (e.g. for a planned major bump).
nx release version [--specifier 12.2.0]
nx release changelog
```

Always dry-run first: `yarn release:preview`.

## Key conventions

- `packages/icons/svg/` is the single source of truth for SVGs — do not edit files there manually; they are managed by `figma:sync`
- `mapping.json` must be updated when icons are added/removed; run `yarn check-mapping` to validate (every SVG has an entry, every entry has an SVG, codepoints are valid and unique)
- Angular/React icon components are never committed — they're generated on the fly before `build`
  (`generate` target, `cache: false` in `nx.json`). React's `src/legacy/*` (deprecated aliases) are
  generated from `mapping-interop.json` entries whose old name ends in a size suffix (`_16` etc.)
- `verify-generated` (both packages) statically checks the `generate` output against the source
  SVGs — component shape (`forwardRef`/`@Component` decorator), `width`/`height`/`viewBox` fidelity
  to the source SVG, and the React legacy `@deprecated` notice. It's a plain AST walk via the
  TypeScript compiler API (no jsdom/TestBed render), reusing the same name/filter logic as `generate`
  via `scripts/lib/` so the check can't silently drift from the generator it's checking
- `llms.txt`/`llms-full.txt` are regenerated automatically before each release (`nx release`'s `preVersionCommand`, see `nx.json`) — skipped under `--dry-run`, so `yarn release:preview` leaves the working tree alone; run `yarn generate:llms` manually if you want to preview the update sooner
- Angular component class names: `Kbq{PascalCase}` — selector: `kbq{PascalCase}` (attribute on `<svg>`)
- React component names: `Icon{PascalCase}{Size}` — exported as named exports from the package index
- `fonts/kbq-icons-codes.scss` (and `kbq-icons-codes-<version>.scss` for the versioned font) is a Sass module that `build:fonts`
  generates from the same `mapping.json`/`mapping-interop.json` as the font: `code('name')` returns the icon's character
  as a CSS string for `content` or a custom property, `@error`s on an unknown name and `@warn`s on an old name from
  `mapping-interop.json`

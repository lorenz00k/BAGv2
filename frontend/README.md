# Frontend structure

Where things live in the Next.js frontend, and how to add a new page.

## Directory layout

| Path | Purpose |
|---|---|
| `app/` | Routing only: URL structure, page wrappers, metadata. As little logic as possible. |
| `src/features/` | Feature logic and UI per product area (compliance checker, FAQ, account, ...). |
| `src/components/` | Reusable UI shared by several features. |
| `src/messages/` | Translations and content per locale (next-intl). |
| `src/i18n/` | next-intl setup: locales, message loading. |
| `src/navigation/` | Central route definitions, menu structure, URL aliases. |
| `src/services/` | Hand-written API client (`fetchApi`) for endpoints without an OpenAPI contract. |
| `src/lib/api/` | API types generated from `openapi/checker.yaml` (`npm run openapi`). |
| `src/styles/` | Global styles: Tailwind import, design tokens, animations. |
| `src/tools/` | Address checker (older code, see note below). |

> **Note:** `src/tools/addressChecker` and the funding check
> (`src/features/grantchecker`) predate the `src/features/` convention and are
> being migrated. New work goes into `src/features/`.

### `app/`

A page file does three things: it reads the locale from the route params
(and calls `notFound()` for unknown locales), sets the page metadata, and
renders the feature component. Business logic does not belong here.

Routes are grouped with route groups: `(tools)` for checks and documents,
`(marketing)` for FAQ and legal pages, `(auth)` for login and account pages.
Route groups do not appear in the URL.

### `src/features/`

Everything that belongs to one product area:

- the page component of the feature (for example `ComplianceCheckerWizard.tsx`)
- steps and flows of a form
- feature-specific helpers, types and hooks
- feature-specific API calls to the backend

### `src/components/`

Anything several features use, or that belongs to the design system:

- `ui/`: buttons, inputs, cards
- `layout/`: container, section, grid helpers
- `typography/`: headings and text
- `common/`: header and navigation, mobile sidebar, footer, cookie consent
- `hooks/`: shared hooks

### `src/navigation/`

- `routes.ts`: all routes as one object (`ROUTES`), the single source for URLs
- `nav.ts`: menu structure (`PRIMARY_NAV`, `SECONDARY_NAV`) and the `href()` builder
- `route-alias.ts`: mapping between public URLs and folder names (see below)

### Styling

Global styles live in `src/styles/` (`globals.css` imports Tailwind CSS 4,
`tokens.css` and `animations.css`). Components use Tailwind classes. Styles that
belong to a single component can sit next to it in a `*.module.css` file.

## URLs and folder names

Public URLs are kebab-case (`/checks/compliance-checker`), folders under `app/`
are camelCase (`checks/complianceChecker`). `middleware.ts` connects the two:

- the kebab-case URL is rewritten internally to the camelCase folder
- the camelCase URL redirects (308) to the kebab-case URL, so there is one
  canonical address per page
- next-intl adds the locale prefix (`/de/...`, the default locale needs none)

The mapping is `KEBAB_TO_CAMEL` in `src/navigation/route-alias.ts`.

## Adding a new page

Example: a new tool page at `/checks/foo`.

1. **Feature:** create `src/features/foo/` with `FooPage.tsx`. Component-specific
   styles go into `FooPage.module.css`.
2. **Route:** create `app/[locale]/(tools)/checks/foo/page.tsx`. It validates the
   locale, sets metadata, and renders `<FooPage />`.
3. **URL:** add the route to `ROUTES` in `src/navigation/routes.ts`. If the folder
   name is camelCase (for example `fooBar`), add the kebab-case pair to
   `KEBAB_TO_CAMEL` in `src/navigation/route-alias.ts`.
4. **Navigation:** add the key to `NavLabelKey` and to the right menu in
   `src/navigation/nav.ts`. Add the label to `src/messages/<locale>/common/items.json`.
5. **Texts:** create `src/messages/<locale>/pages/foo.json` and register it in
   `src/i18n/bundles.ts` (see below).
6. **SEO:** add a key for the page to `src/messages/<locale>/seo/routes.json`
   (title, description, keywords) in every locale.

## Internationalization

### Where translations live

`src/messages/<locale>/` is split into areas:

| Folder | Content |
|---|---|
| `common/` | Navigation labels (`items.json`, `navigation.json`), buttons (`actions.json`), labels (`labels.json`) |
| `pages/` | Texts of one page (home, FAQ, checker, account, ...) |
| `sections/` | Larger content blocks, for example the checker form and the result texts |
| `components/` | Texts of shared components (footer, feature cards, stats) |
| `legal/` | Imprint, privacy policy, cookie consent |
| `seo/` | Metadata per route |

### How messages are loaded

`src/i18n/bundles.ts` maps every JSON file to a namespace, for example
`pages.home` or `common.items`, so components use
`useTranslations("pages.home")`. `src/i18n/request.ts` is the next-intl request
config: it loads the messages for the requested locale and falls back to the
default locale (`de`) if loading fails.

`src/i18n/locales.ts` defines the available locales and the default locale.

### Adding a language

1. Copy `src/messages/de/` to `src/messages/<locale>/` and translate it.
2. Make sure the locale is listed in `src/i18n/locales.ts` (name and flag in
   `languageMeta`).
3. Check that `bundles.ts` can resolve all files of the new locale.

**Current state:** `locales.ts` lists eight locales, but only `de` has
translations. The other locales fall back to German.

## Where do texts go?

Texts are content, not code: they belong into `src/messages/`, not into the
TSX files. Some prototype pages still contain German text directly (for example
the page metadata of the document assistant); they are moved over as they are
migrated.

Example: compliance checker

- UI and components: `src/features/complianceChecker/`
- form questions, options and copy:
  `src/messages/<locale>/sections/complianceChecker.form.json`
- result texts, classifications and the disclaimer:
  `src/messages/<locale>/sections/complianceResult.*.json`
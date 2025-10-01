# AI Agent Guidelines for Innovation Sandbox on AWS

## Build / Test / Lint
- Install deps: `npm install`; init env: `npm run env:init`
- Build all: `npm run build`; single workspace: `npm run build --workspace <ws>`
- Test all: `npm test`; single workspace: `npm run test --workspace <ws>`
- Single test file: `npx vitest run path/to/file.test.ts`
- Update snapshots: `npm run test:update-snapshots`
- E2E: `npm run e2e` (needs configured `.env`)
- Lint frontend: `npm run lint --workspace @amzn/innovation-sandbox-frontend`

## Style / Conventions
- License header required (Apache-2.0) for ts/tsx/js/jsx/scss (pre-commit inserts if missing)
- Imports: external packages first, then `@amzn/*`, then relative (prettier sort + organize plugins)
- TS: strict (noUncheckedIndexedAccess, noUnusedLocals/Parameters), target ES2022, module NodeNext
- Formatting: Prettier (2 spaces, semicolons, trailing commas); run `pre-commit run -a` before commits
- Types & validation: Define Zod schemas; export inferred types; no `any` unless justified
- Errors: Extend `Error` (see `data/errors.ts`); meaningful messages; never log secrets
- Naming: camelCase functions/vars; PascalCase types/classes/components; boolean prefixes is/has/should
- Lambdas: Wrap with `baseMiddlewareBundle` (logger + tracer + env schema); avoid direct `process.env` access outside validation
- Logging: Use Powertools Logger/Tracer; no `console.log`; prefer structured fields
- Tests: Vitest (`describe/it/expect`); mock AWS SDK with `aws-sdk-client-mock`; reset state in `beforeEach`
- Comments: Only explain non-obvious business logic / "why", not "what"

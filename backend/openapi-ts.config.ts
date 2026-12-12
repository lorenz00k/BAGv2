import { defineConfig } from "@hey-api/openapi-ts";

// Hey API's Zod plugin (0.99) emits a plain z.object() for every object, even
// when the spec says `additionalProperties: false`. Zod strips unknown keys
// from a plain object instead of rejecting them, so requests with typos or
// extra fields would pass validation silently.
//
// This resolver emits z.strictObject() for those schemas, so checker.yaml stays
// the single source of truth. Two checks protect it:
//  - tests/unit/services/checker/validation.test.ts (behavior of the schemas)
//  - CI regenerates src/generated and fails on any diff (output of the generator)
// Remove the resolver once the plugin supports this natively.

export default defineConfig({
  input: "../openapi/checker.yaml",
  output: "src/generated",
  plugins: [
    {
      name: "zod",
      $resolvers: {
        object(ctx) {
          if (ctx.schema.additionalProperties?.type !== "never") return;
          return ctx
            .$(ctx.plugin.imports.z)
            .attr("strictObject")
            .call(ctx.nodes.shape(ctx));
        },
      },
    },
  ],
});

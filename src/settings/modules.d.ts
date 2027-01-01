// vite.config.js points this at markdownlint's own schema, which the package doesn't export.
declare module 'markdownlint-config-schema' {
  const schema: Record<string, unknown>;
  export default schema;
}

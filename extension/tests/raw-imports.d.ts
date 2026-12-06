// Vitest (via Vite) loads `?raw` imports as the file's text. Tests use this to
// read source files without pulling Node's types into the extension project.
declare module "*?raw" {
  const content: string;
  export default content;
}

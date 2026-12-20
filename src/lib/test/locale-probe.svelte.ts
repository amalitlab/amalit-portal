/** A reactive stand-in for "the language changed": a mocked `t()` reads `tag`, so a component that computed its copy once does not follow it. */
export const localeProbe = $state({ tag: '' });

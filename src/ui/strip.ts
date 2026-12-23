/** One line for a strip: a size stays with its unit, and no word is left alone on the last line. The build uses it for the same words in the HTML. */
export const strip = (line: string) => line.replace(/(\d) (?=[KMG]?B\b)/g, '$1\u00a0').replace(/ (?=\S+$)/, '\u00a0')

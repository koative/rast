/**
 * Words over a photo: every line sits on its own black strip, like a subtitle. A size stays on one line with its unit,
 * and no word is left alone on the last line, because Safari doesn't balance text on strips.
 */
export function Say({ lines, as: Tag = 'p', className = 'say', live = false }: { lines: string[]; as?: 'h1' | 'p'; className?: string; live?: boolean }) {
  return (
    <Tag className={className} aria-live={live ? 'polite' : undefined}>
      {lines.map((line) => (
        <span className="l" key={line}>
          <span>{line.replace(/(\d) (?=[KMG]?B\b)/g, '$1\u00a0').replace(/ (?=\S+$)/, '\u00a0')}</span>
        </span>
      ))}
    </Tag>
  )
}

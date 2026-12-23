/** Words over a photo: every line sits on its own black strip, like a subtitle. */
export function Say({ lines, as: Tag = 'p', className = 'say', live = false }: { lines: string[]; as?: 'h1' | 'p'; className?: string; live?: boolean }) {
  return (
    <Tag className={className} aria-live={live ? 'polite' : undefined}>
      {lines.map((line) => (
        <span className="l" key={line}>
          <span>{line}</span>
        </span>
      ))}
    </Tag>
  )
}

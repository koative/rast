const at = (name: string) => `${import.meta.env.BASE_URL}samples/${name}`

/**
 * The photo on the start page and what this engine makes of it as AVIF, from more than enough to far too little.
 * demo.test.ts checks these figures against the files, so the page can't claim a size it doesn't ship.
 */
export const DEMO = {
  originalUrl: at('street-cafe.jpg'),
  width: 1536,
  height: 1024,
  bytes: 909_628,
  files: [
    { key: 'q86', url: at('street-cafe-avif-q86.avif'), bytes: 569_002, score: 88.3 },
    { key: 'stare', url: at('street-cafe.stareproof.avif'), bytes: 342_316, score: 80.9 },
    { key: 'q57', url: at('street-cafe-avif-q57.avif'), bytes: 263_100, score: 75.6 },
    { key: 'q50', url: at('street-cafe-avif-q50.avif'), bytes: 206_710, score: 69.5 },
    { key: 'q42', url: at('street-cafe-avif-q42.avif'), bytes: 158_388, score: 61.4 },
    { key: 'q32', url: at('street-cafe-avif-q32.avif'), bytes: 110_695, score: 48.9 },
    { key: 'q20', url: at('street-cafe-avif-q20.avif'), bytes: 69_713, score: 28.7 },
  ],
  stop: 'stare',
}

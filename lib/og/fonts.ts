const NOTO_SANS_400 =
  'https://fonts.gstatic.com/s/notosans/v42/o-0mIpQlx3QUlC5A4PNB6Ryti20_6n1iPHjcz6L1SoM-jCpoiyD9A99d.ttf'
const NOTO_SANS_500 =
  'https://fonts.gstatic.com/s/notosans/v42/o-0mIpQlx3QUlC5A4PNB6Ryti20_6n1iPHjcz6L1SoM-jCpoiyDPA99d.ttf'
const NOTO_SERIF_400 =
  'https://fonts.gstatic.com/s/notoserif/v33/ga6iaw1J5X9T9RW6j9bNVls-hfgvz8JcMofYTa32J4wsL2JAlAhZqFCjwA.ttf'
const NOTO_SERIF_400_ITALIC =
  'https://fonts.gstatic.com/s/notoserif/v33/ga6saw1J5X9T9RW6j9bNfFIMZhhWnFTyNZIQD1-_FXP0RgnaOg9MYBNLg8cP.ttf'
const NOTO_SERIF_700 =
  'https://fonts.gstatic.com/s/notoserif/v33/ga6iaw1J5X9T9RW6j9bNVls-hfgvz8JcMofYTa32J4wsL2JAlAhZT1ejwA.ttf'

/** One request per font file per server instance; a failed fetch is retried on the next call. */
const fontCache = new Map<string, Promise<ArrayBuffer>>()

/**
 * Static TTF files from Google Fonts. Image rendering (next/og) reads only
 * ttf, otf and woff, so the site's next/font files (woff2) cannot be reused.
 */
function fetchFont(url: string): Promise<ArrayBuffer> {
  let font = fontCache.get(url)
  if (!font) {
    font = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`Font request failed with ${res.status}: ${url}`)
      return res.arrayBuffer()
    })
    font.catch(() => fontCache.delete(url))
    fontCache.set(url, font)
  }
  return font
}

export async function loadFonts() {
  const [sans, serif] = await Promise.all([fetchFont(NOTO_SANS_400), fetchFont(NOTO_SERIF_700)])
  return { sans, serif }
}

/**
 * Faces for the year in review postcard: Noto Serif regular for the name and
 * figures, its italic for lake names, and Noto Sans medium for labels.
 */
export async function loadPostcardFonts() {
  const [serif, serifItalic, sansMedium] = await Promise.all([
    fetchFont(NOTO_SERIF_400),
    fetchFont(NOTO_SERIF_400_ITALIC),
    fetchFont(NOTO_SANS_500),
  ])
  return { serif, serifItalic, sansMedium }
}

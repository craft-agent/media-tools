/**
 * What ffprobe printed for a file, read as data: the two sections that were asked for, and from each value no
 * more than a reader of its kind takes. A value that is not what its reader expects is none, so nothing a file's
 * writer put into a header reaches a result as text.
 */

/** One section ffprobe printed: names and values. */
export type Section = Readonly<Record<string, unknown>>

/** The sections ffprobe printed for a file: what it says of the container, and of each stream in the file's order. */
export type Said = { format: Section; streams: Section[] }

function isSection(value: unknown): value is Section {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** A part of a section that is a section itself, or none. */
export function sectionOf(value: unknown): Section | undefined {
  return isSection(value) ? value : undefined
}

/** The sections of a list, in its order; none when the value is no list. */
export function sectionsOf(value: unknown): Section[] {
  return Array.isArray(value) ? value.filter(isSection) : []
}

/**
 * Reads the JSON ffprobe printed. Undefined when it is no JSON, or holds neither section: a program that failed
 * prints an object with nothing in it.
 */
export function parseSaid(printed: string): Said | undefined {
  let value: unknown
  try {
    value = JSON.parse(printed)
  } catch {
    return undefined
  }
  if (!isSection(value) || (!isSection(value.format) && !Array.isArray(value.streams))) return undefined
  return { format: sectionOf(value.format) ?? {}, streams: sectionsOf(value.streams) }
}

/** How ffprobe writes that it has no word for a value. */
const NO_WORDS: ReadonlySet<string> = new Set(["N/A", "unknown", "none"])

/** A whole number of nothing, and a ratio one of whose parts is nothing: how ffprobe writes no number. */
const NO_NUMBER = /^0+$|^0+[/:]\d+$|^\d+[/:]0+$/

/**
 * Whether what ffprobe printed for a value is how it writes none: nothing at all, a word that says so, a 0 where
 * a count or a rate stands, or a ratio with a part of 0 (`0/0`, `0:1`). What is neither this nor a value is
 * something the reader does not take.
 */
export function isNone(value: unknown): boolean {
  if (value === undefined || value === null || value === 0) return true
  return typeof value === "string" && (NO_WORDS.has(value) || NO_NUMBER.test(value))
}

/** The most characters a word of the program's own has. */
export const MAX_WORD_LENGTH = 64

/** The characters of a word of the program's own: letters, digits and the few marks such names hold, and no space. */
const WORD_PART = String.raw`[A-Za-z0-9][A-Za-z0-9_.+()-]*`

const WORD = new RegExp(`^${WORD_PART}$`)

/**
 * A layout of channels as the program writes one: a name of its own (`5.1(side)`), a count where it has no name
 * (`6 channels`), with the channels in brackets where they are listed (`2 channels (FL+FR)`), or an order of
 * ambisonics (`ambisonic 1`). Each part is a word, so a layout is no sentence either.
 */
const LAYOUT = new RegExp(
  String.raw`^(?:${WORD_PART}|\d+ channels(?: \(${WORD_PART}\))?|ambisonic \d+(?:\+${WORD_PART})?)$`,
)

/** Whether a text is short enough for a word, and is not how the program writes none. */
function wordLike(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_WORD_LENGTH && !NO_WORDS.has(value)
}

/**
 * A word of the program's own, such as a codec's name or a pixel format: one word, with no space in it, so that
 * no sentence a file's writer chose can stand where a name is read.
 */
export function word(value: unknown): string | undefined {
  return wordLike(value) && WORD.test(value) ? value : undefined
}

/** A layout of channels, in one of the forms the program writes one. */
export function layout(value: unknown): string | undefined {
  return wordLike(value) && LAYOUT.test(value) ? value : undefined
}

/** One of the words a value can be, and none for any other. */
export function oneOf<Word extends string>(words: readonly Word[]): (value: unknown) => Word | undefined {
  return (value) => words.find((each) => each === value)
}

/** The digits of a whole number of zero or more that a number holds exactly. */
const DIGITS = /^\d{1,16}$/

/** A whole number of zero or more that a number holds exactly, written as a number or as its digits. */
export function whole(value: unknown): number | undefined {
  const number = typeof value === "string" && DIGITS.test(value) ? Number(value) : value
  return typeof number === "number" && Number.isSafeInteger(number) && number >= 0 ? number : undefined
}

/** A whole number above zero: a size, a rate or a count, of which 0 says that the header gives none. */
export function positive(value: unknown): number | undefined {
  const number = whole(value)
  return number === undefined || number === 0 ? undefined : number
}

/** Two whole numbers above zero, one over the other. */
export type Ratio = { num: number; den: number }

/** A ratio written as two whole numbers with a mark between them: `30000/1001` for a rate, `4:3` for an aspect. */
export function ratio(mark: "/" | ":"): (value: unknown) => Ratio | undefined {
  return (value) => {
    if (typeof value !== "string") return undefined
    const [first, second, ...more] = value.split(mark)
    const num = positive(first)
    const den = positive(second)
    return num === undefined || den === undefined || more.length > 0 ? undefined : { num, den }
  }
}

/** A time written in seconds with six digits after the point, which is how ffprobe writes microseconds. */
const SECONDS = /^(\d{1,12})\.(\d{6})$/

/** The microseconds of such a time. */
export function microseconds(value: unknown): bigint | undefined {
  const digits = typeof value === "string" ? SECONDS.exec(value) : null
  return digits === null ? undefined : BigInt(digits[1]!) * 1_000_000n + BigInt(digits[2]!)
}

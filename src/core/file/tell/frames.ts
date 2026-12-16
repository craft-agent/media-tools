import { ascii, holds } from "../bytes"
import type { Kind } from "../kinds"
import type { ByteSource } from "../source"
import { bytesAt, type Rule, type Told } from "./rule"

/** How an ID3v2 tag starts, and the bytes its header takes: the mark, a version, flags and a length. */
const TAG_MARK = ascii("ID3")
const TAG_HEADER_BYTES = 10

/** The flag of a tag that has a footer, which repeats the header after the tag, and the version that has footers. */
const TAG_FOOTER_FLAG = 0x10
const TAG_FOOTER_VERSION = 4

/** The most tags that are passed before the first frame: a file has one, and seldom two. */
const MAX_TAGS = 8

/** The bytes the header of an MP3 frame takes, and that of an ADTS frame without a checksum. */
const MP3_HEADER_BYTES = 4
const ADTS_HEADER_BYTES = 7

/** The most bytes the header of a frame takes: that of an ADTS frame with a checksum. */
const FRAME_HEADER_BYTES = 9

/**
 * Where the bytes after the ID3v2 tags a file starts with begin. A tag gives its length in four bytes of seven
 * bits each, so no byte of it has its top bit set; what starts as a tag and gives no such length is none. A tag
 * of version 2.4 may say that a footer follows it.
 */
async function afterTags(head: Uint8Array, source: ByteSource): Promise<number> {
  let at = 0
  for (let tags = 0; tags < MAX_TAGS; tags++) {
    const header = await bytesAt(head, source, at, TAG_HEADER_BYTES)
    if (header.length < TAG_HEADER_BYTES || !holds(header, TAG_MARK)) break
    const [version, revision, flags, ...length] = header.subarray(TAG_MARK.length)
    if (version === 0xff || revision === 0xff || length.some((byte) => byte > 0x7f)) break
    const bytes = length.reduce((sum, byte) => sum * 128 + byte, 0)
    const footer = version === TAG_FOOTER_VERSION && (flags! & TAG_FOOTER_FLAG) !== 0
    at += TAG_HEADER_BYTES + bytes + (footer ? TAG_HEADER_BYTES : 0)
  }
  return at
}

/** What the header of a frame says: the bytes the frame takes, and what every frame of one stream has alike. */
type Frame = { bytes: number; stream: string }

/** A frame of MPEG audio in kilobits a second, by the index its header gives: of version 1, then of 2 and 2.5. */
const LAYER_3_KILOBITS: Readonly<Record<"one" | "later", readonly number[]>> = {
  one: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  later: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
}

/** The samples a second of MPEG audio by the two bits of its version, then by the index its header gives. */
const MPEG_RATES: Readonly<Record<number, readonly number[]>> = {
  0b11: [44_100, 48_000, 32_000],
  0b10: [22_050, 24_000, 16_000],
  0b00: [11_025, 12_000, 8000],
}

/** The bits of the version that is MPEG-1, of the layer that is Layer III, and of the emphasis that is none. */
const MPEG_1 = 0b11
const LAYER_3 = 0b01
const NO_EMPHASIS = 0b10

/**
 * The header of a frame of MPEG audio Layer III, where the bytes start with one. A frame takes 144 times its bit
 * rate over its sample rate in bytes, half of that after version 1, and one more when it is padded. A frame of no
 * fixed bit rate does not say how long it is, and is told as none.
 */
function mp3Frame(bytes: Uint8Array): Frame | undefined {
  if (bytes.length < MP3_HEADER_BYTES || bytes[0] !== 0xff || (bytes[1]! & 0xe0) !== 0xe0) return undefined
  const version = (bytes[1]! >> 3) & 0b11
  const layer = (bytes[1]! >> 1) & 0b11
  const kilobits = LAYER_3_KILOBITS[version === MPEG_1 ? "one" : "later"][bytes[2]! >> 4]
  const rate = MPEG_RATES[version]?.[(bytes[2]! >> 2) & 0b11]
  if (layer !== LAYER_3 || rate === undefined || kilobits === undefined || kilobits === 0) return undefined
  if ((bytes[3]! & 0b11) === NO_EMPHASIS) return undefined
  const padding = (bytes[2]! >> 1) & 1
  const samples = version === MPEG_1 ? 144 : 72
  return { bytes: Math.floor((samples * kilobits * 1000) / rate) + padding, stream: `${version} ${rate}` }
}

/** The most the index of an ADTS frame's sample rate is: thirteen rates have one. */
const MAX_ADTS_RATE_INDEX = 12

/** The bit of an ADTS header that says the stream is MPEG-2, and the profile MPEG-2 has none of. */
const MPEG_2_FLAG = 0x08
const NO_MPEG_2_PROFILE = 0b11

/**
 * The header of an ADTS frame, where the bytes start with one: twelve set bits, a layer of 0, and the bytes the
 * frame takes in thirteen bits, its header among them. Its header is seven bytes, or nine with a checksum.
 */
function adtsFrame(bytes: Uint8Array): Frame | undefined {
  if (bytes.length < ADTS_HEADER_BYTES || bytes[0] !== 0xff || (bytes[1]! & 0xf6) !== 0xf0) return undefined
  const profile = bytes[2]! >> 6
  const rateIndex = (bytes[2]! >> 2) & 0b1111
  const channels = ((bytes[2]! & 1) << 2) | (bytes[3]! >> 6)
  const length = ((bytes[3]! & 0b11) << 11) | (bytes[4]! << 3) | (bytes[5]! >> 5)
  const header = bytes[1]! & 1 ? ADTS_HEADER_BYTES : FRAME_HEADER_BYTES
  if (rateIndex > MAX_ADTS_RATE_INDEX || length < header) return undefined
  if (bytes[1]! & MPEG_2_FLAG && profile === NO_MPEG_2_PROFILE) return undefined
  return { bytes: length, stream: `${profile} ${rateIndex} ${channels}` }
}

/** The two framings, each with the reader of its frame's header. */
const FRAMINGS: readonly { kind: Kind; frame: (bytes: Uint8Array) => Frame | undefined }[] = [
  { kind: "mp3", frame: mp3Frame },
  { kind: "adts", frame: adtsFrame },
]

/**
 * A file is an MP3 or an AAC in ADTS when, after any ID3v2 tags, it holds the header of a frame, and where that
 * frame's length puts the next one, a header of the same stream or the file's end. The bits a frame starts with
 * can stand anywhere by chance; two frames in a row are no chance.
 */
export const frames: Rule = async (head, source): Promise<Told> => {
  const at = await afterTags(head, source)
  const start = await bytesAt(head, source, at, FRAME_HEADER_BYTES)
  for (const { kind, frame } of FRAMINGS) {
    const first = frame(start)
    if (first === undefined) continue
    const next = at + first.bytes
    if (next === source.size) return { kind }
    const second = frame(await bytesAt(head, source, next, FRAME_HEADER_BYTES))
    if (second?.stream === first.stream) return { kind }
  }
  return undefined
}

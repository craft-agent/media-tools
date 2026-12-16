import { headerOf, type Absent } from "../container/header"
import { ratio, type Ratio, type Said } from "../container/said"
import type { DecodedType } from "../schemas"

/**
 * What a decode goes by of a header: the streams that hold frames to decode, each with what the counting needs of
 * what ffprobe read. A subtitle, a data stream and an attachment are none of them.
 */

/** One stream a decode reads, as the header gives it. */
export type DecodeStream = {
  /** The stream's place in the file, from 0. */
  index: number
  type: DecodedType
  /** The codec, as ffprobe names it: what a build is asked whether it decodes. */
  codec?: string
  /** For a video: the frames the header counts, and whether it is a picture attached to the file. */
  headerFrames?: number
  attachedPicture?: boolean
  /** For a video: the stream's own time base, in which the times of its frames are stored. */
  timeBase?: Ratio
  /** For a sound: the channels the header gives. */
  channels?: number
  /** Why the header gives none of a value above, by the name a result has for it. */
  absent: Absent
}

/** The streams of a file that a decode reads, in the file's order, and how many streams the file holds. */
export type DecodeStreams = { streams: DecodeStream[]; streamCount: number }

/** The values of a header whose reasons a decode's result carries on, where the header gives none. */
const CARRIED = ["codec", "header_frames", "channels"] as const

/**
 * Reads the streams a decode reads out of what ffprobe printed for a file of `sizeBytes`. Each value is the one
 * a header read gives, so the two methods say the same of one file. Undefined where the streams are not numbered
 * as they are listed, which is no list ffprobe prints.
 */
export function streamsToDecode(said: Said, sizeBytes: number): DecodeStreams | undefined {
  const header = headerOf(said, sizeBytes, said.streams.length)
  if (header === undefined) return undefined
  const streams = header.streams.flatMap((stream, place): DecodeStream[] => {
    const { type } = stream
    if (type !== "video" && type !== "audio") return []
    const absent = Object.fromEntries(
      CARRIED.flatMap((name) => (stream.absent?.[name] ? [[name, stream.absent[name]]] : [])),
    )
    return [
      {
        index: stream.index,
        type,
        codec: stream.codec,
        ...(type === "video"
          ? {
              headerFrames: stream.header_frames,
              attachedPicture: stream.attached_picture,
              timeBase: ratio("/")(said.streams[place]?.time_base),
            }
          : { channels: stream.channels }),
        absent,
      },
    ]
  })
  return { streams, streamCount: header.stream_count }
}

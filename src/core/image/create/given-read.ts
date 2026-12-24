import { ToolError } from "../../errors"
import type { Rgba } from "../../pixels/rgba"
import { reportedDetails, type TimeLimit } from "../../result"
import type { ImagePixelsRead } from "../pixels"
import { outOfTime } from "./call-time"

/** A read that gave its pixels. */
export type GivenRead = ImagePixelsRead & Required<Pick<ImagePixelsRead, "size" | "pixels" | "how">>

/**
 * A read that gave its pixels. One that gave none fails the call, with `unread` before the sentence of a read that
 * was tried, and what the programs said of the file in its details.
 */
export function given(read: ImagePixelsRead, unread: string, time: TimeLimit): GivenRead {
  if (read.pixels !== undefined) return read as GivenRead
  if (read.failed !== undefined) {
    const { reason, program, detail } = read.failed
    throw new ToolError("upstream_error", `${unread} ${detail}`, {
      details: { reason, ...(program === undefined ? {} : { program }), ...reportedDetails(read.reported) },
    })
  }
  const { detail, reason, program, lacks } = read.notRun!
  if (reason === "time_limit") throw outOfTime(time)
  throw new ToolError("not_found", detail, {
    details: { reason, ...(program === undefined ? {} : { program }), ...(lacks === undefined ? {} : { lacks }) },
  })
}

/** The pixels of a read, which holds them no longer: a picture an operation has replaced can then be let go. */
export function taken(read: { pixels?: Rgba }): Rgba {
  const { pixels } = read
  delete read.pixels
  return pixels!
}

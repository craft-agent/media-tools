import { setImmediate } from "node:timers/promises"
import { ToolError } from "../../errors"
import type { TimeLimit } from "../../result"

/** The failure of a call whose time passed before its file was written. */
export function outOfTime(time: TimeLimit): ToolError {
  return new ToolError(
    "upstream_error",
    `The call's time of ${time.seconds} seconds passed before the image was written, so nothing was written.`,
    { details: { reason: "time_limit", timeout_seconds: time.seconds } },
  )
}

/** Throws where the call was cancelled, or its time has passed. */
export function goOn(time: TimeLimit): void {
  time.live()
  if (time.passed()) throw outOfTime(time)
}

/**
 * {@link goOn} between two operations, after one turn of the loop: an operation is arithmetic that holds the loop,
 * and a cancellation or a timer waits on it.
 */
export async function goOnAfterTurn(time: TimeLimit): Promise<void> {
  await setImmediate()
  goOn(time)
}

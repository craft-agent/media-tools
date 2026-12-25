import { ToolError } from "../../errors"
import type { WrittenStore } from "../../samples/wav/write"
import type { AudioCreateInput } from "./schemas"

/** How the file is written, as executed. */
export type Encoding = { format: AudioCreateInput["format"] } & (
  { stored: "whole"; bits: NonNullable<AudioCreateInput["bits"]> } | { stored: "floating" }
)

/** The refusal of an encoding that cannot be executed, by the argument that is wrong or missing. */
function refused(argument: keyof AudioCreateInput, message: string): ToolError {
  return new ToolError("invalid_argument", message, { details: { argument } })
}

/** How a call asks for its file to be written, checked. One that cannot be executed is refused. */
export function encodingOf(args: Pick<AudioCreateInput, "format" | "stored" | "bits">): Encoding {
  const { format, stored, bits } = args
  if (stored === undefined) {
    const said =
      "A WAV needs `stored`: `whole`, for whole numbers of 16 or of 24 bits, or `floating`, for 32-bit floating point. None is assumed, and none is taken from the source."
    throw refused("stored", said)
  }
  if (stored === "floating") {
    if (bits !== undefined) {
      throw refused("bits", "A WAV of floating point takes no `bits`: its samples are 32-bit floating point.")
    }
    return { format, stored }
  }
  if (bits === undefined) {
    const said = "A WAV of whole numbers needs `bits`: 16 or 24. None is assumed, and none is taken from the source."
    throw refused("bits", said)
  }
  return { format, stored, bits }
}

/** The store a WAV is written with. */
export function storeOf(encoding: Encoding): WrittenStore {
  return encoding.stored === "floating" ? { numbers: "floating" } : { numbers: "whole", bits: encoding.bits }
}

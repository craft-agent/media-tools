import { describe, expect, test } from "bun:test"
import { thrownBy } from "../edit/edit.testing"
import { encodingOf, storeOf } from "./encoding"
import type { AudioCreateInput } from "./schemas"

/** A call with these arguments beside its path and its format. */
const call = (more: Partial<AudioCreateInput> = {}): AudioCreateInput => ({ path: "a.wav", format: "wav", ...more })

describe("the encoding of a call", () => {
  test.each<[args: AudioCreateInput, argument: string, message: string]>([
    [
      call(),
      "stored",
      "A WAV needs `stored`: `whole`, for whole numbers of 16 or of 24 bits, or `floating`, for 32-bit floating point. None is assumed, and none is taken from the source.",
    ],
    [
      call({ bits: 16 }),
      "stored",
      "A WAV needs `stored`: `whole`, for whole numbers of 16 or of 24 bits, or `floating`, for 32-bit floating point. None is assumed, and none is taken from the source.",
    ],
    [
      call({ stored: "whole" }),
      "bits",
      "A WAV of whole numbers needs `bits`: 16 or 24. None is assumed, and none is taken from the source.",
    ],
    [
      call({ stored: "floating", bits: 24 }),
      "bits",
      "A WAV of floating point takes no `bits`: its samples are 32-bit floating point.",
    ],
  ])("is refused: %j", (args, argument, message) => {
    expect(thrownBy(() => encodingOf(args))).toMatchObject({
      code: "invalid_argument",
      message,
      details: { argument },
    })
  })

  test("holds what its store takes, and gives the store a WAV is written with", () => {
    const whole16 = encodingOf(call({ stored: "whole", bits: 16 }))
    const whole24 = encodingOf(call({ stored: "whole", bits: 24 }))
    const floating = encodingOf(call({ stored: "floating" }))
    expect(whole16).toStrictEqual({ format: "wav", stored: "whole", bits: 16 })
    expect(whole24).toStrictEqual({ format: "wav", stored: "whole", bits: 24 })
    expect(floating).toStrictEqual({ format: "wav", stored: "floating" })
    expect(storeOf(whole16)).toStrictEqual({ numbers: "whole", bits: 16 })
    expect(storeOf(whole24)).toStrictEqual({ numbers: "whole", bits: 24 })
    expect(storeOf(floating)).toStrictEqual({ numbers: "floating" })
  })
})

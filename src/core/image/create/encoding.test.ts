import { describe, expect, test } from "bun:test"
import { encodingOf } from "./encoding"
import type { ImageCreateInput } from "./schemas"

/** A call with these arguments beside its path. */
const call = (more: Partial<ImageCreateInput> & Pick<ImageCreateInput, "format">): ImageCreateInput => ({
  path: "a.png",
  ...more,
})

/** A cap, which a range is searched under. */
const CAP = { max_size_bytes: 1_000 }

/** What a call that must throw throws. */
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error("Nothing was thrown.")
}

describe("the encoding of a call", () => {
  test.each<[args: ImageCreateInput, argument: string, message: string]>([
    [call({ format: "png", lossless: true }), "lossless", "`lossless` is for a WebP, and the format is `png`."],
    [call({ format: "png", quality_max: 5 }), "quality_max", "`quality_max` is for a WebP, and the format is `png`."],
    [call({ format: "png", quantizer: 5 }), "quantizer", "`quantizer` is for a JPEG, and the format is `png`."],
    [call({ format: "png", chroma: "full" }), "chroma", "`chroma` is for a JPEG, and the format is `png`."],
    [call({ format: "jpeg", quality: 5 }), "quality", "`quality` is for a WebP, and the format is `jpeg`."],
    [call({ format: "jpeg", lossless: false }), "lossless", "`lossless` is for a WebP, and the format is `jpeg`."],
    [
      call({ format: "webp", quantizer_min: 5 }),
      "quantizer_min",
      "`quantizer_min` is for a JPEG, and the format is `webp`.",
    ],
    [call({ format: "webp", chroma: "half" }), "chroma", "`chroma` is for a JPEG, and the format is `webp`."],
    [call({ format: "webp", lossless: true, quality: 5 }), "quality", "A WebP without loss takes no `quality`."],
    [
      call({ format: "webp", lossless: true, quality_max: 5 }),
      "quality_max",
      "A WebP without loss takes no `quality_max`.",
    ],
    [
      call({ format: "webp", quality: 5, quality_min: 1, quality_max: 2 }),
      "quality_min",
      "`quality` and a range of it are not given together.",
    ],
    [
      call({ format: "jpeg", quantizer: 5, quantizer_max: 9 }),
      "quantizer_max",
      "`quantizer` and a range of it are not given together.",
    ],
    [
      call({ format: "webp", quality_min: 5 }),
      "quality_max",
      "A range needs both `quality_min` and `quality_max`, and the call gives one.",
    ],
    [
      call({ format: "jpeg", quantizer_max: 5 }),
      "quantizer_min",
      "A range needs both `quantizer_min` and `quantizer_max`, and the call gives one.",
    ],
    [
      call({ format: "webp", quality_min: 9, quality_max: 8 }),
      "quality_min",
      "`quality_min` is 9 and `quality_max` is 8: the first is at most the second.",
    ],
    [
      call({ format: "jpeg", quantizer_min: 31, quantizer_max: 2 }),
      "quantizer_min",
      "`quantizer_min` is 31 and `quantizer_max` is 2: the first is at most the second.",
    ],
    [
      call({ format: "webp", quality_min: 1, quality_max: 2 }),
      "max_size_bytes",
      "A range of `quality` is searched under `max_size_bytes`, which the call does not give.",
    ],
    [
      call({ format: "jpeg", quantizer_min: 2, quantizer_max: 2 }),
      "max_size_bytes",
      "A range of `quantizer` is searched under `max_size_bytes`, which the call does not give.",
    ],
    [call({ format: "webp" }), "quality", "A WebP needs `lossless` or `quality`: none is assumed."],
    [call({ format: "webp", lossless: false }), "quality", "A WebP needs `lossless` or `quality`: none is assumed."],
    [call({ format: "jpeg" }), "quantizer", "A JPEG needs `quantizer`: none is assumed."],
    [call({ format: "jpeg", chroma: "full" }), "quantizer", "A JPEG needs `quantizer`: none is assumed."],
    [call({ format: "jpeg", quantizer: 5 }), "chroma", "A JPEG needs `chroma`: none is assumed."],
    [
      call({ format: "jpeg", quantizer_min: 2, quantizer_max: 9, ...CAP }),
      "chroma",
      "A JPEG needs `chroma`: none is assumed.",
    ],
  ])("is refused: %o", (args, argument, message) => {
    const error = thrownBy(() => encodingOf(args))
    expect(error).toMatchObject({ code: "invalid_argument", message })
    expect((error as { details: unknown }).details).toEqual({ argument })
  })

  test.each<[args: ImageCreateInput, executed: string]>([
    [call({ format: "png", ...CAP }), '{"format":"png"}'],
    [call({ format: "webp", lossless: true }), '{"format":"webp","lossless":true}'],
    [call({ format: "webp", quality: 0 }), '{"format":"webp","quality":0}'],
    [call({ format: "webp", quality: 80, lossless: false }), '{"format":"webp","quality":80}'],
    [
      call({ format: "webp", quality_max: 90, quality_min: 10, ...CAP }),
      '{"format":"webp","quality_min":10,"quality_max":90}',
    ],
    [call({ format: "jpeg", chroma: "half", quantizer: 2 }), '{"format":"jpeg","quantizer":2,"chroma":"half"}'],
    [
      call({ format: "jpeg", chroma: "full", quantizer_max: 31, quantizer_min: 2, ...CAP }),
      '{"format":"jpeg","quantizer_min":2,"quantizer_max":31,"chroma":"full"}',
    ],
  ])("is what the format takes, as executed: %o", (args, executed) => {
    expect(JSON.stringify(encodingOf(args))).toBe(executed)
  })
})

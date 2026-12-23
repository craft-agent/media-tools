import { describe, expect, test } from "bun:test"
import { refuseLargeFile, refuseLargePicture } from "./limits"

function thrownBy(run: () => void): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

const refusal = (message: string, details: Record<string, number>) => ({
  name: "ToolError",
  code: "invalid_argument",
  message,
  details,
})

const fieldsOf = (error: unknown) => {
  const { name, code, message, details } = error as Error & { code: string; details: unknown }
  return { name, code, message, details }
}

describe("the limits of an image whose pixels are read", () => {
  test("let pass a file, a side and a count of pixels that are just at them", () => {
    expect(thrownBy(() => refuseLargeFile(268_435_456))).toBeUndefined()
    expect(thrownBy(() => refuseLargePicture({ width: 8_000, height: 6_000 }))).toBeUndefined()
    expect(thrownBy(() => refuseLargePicture({ width: 32_767, height: 1 }))).toBeUndefined()
    expect(thrownBy(() => refuseLargePicture({ width: 1, height: 32_767 }))).toBeUndefined()
  })

  test("refuse a file of more bytes, naming the limit", () => {
    expect(fieldsOf(thrownBy(() => refuseLargeFile(268_435_457)))).toEqual(
      refusal("The file takes more than the 268,435,456 bytes the file of an image may take.", {
        limit_bytes: 268_435_456,
      }),
    )
  })

  test("refuse a longer side, before the count of pixels is looked at", () => {
    const side = refusal("The image has a side of more than 32,767 pixels, the longest a read holds.", {
      limit_side: 32_767,
    })
    for (const size of [
      { width: 32_768, height: 1 },
      { width: 1, height: 32_768 },
      { width: 40_000, height: 40_000 },
    ]) {
      expect(fieldsOf(thrownBy(() => refuseLargePicture(size)))).toEqual(side)
    }
  })

  test("refuse more pixels, naming the limit", () => {
    expect(fieldsOf(thrownBy(() => refuseLargePicture({ width: 8_000, height: 6_001 })))).toEqual(
      refusal("The image has more than 48,000,000 pixels, the most a read holds whole.", {
        limit_pixels: 48_000_000,
      }),
    )
  })
})

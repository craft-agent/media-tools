import { describe, expect, test } from "bun:test"
import { refuseCutOff } from "./cutoff"

/** What a call throws. */
function thrownBy(call: () => void): unknown {
  try {
    call()
  } catch (error) {
    return error
  }
}

describe("a sound that whole numbers would cut off", () => {
  test.each([16, 24])("is none with its samples at full scale, for %i bits", (bits) => {
    expect(() => refuseCutOff(new Float64Array([0.5, -1, 1, 0]), bits)).not.toThrow()
  })

  test("is one with a sample the smallest step past full scale", () => {
    expect(thrownBy(() => refuseCutOff(new Float64Array([0.5, 1.0000000000000002]), 16))).toMatchObject({
      code: "invalid_argument",
      message:
        "The sound has 1 sample past full scale, with a sample peak of 0.01 dBFS, which whole numbers of 16 bits would cut off. A gain brings it under full scale, and floating point holds it as it is.",
      details: { samples_past_full_scale: 1, sample_peak_dbfs: 0.01 },
    })
  })

  test("is refused with how many samples are past full scale and the largest of them", () => {
    expect(thrownBy(() => refuseCutOff(new Float64Array([-2, 1.5, 0.3]), 24))).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("2 samples past"),
      details: { samples_past_full_scale: 2, sample_peak_dbfs: 6.03 },
    })
    expect(thrownBy(() => refuseCutOff(new Float64Array([-2, 1.5, 0.3]), 24))).toMatchObject({
      message: expect.stringContaining("24 bits"),
    })
  })

  test("leaves what no sound a tool holds has to the limit of a sample's magnitude", () => {
    expect(() => refuseCutOff(new Float64Array([NaN, Infinity, -Infinity, 1e39]), 16)).not.toThrow()
  })

  test("counts past 999 with a separator", () => {
    expect(thrownBy(() => refuseCutOff(new Float64Array(1000).fill(2), 16))).toMatchObject({
      message: expect.stringContaining("has 1,000 samples past"),
    })
  })
})

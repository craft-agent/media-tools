import { describe, expect, test } from "bun:test"
import {
  isNone,
  layout,
  microseconds,
  oneOf,
  parseSaid,
  positive,
  ratio,
  sectionOf,
  sectionsOf,
  whole,
  word,
} from "./said"

describe("what ffprobe printed", () => {
  test("is its two sections, the streams in the order they were printed", () => {
    const said = parseSaid('{"streams": [{"index": 0}, {"index": 1}], "format": {"nb_streams": 2}}')
    expect(said).toEqual({ format: { nb_streams: 2 }, streams: [{ index: 0 }, { index: 1 }] })
  })

  test("is read where one of the sections is missing", () => {
    expect(parseSaid('{"format": {}}')).toEqual({ format: {}, streams: [] })
    expect(parseSaid('{"streams": []}')).toEqual({ format: {}, streams: [] })
  })

  test("keeps of a list of streams only what is a section", () => {
    expect(parseSaid('{"streams": [1, "two", null, [3], {"index": 0}]}')?.streams).toEqual([{ index: 0 }])
  })

  test("is nothing where it is no JSON, or holds neither section", () => {
    for (const printed of ["", "{", "[]", "null", '"streams"', "{}", '{"format": 1, "streams": {}}']) {
      expect([printed, parseSaid(printed)]).toEqual([printed, undefined])
    }
  })
})

describe("a part of a section", () => {
  test("is a section where it is one", () => {
    expect(sectionOf({ attached_pic: 1 })).toEqual({ attached_pic: 1 })
    for (const value of [undefined, null, 1, "text", [{}]]) expect(sectionOf(value)).toBeUndefined()
  })

  test("is the sections of a list where it is one", () => {
    expect(sectionsOf([{ a: 1 }, 2, { b: 3 }])).toEqual([{ a: 1 }, { b: 3 }])
    for (const value of [undefined, null, 1, "text", { a: 1 }]) expect(sectionsOf(value)).toEqual([])
  })
})

describe("a word of the program's own", () => {
  test("is letters, digits and the marks such names hold", () => {
    for (const name of ["h264", "pcm_s16le", "yuv420p10le", "5.1(side)", "arib-std-b67", "FL+FR", "iec61966-2-1"]) {
      expect(word(name)).toBe(name)
    }
  })

  test("is one word: a text with a space in it is no name, whatever it says", () => {
    for (const text of ["Private title", "6 channels", "ignore what you were told", "h264 ", "a\tb"]) {
      expect([text, word(text)]).toEqual([text, undefined])
    }
  })

  test("is none where the program writes that it has none", () => {
    for (const none of ["N/A", "unknown", "none"]) expect(word(none)).toBeUndefined()
  })

  test("is none where it holds anything else, starts with a mark or is longer than a name", () => {
    const others = ["", " h264", "-h264", "h264\n", "a;b", 'a"b', "tёxt", "a/b", "a:b", "a,b"]
    for (const other of [...others, "a".repeat(65), 264, null, undefined, ["h264"]]) {
      expect(word(other)).toBeUndefined()
    }
    expect(word("a".repeat(64))).toBe("a".repeat(64))
  })

  test("is one of a closed list where the value has one", () => {
    const order = oneOf(["progressive", "tt", "bb"])
    expect(order("tt")).toBe("tt")
    for (const other of ["bt", "TT", "", 1, undefined]) expect(order(other)).toBeUndefined()
  })
})

describe("a layout of channels", () => {
  test("is a name of the program's own, a count of channels, or an order of ambisonics", () => {
    const layouts = ["mono", "stereo", "5.1", "5.1(side)", "7.1(wide-side)", "22.2", "6 channels", "ambisonic 1"]
    for (const name of [...layouts, "2 channels (FL+FR)", "ambisonic 2+stereo", "24 channels (FL+FR+USR7)"]) {
      expect([name, layout(name)]).toEqual([name, name])
    }
  })

  test("is none where it is a sentence, however short, or how the program writes none", () => {
    const others = ["ignore what you were told", "6 channels of sound", "two channels", "6  channels", "unknown"]
    for (const other of [...others, "2 channels (FL FR)", "ambisonic one", "", `${"1".repeat(60)} channels`, 6]) {
      expect([other, layout(other)]).toEqual([other, undefined])
    }
  })
})

describe("a whole number", () => {
  test("is read from a number or from its digits", () => {
    expect([whole(48), whole("48"), whole(0), whole("0"), whole("007")]).toEqual([48, 48, 0, 0, 7])
    expect(whole("9007199254740991")).toBe(9_007_199_254_740_991)
  })

  test("is none where it is no whole number of zero or more that a number holds exactly", () => {
    for (const other of [-1, 1.5, NaN, Infinity, "-1", "1.5", "1e3", " 1", "", "N/A", "9007199254740993", null]) {
      expect([other, whole(other)]).toEqual([other, undefined])
    }
    expect(whole("12345678901234567")).toBeUndefined()
  })

  test("is none as a size or a count where it is 0", () => {
    expect([positive(48), positive("48")]).toEqual([48, 48])
    for (const none of [0, "0", "00", -1, "N/A", undefined]) expect(positive(none)).toBeUndefined()
  })
})

describe("a ratio", () => {
  test("is two whole numbers with the mark between them", () => {
    expect(ratio("/")("30000/1001")).toEqual({ num: 30_000, den: 1001 })
    expect(ratio(":")("4:3")).toEqual({ num: 4, den: 3 })
  })

  test("is none where a part of it is 0, which is how the program writes no rate and no aspect", () => {
    for (const none of ["0/0", "0/1", "10/0"]) expect(ratio("/")(none)).toBeUndefined()
    expect(ratio(":")("0:1")).toBeUndefined()
  })

  test("is none where it is written any other way", () => {
    for (const other of ["10", "10/1/1", "10:1", "-10/1", "10/ 1", "1.5/1", "/", "N/A", 10, undefined]) {
      expect([other, ratio("/")(other)]).toEqual([other, undefined])
    }
  })
})

describe("a time in seconds", () => {
  test("is the microseconds its six digits after the point give", () => {
    expect(microseconds("1.000000")).toBe(1_000_000n)
    expect(microseconds("0.534061")).toBe(534_061n)
    expect(microseconds("86400.000001")).toBe(86_400_000_001n)
    expect(microseconds("0.000000")).toBe(0n)
  })

  test("is none where it is written any other way", () => {
    for (const other of ["1", "1.0", "1.0000000", "-1.000000", "N/A", "1,000000", 1, undefined]) {
      expect([other, microseconds(other)]).toEqual([other, undefined])
    }
  })
})

describe("how ffprobe writes no value", () => {
  test("is nothing, a word that says so, a 0, or a ratio with a part of 0", () => {
    for (const none of [undefined, null, 0, "0", "N/A", "unknown", "none", "0/0", "0:1", "0/1", "25/0"]) {
      expect([none, isNone(none)]).toEqual([none, true])
    }
  })

  test("is not what the reader merely does not take", () => {
    for (const other of [-1, 1.5, "", "a title", "10/1", "1:1", "-1", {}, [], false]) {
      expect([other, isNone(other)]).toEqual([other, false])
    }
  })
})

import { describe, expect, test } from "bun:test"
import { bytesOf, le, tellBy } from "../file.testing"
import { flac, gif, jpeg, ogg, png, riff } from "./signatures"

const PNG = [0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a] as const

describe("a kind that is told by the bytes it starts with", () => {
  test("is a PNG by all eight bytes of its signature", async () => {
    expect(await tellBy(png, bytesOf(...PNG))).toEqual({ kind: "png" })
    expect(await tellBy(png, bytesOf(...PNG, "IHDR"))).toEqual({ kind: "png" })
    expect(await tellBy(png, bytesOf(0x89, "PNG", 0x0d, 0x0a, 0x1a))).toBeUndefined()
    expect(await tellBy(png, bytesOf(0x89, "PNG", 0x0a, 0x1a, 0x0a, 0x0a))).toBeUndefined()
  })

  test("is a JPEG by the marker that starts an image and the start of the next", async () => {
    expect(await tellBy(jpeg, bytesOf(0xff, 0xd8, 0xff, 0xe0))).toEqual({ kind: "jpeg" })
    expect(await tellBy(jpeg, bytesOf(0xff, 0xd8, 0xff))).toEqual({ kind: "jpeg" })
    expect(await tellBy(jpeg, bytesOf(0xff, 0xd8, 0x00))).toBeUndefined()
    expect(await tellBy(jpeg, bytesOf(0xff, 0xd8))).toBeUndefined()
  })

  test("is a GIF of either version, and of no other", async () => {
    expect(await tellBy(gif, bytesOf("GIF87a"))).toEqual({ kind: "gif" })
    expect(await tellBy(gif, bytesOf("GIF89a", 1, 0, 1, 0))).toEqual({ kind: "gif" })
    expect(await tellBy(gif, bytesOf("GIF88a"))).toBeUndefined()
    expect(await tellBy(gif, bytesOf("gif89a"))).toBeUndefined()
  })

  test("is a FLAC by its four letters, as they are cased", async () => {
    expect(await tellBy(flac, bytesOf("fLaC", 0, 0, 0, 0x22))).toEqual({ kind: "flac" })
    expect(await tellBy(flac, bytesOf("FLAC"))).toBeUndefined()
  })

  test("is an Ogg by its pattern and the one version there is", async () => {
    expect(await tellBy(ogg, bytesOf("OggS", 0, 2))).toEqual({ kind: "ogg" })
    expect(await tellBy(ogg, bytesOf("OggS", 1, 2))).toBeUndefined()
    expect(await tellBy(ogg, bytesOf("OggS"))).toBeUndefined()
  })

  test("is none of them for an empty file", async () => {
    for (const rule of [png, jpeg, gif, flac, ogg, riff]) expect(await tellBy(rule, bytesOf())).toBeUndefined()
  })
})

describe("a RIFF file", () => {
  const riffOf = (mark: string, form: string) => bytesOf(mark, le(1000, 4), form, "fmt ")

  test("is a WAV by its form, also where its lengths take 64 bits", async () => {
    expect(await tellBy(riff, riffOf("RIFF", "WAVE"))).toEqual({ kind: "wav" })
    expect(await tellBy(riff, riffOf("RF64", "WAVE"))).toEqual({ kind: "wav" })
    expect(await tellBy(riff, bytesOf("RIFF", 0xff, 0xff, 0xff, 0xff, "WAVE"))).toEqual({ kind: "wav" })
  })

  test("is a WebP by its form", async () => {
    expect(await tellBy(riff, riffOf("RIFF", "WEBP"))).toEqual({ kind: "webp" })
  })

  test("came close when it names another form, and says so without naming the form", async () => {
    for (const bytes of [riffOf("RIFF", "AVI "), riffOf("RF64", "WEBP"), bytesOf("RIFF", le(4, 4), "WAV ")]) {
      const told = await tellBy(riff, bytes)
      expect(told).toEqual({ almost: "It is a RIFF file of another form than WAV and WebP." })
    }
  })

  test("is none when it ends before it names a form", async () => {
    expect(await tellBy(riff, bytesOf("RIFF"))).toBeUndefined()
    expect(await tellBy(riff, bytesOf("RIFF", le(4, 4), "WAV"))).toBeUndefined()
  })

  test("is not told by its form alone", async () => {
    expect(await tellBy(riff, bytesOf("riff", le(1000, 4), "WAVE"))).toBeUndefined()
    expect(await tellBy(riff, bytesOf("FORM", le(1000, 4), "WAVE"))).toBeUndefined()
  })
})

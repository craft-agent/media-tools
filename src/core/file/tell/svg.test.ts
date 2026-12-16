import { describe, expect, test } from "bun:test"
import { bytesOf, tellBy } from "../file.testing"
import { rootOf, svg, textOf } from "./svg"

const utf8 = (text: string) => new TextEncoder().encode(text)
const told = (text: string) => tellBy(svg, utf8(text))

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="12"/>'
const BYTE_ORDER_MARK = [0xef, 0xbb, 0xbf]

describe("an SVG", () => {
  test("is told by a root element named svg", async () => {
    expect(await told(SVG)).toEqual({ kind: "svg" })
    expect(await told("<svg>")).toEqual({ kind: "svg" })
    expect(await told("<svg\n  viewBox='0 0 1 1'>")).toEqual({ kind: "svg" })
    expect(await told("<svg/>")).toEqual({ kind: "svg" })
  })

  test("is told after what may stand before a root element", async () => {
    expect(await told(`<?xml version="1.0" encoding="UTF-8"?>\n${SVG}`)).toEqual({ kind: "svg" })
    expect(await told(`  \r\n\t<!-- drawn by hand: <svg> is next -->\n${SVG}`)).toEqual({ kind: "svg" })
    expect(await told(`<?xml version="1.0"?><?xml-stylesheet href="a.css"?><!-- a --><!-- b -->${SVG}`)).toEqual({
      kind: "svg",
    })
    expect(await tellBy(svg, bytesOf(BYTE_ORDER_MARK, utf8(SVG)))).toEqual({ kind: "svg" })
  })

  test("is told after a comment that starts with the letters of a box's type", async () => {
    expect(await told(`<!--moov-->${SVG}`)).toEqual({ kind: "svg" })
  })

  test("is told after a document type, also one with quoted text and a subset of its own", async () => {
    const plain = '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">'
    const subset = `<!DOCTYPE svg [\n  <!ENTITY mark "<html>">\n  <!ENTITY more '>'>\n]>`
    expect(await told(`${plain}\n${SVG}`)).toEqual({ kind: "svg" })
    expect(await told(`${subset}\n${SVG}`)).toEqual({ kind: "svg" })
  })

  test("is told after a subset whose comments and instructions hold brackets and quotes", async () => {
    expect(await told(`<!DOCTYPE svg [<!-- [ " -->]>${SVG}`)).toEqual({ kind: "svg" })
    expect(await told(`<!DOCTYPE svg [<?p ]'?>]>${SVG}`)).toEqual({ kind: "svg" })
    expect(await told(`<!DOCTYPE svg [<!-- no end ]>${SVG}`)).toBeUndefined()
  })

  test("is not told by another root element, also one that holds an svg", async () => {
    expect(await told(`<html><body>${SVG}</body></html>`)).toBeUndefined()
    expect(await told(`<!DOCTYPE html><html>${SVG}</html>`)).toBeUndefined()
    expect(await told("<SVG>")).toBeUndefined()
  })

  test("is not told by a name that only starts with svg, or that has a prefix", async () => {
    for (const root of ["<svgs>", "<svgé/>", "<svg=''>", "<svg:svg xmlns:svg='http://www.w3.org/2000/svg'>"]) {
      expect([root, await told(root)]).toEqual([root, undefined])
    }
  })

  test("is not told by a name the head a rule is handed may have cut", async () => {
    const bytes = utf8("<svgs/>")
    expect(await tellBy(svg, bytes, 4)).toBeUndefined()
    expect(await told("<svg")).toBeUndefined()
  })

  test("is not told by text before its root element, or by none", async () => {
    expect(await told(`an svg: ${SVG}`)).toBeUndefined()
    expect(await told("")).toBeUndefined()
    expect(await told("   \n")).toBeUndefined()
    expect(await told("< svg>")).toBeUndefined()
  })

  test("is not told when what stands before the root element does not end, or is none of those parts", async () => {
    expect(await told(`<!-- no end ${SVG}`)).toBeUndefined()
    expect(await told(`<?xml version="1.0" ${SVG}`)).toBeUndefined()
    expect(await told(`<!DOCTYPE svg [ <!ENTITY a "b"> ${SVG}`)).toBeUndefined()
    expect(await told("<!DOCTYPE svg 'an open quote ><svg>")).toBeUndefined()
    expect(await told(`<!DOCTYPEsvg>${SVG}`)).toBeUndefined()
    expect(await told(`<??>${SVG}`)).toBeUndefined()
    expect(await told(`<? xml?>${SVG}`)).toBeUndefined()
  })

  test("is not told by bytes that are no UTF-8, in UTF-16 or with a zero byte", async () => {
    const utf16 = Uint8Array.from([0xff, 0xfe, ...Array.from("<svg/>", (letter) => [letter.charCodeAt(0), 0]).flat()])
    expect(await tellBy(svg, utf16)).toBeUndefined()
    expect(await tellBy(svg, bytesOf(0xc3, 0x28, utf8(SVG)))).toBeUndefined()
    expect(await tellBy(svg, bytesOf(0, utf8(SVG)))).toBeUndefined()
  })

  test("is not told by a file that ends inside a character, though a head may", async () => {
    const cut = bytesOf(utf8(`${SVG}<!-- `), 0xc3)
    expect(await tellBy(svg, cut)).toBeUndefined()
    // The same bytes as the head of a file that goes on with the rest of the character.
    expect(await tellBy(svg, bytesOf(cut, 0xa9, utf8(" -->")), cut.length)).toEqual({ kind: "svg" })
  })

  test("is not told by a root element that starts past the head a rule is handed", async () => {
    const late = utf8(`<!--${" ".repeat(300)}-->${SVG}`)
    expect(await tellBy(svg, late)).toEqual({ kind: "svg" })
    expect(await tellBy(svg, late, 200)).toBeUndefined()
  })
})

describe("the text of bytes", () => {
  test("leaves out a character their end cuts, where they are the head of a longer file", () => {
    const bytes = utf8("<svg>é")
    expect(textOf(bytes, false)).toBe("<svg>é")
    expect(textOf(bytes.subarray(0, -1), true)).toBe("<svg>")
    expect(textOf(bytes.subarray(0, -1), false)).toBeUndefined()
  })
})

describe("the root element of a text", () => {
  test("is given with where its start tag goes on after the name", () => {
    const text = `<!-- a -->\n<svg width="20">`
    const root = rootOf(text)
    expect(root).toEqual({ name: "svg", after: 15 })
    expect(text.slice(root!.after)).toBe(' width="20">')
  })

  test("is whatever element stands first, by its whole name", () => {
    expect(rootOf("<html lang='en'>")?.name).toBe("html")
    expect(rootOf("<svg:svg>")?.name).toBe("svg:svg")
    expect(rootOf("plain words")).toBeUndefined()
  })
})

import { describe, expect, test } from "bun:test"
import { userInfo } from "node:os"
import { isAbsolute } from "node:path"
import { homeOf } from "./home"

describe("the home directory", () => {
  test("is HOME of the environment at hand when it is absolute", () => {
    expect(homeOf({ HOME: "/home/someone" })).toBe("/home/someone")
  })

  test("is the account's own otherwise, whatever the process's HOME says", () => {
    const account = userInfo().homedir
    expect(isAbsolute(account)).toBe(true)
    const before = process.env.HOME
    process.env.HOME = "relative/home"
    try {
      for (const env of [undefined, {}, { HOME: "" }, { HOME: "relative/home" }, { HOME: undefined }]) {
        expect(homeOf(env)).toBe(account)
      }
    } finally {
      process.env.HOME = before
    }
  })
})

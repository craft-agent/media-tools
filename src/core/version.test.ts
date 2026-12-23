import { expect, test } from "bun:test"
import { isVersion } from "./version"

test("a version is one word of at most 200 characters that holds no / and no \\", () => {
  const versions = ["1.2.3", "0.0.0-unbuilt", "7:6.1.1-3ubuntu5~esm1+b2", "N-119856-gbe46370941", "v".repeat(200)]
  for (const version of versions) expect([version, isVersion(version)]).toEqual([version, true])
  const none = ["", " ", "1.2.3 built", "1.2.3\n", "/opt/bin/ffmpeg", "8.1.2/local", "C:\\builds\\8", "v".repeat(201)]
  for (const text of none) expect([text, isVersion(text)]).toEqual([text, false])
})

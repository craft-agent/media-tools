import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, type BigIntStats } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { treeOf, type Tree } from "../paths"
import { holdDir, type HeldDir } from "./held"

/** A place with a directory to write in, and one beside it that nothing may reach. */
export type HoldingPlace = {
  root: string
  out: string
  elsewhere: string
  /** The tree a directory of the place is. */
  tree(dir: string): Promise<Tree>
  /** Holds a directory of the place, to be let go of when the place is removed. */
  hold(dir: string, kept?: Tree[], names?: string): Promise<HeldDir>
  /** Holds a directory of a held one, to be let go of the same way. */
  enter(dir: HeldDir, name: string): Promise<HeldDir>
  /** Lets go of every directory that was held, and removes the place. */
  remove(): Promise<void>
}

/** Makes a place to hold directories in, under the system's temporary directory. */
export function makeHoldingPlace(): HoldingPlace {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "held-")))
  const out = join(root, "out")
  const elsewhere = join(root, "elsewhere")
  for (const dir of [out, elsewhere]) mkdirSync(dir)
  const held: HeldDir[] = []
  const keep = (dir: HeldDir): HeldDir => (held.push(dir), dir)
  const tree = async (dir: string): Promise<Tree> => (await treeOf(dir))!
  return {
    root,
    out,
    elsewhere,
    tree,
    hold: async (dir, kept = [], names) => keep(await holdDir(await tree(dir), kept, names)),
    enter: async (dir, name) => keep(await dir.enter(name)),
    async remove() {
      await Promise.all(held.map((dir) => dir.close().catch(() => undefined)))
      rmSync(root, { recursive: true, force: true })
    },
  }
}

/** How a call ended: done, or with the system's word or the tool's code for what stopped it. */
export function said(run: Promise<unknown>): Promise<string> {
  return run.then(
    () => "done",
    (error: { code?: unknown }) => String(error.code),
  )
}

/** What a name holds, a link not followed. */
export function told(path: string): BigIntStats {
  return lstatSync(path, { bigint: true })
}

/** Writes `text` as `name` of a held directory, through a temporary name, as a call's file is written. */
export async function put(dir: HeldDir, name: string, text: string): Promise<void> {
  const file = await dir.create(".temporary")
  const info = await file.stat({ bigint: true })
  try {
    await file.writeFile(text)
    await dir.name(".temporary", name, info)
  } finally {
    await file.close()
    await dir.remove(".temporary", info)
  }
}

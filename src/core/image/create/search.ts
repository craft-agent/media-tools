/** One value of a range that was tried, with the bytes its file takes. */
export type Tried<File> = { value: number; size: number; file: File }

/**
 * The finest value from `coarsest` to `finest` whose file is found to take at most `cap` bytes, by halving, with
 * every value tried in the order tried. `fileOf` gives a value's file and its bytes. Where neither end takes at most
 * the cap, the one of the two whose file is smaller is taken, and the finer of two of one size. The result holds no
 * file but the taken one's.
 */
export async function finestUnder<File>(
  range: { coarsest: number; finest: number },
  cap: number,
  fileOf: (value: number) => Promise<{ size: number; file: File }>,
): Promise<{ taken: Tried<File>; tried: Omit<Tried<File>, "file">[] }> {
  const { coarsest, finest } = range
  const tried: Omit<Tried<File>, "file">[] = []
  const attempt = async (value: number): Promise<Tried<File>> => {
    const { size, file } = await fileOf(value)
    tried.push({ value, size })
    return { value, size, file }
  }
  let taken = await attempt(finest)
  if (taken.size <= cap || coarsest === finest) return { taken, tried }
  const end = await attempt(coarsest)
  if (end.size > cap) return { taken: end.size < taken.size ? end : taken, tried }
  taken = end
  // From here on `taken` is the finest value known to meet the cap, and `over` the coarsest known not to.
  let over = finest
  while (Math.abs(over - taken.value) > 1) {
    // Of two middles the coarser one, which is the one nearer to what meets the cap.
    const next = await attempt(taken.value + Math.trunc((over - taken.value) / 2))
    if (next.size <= cap) taken = next
    else over = next.value
  }
  return { taken, tried }
}

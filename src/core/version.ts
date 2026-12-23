/**
 * A version, of the package or of a program: the one word a build gives of itself. It has at most 200
 * characters and holds no `/` and no `\`, so it says nothing of where anything lay: a result and a record carry
 * it as it is.
 */
const VERSION = /^[^\s/\\]{1,200}$/

/** Whether a text is a version. */
export function isVersion(text: string): boolean {
  return VERSION.test(text)
}

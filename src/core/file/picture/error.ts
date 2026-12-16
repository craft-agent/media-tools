import { EndOfFile } from "./cursor"

/**
 * What is wrong with a picture whose header does not fit its file. The message is a sentence of the reader's own:
 * it names the part that is wrong and holds no byte of the file.
 */
export class PictureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PictureError"
  }
}

/** The error of a header that does not fit its file. */
export function unfit(message: string): PictureError {
  return new PictureError(message)
}

/**
 * Runs a reader's step, and turns the end of the file under it into the reader's own error: `inside` names what
 * was being read, as the words that follow "The file ends inside".
 */
export async function within<T>(inside: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step()
  } catch (error) {
    if (error instanceof EndOfFile) throw unfit(`The file ends inside ${inside}.`)
    throw error
  }
}

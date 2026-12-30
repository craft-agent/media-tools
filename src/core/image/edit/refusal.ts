import type { ErrorDetails } from "../../errors"

/**
 * Why an operation cannot be applied to the picture it is given: a sentence of the package's own that names the
 * sizes at fault, with them as numbers. A tool tells it as a mistake of the call.
 */
export class EditRefusal extends Error {
  readonly details: ErrorDetails

  constructor(message: string, details: ErrorDetails) {
    super(message)
    this.name = "EditRefusal"
    this.details = details
  }
}

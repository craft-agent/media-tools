import type { ToolSpec } from "./core"
import { audioRead } from "./core/audio/read"
import { fileRead } from "./core/file/read"
import { imageCreate } from "./core/image/create"
import { imageRead } from "./core/image/read"
import { recordRead } from "./core/record/read"

/** Every tool spec of the package; entry points register their tools from this list. */
export const ALL_TOOLS: ToolSpec[] = [fileRead, recordRead, imageRead, imageCreate, audioRead]

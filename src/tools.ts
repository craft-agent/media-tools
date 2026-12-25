import type { ToolSpec } from "./core"
import { audioCreate } from "./core/audio/create"
import { audioRead } from "./core/audio/read"
import { fileRead } from "./core/file/read"
import { imageRead } from "./core/image/read"
import { recordRead } from "./core/record/read"

/** Every tool spec of the package; entry points register their tools from this list. */
export const ALL_TOOLS: ToolSpec[] = [fileRead, recordRead, imageRead, audioRead, audioCreate]

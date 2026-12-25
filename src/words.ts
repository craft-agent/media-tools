import { mergeTranslations, type Translations } from "./core"
import { CREATE_TRANSLATIONS } from "./core/audio/create/describe"
import { FACT_TRANSLATIONS } from "./core/facts"

/** The translations of every tool's words, per language, which the native plugins use in their approval prompts. */
export const ALL_TRANSLATIONS: Translations = mergeTranslations(FACT_TRANSLATIONS, CREATE_TRANSLATIONS)

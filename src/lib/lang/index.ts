import type { LangCode, LangPack } from "./types";
import { en } from "./en";
import { mr } from "./mr";
import { bn } from "./bn";
import { ta } from "./ta";
import { te } from "./te";

export type { LangCode, LangPack } from "./types";

/** Hindi is the base vocabulary built into the parser, so it has no pack. */
const PACKS: Partial<Record<LangCode, LangPack>> = { en, mr, bn, ta, te };

export const getPack = (code: LangCode): LangPack | null => PACKS[code] ?? null;

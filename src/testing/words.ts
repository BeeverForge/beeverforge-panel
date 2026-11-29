// The words a test reads: the pinned contract's own, as a deployment answering to this brand
// would serve them. A test never spells the core's lists either.
import vocabulary from "../../contract/vocabulary.json";
import { readWords } from "../api/words";

export const READ = { ...vocabulary, brand: "Acme Factory" };
export const WORDS = readWords(READ);

import source from "../../../data/yeet/first-person-grips.json";
import { readEditorPresets } from "./gripEditor";

export const FIRST_PERSON_GRIPS = readEditorPresets(source.poses);

import { createContext, useContext } from "react";

/** True inside a screen that is leaving (sliding or fading out): show final states, don't animate. */
export const Still = createContext(false);
export const useStill = () => useContext(Still);

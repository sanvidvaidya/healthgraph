import { useEffect, useState } from 'react';

/**
 * Whether the loaded records have been edited by the what-if panel.
 *
 * This has to live outside any one screen. An edit changes the records every
 * screen reads, so a flag held inside the genetics lab vanished as soon as you
 * moved to another tab, leaving the record edited with nothing on screen
 * saying so and no way back.
 */

let edited = false;
const listeners = new Set();

export function setRecordEdited(value) {
  edited = Boolean(value);
  listeners.forEach((listener) => listener(edited));
}

export function isRecordEdited() {
  return edited;
}

export function useRecordEdited() {
  const [value, setValue] = useState(edited);
  useEffect(() => {
    listeners.add(setValue);
    setValue(edited);
    return () => listeners.delete(setValue);
  }, []);
  return value;
}

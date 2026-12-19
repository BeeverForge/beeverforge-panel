import { useState } from "react";

// Whether the product dock's drawer is open. It stays closed once the dock is no longer offered (the
// floor, the product room): leaving it open there would reopen the drawer, unasked, on the next
// project page.
export function useDockOpen(offered: boolean) {
  const [open, setOpen] = useState(false);
  const [was, setWas] = useState(offered);
  if (was !== offered) {
    setWas(offered);
    if (!offered) setOpen(false);
  }
  return [open && offered, setOpen] as const;
}

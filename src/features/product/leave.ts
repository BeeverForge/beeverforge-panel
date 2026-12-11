/** Leaves the panel for `address` in this tab. Its own module so a test can see where the page went
 *  without the browser going there. */
export const leave = (address: string) => window.location.assign(address);

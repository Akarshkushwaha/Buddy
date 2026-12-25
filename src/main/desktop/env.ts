/** Automated testing: nothing may appear on the screen, listen to the keyboard or touch another app. */
export const testing = process.env.BUDDY_TEST === '1'

/** Tests on a Windows desktop of their own show real windows there. Everything else that is off in tests stays off. */
export const showing = !testing || process.env.BUDDY_SHOW === '1'

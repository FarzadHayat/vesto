/** Loaded before the server with --import. Swaps the shops on the internet for a stand-in, and the photo workshop too unless REAL_CUTOUTS is set. */
import { registerHooks } from 'node:module'

const STAND_INS = {
  './shop/web.ts': './web.ts',
  ...(!process.env.REAL_CUTOUTS && { './images/process.ts': './images.ts' }),
}

registerHooks({
  resolve(specifier, context, next) {
    const isApp = context.parentURL?.endsWith('/server/app.ts')
    return next(isApp && STAND_INS[specifier] ? new URL(STAND_INS[specifier], import.meta.url).href : specifier, context)
  },
})

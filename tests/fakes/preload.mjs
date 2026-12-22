/** Loaded before the server with --import. Swaps the photo workshop for the stand-in, and nothing else. */
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    const isApp = context.parentURL?.endsWith('/server/app.ts')
    return next(isApp && specifier === './images/process.ts' ? new URL('./images.ts', import.meta.url).href : specifier, context)
  },
})

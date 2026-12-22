/** Stands in for a program that makes pictures: a short wait, then a finished look from the demo. */
import { copyFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const [picture, output] = process.argv.slice(2)
await sleep(1500)
copyFileSync(picture, output)
